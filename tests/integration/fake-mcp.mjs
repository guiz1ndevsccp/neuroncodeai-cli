#!/usr/bin/env node
// Servidor MCP falso (stdio ou HTTP). Implementa o subconjunto do protocolo que o cliente usa.
import http from "node:http";
import { createInterface } from "node:readline";
const mode = process.argv[2] ?? "stdio";
const PAGE1 = [{ name: "echo", description: "Devolve o texto", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }];
const PAGE2 = [{ name: "add", description: "Soma a e b", inputSchema: { type: "object" } }, { name: "boom", description: "Erro JSON-RPC" }, { name: "fail", description: "Erro de ferramenta" }, { name: "crash", description: "Derruba o servidor" }, { name: "sse", description: "Responde por SSE" }];
class RpcError extends Error { constructor(code, m) { super(m); this.code = code; } }
function handle(m) {
  switch (m.method) {
    case "initialize": return { protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {} }, serverInfo: { name: "fake-mcp", version: "1.0.0" } };
    case "ping": return {};
    case "tools/list": return m.params?.cursor === "p2" ? { tools: PAGE2 } : { tools: PAGE1, nextCursor: "p2" };
    case "tools/call": {
      const { name, arguments: a = {} } = m.params;
      if (name === "echo") return { content: [{ type: "text", text: `eco: ${a.text}` }] };
      if (name === "add") return { content: [{ type: "text", text: String(a.a + a.b) }] };
      if (name === "boom") throw new RpcError(-32000, "explodiu");
      if (name === "fail") return { isError: true, content: [{ type: "text", text: "falha controlada" }] };
      if (name === "sse") return { content: [{ type: "text", text: "via sse" }] };
      if (name === "crash") process.exit(1);
      throw new RpcError(-32602, `ferramenta desconhecida: ${name}`);
    }
    case "resources/list": return { resources: [{ uri: "file:///notas.txt", name: "notas", mimeType: "text/plain" }] };
    case "resources/read": return { contents: [{ uri: m.params.uri, mimeType: "text/plain", text: "conteúdo das notas" }] };
    default: throw new RpcError(-32601, `método não encontrado: ${m.method}`);
  }
}
const respond = (m) => { try { return { jsonrpc: "2.0", id: m.id, result: handle(m) }; } catch (e) { return { jsonrpc: "2.0", id: m.id, error: { code: e.code ?? -32603, message: e.message } }; } };

if (mode === "stdio") {
  const rl = createInterface({ input: process.stdin });
  let pinged = false;
  rl.on("line", (line) => {
    const m = JSON.parse(line);
    if (m.id === undefined) { if (m.method === "notifications/initialized" && !pinged) { pinged = true; console.log(JSON.stringify({ jsonrpc: "2.0", id: "srv-ping", method: "ping" })); } return; }
    if (m.method === undefined) return; // resposta ao nosso ping
    console.log(JSON.stringify(respond(m)));
  });
} else {
  const port = Number(process.argv[3]);
  const seen = { deleted: false };
  http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => (body += d));
    req.on("end", () => {
      if (req.method === "DELETE") { seen.deleted = true; res.statusCode = 200; return res.end(); }
      if (req.url === "/_state") return res.end(JSON.stringify(seen));
      const bad = (c, t) => { res.statusCode = c; res.end(t); };
      if (!String(req.headers.accept).includes("text/event-stream") || !String(req.headers.accept).includes("application/json")) return bad(406, "Accept inválido");
      if (req.headers.authorization !== "Bearer segredo") return bad(401, "sem token");
      const m = JSON.parse(body);
      if (m.method !== "initialize") {
        if (req.headers["mcp-session-id"] !== "sess-123") return bad(400, "sessão ausente");
        if (!req.headers["mcp-protocol-version"]) return bad(400, "MCP-Protocol-Version ausente");
      }
      if (m.id === undefined) { res.statusCode = 202; return res.end(); }
      const out = respond(m);
      if (m.method === "initialize") res.setHeader("Mcp-Session-Id", "sess-123");
      if (m.method === "tools/call" && m.params.name === "sse") {
        res.setHeader("Content-Type", "text/event-stream");
        res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info" } })}\n\n`);
        const s = `event: message\ndata: ${JSON.stringify(out)}\n\n`;
        res.write(s.slice(0, 15)); return setTimeout(() => res.end(s.slice(15)), 20);
      }
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out));
    });
  }).listen(port, "127.0.0.1");
}
