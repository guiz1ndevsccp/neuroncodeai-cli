// GitHub falso: /repos/o/r/releases/latest. LATEST=1.2.3 | LATEST=none (404). Conta requisições em /_count.
import http from "node:http";
let n = 0;
http.createServer((req, res) => {
  if (req.url === "/_count") return res.end(String(n));
  n++;
  if (process.env.LATEST === "none") { res.statusCode = 404; return res.end("{}"); }
  if (!req.headers["user-agent"]) { res.statusCode = 403; return res.end("{}"); }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ tag_name: `v${process.env.LATEST ?? "9.9.9"}`, html_url: "https://github.com/o/r/releases/tag/x" }));
}).listen(Number(process.argv[2]), "127.0.0.1");
