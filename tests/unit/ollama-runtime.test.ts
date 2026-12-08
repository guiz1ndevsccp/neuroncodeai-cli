import test from "node:test";
import assert from "node:assert/strict";
import { ensureOllamaRunning, isLocalOllamaHost } from "../../src/backend/inference/ollama/OllamaRuntime.js";

test("runtime automático só considera loopback local", async () => {
  assert.equal(isLocalOllamaHost("http://127.0.0.1:11434"), true);
  assert.equal(isLocalOllamaHost("http://localhost:11434"), true);
  assert.equal(isLocalOllamaHost("http://192.168.1.20:11434"), false);
  await ensureOllamaRunning("http://192.168.1.20:11434", 1);
});

test("runtime automático não cria outro daemon se Ollama já responde", async () => {
  const original = globalThis.fetch;
  let url = "";
  globalThis.fetch = (async (input) => {
    url = String(input);
    return new Response(JSON.stringify({ version: "test" }), { status: 200 });
  }) as typeof fetch;
  try { await ensureOllamaRunning("http://127.0.0.1:11434"); }
  finally { globalThis.fetch = original; }
  assert.equal(url, "http://127.0.0.1:11434/api/version");
});

test("runtime automático inicia daemon local quando o endpoint está offline", async () => {
  let checks = 0, launches = 0;
  await ensureOllamaRunning("http://localhost:11434", 500, {
    ready: async () => ++checks > 1,
    launch: async () => { launches++; },
  });
  assert.equal(launches, 1);
});
