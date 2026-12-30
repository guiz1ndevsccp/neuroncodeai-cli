import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { estimateQ4Bytes, loadCatalog, maxContext, verifyEntry, type CatalogEntry } from "../../src/backend/inference/runtime-manager/Catalog.js";
import { assessCompatibility } from "../../src/backend/inference/runtime-manager/Compatibility.js";

const GB = 1024 ** 3;

test("catálogo: 27 entradas, ids únicos, 15 modelos >200B com contexto ≥1M (nativo ou estendido, rotulado)", () => {
  const cat = loadCatalog();
  assert.equal(cat.length, 27);
  assert.equal(new Set(cat.map((m) => m.id)).size, 27);
  const big = cat.filter((m) => (m.paramsTotalB ?? 0) > 200 && maxContext(m) >= 1_000_000);
  assert.equal(big.length, 15);
  for (const m of big) {
    assert.ok(["native", "extended", "extended-finetune"].includes(m.contextKind!), m.id);
    if (m.contextKind === "extended") { assert.ok((m.contextExtended ?? 0) >= 1_000_000, m.id); assert.ok((m.nativeContext ?? 0) < 1_000_000, m.id); assert.match(m.note ?? "", /YaRN|DCA|inferência|configuração/, m.id); }
    if (m.contextKind === "native") assert.ok((m.nativeContext ?? 0) >= 1_000_000, m.id);
    assert.ok(m.hfRepo, m.id);
  }
  const native1m = big.filter((m) => m.contextKind === "native");
  assert.equal(native1m.length, 10);
  assert.ok(cat.filter((m) => m.reasoning === "dedicated").length >= 5);
  assert.ok(!cat.some((m) => /gpt-4|gpt-5/i.test(m.id)));
  assert.ok(cat.every((m) => m.nativeContext === null || m.nativeContext > 0));
});

test("compatibilidade dos gigantes: nenhum dos 15 cabe em 64 GB de RAM; Maverick ≈ 210 GB só nos pesos Q4", () => {
  const maverick = loadCatalog().find((m) => m.id.startsWith("llama-4-maverick"))!;
  assert.ok(Math.abs(estimateQ4Bytes(maverick.paramsTotalB!) / GB - 209.5) < 1);
  for (const m of loadCatalog().filter((x) => (x.paramsTotalB ?? 0) > 200 && maxContext(x) >= 1_000_000)) {
    const v = assessCompatibility({ diskBytes: estimateQ4Bytes(m.paramsTotalB!), kvBytes: null, ramTotal: 16 * GB, ramFree: 8 * GB, remote: false }).verdict;
    assert.ok(v === "incompatible" || m.paramsTotalB! < 30, `${m.id}: ${v}`); // só os de ~30B (≈16 GB Q4) ficam no limite
  }
});

test("verifyEntry: parâmetros, contexto, licença e menção ao contexto estendido, contra um HF de teste", async () => {
  const seen: (string | undefined)[] = [];
  const repos: Record<string, { meta?: object; config?: object; readme?: string; status?: number }> = {
    "o/ok": { meta: { safetensors: { total: 109e9 }, cardData: { license: "apache-2.0" } }, config: { max_position_embeddings: 262144 }, readme: "Supports up to 1M tokens with DCA." },
    "o/off": { meta: { safetensors: { total: 115e9 }, tags: ["license:mit"] }, config: { text_config: { max_position_embeddings: 10_485_760 } }, readme: "contexto de 262k apenas" },
    "o/bad": { meta: { safetensors: { total: 50e9 }, cardData: {} }, config: { max_position_embeddings: 4096 }, readme: "" },
    "o/gated": { status: 401 },
  };
  const srv = http.createServer((req, res) => {
    seen.push(req.headers.authorization);
    const m = /^\/(?:api\/models\/)?(o\/\w+)(?:\/resolve\/main\/(config\.json|README\.md))?$/.exec(req.url ?? "");
    const r = m && repos[m[1]!];
    if (!r) { res.statusCode = 404; return void res.end(); }
    if (r.status) { res.statusCode = r.status; return void res.end(); }
    res.end(m![2] === "config.json" ? JSON.stringify(r.config) : m![2] === "README.md" ? r.readme : JSON.stringify(r.meta));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const e = (repo: string, over: Partial<CatalogEntry> = {}): CatalogEntry => ({ id: repo, family: "x", vendor: "x", category: [], paramsTotalB: 109, license: "Apache-2.0", nativeContext: 262144, contextKind: "extended", contextExtended: 1_000_000, hfRepo: repo, ollamaTag: null, ...over });

  const ok = await verifyEntry(e("o/ok"), base);
  assert.deepEqual([ok.params.state, ok.nativeContext.state, ok.extendedClaim.state, ok.license.state], ["ok", "ok", "ok", "ok"]);
  const off = await verifyEntry(e("o/off", { nativeContext: 10_000_000, license: "Apache-2.0" }), base);
  assert.equal(off.params.state, "approx"); assert.equal(off.nativeContext.state, "approx"); // 10M × 10.485.760 (4,8%), lido de text_config
  assert.equal(off.extendedClaim.state, "mismatch"); assert.equal(off.license.state, "mismatch"); assert.match(off.license.detail, /mit/);
  const bad = await verifyEntry(e("o/bad"), base);
  assert.equal(bad.params.state, "mismatch"); assert.equal(bad.nativeContext.state, "mismatch"); assert.equal(bad.license.state, "unavailable");
  const gated = await verifyEntry(e("o/gated"), base);
  assert.equal(gated.params.state, "unavailable"); assert.match(gated.params.detail, /HF_TOKEN/);
  assert.equal((await verifyEntry(e("o/naoexiste"), base)).params.state, "unavailable");
  assert.equal((await verifyEntry(e("x", { hfRepo: null }), base)).params.state, "na");
  seen.length = 0;
  await verifyEntry(e("o/ok"), base, "hf_token_teste");
  assert.ok(seen.length >= 3 && seen.every((a) => a === "Bearer hf_token_teste")); // token enviado nas 3 requisições
  assert.equal((await verifyEntry(e("o/ok"), "http://127.0.0.1:1")).params.state, "unavailable"); // sem rede não lança
  } finally { srv.close(); }
});
