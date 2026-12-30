/** Menus de prévia da TUI: comandos de barra (/) e arquivos (@). Funções puras, testáveis. */
import { COMMANDS, makeCompleter } from "../session/SlashCommands.js";
/** `q` é o que foi digitado depois da barra. Ordem: exato, prefixo do nome, prefixo de alias, contém no nome/descrição. */
export function slashMenu(q, commands = COMMANDS) {
    const ql = q.toLowerCase();
    const scored = commands.map((c, i) => {
        const names = [c.name, ...(c.aliases ?? [])];
        let score = -1;
        if (!ql)
            score = 2;
        else if (c.name === ql)
            score = 0;
        else if (c.name.startsWith(ql))
            score = 1;
        else if (names.some((n) => n.startsWith(ql)))
            score = 2;
        else if (c.name.includes(ql))
            score = 3;
        else if (c.desc.toLowerCase().includes(ql))
            score = 4; // só aparece se nada casar pelo nome
        const viaAlias = ql && !c.name.startsWith(ql) ? (c.aliases ?? []).find((a) => a.startsWith(ql)) : undefined;
        return { c, i, score, viaAlias };
    }).filter((x) => x.score >= 0).sort((a, b) => a.score - b.score || a.i - b.i);
    const byName = scored.filter((x) => x.score < 4);
    return (byName.length ? byName : scored).map(({ c, viaAlias }) => ({
        label: `/${c.name}${c.args ? " " + c.args : ""}`,
        hint: viaAlias ? `${c.desc}  (alias /${viaAlias})` : c.desc,
        insert: `/${c.name}${c.args ? " " : ""}`,
    }));
}
export const exactSlashTakesNoArgs = (insert, commands = COMMANDS) => {
    const c = commands.find((x) => `/${x.name}` === insert.trim());
    return !!c && !c.args;
};
/** Fragmento @arquivo antes do cursor → sugestões do workspace. Devolve também o trecho a substituir. */
export function fileMenu(beforeCursor, root) {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(beforeCursor);
    if (!m)
        return null;
    const [hits, frag] = makeCompleter(() => root)(beforeCursor);
    if (!hits.length)
        return { items: [], fragment: "@" + m[1] };
    void frag;
    return { fragment: "@" + m[1], items: hits.map((h) => ({ label: h, hint: h.endsWith("/") ? "pasta" : "arquivo", insert: h })) };
}
//# sourceMappingURL=Menus.js.map