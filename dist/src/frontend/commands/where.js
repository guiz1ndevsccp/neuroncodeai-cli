import { platform, release } from "node:os";
import { existsSync, readdirSync } from "node:fs";
import { getLayout, probeWritable, validatePathLength } from "../../backend/storage/Paths.js";
export function whereCommand() {
    const l = getLayout();
    const p = platform();
    console.log(`Sistema:      ${p} ${release()}`);
    console.log(`Pasta única:  ${l.root}\n  origem:     ${l.source}`);
    for (const [k, v] of [["Projetos", l.projetos], ["Ferramentas", l.ferramentas], ["Conversas", l.conversas], ["Memoria", l.memoria], ["PromptMaster", l.promptMaster], ["Dados", l.dados]])
        console.log(`  ${k.padEnd(13)} ${existsSync(v) ? `${readdirSync(v).length} item(ns)` : "AUSENTE"}  ${v}`);
    let bad = 0;
    const w = probeWritable(l.root);
    console.log(`Gravação:     ${w ? "FALHOU: " + w : "ok"}`);
    if (w)
        bad++;
    const len = validatePathLength(l.root + "/Projetos/nome-de-projeto-longo/src/components/arquivo-exemplo.tsx", p);
    console.log(`Caminho:      ${len ?? "comprimento ok"}`);
    if (len)
        bad++;
    if (p === "win32" || p === "darwin")
        console.log("Nomes:        o sistema de arquivos ignora maiúsculas/minúsculas: 'Projeto' e 'projeto' são o mesmo projeto");
    if (/onedrive|icloud|dropbox|google ?drive/i.test(l.root))
        console.log("Atenção:      a pasta parece sincronizada na nuvem. O banco SQLite usa journal_mode=DELETE (sem arquivos -wal), mas evite usar o Neuron em duas máquinas ao mesmo tempo.");
    for (const wn of l.warnings)
        console.log(`Aviso:        ${wn}`);
    console.log("Defina NEURON_HOME para usar outra pasta raiz.");
    return bad ? 1 : 0;
}
//# sourceMappingURL=where.js.map