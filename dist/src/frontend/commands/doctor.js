import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { statfsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { McpManager } from "../../backend/mcp/McpManager.js";
import { ModelRegistry } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { currentProfile } from "../../backend/core/HardwareProfile.js";
import { listAdapters } from "../../backend/adapters/AdapterStore.js";
import { loadConfig } from "../../backend/core/config.js";
import { OllamaAdapter, listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { AI_PROVIDERS } from "../../backend/inference/providers/providers.js";
import { getActiveProviders } from "../../backend/storage/ApiKeys.js";
const gb = (b) => (b / 1024 ** 3).toFixed(1) + " GB";
export async function doctorCommand() {
    const cfg = loadConfig();
    const cpu = cpus()[0]?.model ?? "desconhecido";
    console.log(`SO:            ${platform()} ${release()} (${arch()})`);
    console.log(`Node.js:       ${process.version}`);
    console.log(`CPU:           ${cpu} x${cpus().length}`);
    console.log(`RAM:           ${gb(totalmem())} total, ${gb(freemem())} livre`);
    try {
        const s = statfsSync(process.cwd());
        console.log(`Disco (cwd):   ${gb(Number(s.bavail) * Number(s.bsize))} livre`);
    }
    catch {
        console.log("Disco (cwd):   não foi possível ler");
    }
    const has = (cmd, arg = "--version") => spawnSync(cmd, [arg], { stdio: "ignore" }).error?.["code"] !== "ENOENT";
    console.log(`Opcionais:     python3 ${has(process.platform === "win32" ? "python" : "python3") ? "sim" : "não"} | pdftotext ${has("pdftotext", "-v") ? "sim" : "não (PDF usa extrator básico)"} | llama-server ${has("llama-server") ? "sim" : "não"}`);
    console.log(`Cadastros:     ${new ModelRegistry().list().length} modelo(s), ${Object.keys(new McpManager().servers()).length} servidor(es) MCP, ${listAdapters().length} adaptador(es)`);
    const prof = currentProfile(cfg.profile);
    console.log(`Perfil:        ${prof.name} (${prof.ramGB} GB de RAM) — contexto padrão ${prof.contextTokens}, resultados de ferramenta ≤ ${prof.maxResultChars} caracteres, até ${prof.maxSteps} passos por pedido${prof.name === "lite" ? "; funciona em máquinas de 4 GB com modelos leves (neuroncode models recommend)" : ""}`);
    console.log(`Memória do CLI: ${(process.memoryUsage().rss / 1024 ** 2).toFixed(0)} MB (RSS deste processo)`);
    const cloudProviders = getActiveProviders().filter((p) => p !== "ollama");
    const cloudNames = cloudProviders.map((p) => AI_PROVIDERS.find((x) => x.id === p)?.name ?? p);
    console.log(`Nuvem:         ${cloudProviders.length ? `${cloudProviders.length} provedor(es) configurado(s): ${cloudNames.join(", ")}` : "nenhum (neuroncode apikeys providers)"}`);
    const health = await new OllamaAdapter("-", cfg.ollamaHost).healthCheck();
    console.log(`Ollama:        ${health.ok ? "OK" : "FALHA"} — ${health.detail}`);
    if (!health.ok) {
        if (cloudProviders.length) {
            console.log("Sem Ollama local: o CLI funciona normalmente com os provedores de nuvem configurados. Adicione um modelo: neuroncode models cloud");
            return 0;
        }
        console.log(`Sem runtime: o CLI abre, mas não há inferência. Opções:
  - Nuvem (sem instalar nada): neuroncode apikeys providers → neuroncode apikeys add <provedor> <chave>
  - Local: instale/inicie o Ollama em ${cfg.ollamaHost} ou ajuste: neuroncode config set ollamaHost <url>`);
        return 1;
    }
    const models = await listOllamaModels(cfg.ollamaHost).catch(() => []);
    console.log(`Modelos:       ${models.length} instalado(s); padrão: ${cfg.defaultModel ?? "nenhum"}`);
    const ram = totalmem();
    for (const m of models) {
        if (m.sizeBytes === null)
            continue;
        // Heurística grosseira: pesos precisam caber na RAM com folga p/ KV cache. Não é garantia.
        const verdict = m.sizeBytes * 1.2 <= ram ? "pesos cabem na RAM (sem GPU/KV cache considerados)" : "provável incompatível com a RAM total";
        console.log(`  - ${m.name}: ${gb(m.sizeBytes)} em disco — ${verdict}`);
    }
    return 0;
}
//# sourceMappingURL=doctor.js.map