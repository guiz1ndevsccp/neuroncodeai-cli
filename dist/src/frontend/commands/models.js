import { freemem, totalmem } from "node:os";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../../backend/storage/Paths.js";
import { effectiveRamPercent } from "../../backend/core/MemoryPlan.js";
import { loadConfig, saveConfig } from "../../backend/core/config.js";
import { deleteOllamaModel, listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { createAdapter } from "../../backend/inference/AdapterFactory.js";
import { OpenAICompatAdapter } from "../../backend/inference/openai-compat/OpenAICompatAdapter.js";
import { listAvailableCloudModels } from "../../backend/inference/cloud/CloudProviderAdapter.js";
import { currentProfile, detectRam } from "../../backend/core/HardwareProfile.js";
import { detectFamily, estimateQ4Bytes, loadCatalog, loadFamilies, maxContext, recommend, searchHuggingFace, verifyEntry } from "../../backend/inference/runtime-manager/Catalog.js";
import { effectiveContext } from "../../backend/memory/context/ContextManager.js";
import { ModelRegistry, MAX_MODELS } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { assessCompatibility, checkContext, kvCacheBytes } from "../../backend/inference/runtime-manager/Compatibility.js";
import { flagString } from "../args.js";
import { FREEAI_MODEL_PREFIX, HUGGINGFACE_PREFIX, OPENROUTER_FREE_PREFIX, PUBLIC_DEFAULT_MODEL, PUBLIC_MODEL_PREFIX, publicModels } from "../../backend/inference/public-gateway/PublicGatewayAdapter.js";
const gb = (b) => (b === null ? "?" : (b / 1024 ** 3).toFixed(1) + " GB");
export async function modelsCommand(args) {
    const [, sub = "list", name] = args.positionals;
    const cfg = loadConfig();
    const reg = new ModelRegistry();
    const hostFlag = flagString(args, "host");
    if (sub === "free") {
        const ids = await publicModels();
        console.log("Modelos gratuitos disponíveis:");
        if (!ids.length) {
            console.log(`Modelo padrão: ${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`);
        }
        for (const id of ids)
            console.log(`${cfg.defaultModel === id ? "*" : " "} ${id}`);
        console.log(`\nTroque no terminal: neuroncode models use <modelo>`);
        console.log(`Troque na sessão: /model <modelo>`);
        console.log(`Exemplo: neuroncode models use ${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`);
        return 0;
    }
    if (sub === "list") {
        const installed = [];
        const registered = [];
        const seen = new Set();
        const hosts = new Set([cfg.ollamaHost, ...reg.list().map((m) => m.host).filter((h) => h !== null)]);
        for (const host of hosts) {
            const remote = reg.resolve("", host).remote;
            try {
                for (const m of await listOllamaModels(host)) {
                    const r = reg.get(m.name) ?? reg.get(m.name.replace(/:latest$/, ""));
                    if (host !== cfg.ollamaHost && r?.host !== host)
                        continue;
                    seen.add(m.name);
                    installed.push(`${m.name === cfg.defaultModel ? "*" : " "} ${m.name.padEnd(34)} ${(m.parameterSize ?? "?").padEnd(7)} ${(m.quantization ?? "?").padEnd(7)} ${gb(m.sizeBytes).padEnd(8)} ${remote ? "remoto " + host : "local"} ${r ? "" : "(não registrado)"}`);
                }
            }
            catch { /* Ollama é opcional: não adiciona aviso quando ausente */ }
        }
        for (const r of reg.list().filter((m) => m.runtime === "openai-compat")) {
            const h = await new OpenAICompatAdapter(r.id, r.host).healthCheck();
            seen.add(r.id);
            registered.push(`${r.id === cfg.defaultModel ? "*" : " "} ${r.id.padEnd(34)} openai-compat ${reg.resolve(r.id, cfg.ollamaHost).remote ? "remoto" : "local"} ${r.host} ${h.ok ? "(online)" : "(offline: " + h.detail + ")"}`);
        }
        for (const r of reg.list().filter((m) => m.runtime === "cloud")) {
            const h = await createAdapter(r, r.id, cfg.ollamaHost).healthCheck();
            seen.add(r.id);
            registered.push(`${r.id === cfg.defaultModel ? "*" : " "} ${r.id.padEnd(34)} cloud:${r.providerId} ${h.ok ? "(online)" : "(offline: " + h.detail + ")"}`);
        }
        const gateway = [];
        for (const id of await publicModels())
            gateway.push(`${cfg.defaultModel === id ? "*" : " "} ${id}`);
        for (const r of reg.list())
            if (!seen.has(r.id) && !seen.has(r.id + ":latest"))
                registered.push(`  ${r.id.padEnd(34)} registrado, mas não encontrado no runtime`);
        console.log("Modelos disponíveis:");
        console.log(gateway.length ? gateway.join("\n") : `  ${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`);
        console.log("\nModelos já presentes no CLI:");
        console.log(installed.length ? installed.join("\n") : "  Nenhum modelo Ollama instalado.");
        console.log(registered.length ? registered.join("\n") : "  Nenhum servidor, nuvem ou modelo registrado.");
        console.log(`\nPadrão atual: ${cfg.defaultModel ?? "nenhum"}`);
        console.log("Troque no terminal: neuroncode models use <modelo>");
        console.log("Troque na sessão: /model <modelo>");
        console.log(`Exemplo rápido: neuroncode models use ${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`);
        console.log(`(${reg.list().length}/${MAX_MODELS} cadastrados)`);
        return 0;
    }
    if (sub === "add") {
        if (!name) {
            console.error("uso: neuroncode models add <modelo> [--host http://outra-maquina:11434] [--runtime ollama|openai-compat|cloud] [--provider <provedor>] [--model <modelo-no-provedor>] [--use]");
            return 2;
        }
        const runtime = flagString(args, "runtime") ?? "ollama";
        if (runtime === "openai-compat") {
            if (!hostFlag) {
                console.error("openai-compat exige --host http://servidor:porta");
                return 2;
            }
            const h = await new OpenAICompatAdapter(name, hostFlag).healthCheck();
            if (!h.ok) {
                console.error(h.detail);
                return 1;
            }
            try {
                reg.add(name, hostFlag, "openai-compat", flagString(args, "model"));
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
            console.log(`Cadastrado: ${name} (openai-compat, ${reg.resolve(name, cfg.ollamaHost).remote ? "remoto" : "local"}) em ${hostFlag}`);
            if (args.flags.has("use")) {
                saveConfig({ ...cfg, defaultModel: name });
                console.log(`Modelo padrão: ${name}`);
            }
            return 0;
        }
        if (runtime === "cloud") {
            const providerId = flagString(args, "provider");
            if (!providerId) {
                console.error("cloud exige --provider <provedor> (ex: openrouter, anthropic, google, etc.)");
                return 2;
            }
            const modelInProvider = flagString(args, "model") ?? name;
            try {
                reg.add(name, null, "cloud", modelInProvider, providerId);
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
            console.log(`Cadastrado: ${name} (cloud:${providerId}/${modelInProvider})`);
            if (args.flags.has("use")) {
                saveConfig({ ...cfg, defaultModel: name });
                console.log(`Modelo padrão: ${name}`);
            }
            return 0;
        }
        const host = hostFlag ?? cfg.ollamaHost;
        const installed = await listOllamaModels(host).catch(() => null);
        if (!installed) {
            console.error(`runtime inacessível em ${host}`);
            return 1;
        }
        if (!installed.some((m) => m.name === name || m.name === `${name}:latest`)) {
            console.error(`"${name}" não está instalado em ${host}`);
            return 1;
        }
        try {
            reg.add(name, hostFlag ?? null);
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
        console.log(`Cadastrado: ${name} (${reg.resolve(name, cfg.ollamaHost).remote ? "remoto" : "local"})`);
        return 0;
    }
    if (sub === "remove") {
        if (!name) {
            console.error("uso: neuroncode models remove <modelo> [--purge --yes]");
            return 2;
        }
        const entry = reg.get(name);
        if (args.flags.has("purge")) {
            if (!args.flags.has("yes")) {
                console.error("--purge apaga os pesos do runtime de forma permanente. Repita com --yes.");
                return 1;
            }
            try {
                await deleteOllamaModel(entry?.host ?? cfg.ollamaHost, name);
                console.log("Pesos removidos do runtime.");
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
        }
        const removed = reg.remove(name);
        if (!removed && !args.flags.has("purge")) {
            console.error(`"${name}" não está cadastrado`);
            return 1;
        }
        if (cfg.defaultModel === name)
            saveConfig({ ...cfg, defaultModel: null });
        console.log(removed ? `Descadastrado: ${name}${args.flags.has("purge") ? "" : " (pesos mantidos no runtime)"}` : "Nada a descadastrar.");
        return 0;
    }
    if (sub === "install") {
        console.error("Downloads de modelos estão desativados. Use `neuroncode models free` para ver modelos hospedados.");
        return 2;
    }
    if (sub === "use") {
        if (!name) {
            console.error("uso: neuroncode models use <modelo>");
            return 2;
        }
        if (name.startsWith(HUGGINGFACE_PREFIX)) {
            const modelId = name.slice(HUGGINGFACE_PREFIX.length);
            if (!modelId || modelId.length > 160 || modelId.includes("..") || !/^[\w./:-]+$/.test(modelId)) {
                console.error("id de modelo Hugging Face inválido");
                return 2;
            }
            try {
                reg.add(name, null, "cloud", modelId, "huggingface");
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
            const h = await createAdapter(reg.get(name), name, cfg.ollamaHost).healthCheck();
            if (!h.ok) {
                console.error(h.detail);
                return 1;
            }
            saveConfig({ ...cfg, defaultModel: name });
            console.log(`Modelo padrão: ${name}`);
            return 0;
        }
        if (name.startsWith(OPENROUTER_FREE_PREFIX)) {
            const modelId = name.slice(OPENROUTER_FREE_PREFIX.length);
            if (!modelId || modelId.length > 160 || modelId.includes("..") || !/^[A-Za-z0-9_.~/:-]+$/.test(modelId)) {
                console.error("id de modelo gratuito inválido");
                return 2;
            }
            try {
                reg.add(name, null, "cloud", modelId, "openrouter");
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
            const h = await createAdapter(reg.get(name), name, cfg.ollamaHost).healthCheck();
            if (!h.ok) {
                console.error(h.detail);
                return 1;
            }
            saveConfig({ ...cfg, defaultModel: name });
            console.log(`Modelo padrão: ${name}`);
            return 0;
        }
        if (name.startsWith(PUBLIC_MODEL_PREFIX) || name.startsWith(FREEAI_MODEL_PREFIX)) {
            const modelId = name.slice(name.indexOf(":") + 1);
            if (!modelId || modelId.length > 160 || modelId.includes("..") || !/^[\w./:-]+$/.test(modelId)) {
                console.error("id de modelo público inválido");
                return 2;
            }
            saveConfig({ ...cfg, defaultModel: name });
            console.log(`Modelo padrão: ${name}`);
            return 0;
        }
        const entry = reg.get(name);
        if (entry?.runtime === "openai-compat") {
            const h = await createAdapter(entry, name, cfg.ollamaHost).healthCheck();
            if (!h.ok) {
                console.error(h.detail);
                return 1;
            }
            saveConfig({ ...cfg, defaultModel: name });
            console.log(`Modelo padrão: ${name}`);
            return 0;
        }
        if (entry?.runtime === "cloud") {
            const h = await createAdapter(entry, name, cfg.ollamaHost).healthCheck();
            if (!h.ok) {
                console.error(h.detail);
                return 1;
            }
            saveConfig({ ...cfg, defaultModel: name });
            console.log(`Modelo padrão: ${name}`);
            return 0;
        }
        const host = reg.resolve(name, cfg.ollamaHost).host;
        const installed = await listOllamaModels(host).catch(() => null);
        if (!installed) {
            console.error(`runtime inacessível em ${host}`);
            return 1;
        }
        if (!installed.some((m) => m.name === name || m.name === `${name}:latest`)) {
            console.error(`"${name}" não está instalado. Veja: neuroncode models list`);
            return 1;
        }
        try {
            reg.add(name, null);
        }
        catch { /* lista cheia: usa mesmo assim, sem cadastrar */ }
        saveConfig({ ...cfg, defaultModel: name });
        console.log(`Modelo padrão: ${name}`);
        return 0;
    }
    if (sub === "info") {
        const id = name ?? cfg.defaultModel;
        if (!id) {
            console.error("uso: neuroncode models info <modelo> [--ctx N]");
            return 2;
        }
        const { host, remote } = reg.resolve(id, cfg.ollamaHost);
        try {
            const a = createAdapter(reg.get(id), id, cfg.ollamaHost);
            await a.initialize();
            const [caps, native, mem, info] = await Promise.all([a.getCapabilities(), a.getContextLimit(), a.getMemoryRequirements(), a.getModelInfo ? a.getModelInfo() : Promise.resolve(null)]);
            const t = (v) => (v === null ? "desconhecido" : v ? "sim" : "não");
            const ctxFlag = flagString(args, "ctx");
            const ctx = ctxFlag ? Number(ctxFlag) : native ?? (remote ? 1_000_000_000 : 4096);
            if (!Number.isInteger(ctx) || ctx <= 0) {
                console.error("--ctx deve ser inteiro positivo");
                return 2;
            }
            console.log(`Modelo:           ${id}  [${remote ? "inferência remota: " + host : "inferência local"}]`);
            const lim = remote
                ? { nativeTokens: native, configuredTokens: native ?? 1_000_000_000, effectiveTokens: native ?? 1_000_000_000, clamped: false }
                : effectiveContext(cfg.contextTokens > 0 ? cfg.contextTokens : currentProfile(cfg.profile).contextTokens, native);
            const fam = detectFamily(id, loadFamilies());
            if (fam)
                console.log(`Família:          ${fam.family} (${fam.vendor ?? "?"})`);
            console.log(`Contexto nativo:  ${native ?? "desconhecido"}${reg.get(id)?.runtime === "openai-compat" ? " (n_ctx configurado no servidor)" : ""}`);
            console.log(`Contexto config.: ${lim.configuredTokens} | efetivo: ${lim.effectiveTokens}${lim.clamped ? " (reduzido ao nativo)" : ""}`);
            console.log(`Disco (pesos):    ${gb(mem.diskBytes)}`);
            console.log(`Tools: ${t(caps.tools)} | Visão: ${t(caps.vision)} | Thinking: ${t(caps.thinking)}`);
            const cc = checkContext(ctx, native);
            console.log(`Contexto pedido:  ${ctx} — ${cc.message}`);
            if (!cc.ok)
                return 1;
            const kv = kvCacheBytes(info, ctx);
            console.log(`KV cache (est.):  ${kv === null ? "indisponível" : gb(kv)}`);
            const c = assessCompatibility({ diskBytes: mem.diskBytes, kvBytes: kv, ramTotal: totalmem(), ramFree: freemem(), remote });
            console.log(`Compatibilidade:  ${c.verdict === "unknown" ? "desconhecida" : c.labels.join(" | ")}`);
            for (const n of c.notes)
                console.log(`  - ${n}`);
            return 0;
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
    }
    if (sub === "recommend") {
        const ramFlag = flagString(args, "ram");
        const ram = ramFlag ? Number(ramFlag) * 1024 ** 3 : detectRam();
        if (!Number.isFinite(ram) || ram <= 0) {
            console.error("--ram deve ser um número em GB");
            return 2;
        }
        const { comfortable, tight } = recommend(loadCatalog(undefined, join(configDir(), "catalog-usuario.json"), "all"), ram, effectiveRamPercent(cfg.maxModelRamPercent, ram));
        const gbRam = (ram / 1024 ** 3).toFixed(1);
        const line = (m) => `  ${m.id.padEnd(34)} ${String(m.paramsTotalB).padStart(5)}B  ${m.category.slice(0, 3).join("/")}${m.reasoning && m.reasoning !== "none" ? "  [raciocínio]" : ""}\n      ${m.ollamaTag ? `use se já instalado: neuroncode models use ${m.ollamaTag}` : "modelo apenas para endpoint remoto ou runtime previamente configurado"}`;
        console.log(`Máquina: ${gbRam} GB de RAM (perfil ${detectRam() === ram ? "automático" : "simulado"}). Estimativa com pesos em Q4; sem GPU considerada.\n`);
        console.log(comfortable.length ? `Cabem confortavelmente (${comfortable.length}):\n${comfortable.map(line).join("\n")}` : "Nenhum modelo do catálogo cabe confortavelmente.");
        if (tight.length)
            console.log(`\nCabem apertado — feche outros programas (${tight.length}):\n${tight.map(line).join("\n")}`);
        console.log("\nMais pesados exigem mais RAM/GPU ou outra máquina: neuroncode models add <nome> --host http://IP:11434");
        return 0;
    }
    if (sub === "catalog") {
        const userFile = join(configDir(), "catalog-usuario.json");
        const verifiedFile = join(configDir(), "catalog-verificado.json");
        const verified = existsSync(verifiedFile) ? JSON.parse(readFileSync(verifiedFile, "utf8")) : {};
        const minP = Number(flagString(args, "min-params") ?? 0), minC = Number(flagString(args, "min-context") ?? 0);
        if (!Number.isFinite(minP) || !Number.isFinite(minC)) {
            console.error("--min-params e --min-context devem ser números");
            return 2;
        }
        const native = args.flags.has("native"), reasoning = args.flags.has("reasoning");
        const tier = args.flags.has("lite") ? "lite" : args.flags.has("heavy") ? "heavy" : "all";
        const cat = loadCatalog(undefined, userFile, tier).filter((m) => (m.paramsTotalB ?? 0) >= minP && (native ? (m.contextKind ?? "native") === "native" && (m.nativeContext ?? 0) >= minC : maxContext(m) >= minC) && (!reasoning || (m.reasoning ?? "none") !== "none"));
        if (args.positionals[2] === "verify") {
            const only = args.positionals[3];
            const targets = cat.filter((m) => !only || m.id === only);
            if (!targets.length) {
                console.error("nenhum modelo do catálogo corresponde");
                return 1;
            }
            const icon = { ok: "OK ", approx: "~  ", mismatch: "DIF", unavailable: "?  ", na: "-  " };
            const out = { ...verified };
            let diffs = 0, unknown = 0;
            for (const m of targets) {
                const r = await verifyEntry(m);
                console.log(m.id);
                for (const [k, v] of [["parâmetros", r.params], ["contexto nativo", r.nativeContext], ["ctx estendido", r.extendedClaim], ["licença", r.license]]) {
                    if (v.state === "na")
                        continue;
                    console.log(`  ${icon[v.state]} ${k.padEnd(16)} ${v.detail}`);
                    if (v.state === "mismatch")
                        diffs++;
                    if (v.state === "unavailable")
                        unknown++;
                }
                out[m.id] = { at: new Date().toISOString(), ok: [r.params, r.nativeContext, r.extendedClaim, r.license].every((v) => v.state === "ok" || v.state === "approx" || v.state === "na") };
            }
            console.log(`\n${targets.length} modelo(s): ${diffs} divergência(s), ${unknown} item(ns) não verificável(is) agora.`);
            if (args.flags.has("write")) {
                writeFileSync(verifiedFile, JSON.stringify(out, null, 2));
                console.log(`Resultado salvo em ${verifiedFile}`);
            }
            return diffs ? 1 : 0;
        }
        const gbs = (b) => (b / 1024 ** 3 < 10 ? (b / 1024 ** 3).toFixed(1) : (b / 1024 ** 3).toFixed(0));
        for (const m of cat) {
            const p = m.paramsTotalB === null ? "?" : `${m.paramsTotalB}B${m.activeParamsB ? `(${m.activeParamsB}B ativos)` : ""}`;
            const ctx = `${m.nativeContext ?? "?"}${m.contextExtended ? ` → ${m.contextExtended} (${m.contextKind === "extended" ? "estendido" : m.contextKind})` : m.contextKind && m.contextKind !== "native" ? ` (${m.contextKind})` : ""}`;
            let fit = "tamanho desconhecido";
            if (m.paramsTotalB !== null) {
                const bytes = estimateQ4Bytes(m.paramsTotalB);
                const v = assessCompatibility({ diskBytes: bytes, kvBytes: null, ramTotal: totalmem(), ramFree: freemem(), remote: false }).verdict;
                fit = `pesos Q4 ≈ ${gbs(bytes)} GB — ${v === "compatible" ? "cabe na RAM livre" : v === "limited" ? "só com RAM livre extra" : "NÃO cabe aqui: requer GPU/outra máquina"}`;
            }
            console.log(`${m.id}${verified[m.id] ? (verified[m.id].ok ? "  [verificado]" : "  [divergências na verificação]") : ""}\n    ${p} | ctx ${ctx} | ${m.license ?? "licença ?"} | ${m.reasoning && m.reasoning !== "none" ? `raciocínio ${m.reasoning}` : "sem modo de raciocínio dedicado"} | ${m.ollamaTag ? "ollama: " + m.ollamaTag : "sem tag ollama"}\n    ${fit}${m.note ? "\n    nota: " + m.note : ""}`);
        }
        console.log(`\n${cat.length} modelo(s). Metadados de referência: rode \`neuroncode models catalog verify\` (confere no Hugging Face) e \`neuroncode models info\` após instalar. Estimativas de memória são aproximadas.`);
        return 0;
    }
    if (sub === "search") {
        const q = args.positionals.slice(2).join(" ");
        if (!q) {
            console.error("uso: neuroncode models search <termo>");
            return 2;
        }
        try {
            const r = await searchHuggingFace(q);
            if (!r.length) {
                console.log("Nada encontrado.");
                return 0;
            }
            for (const m of r)
                console.log(`${m.id.padEnd(60)} ↓${m.downloads ?? "?"} ♥${m.likes ?? "?"}`);
            console.log("\nResultados do Hugging Face (GGUF). Baixe o arquivo e use: neuroncode llama serve <arquivo.gguf>");
            return 0;
        }
        catch (e) {
            console.error(`falha na busca (precisa de internet): ${e.message}`);
            return 1;
        }
    }
    if (sub === "cloud") {
        const cloudModels = listAvailableCloudModels();
        if (!cloudModels.length) {
            console.log("Nenhum modelo de nuvem disponível. Configure API keys primeiro:");
            console.log("  neuroncode apikeys providers  # lista provedores");
            console.log("  neuroncode apikeys add <provedor> <api-key>  # adiciona key");
            return 0;
        }
        console.log("Modelos de nuvem disponíveis (configure com: neuroncode models add <nome> --runtime cloud --provider <provedor> --model <modelo>):\n");
        for (const m of cloudModels) {
            console.log(`  ${m.provider.padEnd(16)} ${m.model.padEnd(50)} ${m.name}`);
        }
        return 0;
    }
    console.error(`subcomando desconhecido: models ${sub} (disponíveis: list recommend add remove install use info catalog [verify] search cloud)`);
    return 2;
}
//# sourceMappingURL=models.js.map