#!/usr/bin/env node
// Launcher mínimo: checa a versão do Node ANTES de carregar o resto (que depende de node:sqlite).
const [maj = 0, min = 0] = process.versions.node.split(".").map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
    console.error(`Neuron Code CLI exige Node.js >= 22.13 (encontrado ${process.versions.node}). Atualize o Node.js: https://nodejs.org`);
    process.exit(1);
}
// node:sqlite imprime um ExperimentalWarning inofensivo; os demais avisos continuam visíveis.
process.removeAllListeners("warning");
process.on("warning", (w) => { if (!/SQLite is an experimental/i.test(w.message))
    console.error(`${w.name}: ${w.message}`); });
const { main } = await import("./cli.js");
process.exitCode = await main().catch((e) => { console.error(`erro fatal: ${e.message}`); return 1; });
if (process.env["NEURON_MEM_REPORT"])
    console.error(`[mem] pico de RAM (RSS): ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`);
export {};
//# sourceMappingURL=main.js.map