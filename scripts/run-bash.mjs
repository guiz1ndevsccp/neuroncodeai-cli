import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const script = process.argv[2];
if (!script) { console.error("uso: node scripts/run-bash.mjs <script.sh>"); process.exit(2); }
const candidates = [process.env["NEURON_BASH"]].filter(Boolean);
if (process.platform === "win32") candidates.push("C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe");
candidates.push("bash");
const bash = candidates.find((x) => x && (x === "bash" || existsSync(x)));
if (!bash) { console.error("Bash não encontrado. Instale Git for Windows ou defina NEURON_BASH com o caminho de bash.exe."); process.exit(1); }
const env = { ...process.env };
const toPosix = (value) => value.replace(/^([A-Za-z]):[\\/]/, (_, d) => `/${d.toLowerCase()}/`).replaceAll("\\", "/");
env["NEURON_ENTRY"] = toPosix(path.resolve("dist/src/main.js"));
const r = spawnSync(bash, [script], { cwd: process.cwd(), env, stdio: "inherit", windowsHide: true });
if (r.error) { console.error(r.error.message); process.exit(1); }
process.exit(r.status ?? 1);
