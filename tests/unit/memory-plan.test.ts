import test from "node:test";
import assert from "node:assert/strict";
import { effectiveRamPercent, llamaServerArgs, memoryPlanFor, ollamaServeEnv } from "../../src/backend/core/MemoryPlan.js";
import { findOllamaBinary, ollamaCandidates, ensureOllamaRunning } from "../../src/backend/inference/ollama/OllamaRuntime.js";
import { setConfigValue, DEFAULTS } from "../../src/backend/core/config.js";

const GiB = 1024 ** 3;

test("plano de RAM: 4 GB e 8 GB ficam bem mais leves que o padrão antigo", () => {
  const p4 = memoryPlanFor(3.7 * GiB, 8), p8 = memoryPlanFor(7.7 * GiB, 8), p16 = memoryPlanFor(15.6 * GiB, 8);
  assert.equal(p4.tier, "mini"); assert.equal(p8.tier, "small");
  assert.ok(p4.ramPercent < 60 && p8.ramPercent < 60);
  assert.ok(p4.contextTokens <= 3072 && p8.contextTokens <= 6144);
  assert.ok(p4.numThread <= 2, "PC de 4 GB não pode usar todos os núcleos");
  assert.equal(p4.localModel, "qwen3-0.6b"); assert.equal(p8.localModel, "qwen3-1.7b"); assert.equal(p16.localModel, "qwen3-4b");
  assert.ok(p4.keepAlive === "30s" && p8.keepAlive === "2m", "o modelo sai da RAM logo depois do uso");
});

test("maxModelRamPercent: auto (0) e o antigo 60 seguem o plano; valor explícito vence", () => {
  assert.equal(DEFAULTS.maxModelRamPercent, 0);
  assert.equal(effectiveRamPercent(0, 3.7 * GiB), 35);
  assert.equal(effectiveRamPercent(60, 7.7 * GiB), 45);
  assert.equal(effectiveRamPercent(70, 3.7 * GiB), 70);
  assert.equal(setConfigValue(DEFAULTS, "maxModelRamPercent", "auto").maxModelRamPercent, 0);
  assert.throws(() => setConfigValue(DEFAULTS, "maxModelRamPercent", "10"));
});

test("llama-server e ollama serve recebem as opções de economia (sem sobrescrever as do usuário)", () => {
  const a = llamaServerArgs(memoryPlanFor(3.7 * GiB, 8)).join(" ");
  for (const f of ["-np 1", "-ctk q8_0", "-ctv q8_0", "-fa on", "--sleep-idle-seconds", "-b 128"]) assert.ok(a.includes(f), f);
  const env = ollamaServeEnv(memoryPlanFor(7.7 * GiB, 8), { OLLAMA_KEEP_ALIVE: "1h" });
  assert.equal(env["OLLAMA_NUM_PARALLEL"], "1"); assert.equal(env["OLLAMA_MAX_LOADED_MODELS"], "1");
  assert.equal(env["OLLAMA_KEEP_ALIVE"], undefined);
});

test("Ollama fora do PATH: procura nos locais do instalador oficial", () => {
  const env = { LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" };
  const win = ollamaCandidates(env, "win32", "C:\\Users\\x");
  assert.ok(win.some((p) => p.includes("Programs") && p.endsWith("ollama.exe")));
  assert.equal(findOllamaBinary(env, "win32", (p) => p.includes("Programs")) !== null, true);
  assert.equal(findOllamaBinary({}, "linux", () => false), null);
  assert.ok(ollamaCandidates({ NEURON_OLLAMA_BIN: "/x/ollama" }, "linux")[0] === "/x/ollama");
});

test("sem Ollama (ENOENT) devolve false em vez de lançar 'spawn ollama ENOENT'", async () => {
  const enoent = Object.assign(new Error("spawn ollama ENOENT"), { code: "ENOENT" });
  const ok = await ensureOllamaRunning("http://127.0.0.1:11434", 50, { ready: async () => false, launch: async () => { throw enoent; } });
  assert.equal(ok, false);
});
