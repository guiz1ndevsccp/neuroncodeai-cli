import { loadConfig } from "../../backend/core/config.js";
import { ensureOllamaRunning } from "../../backend/inference/ollama/OllamaRuntime.js";
import { OllamaAdapter, listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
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
        console.error("uso: neuron runtime [status|start]");
        return 2;
    }
    const health = await new OllamaAdapter("-", cfg.ollamaHost).healthCheck();
    console.log(`Ollama: ${health.ok ? "online" : "offline"} — ${health.detail}`);
    console.log(`Host: ${cfg.ollamaHost}`);
    console.log(`Runtime executável: ${process.env["NEURON_OLLAMA_BIN"] ?? "ollama (PATH)"}`);
    if (health.ok) {
        const models = await listOllamaModels(cfg.ollamaHost).catch(() => []);
        console.log(`Modelos instalados: ${models.length}${models.length ? ` (${models.map((m) => m.name).join(", ")})` : ""}`);
    }
    else if (sub === "status") {
        console.log("Para iniciar em background: neuron runtime start. Para instalar, use a página oficial do Ollama; o CLI não instala binários de terceiros silenciosamente.");
    }
    return health.ok ? 0 : 1;
}
//# sourceMappingURL=runtime.js.map