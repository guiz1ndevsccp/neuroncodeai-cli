import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, findProject, listProjects, projectPath } from "../../src/backend/storage/Projects.js";
import { buildArgv, createToolFile, loadTools, parseToolFile } from "../../src/backend/storage/CustomTools.js";
import { MemoryStore } from "../../src/backend/storage/MemoryStore.js";
import { TranscriptWriter, slugify } from "../../src/backend/storage/Transcripts.js";
import { getLayout } from "../../src/backend/storage/Paths.js";
import { ToolExecutor } from "../../src/backend/core/ToolExecutor.js";
import { approveAll, type ApprovalRequest, type Approver } from "../../src/backend/tools/Approver.js";
import { AGENTS } from "../../src/backend/agents/definitions.js";

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
const fresh = (): string => { process.env["NEURON_HOME"] = tmp(); return getLayout().root; };

test("projetos: cria em NeuronCode/Projetos com NEURON.md e PROMPT_MASTER.md; valida nomes e duplicatas", () => {
  fresh();
  const dir = createProject("Projeto1", "# pm\n");
  assert.ok(dir.endsWith(join("Projetos", "Projeto1"))); assert.ok(existsSync(join(dir, "NEURON.md"))); assert.equal(readFileSync(join(dir, "PROMPT_MASTER.md"), "utf8"), "# pm\n");
  createProject("Projeto2", "x");
  assert.deepEqual(listProjects(), ["Projeto1", "Projeto2"]);
  assert.throws(() => createProject("Projeto1", "x"), /já existe/);
  assert.throws(() => createProject("CON", "x"), /Windows/); // portátil: recusa mesmo em Linux/macOS
  assert.throws(() => createProject("../fuga", "x"), /inválido/);
  assert.throws(() => projectPath("nao"), /não existe/);
  assert.equal(findProject("Projeto1"), "Projeto1");
});

test("ferramentas .md: parse, validações, placeholders e substituição segura", () => {
  const ok = parseToolFile("# t\n\nnome: rodar\ndescricao: Roda\ncomando: node {script} --modo {modo}\nparametros: script, modo\n", "rodar.md");
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.tool!.template, ["node", "{script}", "--modo", "{modo}"]);
  assert.deepEqual(buildArgv(ok.tool!, { script: "a b.js", modo: "x" }), ["node", "a b.js", "--modo", "x"]); // valor com espaço = 1 argumento
  assert.throws(() => buildArgv(ok.tool!, { script: "a.js; rm -rf /", modo: "x" }), /shell/);
  assert.throws(() => buildArgv(ok.tool!, { script: "--eval=evil", modo: "x" }), /começar com "-"/);
  assert.throws(() => buildArgv(ok.tool!, { script: "a.js" }), /obrigatório/);
  assert.match(parseToolFile("nome: x\ncomando: node {a}\n", "x.md").errors.join(), /não declarado/);
  assert.match(parseToolFile("nome: x\ncomando: node a\nparametros: b\n", "x.md").errors.join(), /não usado/);
  assert.match(parseToolFile("nome: x\ncomando: npm test | sh\n", "x.md").errors.join(), /metacaracteres/);
  assert.match(parseToolFile("comando: npm test\n", "x.md").errors.join(), /falta "nome/);
  const dir = join(fresh(), "Ferramentas");
  createToolFile("ferramenta1", dir);
  assert.throws(() => createToolFile("ferramenta1", dir), /já existe/);
  writeFileSync(join(dir, "leiame.md"), "# apenas documentação\n");
  const l = loadTools(dir);
  assert.deepEqual(l.tools.map((t) => t.name), ["ferramenta1"]); assert.equal(l.problems.length, 0); // .md comum não vira problema
});

test("ferramenta personalizada: passa pela mesma allowlist e pede aprovação", async () => {
  const root = fresh();
  writeFileSync(join(root, "Ferramentas", "ver.md"), "nome: ver\ndescricao: versão\ncomando: node -v\n");
  writeFileSync(join(root, "Ferramentas", "ruim.md"), "nome: ruim\ncomando: rm -rf {x}\nparametros: x\n");
  const asked: ApprovalRequest[] = [];
  const ap: Approver = { approve: async (r) => { asked.push(r); return true; } };
  const ex = new ToolExecutor({ root: tmp(), approver: ap });
  assert.match((await ex.run("tool_list", {})).output, /ver\(\): versão/);
  const r = await ex.run("tool_run", { name: "ver" });
  assert.ok(r.ok); assert.match(r.output, /v\d+/); assert.equal(asked[0]?.risk, "command");
  const bad = await ex.run("tool_run", { name: "ruim", args: { x: "a" } });
  assert.equal(bad.ok, false); // "ruim" nem é carregada (rm não permitido ao parsear? ao executar)
  assert.equal((await ex.run("tool_run", { name: "inexistente" })).ok, false);
});

test("memória: remember/recall em Markdown, escopo de projeto + global, log de ações", async () => {
  const root = fresh();
  const mem = new MemoryStore("Projeto1");
  new MemoryStore("global").addNote("o usuário prefere pnpm", "preferências");
  const ex = new ToolExecutor({ root: tmp(), approver: approveAll, memory: mem });
  assert.match((await ex.run("remember", { note: "a API usa a porta 8443", topic: "infra" })).output, /salvo: .*infra\*\*: a API usa a porta 8443/);
  assert.ok(existsSync(join(root, "Memoria", "Projeto1", "notas.md")));
  assert.match((await ex.run("recall", { query: "porta da API" })).output, /8443/);
  assert.match((await ex.run("recall", { query: "gerenciador pnpm" })).output, /pnpm/); // vem do escopo global
  assert.equal((await ex.run("recall", { query: "zzzinexistente" })).output, "nada encontrado na memória");
  mem.logAction({ tool: "run_command", summary: "npm test", ok: false }, new Date("2026-12-05T10:30:00Z"));
  assert.match(readFileSync(join(root, "Memoria", "Projeto1", "acoes-2026-12.md"), "utf8"), /2026-12-05 10:30 falha run_command: npm test/);
  assert.equal((await ex.run("remember", { note: "  " })).ok, false);
  assert.throws(() => new MemoryStore("../x"), /inválido/);
});

test("transcrição: arquivo único por conversa, cabeçalho uma vez, turnos acumulados (inclusive cancelado)", () => {
  const root = fresh();
  const w = new TranscriptWriter(7, "Crie uma API REST em Python!", "qwen3:32b", "Projeto1", undefined, new Date("2026-12-05T10:00:00Z"));
  assert.ok(w.path.endsWith("2026-12-05_7_crie-uma-api-rest-em-python.md")); assert.ok(w.path.startsWith(join(root, "Conversas")));
  w.appendTurn({ user: "oi", answer: "olá", stopped: "done", agent: "Coding Agent", tools: [{ name: "write_file", summary: "a.py", ok: true }], usage: { input: 5, output: 2, estimated: false }, changed: ["a.py"] });
  w.appendTurn({ user: "de novo", answer: "", stopped: "cancelled", agent: "Coding Agent", tools: [], usage: { input: 1, output: 0, estimated: true }, changed: [] });
  const t = readFileSync(w.path, "utf8");
  assert.equal(t.split("# Crie uma API").length - 1, 1);
  assert.match(t, /status: done/); assert.match(t, /status: cancelled/); assert.match(t, /`write_file` a\.py/); assert.match(t, /\(sem resposta final\)/);
  new TranscriptWriter(7, "Crie uma API REST em Python!", "x", null, undefined, new Date("2026-12-05T11:00:00Z")); // reabrir não apaga
  assert.equal(readFileSync(w.path, "utf8"), t);
  assert.equal(slugify("Áçúcar & Café!!"), "acucar-cafe"); assert.equal(slugify("***"), "conversa");
});

test("área protegida: o agente não lê nem lista credenciais de NeuronCode/Dados, mesmo com workspace = raiz", async () => {
  const root = fresh();
  writeFileSync(join(root, "Dados", "mcp.json"), '{"token":"SEGREDO"}');
  writeFileSync(join(root, "Projetos", "publico.txt"), "SEGREDO? não");
  const ex = new ToolExecutor({ root, approver: approveAll }); // workspace = raiz do NeuronCode
  assert.equal((await ex.run("read_file", { path: "Dados/mcp.json" })).ok, false);
  assert.match((await ex.run("read_file", { path: "Dados/mcp.json" })).output, /protegida/);
  assert.equal((await ex.run("write_file", { path: "Dados/config.json", content: "{}" })).ok, false);
  assert.equal((await ex.run("list_dir", { path: "Dados" })).ok, false);
  assert.ok(!(await ex.run("search", { query: "SEGREDO" })).output.includes("mcp.json"));
  assert.ok(!(await ex.run("retrieve", { query: "token SEGREDO", scope: "workspace" })).output.includes("mcp.json"));
  assert.ok((await ex.run("read_file", { path: "Projetos/publico.txt" })).ok);
});

test("agentes: memória em todos; ferramentas personalizadas só nos que executam", () => {
  for (const a of Object.values(AGENTS)) assert.ok(a.tools.includes("remember") && a.tools.includes("recall"), a.id);
  assert.ok(AGENTS["coding"]!.tools.includes("tool_run")); assert.ok(!AGENTS["research"]!.tools.includes("tool_run")); assert.ok(!AGENTS["file"]!.tools.includes("tool_run"));
  assert.deepEqual(readdirSync(getLayout().root).sort(), ["Conversas", "Dados", "Ferramentas", "Memoria", "Projetos", "PromptMaster"].sort());
});

test("memória: injeção automática usa só notas aprendidas (notesOnly), não o log de ações", () => {
  fresh();
  const m = new MemoryStore("global");
  m.logAction({ tool: "run_command", summary: "deploy produção com flag-xyz", ok: true });
  m.addNote("o deploy usa a pipeline azul", "deploy");
  assert.ok(m.search("deploy produção flag-xyz", 5).some((h) => h.chunk.source.includes("acoes-")));
  const only = m.search("deploy produção flag-xyz", 5, true);
  assert.ok(only.length > 0 && only.every((h) => h.chunk.source.endsWith("notas.md")));
});
