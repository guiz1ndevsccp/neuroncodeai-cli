import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ThinkStripper } from "../../src/backend/memory/context/ThinkStripper.js";
import { ContextManager, ContextOverflowError, effectiveContext } from "../../src/backend/memory/context/ContextManager.js";
import { LocalIndex } from "../../src/backend/memory/context/LocalIndex.js";
import { ScriptedAdapter } from "../helpers.js";
import { AgentEngine } from "../../src/backend/core/AgentEngine.js";
import { estimateTokens } from "../../src/backend/memory/tokens/TokenLedger.js";
import { ToolExecutor } from "../../src/backend/core/ToolExecutor.js";
import { composeSystem } from "../../src/backend/core/PromptComposer.js";
import { AGENTS } from "../../src/backend/agents/definitions.js";
import { DEFAULTS } from "../../src/backend/core/config.js";
import { approveAll } from "../../src/backend/tools/Approver.js";
import type { ChatMessage } from "../../src/backend/inference/ModelAdapter.js";

test("ThinkStripper: remove blocos, inclusive com tags partidas entre chunks", () => {
  const s = new ThinkStripper();
  let out = "";
  for (const c of ["Oi <thi", "nk>raciocínio</th", "ink> resposta", " final"]) out += s.push(c);
  out += s.flush();
  assert.equal(out, "Oi  resposta final");
  const t = new ThinkStripper();
  assert.equal(t.push("a < b e c") + t.flush(), "a < b e c"); // '<' solto não some
  const u = new ThinkStripper();
  assert.equal(u.push("x<think>nunca fecha") + u.flush(), "x"); // bloco aberto é descartado
});

test("effectiveContext nunca excede o nativo e informa o recorte", () => {
  assert.deepEqual(effectiveContext(1_000_000, 131072), { nativeTokens: 131072, configuredTokens: 1_000_000, effectiveTokens: 131072, clamped: true });
  assert.equal(effectiveContext(8192, 131072).clamped, false);
  assert.equal(effectiveContext(8192, null).effectiveTokens, 8192);
});

test("contagem simples usa uma palavra por token", () => {
  assert.equal(estimateTokens("um dois três quatro cinco"), 5);
  assert.equal(estimateTokens("  um   dois\ntrês  "), 3);
  assert.equal(estimateTokens(""), 0);
});

const msg = (role: ChatMessage["role"], n: number, tag = ""): ChatMessage => ({ role, content: tag + "x".repeat(n) });

test("ContextManager: janela deslizante respeita orçamento, mantém system e a última", async () => {
  const cm = new ContextManager({ effectiveTokens: 1000, reserveOutput: 200 });
  const ms = [msg("system", 400, "SYS"), msg("user", 1200, "A"), msg("assistant", 1200, "B"), msg("user", 800, "C"), msg("assistant", 400, "D"), msg("user", 400, "E")];
  const r = await cm.prepare(ms);
  assert.ok(r.promptTokens <= 800);
  assert.ok(r.messages[0]!.content.startsWith("SYS"));
  assert.ok(r.messages.at(-1)!.content.startsWith("E"));
  assert.ok(r.dropped >= 2); assert.equal(r.exact, false);
  assert.equal((await cm.prepare([msg("system", 10), msg("user", 10)])).dropped, 0);
});

test("ContextManager: última mensagem grande demais falha explicitamente (não corta em silêncio)", async () => {
  const cm = new ContextManager({ effectiveTokens: 500, reserveOutput: 100 });
  await assert.rejects(cm.prepare([msg("system", 100), msg("user", 4000)]), ContextOverflowError);
});

test("ContextManager: com summarize, removidas viram resumo que cabe no orçamento", async () => {
  let got = 0;
  const cm = new ContextManager({ effectiveTokens: 1500, reserveOutput: 200, summarize: async (d) => { got = d.length; return "resumo curto"; } });
  const ms = [msg("system", 100), msg("user", 3000, "A"), msg("assistant", 3000, "B"), msg("user", 300, "C")];
  const r = await cm.prepare(ms);
  assert.ok(r.summarized); assert.ok(got >= 1);
  assert.match(r.messages[1]!.content, /resumo automático/);
  assert.ok(r.promptTokens <= 1300);
});

test("LocalIndex BM25: acha o trecho certo com arquivo e linhas", () => {
  const ix = new LocalIndex();
  ix.add("a.md", Array.from({ length: 100 }, (_, i) => (i === 70 ? "a senha do banco fica na variável DATABASE_URL" : `linha neutra ${i}`)).join("\n"));
  ix.add("b.md", "receita de bolo com farinha e ovos\nmisture tudo");
  const h = ix.search("onde está DATABASE_URL do banco?", 3);
  assert.equal(h[0]!.chunk.source, "a.md");
  assert.ok(h[0]!.chunk.startLine <= 71 && h[0]!.chunk.endLine >= 71);
  assert.equal(ix.search("zzzinexistente").length, 0);
  assert.equal(ix.search("bolo farinha")[0]!.chunk.source, "b.md");
  assert.deepEqual(ix.sources.sort(), ["a.md", "b.md"]);
});

test("AgentEngine: compacta o histórico com resumo do modelo e remove <think> da resposta", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
  class Responder extends ScriptedAdapter {
    summaries = 0;
    constructor() { super([]); }
    override async *stream(msgs: ChatMessage[]): AsyncGenerator<{ text: string; done: boolean; promptTokens?: number; outputTokens?: number }> {
      this.calls.push(msgs.map((m) => ({ ...m })));
      const last = msgs.at(-1)!.content;
      let text = "resposta " + "y".repeat(1500);
      if (msgs[0]!.content.startsWith("Resuma a conversa")) { this.summaries++; text = "RESUMO-DO-MODELO"; }
      else if (last.includes("pergunta 3")) text = "<think>pensando</think>Resposta 3";
      yield { text, done: false };
      yield { text: "", done: true, promptTokens: 1, outputTokens: 1 };
    }
  }
  const adapter = new Responder();
  const executor = new ToolExecutor({ root, approver: approveAll });
  const dropped: number[] = [];
  const engine = new AgentEngine(adapter, executor, AGENTS["coding"]!, {
    composeSystem: (a) => composeSystem(a, DEFAULTS, root),
    makeContext: (summarize) => new ContextManager({ effectiveTokens: 2200, reserveOutput: 100, summarize }),
    events: { onContext: (r) => dropped.push(r.dropped) },
  });
  const palavras = Array(1500).fill("palavra").join(" ");
  await engine.send("pergunta 1 " + palavras);
  await engine.send("pergunta 2 " + palavras);
  const r = await engine.send("pergunta 3");
  assert.equal(r.stopped, "done");
  assert.equal(r.answer, "Resposta 3");               // <think> removido
  assert.ok(dropped.length >= 1 && adapter.summaries >= 1, "deveria ter compactado e resumido");
  assert.ok(engine.messages.some((m) => m.content.includes("RESUMO-DO-MODELO")));
  assert.equal(engine.messages[0]!.role, "system");
});
