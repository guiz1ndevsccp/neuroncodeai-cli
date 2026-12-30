import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, writeFileSync, realpathSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { OpenAICompatAdapter } from "../../src/backend/inference/openai-compat/OpenAICompatAdapter.js";
import { createAdapter } from "../../src/backend/inference/AdapterFactory.js";
import { OllamaAdapter } from "../../src/backend/inference/ollama/OllamaAdapter.js";
import { assertGguf, llamaArgs, startLlamaServer } from "../../src/backend/inference/llama/LlamaServer.js";
import { detectFamily, loadCatalog, loadFamilies, searchHuggingFace } from "../../src/backend/inference/runtime-manager/Catalog.js";

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
const listen = (h: http.RequestListener): Promise<{ base: string; close: () => void }> =>
  new Promise((r) => { const s = http.createServer(h).listen(0, "127.0.0.1", () => r({ base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => s.close() })); });

test("OpenAICompatAdapter: SSE em pedaços, usage real, /props e health", async () => {
  let seenBody: { messages: { content: unknown }[]; stream_options?: unknown } | undefined;
  const srv = await listen((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => {
      if (req.url === "/health") { res.end("{}"); return; }
      if (req.url === "/props") { res.end(JSON.stringify({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true } })); return; }
      seenBody = JSON.parse(b);
      const sse = 'data: {"choices":[{"delta":{"content":"Ol"}}]}\n\ndata: {"choices":[{"delta":{"content":"á"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":4}}\n\ndata: [DONE]\n\n';
      res.write(sse.slice(0, 31)); setTimeout(() => res.end(sse.slice(31)), 20); // corta no meio de uma linha
    });
  });
  const a = new OpenAICompatAdapter("m", srv.base);
  await a.initialize();
  let text = ""; let last: { promptTokens?: number; outputTokens?: number } = {};
  for await (const c of a.stream([{ role: "user", content: "oi", images: ["QUJD"] }])) { text += c.text; if (c.done) last = c; }
  assert.equal(text, "Olá");
  assert.deepEqual([last.promptTokens, last.outputTokens], [9, 4]);
  assert.ok(Array.isArray(seenBody!.messages[0]!.content)); // imagem vira content multimodal
  assert.ok(seenBody!.stream_options);
  assert.equal(await a.getContextLimit(), 4096);
  assert.equal((await a.getCapabilities()).vision, true);
  srv.close();
});

test("OpenAICompatAdapter: erro HTTP, servidor offline e cancelamento", async () => {
  const bad = await listen((req, res) => { if (req.url === "/health") return void res.end("{}"); res.statusCode = 500; res.end("boom"); });
  const a = new OpenAICompatAdapter("m", bad.base);
  await assert.rejects(async () => { for await (const _ of a.stream([{ role: "user", content: "x" }])) { /* */ } }, /HTTP 500/);
  bad.close();
  const off = await new OpenAICompatAdapter("m", "http://127.0.0.1:1").healthCheck();
  assert.equal(off.ok, false);
  const slow = await listen((req, res) => { if (req.url === "/health") return void res.end("{}"); res.write('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'); });
  const s = new OpenAICompatAdapter("m", slow.base);
  const it = s.stream([{ role: "user", content: "x" }]);
  await it.next();
  setTimeout(() => s.cancel(), 10);
  await assert.rejects(it.next());
  slow.close();
});

test("createAdapter escolhe pelo runtime cadastrado", () => {
  assert.ok(createAdapter(undefined, "x", "http://127.0.0.1:11434") instanceof OllamaAdapter);
  const e = { id: "g", runtime: "openai-compat" as const, host: "http://127.0.0.1:8080", addedAt: "" };
  assert.ok(createAdapter(e, "g", "http://x") instanceof OpenAICompatAdapter);
  assert.throws(() => createAdapter({ ...e, host: null }, "g", "http://x"), /host/);
  assert.ok(createAdapter(undefined, "openrouter-free:liquid/lfm-3-1.7b:free", "http://127.0.0.1:11434").constructor.name === "CloudProviderAdapter");
  assert.ok(createAdapter(undefined, "huggingface:meta-llama/Llama-3.2-1B-Instruct", "http://127.0.0.1:11434").constructor.name === "CloudProviderAdapter");
});

test("OpenAICompatAdapter aceita o endpoint legado /openai do gateway público", async () => {
  let seenPath = "";
  const srv = await listen((req, res) => {
    seenPath = req.url ?? "";
    res.setHeader("Content-Type", "text/event-stream");
    res.end('data: {"choices":[{"delta":{"content":"pong"}}]}\n\ndata: [DONE]\n\n');
  });
  const a = new OpenAICompatAdapter("openai-fast", srv.base, "/openai");
  let text = "";
  for await (const chunk of a.stream([{ role: "user", content: "ping" }])) text += chunk.text;
  assert.equal(seenPath, "/openai");
  assert.equal(text, "pong");
  srv.close();
});

test("assertGguf valida o magic e llamaArgs monta a linha de comando", () => {
  const d = tmp();
  writeFileSync(join(d, "ok.gguf"), Buffer.concat([Buffer.from("GGUF"), Buffer.alloc(100)]));
  writeFileSync(join(d, "bad.gguf"), "NOPE....");
  assert.equal(assertGguf(join(d, "ok.gguf")), 104);
  assert.throws(() => assertGguf(join(d, "bad.gguf")), /magic inválido/);
  assert.throws(() => assertGguf(join(d, "nao.gguf")), /não encontrado/);
  assert.deepEqual(llamaArgs({ bin: "x", model: "m.gguf", port: 9000, ctx: 4096 }), ["-m", "m.gguf", "--host", "127.0.0.1", "--port", "9000", "-c", "4096"]);
});

test("startLlamaServer: espera /health (503→200), binário ausente e saída prematura", async () => {
  const bin = resolve("tests/integration/fake-llama-server.mjs");
  chmodSync(bin, 0o755);
  const port = 18000 + Math.floor(Math.random() * 1000);
  const { proc, base } = await startLlamaServer({ bin, model: "m.gguf", port, ctx: 2048 }, 15);
  try {
    const props = (await (await fetch(`${base}/props`)).json()) as { default_generation_settings: { n_ctx: number } };
    assert.equal(props.default_generation_settings.n_ctx, 2048);
  } finally { proc.kill(); }
  await assert.rejects(startLlamaServer({ bin: "/nao/existe/llama-server", model: "m", port: 1, ctx: 512 }, 3), /não foi possível iniciar/);
  const dead = join(tmp(), "dead.mjs"); writeFileSync(dead, 'console.error("falhou"); process.exit(3);');
  await assert.rejects(startLlamaServer({ bin: dead, model: "m", port: 1, ctx: 512 }, 5), /código 3[\s\S]*falhou/);
});

test("catálogo: ≤30 entradas, campos mínimos, famílias detectadas, sem modelos comerciais", () => {
  const cat = loadCatalog();
  assert.ok(cat.length >= 1 && cat.length <= 30);
  for (const m of cat) { assert.ok(m.id && m.family && m.vendor); assert.ok(m.nativeContext === null || m.nativeContext > 0); }
  assert.ok(cat.some((m) => (m.nativeContext ?? 0) >= 200_000), "ao menos um modelo com contexto nativo ≥200K");
  assert.ok(!cat.some((m) => /gpt-4|gpt-5/i.test(m.id)));
  const fam = loadFamilies();
  assert.equal(detectFamily("gpt-oss:20b", fam)?.family, "openai");
  assert.equal(detectFamily("qwen3:32b", fam)?.family, "qwen");
  assert.equal(detectFamily("nemotron:70b", fam)?.family, "nvidia");
  assert.equal(detectFamily("llama3", fam), null);
});

test("busca no Hugging Face: parse da resposta e erro HTTP", async () => {
  let url = "";
  const hf = await listen((req, res) => { url = req.url!; res.end(JSON.stringify([{ id: "org/modelo-GGUF", downloads: 10, likes: 2, tags: ["gguf"] }])); });
  const r = await searchHuggingFace("qwen coder", hf.base);
  assert.equal(r[0]!.id, "org/modelo-GGUF");
  assert.match(url, /search=qwen%20coder/); assert.match(url, /filter=gguf/);
  hf.close();
  const bad = await listen((_q, res) => { res.statusCode = 503; res.end(); });
  await assert.rejects(searchHuggingFace("x", bad.base), /HTTP 503/);
  bad.close();
});
