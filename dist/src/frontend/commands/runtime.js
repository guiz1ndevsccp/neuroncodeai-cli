import { loadConfig } from "../../backend/core/config.js";
import { ensureOllamaRunning } from "../../backend/inference/ollama/OllamaRuntime.js";
import { OllamaAdapter, listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { AI_PROVIDERS } from "../../backend/inference/providers/providers.js";
import { getActiveProviders, getProviderConfig } from "../../backend/storage/ApiKeys.js";
export async function runtimeCommand(args) {
    const [, sub = "status"] = args.positionals;
    const cfg = loadConfig();
    if (sub === "start") {
        try {
            await ensureOllamaRunning(cfg.ollamaHost);
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
        console.log(`Ollama iniciado ou já ativo em ${cfg.ollamaHost}.`);
    }
    else if (sub !== "status") {
        console.error("uso: neuroncode runtime [status|start]");
        return 2;
    }
    const health = await new OllamaAdapter("-", cfg.ollamaHost).healthCheck();
    console.log(`Ollama: ${health.ok ? "online" : "offline"} — ${health.detail}`);
    console.log(`Host: ${cfg.ollamaHost}`);
    console.log(`Runtime executável: ${process.env["NEURON_OLLAMA_BIN"] ?? "ollama (PATH)"}`);
    const cloudProviders = getActiveProviders().filter((p) => p !== "ollama");
    if (cloudProviders.length) {
        console.log(`\nProvedores de nuvem configurados: ${cloudProviders.length}`);
        for (const providerId of cloudProviders) {
            const provider = AI_PROVIDERS.find((p) => p.id === providerId);
            const key = getProviderConfig(providerId);
            const masked = key ? key.apiKey.slice(0, 4) + "..." + key.apiKey.slice(-4) : "?";
            console.log(`  ${providerId.padEnd(16)} ${provider?.name ?? ""}  (${masked})`);
        }
        console.log("O CLI funciona sem Ollama usando esses provedores: neuroncode models add <nome> --runtime cloud --provider <id> --model <modelo>");
    }
    else {
        console.log("\nNenhum provedor de nuvem configurado. Sem Ollama, configure com: neuroncode apikeys providers");
    }
    if (health.ok) {
        const models = await listOllamaModels(cfg.ollamaHost).catch(() => []);
        console.log(`Modelos instalados: ${models.length}${models.length ? ` (${models.map((m) => m.name).join(", ")})` : ""}`);
    }
    else if (sub === "status" && !cloudProviders.length) {
        console.log("Para iniciar em background: neuroncode runtime start. Para instalar, use a página oficial do Ollama; o CLI não instala binários de terceiros silenciosamente. Alternativa sem Ollama: neuroncode apikeys providers.");
    }
    return health.ok || cloudProviders.length > 0 ? 0 : 1;
}
//# sourceMappingURL=runtime.js.map