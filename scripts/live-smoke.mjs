#!/usr/bin/env node
// Integração opt-in: uma chamada real ao Neuron com pesos reais carregados pelo Ollama.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_OLLAMA_HOST, DEFAULT_REAL_MODEL, ensureRealModel } from "./real-model.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const main = join(root, "dist", "src", "main.js");
if (!existsSync(main)) { console.error("Compile com `npm run compile` antes de test:live."); process.exit(1); }

const model = process.env["NEURON_LIVE_MODEL"] ?? DEFAULT_REAL_MODEL;
const host = process.env["NEURON_LIVE_HOST"] ?? DEFAULT_OLLAMA_HOST;
const home = mkdtempSync(join(tmpdir(), "neuron-live-test-"));
const env = { ...process.env, NEURON_HOME: home };
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [main, ...args], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (x) => stdout += x);
    child.stderr.setEncoding("utf8").on("data", (x) => stderr += x);
    child.once("error", reject);
    child.once("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

try {
  await ensureRealModel(model, host);
  for (const args of [["config", "set", "ollamaHost", host], ["models", "use", model]]) {
    const r = await run(args);
    if (r.code !== 0) throw new Error(`neuron ${args.join(" ")} falhou: ${r.stderr || r.stdout}`);
  }
  const r = await run(["-p", "Responda exatamente com este identificador: NEURON_REAL_MODEL_OK"]);
  const answer = r.stdout.trim();
  if (r.code !== 0 || !answer.includes("NEURON_REAL_MODEL_OK")) {
    throw new Error(`resposta real inesperada de ${model} (código ${r.code}): ${answer || r.stderr}`);
  }
  console.log(`PASS  inferência real via Neuron + Ollama + ${model}`);
  console.log(`      resposta: ${answer.replace(/\s+/g, " ").slice(0, 240)}`);
} catch (error) {
  console.error(`FAIL  teste real: ${error.message}`);
  if (/Instale o Ollama|ollama.*PATH/i.test(error.message)) console.error("Instalação oficial do Ollama: https://ollama.com/download");
  process.exitCode = 1;
} finally {
  rmSync(home, { recursive: true, force: true });
}
