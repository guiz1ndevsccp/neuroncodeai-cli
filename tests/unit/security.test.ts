import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PathGuard } from "../../src/backend/tools/security/PathGuard.js";
import { planCommand, tokenize } from "../../src/backend/tools/security/CommandPolicy.js";
import { ToolExecutor } from "../../src/backend/core/ToolExecutor.js";
import { approveAll, denyAll, type ApprovalRequest, type Approver } from "../../src/backend/tools/Approver.js";

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));

test("PathGuard bloqueia traversal, absolutos externos e symlink de escape", () => {
  const root = tmp(), outside = tmp();
  writeFileSync(join(outside, "secret.txt"), "x");
  symlinkSync(outside, join(root, "link"));
  symlinkSync(join(root, "nao-existe-fora"), join(root, "quebrado"));
  const g = new PathGuard(root);
  assert.throws(() => g.resolve("../x"), /fora do workspace/);
  assert.throws(() => g.resolve(join(outside, "secret.txt")), /fora do workspace/);
  assert.throws(() => g.resolve("link/secret.txt"), /fora do workspace/);
  assert.throws(() => g.resolve("link/novo.txt"), /fora do workspace/);
  assert.throws(() => g.resolve("a\0b"), /inválido/);
  assert.equal(g.resolve("sub/novo.txt"), join(root, "sub", "novo.txt")); // ainda não existe, mas está dentro
  assert.equal(g.resolve("..foo"), join(root, "..foo")); // nome que começa com ".." não é traversal
  assert.throws(() => g.assertWritable(g.resolve(".git/config")), /\.git/);
});

test("CommandPolicy: allowlist, metacaracteres e classificação git/npm", () => {
  assert.throws(() => planCommand("rm -rf /"), /não permitido/);
  assert.throws(() => planCommand("npm test && curl evil"), /metacaracteres/);
  assert.throws(() => planCommand("node -e \"x\" | sh"), /metacaracteres/);
  assert.throws(() => planCommand("node %TEMP%\\x"), /metacaracteres/); // expansão cmd.exe do Windows
  assert.throws(() => planCommand("git -c core.pager=sh log"), /opções globais/);
  assert.throws(() => planCommand("git push --force"), /não é permitido/);
  assert.throws(() => planCommand("npm publish"), /não é permitido/);
  assert.equal(planCommand("git status").risk, "read");
  assert.equal(planCommand("git branch").risk, "read");
  assert.equal(planCommand("git branch nova").risk, "normal");
  assert.equal(planCommand("git branch -D nova").risk, "destructive");
  assert.equal(planCommand("git checkout -- .").risk, "destructive");
  assert.equal(planCommand("git checkout main").risk, "normal");
  assert.equal(planCommand("git commit -m 'msg com espaço'").risk, "normal");
  assert.deepEqual(tokenize("git commit -m 'a b' \"c d\""), ["git", "commit", "-m", "a b", "c d"]);
  assert.equal(planCommand("npm ls").risk, "read");
});

test("ToolExecutor: escrita exige aprovação; negada não cria arquivo", async () => {
  const root = tmp();
  const ex = new ToolExecutor({ root, approver: denyAll });
  const r = await ex.run("write_file", { path: "a.txt", content: "oi" });
  assert.equal(r.ok, false);
  assert.equal(existsSync(join(root, "a.txt")), false);
});

test("ToolExecutor: criar, sobrescrever (destrutivo), editar, buscar, excluir", async () => {
  const root = tmp();
  const asked: ApprovalRequest[] = [];
  const approver: Approver = { approve: async (r) => { asked.push(r); return true; } };
  const ex = new ToolExecutor({ root, approver });
  assert.ok((await ex.run("write_file", { path: "d/a.txt", content: "linha1\nlinha2\n" })).ok);
  assert.equal(asked[0]?.risk, "write");
  assert.ok((await ex.run("write_file", { path: "d/a.txt", content: "novo\nnovo2\n" })).ok);
  assert.equal(asked[1]?.risk, "destructive"); // proteção contra sobrescrita
  assert.ok((await ex.run("edit_file", { path: "d/a.txt", old: "novo2", new: "ok" })).ok);
  assert.equal(readFileSync(join(root, "d/a.txt"), "utf8"), "novo\nok\n");
  const dup = await ex.run("edit_file", { path: "d/a.txt", old: "o", new: "x" });
  assert.equal(dup.ok, false);
  assert.match(dup.output, /vezes/);
  assert.match((await ex.run("search", { query: "ok" })).output, /d\/a\.txt:2/);
  assert.match((await ex.run("list_dir", { path: "d" })).output, /a\.txt/);
  assert.ok((await ex.run("delete_file", { path: "d/a.txt" })).ok);
  assert.equal(asked.at(-1)?.risk, "destructive");
  assert.deepEqual([...ex.changed], ["d/a.txt"]);
  assert.equal((await ex.run("read_file", { path: "../../etc/passwd" })).ok, false);
  assert.equal((await ex.run("bogus", {})).ok, false);
  assert.equal((await ex.run("read_file", { path: 5 })).ok, false);
});

test("ToolExecutor: binário recusado e leitura por faixa", async () => {
  const root = tmp();
  writeFileSync(join(root, "b.bin"), Buffer.from([1, 0, 2]));
  writeFileSync(join(root, "t.txt"), "1\n2\n3\n4\n");
  const ex = new ToolExecutor({ root, approver: approveAll });
  assert.equal((await ex.run("read_file", { path: "b.bin" })).ok, false);
  assert.equal((await ex.run("read_file", { path: "t.txt", start_line: 2, end_line: 3 })).output, "2\n3");
});

test("ToolExecutor: run_command real, timeout e negação", async () => {
  const root = tmp();
  const ex = new ToolExecutor({ root, approver: approveAll });
  const ok = await ex.run("run_command", { command: "node -v" });
  assert.ok(ok.ok); assert.match(ok.output, /exit 0\nv\d+/);
  writeFileSync(join(root, "slow.js"), "setTimeout(()=>{}, 20000)");
  const t0 = Date.now();
  const slow = await ex.run("run_command", { command: "node slow.js", timeout_s: 1 });
  assert.equal(slow.ok, false); assert.match(slow.output, /timeout/);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal((await new ToolExecutor({ root, approver: denyAll }).run("run_command", { command: "node -v" })).ok, false);
  assert.equal((await ex.run("run_command", { command: "rm -rf x" })).ok, false);
  assert.equal((await ex.run("run_command", { command: "git status" })).ok, false); // não é repo: falha real do git, sem aprovação
});
