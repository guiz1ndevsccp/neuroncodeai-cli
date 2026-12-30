import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { detectRam, profileFor, profileNameFor } from "../../src/backend/core/HardwareProfile.js";
import { fitForRam, loadCatalog, recommend, selectStartupModel } from "../../src/backend/inference/runtime-manager/Catalog.js";
import { ToolExecutor } from "../../src/backend/core/ToolExecutor.js";
import { approveAll } from "../../src/backend/tools/Approver.js";
import { makeApprover } from "../../src/frontend/components/ApprovalPrompt.js";
import { COMMANDS, findCommand, helpText, makeCompleter, parseSlash } from "../../src/frontend/session/SlashCommands.js";
import { extractMentions } from "../../src/frontend/session/Session.js";
import { suggestCommand } from "../../src/cli.js";
import { parseArgs } from "../../src/frontend/args.js";
import { applyVersion, nextVersion, npmTagFor } from "../../src/release/bump.js";
import { installSpec, installVersion } from "../../src/backend/updates/Updater.js";
import { ScriptedAdapter } from "../helpers.js";
import { AgentEngine } from "../../src/backend/core/AgentEngine.js";
import { composeSystem } from "../../src/backend/core/PromptComposer.js";
import { AGENTS } from "../../src/backend/agents/definitions.js";
import { DEFAULTS, setConfigValue } from "../../src/backend/core/config.js";
import { loadAttachment } from "../../src/backend/memory/attachments/Attachments.js";
import { makeZip } from "../zipWriter.js";

const GiB = 1024 ** 3;
const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
const tool = (n: string, a: object): string => `<tool name="${n}">${JSON.stringify(a)}</tool>`;

test("perfil de hardware: 4 GB = lite; 6 = standard; 12+ = pro; override e RAM simulada", () => {
  assert.equal(profileNameFor(3.9 * GiB), "lite"); assert.equal(profileNameFor(4 * GiB), "lite"); assert.equal(profileNameFor(5.9 * GiB), "lite");
  assert.equal(profileNameFor(6 * GiB), "standard"); assert.equal(profileNameFor(11.9 * GiB), "standard"); assert.equal(profileNameFor(12 * GiB), "pro"); assert.equal(profileNameFor(64 * GiB), "pro");
  assert.equal(profileFor(32 * GiB, "lite").name, "lite"); assert.equal(profileFor(2 * GiB, "pro").name, "pro"); assert.equal(profileFor(8 * GiB, "auto").name, "standard");
  const lite = profileFor(4 * GiB), std = profileFor(8 * GiB);
  assert.ok(lite.contextTokens < std.contextTokens && lite.maxResultChars < std.maxResultChars && lite.maxSteps < std.maxSteps && lite.sqliteCacheKb < std.sqliteCacheKb && lite.zip.maxTotalBytes < std.zip.maxTotalBytes);
  assert.equal(detectRam({ NEURON_FAKE_RAM_GB: "4" }), 4 * GiB); assert.ok(detectRam({}) > 0);
});

test("perfil lite aplica limites de verdade: leitura, resultado, índice e anexos", async () => {
  const root = tmp(), lite = profileFor(4 * GiB);
  writeFileSync(join(root, "grande.txt"), "linha de texto qualquer\n".repeat(10_000)); // ~230 KB
  const ex = new ToolExecutor({ root, approver: approveAll, limits: lite });
  const r = await ex.run("read_file", { path: "grande.txt" });
  assert.ok(r.output.length <= lite.maxResultChars + 100, `saída ${r.output.length}`); assert.match(r.output, /truncado/);
  const ref = await new ToolExecutor({ root, approver: approveAll, limits: profileFor(16 * GiB) }).run("read_file", { path: "grande.txt" });
  assert.ok(ref.output.length > r.output.length);
  // anexo acima do limite do perfil é recusado com mensagem clara
  const big = join(root, "big.zip"); writeFileSync(big, makeZip(Array.from({ length: 250 }, (_, i) => ({ name: `f${i}.txt`, data: `x${i}` }))));
  assert.throws(() => loadAttachment(big, { maxBytes: lite.attachMaxBytes, zip: lite.zip }), /excede o limite de 200/);
  assert.ok(loadAttachment(big, { maxBytes: 50 * 1024 * 1024, zip: profileFor(16 * GiB).zip }).parts.length > 0);
});

test("catálogo leve: 15 modelos ≤ 8B; recomendação por RAM (4 GB, 8 GB, 16 GB, 64 GB)", () => {
  const lite = loadCatalog(undefined, undefined, "lite"), heavy = loadCatalog(undefined, undefined, "heavy"), all = loadCatalog(undefined, undefined, "all");
  assert.equal(lite.length, 15); assert.equal(heavy.length, 27); assert.equal(all.length, 42); assert.equal(new Set(all.map((m) => m.id)).size, 42);
  assert.ok(lite.every((m) => m.tier === "lite" && (m.paramsTotalB ?? 99) <= 8.5 && m.ollamaTag && m.hfRepo));
  assert.ok(lite.some((m) => m.reasoning === "dedicated") && lite.some((m) => m.category.includes("coding")));
  const ids = (xs: { id: string }[]): string[] => xs.map((x) => x.id);
  const r4 = recommend(all, 4 * GiB);
  for (const id of ["qwen3-0.6b", "qwen3-1.7b", "llama-3.2-1b-instruct", "gemma-3-1b-it", "deepseek-r1-distill-qwen-1.5b", "smollm2-1.7b-instruct", "qwen2.5-coder-1.5b-instruct"]) assert.ok(ids(r4.comfortable).includes(id), `4 GB deveria acomodar ${id}`);
  for (const id of ["qwen3-4b", "qwen3-8b", "gpt-oss-20b", "llama-4-maverick-17b-128e-instruct"]) assert.ok(!ids([...r4.comfortable, ...r4.tight]).includes(id), `4 GB NÃO deveria acomodar ${id}`);
  assert.ok(r4.comfortable.length >= 7);
  const r8 = recommend(all, 8 * GiB); assert.ok(ids(r8.comfortable).includes("qwen3-4b") && ids(r8.tight).includes("qwen3-8b"));
  assert.ok(ids(recommend(all, 16 * GiB).comfortable).includes("qwen3-8b"));
  assert.ok(ids(recommend(all, 64 * GiB).comfortable).includes("gpt-oss-20b")); assert.ok(!ids(recommend(all, 64 * GiB).comfortable).includes("llama-4-maverick-17b-128e-instruct"));
  assert.ok(fitForRam(1.7, 4 * GiB) === "comfortable" && fitForRam(8.2, 4 * GiB) === "no" && fitForRam(0.6, 2 * GiB) !== "no");
  assert.equal(selectStartupModel(all, ["qwen3:0.6b", "qwen3:8b"], 4 * GiB), "qwen3:0.6b");
  assert.equal(selectStartupModel(all, ["deepseek-v4-flash"], 4 * GiB), null);
});

test("modos de aprovação (suggest / auto-edit / full-auto): destrutivo sempre pergunta; sem terminal nega", async () => {
  const run = async (mode: "suggest" | "auto-edit" | "full-auto", risk: "write" | "command" | "destructive", answer: string | null): Promise<{ ok: boolean; asked: number }> => {
    let asked = 0;
    const ap = makeApprover({ getMode: () => mode, ask: answer === null ? null : async () => { asked++; return answer; } });
    const origErr = console.error; console.error = (): void => {};
    try { return { ok: await ap.approve({ tool: "t", summary: "s", risk }), asked }; } finally { console.error = origErr; }
  };
  assert.deepEqual(await run("suggest", "write", "s"), { ok: true, asked: 1 });
  assert.deepEqual(await run("suggest", "command", "n"), { ok: false, asked: 1 });
  assert.deepEqual(await run("auto-edit", "write", "n"), { ok: true, asked: 0 }); // edição automática
  assert.deepEqual(await run("auto-edit", "command", "n"), { ok: false, asked: 1 }); // comando ainda pergunta
  assert.deepEqual(await run("full-auto", "command", "n"), { ok: true, asked: 0 });
  for (const m of ["suggest", "auto-edit", "full-auto"] as const) assert.deepEqual(await run(m, "destructive", "n"), { ok: false, asked: 1 }, m);
  assert.deepEqual(await run("full-auto", "destructive", null), { ok: false, asked: 0 }); // sem TTY: negado
  assert.deepEqual(await run("suggest", "write", null), { ok: false, asked: 0 });
  assert.throws(() => setConfigValue(DEFAULTS, "approvalMode", "yolo"), /approvalMode/);
});

test("/undo desfaz o último turno (restaura, remove arquivos novos) e /diff resume as alterações", async () => {
  const root = tmp();
  writeFileSync(join(root, "a.txt"), "um\ndois\ntres\n"); writeFileSync(join(root, "apagar.txt"), "x");
  const ex = new ToolExecutor({ root, approver: approveAll });
  ex.startTurn();
  await ex.run("edit_file", { path: "a.txt", old: "dois", new: "DOIS\nquatro" });
  await ex.run("write_file", { path: "novo.txt", content: "novo" });
  await ex.run("delete_file", { path: "apagar.txt" });
  const d = ex.changesSummary();
  assert.deepEqual(d.map((x) => `${x.path}:${x.status}`).sort(), ["a.txt:modificado", "apagar.txt:excluído", "novo.txt:novo"]);
  assert.deepEqual(d.find((x) => x.path === "a.txt")!, { path: "a.txt", status: "modificado", added: 2, removed: 1 });
  ex.startTurn(); await ex.run("write_file", { path: "b.txt", content: "b" }); // 2º turno
  const u1 = ex.undo()!; assert.deepEqual(u1.removed, ["b.txt"]); assert.ok(!existsSync(join(root, "b.txt")));
  const u2 = ex.undo()!;
  assert.deepEqual(u2.restored.sort(), ["a.txt", "apagar.txt"]); assert.deepEqual(u2.removed, ["novo.txt"]);
  assert.equal(readFileSync(join(root, "a.txt"), "utf8"), "um\ndois\ntres\n"); assert.equal(readFileSync(join(root, "apagar.txt"), "utf8"), "x"); assert.ok(!existsSync(join(root, "novo.txt")));
  assert.equal(ex.undo(), null); assert.equal(ex.changesSummary().length, 0);
});

test("!comando do usuário: mesma allowlist, destrutivos recusados, sem pedir aprovação", async () => {
  const ex = new ToolExecutor({ root: tmp(), approver: { approve: async () => { throw new Error("não deveria perguntar"); } } });
  assert.match((await ex.runUserCommand("node -v")).output, /v\d+/);
  assert.equal((await ex.runUserCommand("rm -rf /")).ok, false);
  assert.match((await ex.runUserCommand("git checkout -- .")).output, /destrutivo/);
  assert.equal((await ex.runUserCommand("node -e \"1\" | sh")).ok, false);
});

test("comandos de barra: parse, aliases, ajuda completa e Tab (comandos e @arquivos)", () => {
  assert.deepEqual(parseSlash("/model qwen3:1.7b"), { name: "model", arg: "qwen3:1.7b" }); assert.deepEqual(parseSlash("/Compact foco aqui"), { name: "compact", arg: "foco aqui" });
  assert.equal(parseSlash("não é slash"), null); assert.equal(parseSlash("/"), null);
  assert.equal(findCommand("q")?.name, "exit"); assert.equal(findCommand("fp")?.name, "fullpower"); assert.equal(findCommand("new")?.name, "clear"); assert.equal(findCommand("zzz"), undefined);
  const need = ["help", "exit", "clear", "compact", "model", "agent", "plan", "build", "fullpower", "approval", "status", "cost", "context", "config", "theme", "init", "memory", "remember", "pm", "mcp", "tools", "sessions", "resume", "export", "undo", "diff", "attach", "about"];
  for (const n of need) assert.ok(findCommand(n), `/${n} deveria existir`);
  const help = helpText(); for (const c of COMMANDS) assert.ok(help.includes(`/${c.name}`), c.name);
  assert.ok(help.includes("!comando") && help.includes("#nota") && help.includes("@arquivo"));
  const root = tmp(); mkdirSync(join(root, "src")); writeFileSync(join(root, "src", "a.ts"), ""); writeFileSync(join(root, "README.md"), ""); writeFileSync(join(root, ".segredo"), "");
  const c = makeCompleter(() => root);
  assert.deepEqual(c("/co")[0].sort(), ["/compact", "/config", "/context", "/continue", "/cost"].sort());
  assert.deepEqual(c("/zz")[0], []);
  assert.deepEqual(c("veja @REA"), [["@README.md"], "@REA"]);
  assert.deepEqual(c("veja @sr")[0], ["@src/"]); assert.deepEqual(c("veja @src/")[0], ["@src/a.ts"]);
  assert.ok(!c("@")[0].some((x) => x.includes(".segredo"))); // dotfiles ocultos
  assert.deepEqual(c("texto comum")[0], []);
});

test("@arquivo no texto vira anexo (só o que existe); e-mails e pontuação não confundem", () => {
  const exists = (p: string): boolean => ["src/a.ts", "README.md"].includes(p);
  assert.deepEqual(extractMentions("leia @src/a.ts e @README.md.", exists), ["src/a.ts", "README.md"]);
  assert.deepEqual(extractMentions("fale com ana@empresa.com sobre @naoexiste", exists), []);
  assert.deepEqual(extractMentions("(veja @src/a.ts), depois @src/a.ts", exists), ["src/a.ts"]);
});

test("CLI: atalhos curtos (-p -c -r -m -v -h), flags novas e sugestão de comando com erro de digitação", () => {
  const a = parseArgs(["-p", "-m", "qwen3:1.7b", "--approval", "auto-edit", "-r", "7", "--output-format", "json", "resuma isto"]);
  assert.equal(a.flags.get("print"), true); assert.equal(a.flags.get("model"), "qwen3:1.7b"); assert.equal(a.flags.get("approval"), "auto-edit"); assert.equal(a.flags.get("resume"), "7"); assert.equal(a.flags.get("output-format"), "json"); assert.deepEqual(a.positionals, ["resuma isto"]);
  assert.equal(parseArgs(["-c"]).flags.get("continue"), true); assert.equal(parseArgs(["-v"]).flags.get("version"), true); assert.equal(parseArgs(["-h"]).flags.get("help"), true);
  assert.deepEqual(parseArgs(["-x"]).positionals, ["-x"]); assert.deepEqual(parseArgs(["--file", "a", "--file", "b"]).multi.get("file"), ["a", "b"]);
  assert.equal(suggestCommand("modles"), "models"); assert.equal(suggestCommand("histroy"), "history"); assert.equal(suggestCommand("udpate"), "update"); assert.equal(suggestCommand("crie"), null); assert.equal(suggestCommand("ab"), null); assert.equal(suggestCommand("explique este código"), null);
});

test("/compact (compactNow) resume o histórico; maxStepsCap limita passos por perfil", async () => {
  const root = tmp();
  const adapter = new ScriptedAdapter(["r1", "r2", "r3", "RESUMO"]);
  const engine = new AgentEngine(adapter, new ToolExecutor({ root, approver: approveAll }), AGENTS["coding"]!, { composeSystem: (a) => composeSystem(a, DEFAULTS, root) });
  assert.equal(await engine.compactNow(), null);
  for (const q of ["p1", "p2", "p3"]) await engine.send(q);
  assert.equal(engine.messages.length, 7);
  const r = (await engine.compactNow(2, "decisões"))!;
  assert.equal(r.dropped, 4); assert.equal(engine.messages.length, 4);
  assert.match(engine.messages[1]!.content, /resumo automático[\s\S]*RESUMO/); assert.equal(engine.messages.at(-1)!.content, "r3");
  assert.match(adapter.calls.at(-1)![0]!.content, /decisões/);
  const looping = new ScriptedAdapter(Array.from({ length: 20 }, () => tool("list_dir", { path: "." })));
  const capped = new AgentEngine(looping, new ToolExecutor({ root, approver: approveAll }), AGENTS["coding"]!, { composeSystem: (a) => composeSystem(a, DEFAULTS, root), maxStepsCap: 3 });
  const res = await capped.send("x"); assert.equal(res.stopped, "max_steps"); assert.equal(res.steps, 3);
});

test("agentes plan (somente leitura) e build; identidade do criador no prompt", () => {
  assert.ok(!AGENTS["plan"]!.tools.some((t) => ["write_file", "edit_file", "delete_file", "run_command", "tool_run", "mcp_call"].includes(t)));
  assert.ok(AGENTS["plan"]!.tools.includes("read_file") && AGENTS["build"]!.tools.includes("write_file"));
  assert.match(composeSystem(AGENTS["plan"]!, DEFAULTS, "/x"), /guiz1ndevsccp/);
  assert.match(composeSystem(AGENTS["build"]!, DEFAULTS, "/x", { append: "Responda em verso" }), /INSTRUÇÕES ADICIONAIS \(linha de comando\): Responda em verso/);
});

test("release: próxima versão, validação, pré-release → dist-tag next, e arquivos atualizados juntos", () => {
  assert.equal(nextVersion("0.9.0", "patch"), "0.9.1"); assert.equal(nextVersion("0.9.0", "minor"), "0.10.0"); assert.equal(nextVersion("0.9.0", "major"), "1.0.0");
  assert.equal(nextVersion("0.9.0", "prepatch"), "0.9.1-rc.1"); assert.equal(nextVersion("1.0.0-rc.1", "patch"), "1.0.0");
  assert.equal(nextVersion("0.9.0", "1.0.0"), "1.0.0"); assert.equal(nextVersion("0.9.0", "7.5.8"), "7.5.8"); assert.equal(nextVersion("0.9.0", "v2.0.0-rc.1"), "2.0.0-rc.1");
  assert.throws(() => nextVersion("1.0.0", "0.9.0"), /maior que a atual/); assert.throws(() => nextVersion("1.0.0", "1.0.0"), /maior/); assert.throws(() => nextVersion("1.0.0", "latest"), /inválida/);
  assert.equal(npmTagFor("1.0.0"), "latest"); assert.equal(npmTagFor("1.0.1-rc.1"), "next");
  const root = tmp(); mkdirSync(join(root, "src"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "x", version: "0.9.0" })); writeFileSync(join(root, "src", "version.ts"), 'export const VERSION = "0.9.0";\n');
  assert.deepEqual(applyVersion(root, "1.0.0"), ["package.json", "src/version.ts"]);
  assert.equal(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version, "1.0.0"); assert.equal(readFileSync(join(root, "src", "version.ts"), "utf8"), 'export const VERSION = "1.0.0";\n');
  assert.throws(() => applyVersion(root, "abc"), /inválida/);
});

test("instalação: especificações npm e GitHub, e erros úteis (E404 → sugerir --source github)", async () => {
  assert.equal(installSpec("1.0.0"), "neuroncodeai-cli@1.0.0"); assert.equal(installSpec("7.5.8", { kind: "npm" }), "neuroncodeai-cli@7.5.8");
  assert.equal(installSpec("1.2.3", { kind: "github", repo: "guiz1ndevsccp/neuroncodeai-cli" }), "github:guiz1ndevsccp/neuroncodeai-cli#v1.2.3");
  assert.throws(() => installSpec("1.2.3", { kind: "github", repo: "x; rm -rf /" }), /inválido/); assert.throws(() => installSpec("latest"), /inválida/);
  const dir = tmp(), npm = resolve("tests/integration/fake-npm.mjs"); chmodSync(npm, 0o755);
  Object.assign(process.env, { NEURON_NPM: npm, FAKE_NPM_STATE: join(dir, "state"), FAKE_NPM_LOG: join(dir, "spec"), FAKE_NPM_MODE: "ok" });
  const g = await installVersion("2.0.0", { kind: "github", repo: "o/r" });
  assert.equal(g.ok, true); assert.equal(readFileSync(join(dir, "spec"), "utf8"), "github:o/r#v2.0.0");
  assert.equal((await installVersion("2.1.0")).ok, true); assert.equal(readFileSync(join(dir, "spec"), "utf8"), "neuroncodeai-cli@2.1.0");
  process.env["FAKE_NPM_MODE"] = "notfound";
  const nf = await installVersion("3.0.0"); assert.equal(nf.ok, false); assert.match(nf.message, /ainda não está publicado no npm[\s\S]*--source github/);
  const nf2 = await installVersion("3.0.0", { kind: "github", repo: "o/r" }); assert.doesNotMatch(nf2.message, /ainda não está publicado/); // 404 do git não é "não publicado no npm"
  delete process.env["NEURON_NPM"];
});

test("config: perfil, tema e contexto automático", () => {
  assert.equal(DEFAULTS.contextTokens, 0); assert.equal(DEFAULTS.profile, "auto"); assert.equal(DEFAULTS.updateRepo, "guiz1ndevsccp/neuroncodeai-cli");
  assert.equal(setConfigValue(DEFAULTS, "profile", "lite").profile, "lite"); assert.throws(() => setConfigValue(DEFAULTS, "profile", "ultra"), /profile/);
  assert.equal(setConfigValue(DEFAULTS, "theme", "sunset").theme, "sunset"); assert.throws(() => setConfigValue(DEFAULTS, "theme", "rosa"), /theme/);
  assert.equal(setConfigValue(DEFAULTS, "contextTokens", "0").contextTokens, 0); assert.equal(setConfigValue(DEFAULTS, "contextTokens", "2048").contextTokens, 2048); assert.throws(() => setConfigValue(DEFAULTS, "contextTokens", "100"), /0/);
  assert.equal(setConfigValue(DEFAULTS, "maxModelRamPercent", "50").maxModelRamPercent, 50); assert.throws(() => setConfigValue(DEFAULTS, "maxModelRamPercent", "90"), /30 e 80/);
  assert.equal(setConfigValue(DEFAULTS, "ollamaThreads", "4").ollamaThreads, 4); assert.equal(setConfigValue(DEFAULTS, "ollamaThreads", "0").ollamaThreads, 0); assert.throws(() => setConfigValue(DEFAULTS, "ollamaThreads", "257"), /1 e 256/);
});

import { TagStripper } from "../../src/backend/memory/context/ThinkStripper.js";
import { briefArgs } from "../../src/backend/core/AgentEngine.js";

test("a chamada de ferramenta não aparece na tela (só ⏺ nome + resumo); marcadores partidos entre chunks", async () => {
  const s = new TagStripper('<tool name="', "</tool>");
  let out = ""; for (const c of ["Vou ler. <to", 'ol name="list_dir">{"path"', ':"."}</to', "ol> pronto"]) out += s.push(c); out += s.flush();
  assert.equal(out, "Vou ler.  pronto");
  const root = tmp(); writeFileSync(join(root, "x.txt"), "x");
  const shown: string[] = [], tools: string[] = [];
  const engine = new AgentEngine(new ScriptedAdapter([`Vou listar. ${tool("list_dir", { path: "." })}`, "Feito."]), new ToolExecutor({ root, approver: approveAll }), AGENTS["coding"]!, {
    composeSystem: (a) => composeSystem(a, DEFAULTS, root), events: { onText: (t) => shown.push(t), onToolStart: (n, sm) => tools.push(`${n}:${sm}`) },
  });
  const r = await engine.send("liste");
  assert.equal(shown.join(""), "Vou listar. Feito."); assert.ok(!shown.join("").includes("<tool")); assert.deepEqual(tools, ["list_dir:."]); assert.equal(r.answer, "Feito.");
  assert.equal(briefArgs({ command: "npm test", x: 1 }), "npm test"); assert.equal(briefArgs({ a: 1 }), '{"a":1}');
});
