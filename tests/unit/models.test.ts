import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelRegistry, MAX_MODELS, isLoopback } from "../../src/backend/inference/runtime-manager/ModelRegistry.js";
import { assessCompatibility, checkContext, kvCacheBytes } from "../../src/backend/inference/runtime-manager/Compatibility.js";
import { HUGGINGFACE_FALLBACK, HUGGINGFACE_PREFIX, OPENROUTER_FREE_PREFIX, PUBLIC_DEFAULT_MODEL, PUBLIC_MODEL_PREFIX, publicModels } from "../../src/backend/inference/public-gateway/PublicGatewayAdapter.js";
import { DEFAULTS } from "../../src/backend/core/config.js";

const GB = 1024 ** 3;

test("configuração padrão usa o modelo mais leve confirmado do Pollinations", () => {
  assert.equal(DEFAULTS.defaultModel, "pollinations:openai-fast");
});

test("registry: add idempotente, limite de 20, remove, local vs remoto", () => {
  process.env["NEURON_HOME"] = mkdtempSync(join(tmpdir(), "neuron-"));
  const r = new ModelRegistry();
  for (let i = 0; i < MAX_MODELS; i++) r.add(`m${i}`);
  assert.equal(r.list().length, MAX_MODELS);
  assert.equal(r.add("m0").id, "m0"); // idempotente, não conta de novo
  assert.throws(() => r.add("extra"), /limite de 20/);
  assert.ok(r.remove("m3")); assert.equal(r.remove("m3"), false);
  r.add("big", "http://192.168.0.20:11434/");
  assert.deepEqual(r.resolve("big", "http://127.0.0.1:11434"), { host: "http://192.168.0.20:11434", remote: true });
  assert.deepEqual(r.resolve("m0", "http://localhost:11434"), { host: "http://localhost:11434", remote: false });
  assert.throws(() => r.add("x", "não é url"));
  assert.ok(isLoopback("http://[::1]:11434"));
});

test("KV cache: fórmula confere com caso conhecido (32 camadas, 8 KV heads, head_dim 128, ctx 8192 = 1 GiB)", () => {
  const info = { "general.architecture": "llama", "llama.block_count": 32, "llama.embedding_length": 4096, "llama.attention.head_count": 32, "llama.attention.head_count_kv": 8 };
  assert.equal(kvCacheBytes(info, 8192), GB);
  assert.equal(kvCacheBytes({ "general.architecture": "llama" }, 8192), null);
  assert.equal(kvCacheBytes(null, 8192), null);
});

test("compatibilidade: 400B num PC de 2 GB nunca é compatível; remoto separa inferência", () => {
  const huge = assessCompatibility({ diskBytes: 230 * GB, kvBytes: 20 * GB, ramTotal: 2 * GB, ramFree: 1 * GB, remote: false });
  assert.equal(huge.verdict, "incompatible");
  assert.ok(huge.labels.includes("Requer GPU ou acelerador compatível"));
  assert.equal(assessCompatibility({ diskBytes: 2 * GB, kvBytes: 0.5 * GB, ramTotal: 16 * GB, ramFree: 10 * GB, remote: false }).verdict, "compatible");
  const lim = assessCompatibility({ diskBytes: 10 * GB, kvBytes: 1 * GB, ramTotal: 16 * GB, ramFree: 6 * GB, remote: false });
  assert.equal(lim.verdict, "limited");
  assert.equal(assessCompatibility({ diskBytes: null, kvBytes: null, ramTotal: 8 * GB, ramFree: 4 * GB, remote: false }).verdict, "unknown");
  const remote = assessCompatibility({ diskBytes: 230 * GB, kvBytes: null, ramTotal: 2 * GB, ramFree: 1 * GB, remote: true });
  assert.equal(remote.verdict, "compatible"); assert.match(remote.notes[0]!, /não foi verificada/);
});

test("catálogo mantém pelo menos 10 modelos gratuitos mesmo quando endpoints externos ficam indisponíveis", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("text.pollinations.ai/models")) return new Response(JSON.stringify([]), { status: 404 });
    return new Response(JSON.stringify({ data: [] }), { status: 404 });
  };
  try {
    const ids = await publicModels(50);
    assert.ok(ids.length >= 10);
    assert.ok(ids.includes(`${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`));
    assert.ok(ids.filter((id) => id.startsWith(OPENROUTER_FREE_PREFIX)).length >= 10);
    assert.ok(ids.filter((id) => id.startsWith(HUGGINGFACE_PREFIX)).length >= 15);
    assert.ok(HUGGINGFACE_FALLBACK.length >= 15);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("contexto acima do nativo é recusado, nunca ampliado", () => {
  assert.equal(checkContext(1_000_000, 131072).ok, false);
  assert.equal(checkContext(8192, 131072).ok, true);
  assert.equal(checkContext(8192, null).ok, true);
});
