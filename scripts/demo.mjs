#!/usr/bin/env node
// Abre o Neuron numa conversa real com um modelo Ollama funcional (sem servidor/respostas simulados).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_OLLAMA_HOST, DEFAULT_REAL_MODEL, ensureRealModel } from "./real-model.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const main = join(root, "dist", "src", "main.js");
if (!existsSync(main)) { console.error("Compile o projeto com `npm run compile` antes do demo."); process.exit(1); }

const model = process.env["NEURON_DEMO_MODEL"] ?? DEFAULT_REAL_MODEL;
const host = process.env["NEURON_DEMO_HOST"] ?? DEFAULT_OLLAMA_HOST;
const home = mkdtempSync(join(tmpdir(), "neuron-demo-"));
const env = { ...process.env, NEURON_HOME: home };
function run(args, inherit = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [main, ...args], { env, stdio: inherit ? "inherit" : "ignore", windowsHide: false });
    child.once("error", reject);
    child.once("close", (code) => resolve(code ?? 1));
  });
}

try {
  await ensureRealModel(model, host);
  for (const args of [["config", "set", "ollamaHost", host], ["models", "use", model], ["project", "new", "Demo"], ["project", "use", "Demo"]]) {
    const code = await run(args);
    if (code !== 0) throw new Error(`Falha preparando o demo real: neuron ${args.join(" ")} (código ${code}).`);
  }
  console.log(`\nDEMO REAL do Neuron Code — modelo ${model}; os arquivos desta sessão ficam em ${home}.`);
  console.log("Digite uma mensagem para conversar. Experimente /help, /status, /theme aurora ou /exit.\n");
  process.exitCode = await run([], true);
} catch (error) {
  console.error(`Não foi possível iniciar o demo real: ${error.message}`);
  if (/Ollama não encontrado|Instale o Ollama|comando ollama disponível/i.test(error.message)) console.error("Instale o Ollama oficial: https://ollama.com/download");
  process.exitCode = 1;
} finally {
  rmSync(home, { recursive: true, force: true });
}
