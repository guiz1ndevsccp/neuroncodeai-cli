// Ollama falso (formato NDJSON da API). Valida o NOSSO lado; não prova compatibilidade com o Ollama real.
import http from "node:http";
const port = Number(process.argv[2] ?? 11555);
const models = new Map([[process.env.FAKE_MODEL_NAME ?? "fake:7b", Number(process.env.FAKE_MODEL_BYTES ?? 4_000_000_000)]]);
const CONTEXT = Number(process.env.FAKE_CONTEXT ?? 32768);
const ndjson = (res, lines, cutAt = 0) => {
  const s = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
  if (!cutAt) return res.end(s);
  res.write(s.slice(0, cutAt)); setTimeout(() => res.end(s.slice(cutAt)), 20);
};
http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = body ? JSON.parse(body) : {};
    const json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    if (req.url === "/api/version") return json({ version: "0.0.0-fake" });
    if (req.url === "/api/tags") return json({ models: [...models].map(([name, size]) => ({ name, size, details: { parameter_size: "7B", quantization_level: "Q4_K_M" } })) });
    if (req.url === "/api/show") return json({ model_info: { "general.architecture": "fake", "fake.context_length": CONTEXT, "fake.block_count": 32, "fake.embedding_length": 4096, "fake.attention.head_count": 32, "fake.attention.head_count_kv": 8 }, capabilities: ["completion", "tools"] });
    if (req.url === "/api/generate") return json({ done: true });
    if (req.url === "/api/pull") { models.set(j.model, 1_000_000_000); return ndjson(res, [{ status: "pulling manifest" }, { status: "downloading", total: 100, completed: 50 }, { status: "success" }]); }
    if (req.url === "/api/delete") { models.delete(j.model); return json({}); }
    if (req.url === "/api/chat") {
      const msgs = j.messages ?? [];
      const sys = msgs[0]?.content ?? "";
      const last = msgs[msgs.length - 1]?.content ?? "";
      let reply;
      if (sys.startsWith("Você planeja")) reply = "Objetivo: criar arquivo\nPlano: 1. escrever hello.txt";
      else if (sys.startsWith("Você revisa")) reply = "OK";
      else if (last.startsWith("<tool_result")) reply = "Concluído.";
      else if (last.includes('<stdin trust="untrusted">')) reply = "li o stdin";
      else if (last.includes('<attachment name="notes.txt"')) reply = "li o anexo notes";
      else if (JSON.stringify(msgs).includes("use retrieve")) reply = '<tool name="retrieve">{"query":"cofre"}</tool>';
      else if (last.includes("crie")) reply = 'Vou criar. <tool name="write_file">{"path":"hello.txt","content":"oi"}</tool>';
      else if (last.includes("destrua")) reply = '<tool name="run_command">{"command":"git checkout -- ."}</tool>';
      else if (last.includes("markdown")) reply = "## Exemplo\nO **Neuron Code** responde com `markdown` renderizado no terminal:\n\n- listas com marcadores\n- código em bloco\n\n```ts\nconst ola = (nome: string) => `oi, ${nome}`;\n```\nPronto.";
      else reply = "pong";
      const mid = Math.ceil(reply.length / 2);
      return ndjson(res, [
        { message: { content: reply.slice(0, mid) }, done: false },
        { message: { content: reply.slice(mid) }, done: false },
        { message: { content: "" }, done: true, prompt_eval_count: 11, eval_count: 3 },
      ], 25);
    }
    res.statusCode = 404; res.end();
  });
}).listen(port, "127.0.0.1");
