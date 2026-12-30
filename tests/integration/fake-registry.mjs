#!/usr/bin/env node
// Registro npm falso (HTTP) que serve os .tgz de um diretório. O cliente npm REAL conversa com ele.
// Uso: node fake-registry.mjs <porta> <diretório-com-tgz> ; dist-tags.json no diretório: {"neuroncodeai-cli":{"latest":"1.0.0","next":"1.0.1-rc.1"}}
import http from "node:http";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";

const [port, dir] = [Number(process.argv[2]), process.argv[3]];
function packageJsonFromTarGz(buf) {
  const tar = gunzipSync(buf);
  for (let offset = 0; offset + 512 <= tar.length;) {
    const name = tar.toString("utf8", offset, offset + 100).replace(/\0.*$/, "");
    if (!name) break;
    const sizeText = tar.toString("utf8", offset + 124, offset + 136).replace(/\0.*$/, "").trim();
    const size = Number.parseInt(sizeText || "0", 8);
    const body = offset + 512;
    if (name === "package/package.json") return JSON.parse(tar.toString("utf8", body, body + size));
    offset = body + Math.ceil(size / 512) * 512;
  }
  throw new Error("package/package.json não encontrado no tarball");
}
const pkgs = {};
for (const f of readdirSync(dir).filter((x) => x.endsWith(".tgz"))) {
  const buf = readFileSync(join(dir, f));
  const pj = packageJsonFromTarGz(buf);
  const short = pj.name.replace(/^@[^/]+\//, "");
  const p = (pkgs[pj.name] ??= { name: pj.name, versions: {}, "dist-tags": {}, file: {} });
  p.versions[pj.version] = { ...pj, _id: `${pj.name}@${pj.version}`, dist: {
    tarball: `http://127.0.0.1:${port}/${pj.name}/-/${short}-${pj.version}.tgz`,
    shasum: createHash("sha1").update(buf).digest("hex"), integrity: "sha512-" + createHash("sha512").update(buf).digest("base64") } };
  p.file[`${short}-${pj.version}.tgz`] = buf;
}
const tagsFile = join(dir, "dist-tags.json");
const tags = existsSync(tagsFile) ? JSON.parse(readFileSync(tagsFile, "utf8")) : {};
for (const [name, p] of Object.entries(pkgs)) {
  p["dist-tags"] = tags[name] ?? { latest: Object.keys(p.versions).sort().at(-1) };
}
http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\//, "");
  const m = /^(.+?)\/-\/(.+\.tgz)$/.exec(url);
  if (m && pkgs[m[1]]?.file[m[2]]) { res.setHeader("Content-Type", "application/octet-stream"); return res.end(pkgs[m[1]].file[m[2]]); }
  const latest = /^(.+)\/latest$/.exec(url);
  if (latest && pkgs[latest[1]]) {
    const p = pkgs[latest[1]], version = p["dist-tags"].latest;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(p.versions[version] ?? { error: "No latest version" }));
  }
  const p = pkgs[url];
  if (p) { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ name: p.name, "dist-tags": p["dist-tags"], versions: p.versions })); }
  res.statusCode = 404; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ error: "Not found" }));
}).listen(port, "127.0.0.1");
