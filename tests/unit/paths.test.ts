import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getLayout, migrateLegacy, resolveDocuments, validateName, validatePathLength, type DocsCtx } from "../../src/backend/storage/Paths.js";

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
const ctx = (o: Partial<DocsCtx>): DocsCtx => ({ platform: "linux", env: {}, home: "/home/ana", exec: () => null, readFile: () => null, ...o });

test("Windows: Documentos redirecionado (OneDrive) lido do registro e %VARS% expandidas", () => {
  const reg = "\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders\r\n    Personal    REG_EXPAND_SZ    %USERPROFILE%\\OneDrive\\Documentos\r\n\r\n";
  const r = resolveDocuments(ctx({ platform: "win32", home: "C:\\Users\\Ana", env: { USERPROFILE: "C:\\Users\\Ana" }, exec: (c) => (c === "reg" ? reg : null) }));
  assert.equal(r.path, "C:\\Users\\Ana\\OneDrive\\Documentos"); assert.match(r.source, /registro/);
  const abs = resolveDocuments(ctx({ platform: "win32", env: {}, exec: (c) => (c === "reg" ? "    Personal    REG_SZ    D:\\Meus Documentos\r\n" : null) }));
  assert.equal(abs.path, "D:\\Meus Documentos");
});

test("Windows: registro falha → PowerShell → padrão %USERPROFILE%\\Documents (com aviso)", () => {
  const ps = resolveDocuments(ctx({ platform: "win32", exec: (c) => (c === "powershell" ? "E:\\Docs\r\n" : null) }));
  assert.equal(ps.path, "E:\\Docs"); assert.match(ps.source, /PowerShell/);
  const def = resolveDocuments(ctx({ platform: "win32", home: "C:\\Users\\Ana", env: { USERPROFILE: "C:\\Users\\Ana" } }));
  assert.equal(def.path, "C:\\Users\\Ana\\Documents"); assert.equal(def.warnings.length, 1);
  const unexpanded = resolveDocuments(ctx({ platform: "win32", home: "C:\\Users\\Ana", env: { USERPROFILE: "C:\\Users\\Ana" }, exec: (c) => (c === "reg" ? "    Personal    REG_EXPAND_SZ    %NAOEXISTE%\\Docs\r\n" : null) }));
  assert.equal(unexpanded.path, "C:\\Users\\Ana\\Documents"); // variável desconhecida não vira caminho lixo
});

test("macOS: ~/Documents", () => {
  assert.equal(resolveDocuments(ctx({ platform: "darwin", home: "/Users/ana" })).path, "/Users/ana/Documents");
});

test("Linux: XDG localizado (Documentos), env, xdg-user-dir, e XDG==$HOME (desativado) cai no padrão", () => {
  const file = 'XDG_DESKTOP_DIR="$HOME/Área de Trabalho"\nXDG_DOCUMENTS_DIR="$HOME/Documentos"\n';
  assert.equal(resolveDocuments(ctx({ readFile: () => file })).path, "/home/ana/Documentos");
  assert.equal(resolveDocuments(ctx({ env: { XDG_DOCUMENTS_DIR: "/data/docs" } })).path, "/data/docs");
  assert.equal(resolveDocuments(ctx({ readFile: () => 'XDG_DOCUMENTS_DIR="$HOME/"\n' })).path, "/home/ana/Documents");
  assert.equal(resolveDocuments(ctx({ exec: (c) => (c === "xdg-user-dir" ? "/home/ana/Docs\n" : null) })).path, "/home/ana/Docs");
  assert.equal(resolveDocuments(ctx({})).path, "/home/ana/Documents");
});

test("validateName por SO: reservados do Windows, caracteres, pontas, tamanho, traversal", () => {
  for (const bad of ["CON", "aux.txt", "a:b", "x.", "x ", "a?b", 'a"b']) assert.ok(validateName(bad, "win32"), `win32 deveria recusar ${JSON.stringify(bad)}`);
  assert.equal(validateName("a:b", "linux"), null); assert.equal(validateName("CON", "linux"), null);
  for (const p of ["linux", "darwin", "win32"] as const) {
    for (const bad of ["", " x", "../x", "a/b", "a\\b", "-rf", "x".repeat(65), "a\0b", ".."]) assert.ok(validateName(bad, p), `${p} deveria recusar ${JSON.stringify(bad)}`);
    assert.equal(validateName("Meu Projeto 1", p), null); assert.equal(validateName("projeto-ção_2", p), null);
  }
  assert.ok(validatePathLength("C:\\" + "a".repeat(250), "win32")); assert.equal(validatePathLength("/" + "a".repeat(250), "linux"), null);
});

test("migrateLegacy copia uma vez e nunca sobrescreve", () => {
  const legacy = tmp(), dados = join(tmp(), "Dados");
  assert.equal(migrateLegacy(join(legacy, "nao"), dados), false);
  writeFileSync(join(legacy, "config.json"), '{"a":1}');
  assert.equal(migrateLegacy(legacy, dados), true);
  assert.equal(readFileSync(join(dados, "config.json"), "utf8"), '{"a":1}');
  writeFileSync(join(legacy, "config.json"), '{"a":2}');
  assert.equal(migrateLegacy(legacy, dados), false); // Dados já tem conteúdo
  assert.equal(readFileSync(join(dados, "config.json"), "utf8"), '{"a":1}');
  assert.ok(existsSync(join(legacy, "config.json"))); // original preservado
});

test("getLayout: cria a árvore em Documentos/NeuronCode, migra ~/.neuron e cai para ~/NeuronCode se Documentos não for gravável", () => {
  const home = tmp();
  mkdirSync(join(home, ".neuron")); writeFileSync(join(home, ".neuron", "neuron.db"), "x");
  const l = getLayout(ctx({ home, env: {} }));
  assert.equal(l.root, join(home, "Documents", "NeuronCode"));
  for (const d of [l.projetos, l.ferramentas, l.conversas, l.memoria, l.promptMaster, l.dados]) assert.ok(existsSync(d), d);
  assert.ok(existsSync(join(l.dados, "neuron.db"))); assert.ok(l.warnings.some((w) => /copiados/.test(w)));
  const home2 = tmp(); const blocker = join(home2, "arquivo"); writeFileSync(blocker, "x");
  const fb = getLayout(ctx({ platform: "win32", home: home2, env: { USERPROFILE: home2 }, exec: (cmd) => cmd === "reg" ? `    Personal    REG_SZ    ${blocker}\\sub\r\n` : null }));
  assert.equal(fb.root, join(home2, "NeuronCode")); assert.ok(fb.warnings.some((w) => /não gravável/.test(w)));
  const custom = tmp();
  assert.equal(getLayout(ctx({ env: { NEURON_HOME: custom } })).dados, join(custom, "Dados"));
});
