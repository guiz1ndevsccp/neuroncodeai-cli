import { LOCAL_CATALOG } from "../../backend/inference/managed/LocalCatalog.js";
import { loadConfig } from "../../backend/core/config.js";
import { currentMemoryPlan } from "../../backend/core/MemoryPlan.js";
import { detectRam } from "../../backend/core/HardwareProfile.js";
import { ensureOllamaRunning, findOllamaBinary } from "../../backend/inference/ollama/OllamaRuntime.js";
import { OllamaAdapter, listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { ensureLlamaBinary, ensureManagedModel, managedStatus, pickManagedModel, removeManaged, MANAGED_MODELS } from "../../backend/inference/managed/ManagedRuntime.js";
import { AI_PROVIDERS } from "../../backend/inference/providers/providers.js";
import { getActiveProviders, getProviderConfig } from "../../backend/storage/ApiKeys.js";
import { flagString } from "../args.js";
const gb = (b) => (b / 1024 ** 3).toFixed(2) + " GB";
/** neuroncode runtime [status|start|install|remove] — também atende `neuroncode ollama`. */
export async function runtimeCommand(args) {
    const [, sub = "status"] = args.positionals;
    if (args.positionals[1] === "catalog") {
        for (const [id, repo, b] of LOCAL_CATALOG)
            console.log(`local:${id}`.padEnd(38) + `~${Math.ceil(b * 0.6)} GB  ${repo}`);
        console.log("\nQualquer outro GGUF: local:hf:dono/repositorio[:QUANT]");
        return 0;
    }
    const cfg = loadConfig();
    if (sub === "install") {
        const plan = currentMemoryPlan();
        try {
            const spec = pickManagedModel(detectRam(), flagString(args, "model") ?? (cfg.localModel || undefined));
            console.error(`Faixa de RAM: ${plan.label}. Modelo escolhido: ${spec.label}. Isto só precisa ser feito uma vez.`);
            await ensureLlamaBinary();
            await ensureManagedModel(spec);
            console.log(`Pronto. O neuroncode agora roda sem Ollama e sem internet com ${spec.label}. Abra com: neuroncode`);
            return 0;
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
    }
    if (sub === "remove") {
        removeManaged();
        console.log("Motor local embutido e modelos baixados foram removidos.");
        return 0;
    }
    if (sub === "start") {
        if (!(await ensureOllamaRunning(cfg.ollamaHost))) {
            console.error("Não consegui iniciar o Ollama (ele não está instalado ou não foi encontrado). Sem problema: o neuroncode funciona sem ele — rode apenas `neuroncode`.");
            return 1;
        }
        console.log(`Ollama ativo em ${cfg.ollamaHost}.`);
    }
    else if (sub !== "status") {
        console.error("uso: neuroncode runtime [status|start|install [--model qwen3-0.6b|qwen3-1.7b|qwen3-4b]|remove]");
        return 2;
    }
    const plan = currentMemoryPlan();
    console.log(`RAM da máquina: ${plan.ramGB} GB — plano "${plan.label}": contexto ${plan.contextTokens}, ${plan.numThread || "auto"} thread(s), modelo sai da RAM após ${plan.keepAlive} parado, KV cache ${plan.kvCache}.`);
    const health = await new OllamaAdapter("-", cfg.ollamaHost).healthCheck();
    const bin = findOllamaBinary();
    console.log(`\nOllama (opcional): ${health.ok ? "online" : "offline"} — ${health.detail}`);
    console.log(`  executável: ${bin ?? process.env["NEURON_OLLAMA_BIN"] ?? "não encontrado (nem no PATH nem nos locais de instalação padrão)"}`);
    if (health.ok) {
        const models = await listOllamaModels(cfg.ollamaHost).catch(() => []);
        console.log(`  modelos instalados: ${models.length}${models.length ? ` (${models.map((m) => m.name).join(", ")})` : ""}`);
    }
    const m = managedStatus();
    console.log(`\nMotor local embutido (sem Ollama): ${m.binary ? "instalado" : "ainda não baixado"}${cfg.autoRuntime ? " — baixa sozinho na primeira vez que for preciso" : " — download automático DESLIGADO (neuroncode config set autoRuntime true)"}`);
    console.log(`  pasta: ${m.root}`);
    for (const x of m.models)
        console.log(`  ${x.installed ? "✓" : " "} ${x.spec.id.padEnd(11)} ${x.spec.label.padEnd(22)} ${x.installed ? gb(x.bytes) : `≈ ${(x.spec.approxBytes / 1e9).toFixed(1)} GB`}${x.spec.id === plan.localModel ? "   ← escolhido para esta máquina" : ""}`);
    const cloud = getActiveProviders().filter((p) => p !== "ollama");
    console.log(`\nAPI keys: ${cloud.length ? `${cloud.length} provedor(es)` : "nenhum provedor cadastrado (neuroncode apikeys providers)"}`);
    for (const id of cloud) {
        const key = getProviderConfig(id);
        console.log(`  ${id.padEnd(16)} ${AI_PROVIDERS.find((p) => p.id === id)?.name ?? ""}  (${key ? key.apiKey.slice(0, 4) + "..." + key.apiKey.slice(-4) : "?"})`);
    }
    void MANAGED_MODELS;
    return 0;
}
//# sourceMappingURL=runtime.js.map