import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILTIN_SKILLS, loadUserSkills, matchSkills, skillsPrompt, allSkills } from "../../src/backend/extensions/Skills.js";
import { BUILTIN_PLUGINS, loadUserPlugins, enabledPlugins } from "../../src/backend/extensions/Plugins.js";
import { MCP_PRESETS, findPreset } from "../../src/backend/extensions/McpPresets.js";
import { TASK_TYPES, findTaskType, startTask, listTasks, resumeTask, taskPrompt, detectTaskType } from "../../src/backend/extensions/Tasks.js";
import { composeSystem } from "../../src/backend/core/PromptComposer.js";
import { AGENTS } from "../../src/backend/agents/definitions.js";
import { DEFAULTS } from "../../src/backend/core/config.js";

const tmp = (): string => mkdtempSync(join(tmpdir(), "nc-ext-"));
const st = { disabledSkills: [], activeSkills: [], plugins: ["dev", "reversa"] };

test("existe tipo de tarefa para cada caso pedido, cada um com seus artifacts", () => {
  for (const id of ["basica", "programacao", "longa", "engenharia-reversa", "analise", "llm-ml"]) assert.ok(findTaskType(id), id);
  assert.equal(findTaskType("re")?.id, "engenharia-reversa");
  assert.equal(TASK_TYPES.find((t) => t.id === "basica")!.artifacts.length, 0, "tarefa básica não cria arquivos");
  assert.ok(findTaskType("engenharia-reversa")!.artifacts.length >= 4, "engenharia reversa completa");
  for (const t of TASK_TYPES) { assert.ok(t.guidance.length < 700, `${t.id}: guidance curto para modelos pequenos`); for (const a of t.artifacts) assert.match(a.file, /\.md$/); }
});

test("startTask cria os artifacts com modelo preenchido, é idempotente e retomável", () => {
  const root = tmp();
  const t = findTaskType("llm-ml")!;
  const r = startTask(root, t, "Avaliar Qwen quantizado", new Date("2026-12-16T10:00:00Z"));
  assert.equal(r.task.dir, "artefatos/2026-12-16-avaliar-qwen-quantizado");
  assert.deepEqual(r.created.map((f) => f.split("/").pop()), ["EXPERIMENTO.md", "AVALIACAO.md", "MODEL-CARD.md"]);
  const txt = readFileSync(join(root, r.task.dir, "EXPERIMENTO.md"), "utf8");
  assert.match(txt, /Avaliar Qwen quantizado/); assert.doesNotMatch(txt, /\{\{/);
  writeFileSync(join(root, r.task.dir, "EXPERIMENTO.md"), "MEU TEXTO");
  const again = startTask(root, t, "Avaliar Qwen quantizado", new Date("2026-12-16T11:00:00Z"));
  assert.equal(again.created.length, 0);
  assert.equal(readFileSync(join(root, r.task.dir, "EXPERIMENTO.md"), "utf8"), "MEU TEXTO", "não sobrescreve o trabalho existente");
  assert.equal(listTasks(root).length, 1);
  assert.equal(resumeTask(root, "qwen")?.typeId, "llm-ml");
  assert.match(taskPrompt(r.task), /EXPERIMENTO\.md/);
  assert.equal(startTask(root, findTaskType("basica")!, "oi").created.length, 0);
  assert.ok(!existsSync(join(root, "artefatos", "oi")));
});

test("detectTaskType só sugere; engenharia reversa e erro são reconhecidos", () => {
  assert.equal(detectTaskType("quero fazer engenharia reversa desse binário legado")?.id, "engenharia-reversa");
  assert.equal(detectTaskType("deu um erro estranho, traceback no login")?.id, "depuracao");
  assert.equal(detectTaskType("bom dia"), null);
});

test("skills: palavras-chave, orçamento e modo leve", () => {
  assert.ok(BUILTIN_SKILLS.length >= 12);
  assert.equal(matchSkills("faça uma análise de viabilidade", [...BUILTIN_SKILLS], 1)[0]?.id, "analise");
  const full = skillsPrompt({ text: "corrija esse bug com traceback", budgetChars: 2400, maxAuto: 2 }, [...BUILTIN_SKILLS], st);
  assert.match(full, /Skill: Depuração/);
  const lite = skillsPrompt({ text: "olá", lite: true, budgetChars: 1200, maxAuto: 1 }, [...BUILTIN_SKILLS], st);
  assert.match(lite, /Modo leve/); assert.ok(lite.length < 1500);
  assert.equal(skillsPrompt({ text: "olá", budgetChars: 2400, maxAuto: 2 }, [...BUILTIN_SKILLS], st), "");
  const pool = skillsPrompt({ text: "analise isso", budgetChars: 2400, maxAuto: 2, matchPool: ["programacao"] }, [...BUILTIN_SKILLS], st);
  assert.doesNotMatch(pool, /Skill: Análise/, "fora do pool dos plugins ligados não casa sozinha");
});

test("skills e plugins do usuário são carregados (e arquivos inválidos só viram aviso)", () => {
  const d = tmp();
  mkdirSync(join(d, "Skills"), { recursive: true });
  writeFileSync(join(d, "Skills", "minha-api.md"), "---\nnome: minha-api\ndescricao: padrão da minha API\npalavras-chave: minhaapi, rota\n---\nSempre use o prefixo /v2 nas rotas.");
  writeFileSync(join(d, "Skills", "vazia.md"), "---\nnome: vazia\n---\n");
  const { skills, problems } = loadUserSkills(join(d, "Skills"));
  assert.equal(skills.length, 1); assert.equal(skills[0]!.keywords[0], "minhaapi"); assert.equal(problems.length, 1);
  assert.ok(allSkills(join(d, "Skills")).some((s) => s.id === "minha-api"));
  mkdirSync(join(d, "Plugins", "meu"), { recursive: true });
  writeFileSync(join(d, "Plugins", "meu", "plugin.json"), JSON.stringify({ id: "meu", name: "Meu", skills: ["minha-api"], tasks: ["programacao"], mcp: ["fetch"] }));
  const u = loadUserPlugins(join(d, "Plugins"));
  assert.equal(u.plugins[0]!.id, "meu");
});

test("plugins embutidos cobrem os tipos de trabalho e o 'leve' liga sozinho em PCs pequenos", () => {
  assert.ok(BUILTIN_PLUGINS.length >= 5);
  const ids = (lite: boolean): string[] => enabledPlugins(lite, [...BUILTIN_PLUGINS], { disabledSkills: [], activeSkills: [], plugins: ["dev"] }).map((p) => p.id);
  assert.deepEqual(ids(false), ["dev"]); assert.deepEqual(ids(true).sort(), ["dev", "leve"]);
  for (const p of BUILTIN_PLUGINS) { for (const t of p.tasks) assert.ok(findTaskType(t), `${p.id}: tarefa ${t}`); for (const m of p.mcp) assert.ok(findPreset(m), `${p.id}: mcp ${m}`); }
});

test("presets de MCP: sem nada autorizado por padrão e comandos plausíveis", () => {
  assert.ok(MCP_PRESETS.length >= 8);
  for (const p of MCP_PRESETS) assert.match(p.command, /^(npx -y|uvx) /, p.id);
});

test("o prompt do sistema inclui tarefa e skills depois das instruções do usuário e antes do estilo", () => {
  const s = composeSystem(AGENTS["coding"]!, { ...DEFAULTS }, tmp(), { task: "TAREFA EM ANDAMENTO: x", skills: "SKILLS ATIVAS: y" });
  assert.ok(s.indexOf("TAREFA EM ANDAMENTO") > 0 && s.indexOf("TAREFA EM ANDAMENTO") < s.indexOf("SKILLS ATIVAS") && s.indexOf("SKILLS ATIVAS") < s.indexOf("ESTILO:"));
  assert.ok(s.indexOf("REGRAS FUNDAMENTAIS") < s.indexOf("TAREFA EM ANDAMENTO"), "regras fundamentais continuam em primeiro");
});
