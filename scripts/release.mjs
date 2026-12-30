#!/usr/bin/env node
// Uso: npm run release -- patch|minor|major|1.0.0|2.0.0-rc.1
// Atualiza package.json e src/version.ts, compila e testa; depois imprime os comandos git/npm (nada é publicado sozinho).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { nextVersion, applyVersion, npmTagFor } from "../dist/src/release/bump.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = process.argv[2];
if (!spec) { console.error("uso: npm run release -- <patch|minor|major|x.y.z[-pre]>"); process.exit(2); }
const cur = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
let next;
try { next = nextVersion(cur, spec); } catch (e) { console.error(e.message); process.exit(2); }
applyVersion(root, next);
console.log(`versão ${cur} → ${next}`);
for (const cmd of [["npm", ["run", "build"]], ["npm", ["test"]]]) {
  const r = spawnSync(cmd[0], cmd[1], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) { console.error(`falhou: ${cmd.join(" ")} — versão já alterada nos arquivos; corrija e rode de novo.`); process.exit(1); }
}
const tag = npmTagFor(next);
console.log(`\nPronto. Para publicar:\n  git add -A && git commit -m "v${next}" && git tag v${next} && git push && git push --tags\n  (o workflow release.yml publica no npm e cria a Release no GitHub)\nOu manualmente:\n  npm publish${tag === "next" ? " --tag next" : ""}\nDepois qualquer pessoa instala com:\n  npm install -g neuroncodeai-cli@${next}${tag === "latest" ? "   (ou @latest)" : `   (ou @${tag})`}`);
