import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
/** Maior contexto anunciado (nativo ou estendido). */
export const maxContext = (m) => Math.max(m.nativeContext ?? 0, m.contextExtended ?? 0);
/** Estimativa grosseira dos pesos em Q4 (~4,5 bits/parâmetro). MoE: todos os parâmetros precisam estar em memória. */
export const estimateQ4Bytes = (paramsB) => paramsB * 1e9 * 0.5625;
export function packageRoot(from = dirname(fileURLToPath(import.meta.url))) {
    let d = from;
    for (let i = 0; i < 8; i++) {
        const pj = join(d, "package.json");
        if (existsSync(pj)) {
            try {
                if (JSON.parse(readFileSync(pj, "utf8")).name?.match(/^neuron(-code|codeai)-cli$/))
                    return d;
            }
            catch { /* segue */ }
        }
        d = dirname(d);
    }
    throw new Error("raiz do pacote neuroncodeai-cli não encontrada");
}
export function loadCatalog(root = packageRoot(), userFile, tier = "heavy") {
    const read = (f) => {
        const j = JSON.parse(readFileSync(join(root, "models", "registry", f), "utf8"));
        if (!Array.isArray(j.models) || j.models.length > 30)
            throw new Error(`catálogo inválido em ${f} (máximo de 30 entradas por arquivo)`);
        return j.models;
    };
    const base = [...(tier === "lite" ? [] : read("models.json")), ...(tier === "heavy" ? [] : read("models-lite.json"))];
    // Entradas próprias do usuário (NeuronCode/Dados/catalog-usuario.json) são somadas, sem repetir ids.
    const extra = userFile && existsSync(userFile) ? (JSON.parse(readFileSync(userFile, "utf8")).models ?? []) : [];
    const ids = new Set(base.map((m) => m.id));
    return [...base, ...extra.filter((m) => m?.id && !ids.has(m.id))];
}
export function fitForRam(paramsB, ramBytes, maxModelRamPercent = 60) {
    const GiB = 1024 ** 3;
    const need = (estimateQ4Bytes(paramsB) * 1.15) / GiB + 0.5, ram = ramBytes / GiB;
    const safeRatio = Math.min(0.8, Math.max(0.3, maxModelRamPercent / 100));
    return need <= ram * safeRatio - 0.5 ? "comfortable" : need <= ram * Math.min(0.9, safeRatio + 0.2) - 0.5 ? "tight" : "no";
}
export function recommend(models, ramBytes, maxModelRamPercent = 60) {
    const fits = models.filter((m) => m.paramsTotalB !== null).map((m) => ({ m, f: fitForRam(m.paramsTotalB, ramBytes, maxModelRamPercent) }));
    const by = (k) => fits.filter((x) => x.f === k).map((x) => x.m).sort((a, b) => (b.paramsTotalB ?? 0) - (a.paramsTotalB ?? 0));
    return { comfortable: by("comfortable"), tight: by("tight") };
}
/** Qwen com contexto de 1M tokens (nativo ou estendido, rotulado no catálogo) e tag Ollama: padrão preferido quando já instalado e com RAM suficiente. */
export const isQwen1M = (m) => m.family === "qwen" && maxContext(m) >= 1_000_000 && !!m.ollamaTag;
/**
 * Picks the smallest already-installed catalog model that fits comfortably.
 * Com preferQwen1M, um Qwen de 1M já instalado e que cabe na RAM (confortável ou apertado) tem prioridade.
 */
export function selectStartupModel(models, installedNames, ramBytes, maxModelRamPercent = 60, preferQwen1M = false) {
    const installed = new Set(installedNames.flatMap((n) => [n, n.replace(/:latest$/, "")]));
    if (preferQwen1M) {
        const r = recommend(models, ramBytes, maxModelRamPercent);
        const pref = [...r.comfortable, ...r.tight].filter(isQwen1M).filter((m) => installed.has(m.ollamaTag) || installed.has(`${m.ollamaTag}:latest`))
            .sort((a, b) => (a.paramsTotalB ?? Infinity) - (b.paramsTotalB ?? Infinity))[0];
        if (pref)
            return pref.ollamaTag;
    }
    return recommend(models, ramBytes, maxModelRamPercent).comfortable
        .filter((m) => m.ollamaTag && (installed.has(m.ollamaTag) || installed.has(`${m.ollamaTag}:latest`)))
        .sort((a, b) => (a.paramsTotalB ?? Infinity) - (b.paramsTotalB ?? Infinity))[0]?.ollamaTag ?? null;
}
const hfBase = () => process.env["NEURON_HF_BASE"] ?? "https://huggingface.co";
async function hfGet(url, token) {
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(15_000) });
    return { status: res.status, text: res.ok ? await res.text() : "" };
}
const unavailable = (status) => ({ state: "unavailable", detail: status === 401 || status === 403 ? "acesso restrito (aceite os termos no HF e defina HF_TOKEN)" : `HTTP ${status}` });
/** Confere um item do catálogo contra o Hugging Face: parâmetros (safetensors), contexto (config.json), licença e a menção ao contexto estendido no model card. */
export async function verifyEntry(m, base = hfBase(), token = process.env["HF_TOKEN"]) {
    const na = { state: "na", detail: "sem repositório HF" };
    const r = { id: m.id, repo: m.hfRepo, params: na, nativeContext: na, extendedClaim: na, license: na };
    if (!m.hfRepo)
        return r;
    try {
        const meta = await hfGet(`${base}/api/models/${m.hfRepo}`, token);
        if (meta.status !== 200)
            r.params = r.license = unavailable(meta.status);
        else {
            const j = JSON.parse(meta.text);
            const total = j.safetensors?.total;
            if (typeof total !== "number" || m.paramsTotalB === null)
                r.params = { state: "unavailable", detail: "o HF não informa a contagem de parâmetros" };
            else {
                const b = total / 1e9, rel = Math.abs(b - m.paramsTotalB) / m.paramsTotalB;
                r.params = { state: rel <= 0.03 ? "ok" : rel <= 0.15 ? "approx" : "mismatch", detail: `catálogo ${m.paramsTotalB}B × HF ${b.toFixed(1)}B` };
            }
            const lic = (j.cardData?.license ?? j.tags?.find((t) => t.startsWith("license:"))?.slice(8) ?? "").toLowerCase();
            if (!lic)
                r.license = { state: "unavailable", detail: "o HF não informa licença" };
            else if (!m.license)
                r.license = { state: "unavailable", detail: `HF informa "${lic}"; catálogo sem licença` };
            else {
                const same = m.license.toLowerCase().replace(/[^a-z0-9]/g, "").includes(lic.replace(/[^a-z0-9]/g, "")) || lic.replace(/[^a-z0-9]/g, "").includes(m.license.toLowerCase().replace(/[^a-z0-9]/g, ""));
                r.license = { state: same ? "ok" : "mismatch", detail: `catálogo "${m.license}" × HF "${lic}"` };
            }
        }
        const cfg = await hfGet(`${base}/${m.hfRepo}/resolve/main/config.json`, token);
        if (cfg.status !== 200)
            r.nativeContext = unavailable(cfg.status);
        else {
            const c = JSON.parse(cfg.text);
            const v = c.max_position_embeddings ?? c.text_config?.max_position_embeddings;
            if (typeof v !== "number" || m.nativeContext === null)
                r.nativeContext = { state: "unavailable", detail: "config.json sem max_position_embeddings" };
            else {
                const rel = Math.abs(v - m.nativeContext) / m.nativeContext;
                r.nativeContext = { state: rel === 0 ? "ok" : rel <= 0.05 ? "approx" : "mismatch", detail: `catálogo ${m.nativeContext} × config.json ${v}` };
            }
        }
        if (m.contextExtended) {
            const card = await hfGet(`${base}/${m.hfRepo}/resolve/main/README.md`, token);
            if (card.status !== 200)
                r.extendedClaim = unavailable(card.status);
            else {
                const hit = /\b(1\s?M|1\s+million|1,?000,?000|1,?010,?000|1,?048,?576|one million)\b[^\n]{0,40}tokens?|tokens?[^\n]{0,40}\b(1\s?M|1\s+million|1,?000,?000|1,?048,?576)\b/i.test(card.text);
                r.extendedClaim = hit ? { state: "ok", detail: "o model card menciona contexto de ~1M tokens" } : { state: "mismatch", detail: "o model card NÃO menciona 1M tokens: trate o contexto estendido como não confirmado" };
            }
        }
    }
    catch (e) {
        const d = { state: "unavailable", detail: e.message };
        r.params = r.license = r.nativeContext = d;
    }
    return r;
}
export function loadFamilies(root = packageRoot()) {
    const dir = join(root, "models", "configurations");
    return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}
export function detectFamily(modelId, families) {
    const id = modelId.toLowerCase();
    return families.find((f) => f.match && new RegExp(f.match).test(id)) ?? null;
}
/** Descoberta de modelos GGUF no Hugging Face (API pública). */
export async function searchHuggingFace(query, base = process.env["NEURON_HF_BASE"] ?? "https://huggingface.co", limit = 10) {
    const url = `${base}/api/models?search=${encodeURIComponent(query)}&filter=gguf&sort=downloads&direction=-1&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok)
        throw new Error(`Hugging Face respondeu HTTP ${res.status}`);
    const arr = (await res.json());
    return arr.map((m) => ({ id: m.id ?? m.modelId ?? "?", downloads: m.downloads ?? null, likes: m.likes ?? null, tags: m.tags ?? [] }));
}
//# sourceMappingURL=Catalog.js.map