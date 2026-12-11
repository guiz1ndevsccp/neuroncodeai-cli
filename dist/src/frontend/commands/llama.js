import { basename } from "node:path";
import { freemem, totalmem } from "node:os";
import { loadConfig } from "../../backend/core/config.js";
import { assertGguf, startLlamaServer } from "../../backend/inference/llama/LlamaServer.js";
import { ModelRegistry } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { assessCompatibility } from "../../backend/inference/runtime-manager/Compatibility.js";
import { flagString } from "../args.js";
export async function llamaCommand(args) {
    const [, sub, file] = args.positionals;
    if (sub !== "serve" || !file) {
        console.error("uso: neuroncode llama serve <modelo.gguf> [--bin llama-server] [--port 8080] [--ctx N] [--force]");
        return 2;
    }
    const cfg = loadConfig();
    let size;
    try {
        size = assertGguf(file);
    }
    catch (e) {
        console.error(e.message);
        return 1;
    }
    const compat = assessCompatibility({ diskBytes: size, kvBytes: null, ramTotal: totalmem(), ramFree: freemem(), remote: false });
    console.log(`Compatibilidade estimada: ${compat.labels.join(" | ") || "desconhecida"}`);
    if (compat.verdict === "incompatible" && !args.flags.has("force")) {
        console.error("Recusado: o modelo não cabe na RAM total. Use --force para tentar mesmo assim.");
        return 1;
    }
    const port = Number(flagString(args, "port") ?? 8080);
    const ctx = Number(flagString(args, "ctx") ?? cfg.contextTokens);
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(ctx) || ctx < 512) {
        console.error("--port/--ctx inválidos");
        return 2;
    }
    let srv;
    try {
        srv = await startLlamaServer({ bin: flagString(args, "bin") ?? "llama-server", model: file, port, ctx });
    }
    catch (e) {
        console.error(e.message);
        return 1;
    }
    const id = basename(file).replace(/\.gguf$/i, "");
    new ModelRegistry().add(id, srv.base, "openai-compat");
    console.log(`llama-server pronto em ${srv.base} (contexto configurado: ${ctx}). Cadastrado como "${id}".\nUse: neuroncode models use ${id}\nCtrl+C encerra o servidor.`);
    await new Promise((resolve) => { srv.proc.on("exit", () => resolve()); process.once("SIGINT", () => srv.proc.kill()); });
    return 0;
}
//# sourceMappingURL=llama.js.map