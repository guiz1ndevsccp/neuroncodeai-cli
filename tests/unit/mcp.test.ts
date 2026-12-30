import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { configDir } from "../../src/backend/storage/Paths.js";
import { McpClient, McpError } from "../../src/backend/mcp/McpClient.js";
import { HttpTransport, StdioTransport } from "../../src/backend/mcp/Transports.js";
import { McpManager } from "../../src/backend/mcp/McpManager.js";
import { ToolExecutor } from "../../src/backend/core/ToolExecutor.js";
import type { Approver } from "../../src/backend/tools/Approver.js";

const FAKE = resolve("tests/integration/fake-mcp.mjs");
const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
process.env["NEURON_HOME"] = tmp();
const procs: ChildProcess[] = [];
after(() => procs.forEach((p) => p.kill()));

async function startHttp(): Promise<string> {
  const port = 19000 + Math.floor(Math.random() * 900);
  const p = spawn("node", [FAKE, "http", String(port)], { stdio: "ignore" });
  procs.push(p);
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${port}/_state`); return `http://127.0.0.1:${port}`; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("servidor http falso não subiu");
}

test("MCP stdio: initialize, tools paginadas, call, isError, erro JSON-RPC, recursos e ping do servidor", async () => {
  const c = new McpClient(new StdioTransport("node", [FAKE, "stdio"]));
  await c.initialize();
  assert.equal(c.serverInfo.name, "fake-mcp");
  const tools = await c.listTools();
  assert.deepEqual(tools.map((t) => t.name), ["echo", "add", "boom", "fail", "crash", "sse"]); // 2 páginas
  assert.deepEqual(await c.callTool("echo", { text: "oi" }), { isError: false, text: "eco: oi" });
  assert.equal((await c.callTool("add", { a: 2, b: 3 })).text, "5");
  assert.deepEqual(await c.callTool("fail", {}), { isError: true, text: "falha controlada" });
  await assert.rejects(c.callTool("boom", {}), (e: McpError) => e.code === -32000 && /explodiu/.test(e.message));
  await assert.rejects(c.callTool("inexistente", {}), /desconhecida/);
  assert.equal((await c.listResources())[0]!.uri, "file:///notas.txt");
  assert.equal(await c.readResource("file:///notas.txt"), "conteúdo das notas");
  await assert.rejects(c.callTool("crash", {}), /encerrou \(código 1\)/); // servidor morre: pendentes falham, não travam
  await assert.rejects(c.listTools(), /encerrou/);
  await c.close();
});

test("MCP stdio: comando inexistente falha com mensagem clara", async () => {
  const c = new McpClient(new StdioTransport("/nao/existe/mcp-server", []));
  await assert.rejects(c.initialize(), /falha ao iniciar|encerrou/);
});

test("MCP HTTP: sessão, cabeçalhos, auth, JSON e SSE em pedaços, DELETE ao fechar", async () => {
  const base = await startHttp();
  const bad = new McpClient(new HttpTransport(base));
  await assert.rejects(bad.initialize(), /HTTP 401/);
  const t = new HttpTransport(base, { Authorization: "Bearer segredo" });
  const c = new McpClient(t);
  await c.initialize();
  assert.equal(t.sessionId, "sess-123"); assert.equal(t.protocolVersion, "2025-06-18");
  assert.equal((await c.listTools()).length, 6);
  assert.equal((await c.callTool("echo", { text: "http" })).text, "eco: http");
  assert.equal((await c.callTool("sse", {})).text, "via sse"); // resposta por SSE, evento partido ao meio + notificação intercalada
  await c.close();
  assert.equal(((await (await fetch(`${base}/_state`)).json()) as { deleted: boolean }).deleted, true);
});

test("McpManager: config, validações, allow/deny, enable e política de chamada", async () => {
  const m = new McpManager();
  assert.throws(() => m.add("x y", { command: "node a" }), /nome inválido/);
  assert.throws(() => m.add("a", {}), /exatamente um/);
  assert.throws(() => m.add("a", { command: "node a", url: "http://x" }), /exatamente um/);
  assert.throws(() => m.add("a", { command: "node a | sh" }), /metacaracteres/);
  m.add("fake", { command: `node "${FAKE}" stdio` });
  assert.throws(() => m.add("fake", { command: "node x" }), /já existe/);
  if (process.platform !== "win32") assert.equal(statSync(join(configDir(), "mcp.json")).mode & 0o077, 0); // Windows usa ACLs, não bits POSIX
  await assert.rejects(m.callAllowed("fake", "echo", { text: "x" }), /não autorizada/);
  m.allow("fake", ["echo", "fail"]);
  assert.deepEqual(m.servers()["fake"]!.allow, ["echo", "fail"]);
  assert.equal((await m.callAllowed("fake", "echo", { text: "ok" })).text, "eco: ok");
  await assert.rejects(m.callAllowed("fake", "add", { a: 1, b: 1 }), /não autorizada/);
  assert.match(await m.describeAllowed(), /fake\.echo: Devolve o texto/);
  assert.ok(!(await m.describeAllowed()).includes("fake.add"));
  m.deny("fake", ["fail"]);
  m.setEnabled("fake", false);
  await assert.rejects(m.callAllowed("fake", "echo", {}), /desativado/);
  assert.equal(m.remove("fake"), true); assert.equal(m.remove("fake"), false);
  await m.closeAll();
});

test("ToolExecutor mcp_call: não autorizada nem pergunta; autorizada pede aprovação; erro de ferramenta vira ok=false", async () => {
  const m = new McpManager(join(tmp(), "mcp.json"));
  m.add("fake", { command: `node "${FAKE}" stdio` });
  m.allow("fake", ["echo", "fail"]);
  let asked = 0; let answer = false;
  const approver: Approver = { approve: async () => { asked++; return answer; } };
  const ex = new ToolExecutor({ root: tmp(), approver, mcp: m });
  const blocked = await ex.run("mcp_call", { server: "fake", tool: "add", arguments: { a: 1, b: 2 } });
  assert.equal(blocked.ok, false); assert.match(blocked.output, /não autorizada/); assert.equal(asked, 0);
  assert.match((await ex.run("mcp_call", { server: "fake", tool: "echo", arguments: { text: "x" } })).output, /negado/); assert.equal(asked, 1);
  answer = true;
  assert.equal((await ex.run("mcp_call", { server: "fake", tool: "echo", arguments: { text: "x" } })).output, "eco: x");
  const f = await ex.run("mcp_call", { server: "fake", tool: "fail", arguments: {} });
  assert.equal(f.ok, false); assert.match(f.output, /erro da ferramenta MCP/);
  assert.equal((await ex.run("mcp_call", { server: "fake", tool: "echo", arguments: [] })).ok, false);
  assert.match((await ex.run("mcp_list", {})).output, /fake\.echo/);
  assert.match((await new ToolExecutor({ root: tmp(), approver }).run("mcp_call", { server: "a", tool: "b" })).output, /não configurado/);
  await m.closeAll();
});
