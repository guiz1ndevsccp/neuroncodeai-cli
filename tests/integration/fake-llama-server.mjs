#!/usr/bin/env node
// llama-server falso: aceita -m/--host/--port/-c como o real e serve /health, /props e /v1/chat/completions (SSE).
import http from "node:http";
const a = process.argv.slice(2);
const get = (f, d) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : d; };
if (!get("-m")) { console.error("faltou -m"); process.exit(2); }
const port = Number(get("--port", 8080)), host = get("--host", "127.0.0.1"), ctx = Number(get("-c", 4096));
const startAt = Date.now() + Number(process.env.FAKE_LLAMA_LOAD_MS ?? 300);
http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    const json = (o, c = 200) => { res.statusCode = c; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    if (req.url === "/health") return Date.now() < startAt ? json({ error: "loading" }, 503) : json({ status: "ok" });
    if (req.url === "/props") return json({ default_generation_settings: { n_ctx: ctx }, modalities: { vision: false } });
    if (req.url === "/v1/models") return json({ data: [{ id: "fake" }] });
    if (req.url === "/v1/chat/completions") {
      const j = JSON.parse(body);
      const last = j.messages.at(-1).content;
      const reply = last.includes("crie") && !last.startsWith("<tool_result") ? 'ok <tool name="write_file">{"path":"llama.txt","content":"via llama"}</tool>' : last.startsWith("<tool_result") ? "Concluído." : "pong-llama";
      res.setHeader("Content-Type", "text/event-stream");
      const ev = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      const mid = Math.ceil(reply.length / 2);
      ev({ choices: [{ delta: { role: "assistant" } }] });
      ev({ choices: [{ delta: { content: reply.slice(0, mid) } }] });
      ev({ choices: [{ delta: { content: reply.slice(mid) } }] });
      if (j.stream_options?.include_usage) ev({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } });
      res.write("data: [DONE]\n\n"); return res.end();
    }
    json({}, 404);
  });
}).listen(port, host);
