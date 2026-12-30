import { spawnSync } from "node:child_process";

const envPython = process.env["NEURON_PYTHON"];
const candidates = envPython ? [[envPython, []]] : process.platform === "win32" ? [["py", ["-3"]], ["python", []]] : [["python3", []], ["python", []]];
for (const [exe, prefix] of candidates) {
  const r = spawnSync(exe, [...prefix, "-m", "unittest", "discover", "-s", "tests/python"], { stdio: "inherit", windowsHide: true });
  if (!r.error) process.exit(r.status ?? 1);
}
console.error("Python 3 não encontrado. Instale Python e defina NEURON_PYTHON se o executável tiver outro nome.");
process.exit(1);
