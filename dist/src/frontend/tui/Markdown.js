/** Markdown "leve" para o terminal: títulos, listas, citações, `código`, **negrito** e blocos ```cercados```. Sem dependências. */
import { cellWidth, padRight, textWidth, wrapText } from "./Ansi.js";
import { bg, fg } from "./Ansi.js";
function inline(line) {
    const out = [];
    const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let last = 0;
    for (const m of line.matchAll(re)) {
        if (m.index > last)
            out.push({ t: line.slice(last, m.index), s: "n" });
        const tok = m[0];
        out.push(tok.startsWith("`") ? { t: tok.slice(1, -1), s: "c" } : { t: tok.slice(2, -2), s: "b" });
        last = m.index + tok.length;
    }
    if (last < line.length)
        out.push({ t: line.slice(last), s: "n" });
    return out;
}
/** Quebra uma linha lógica (com estilos inline) em linhas visuais de no máximo `w` células. */
function wrapInline(segs, w, paint, indent, first) {
    const atoms = [];
    for (const sg of segs)
        for (const part of sg.t.split(/(?<= )/))
            if (part)
                atoms.push({ t: part, s: sg.s });
    const styled = (a) => a.s === "b" ? paint.bold(a.t) : a.s === "c" ? paint.c(paint.p.code, a.t) : a.t;
    const lines = [];
    let cur = first, cw = textWidth(first);
    const room = () => w;
    for (const a of atoms) {
        const aw = textWidth(a.t);
        if (cw + textWidth(a.t.trimEnd()) > room() && cw > textWidth(lines.length ? indent : first)) {
            lines.push(cur.replace(/ +$/, ""));
            cur = indent;
            cw = textWidth(indent);
        }
        if (aw > room() - cw && textWidth(a.t.trimEnd()) > room() - textWidth(indent)) { // palavra gigante: parte por célula
            for (const ch of a.t) {
                const x = cellWidth(ch);
                if (cw + x > room()) {
                    lines.push(cur);
                    cur = indent;
                    cw = textWidth(indent);
                }
                cur += a.s === "c" ? paint.c(paint.p.code, ch) : ch;
                cw += x;
            }
            continue;
        }
        cur += styled(a);
        cw += aw;
    }
    lines.push(cur.replace(/ +$/, ""));
    return lines;
}
export function renderMarkdown(text, width, paint) {
    const out = [];
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    let code = null, lang = "";
    const codeLine = (s) => {
        const body = " " + s;
        return bg(paint.level, paint.p.panel) + fg(paint.level, paint.p.text) + padRight(body, width) + bg(paint.level, paint.p.base);
    };
    for (const raw of lines) {
        const fence = /^\s*```\s*([\w+#.-]*)\s*$/.exec(raw);
        if (fence) {
            if (code === null) {
                code = [];
                lang = fence[1] ?? "";
                out.push(codeLine(lang ? paint.faint(lang) : ""));
            }
            else {
                for (const c of code)
                    for (const piece of wrapText(c.replace(/\t/g, "  "), width - 2))
                        out.push(codeLine(piece));
                out.push(codeLine(""));
                code = null;
            }
            continue;
        }
        if (code) {
            code.push(raw);
            continue;
        }
        if (!raw.trim()) {
            out.push("");
            continue;
        }
        const h = /^(#{1,6})\s+(.*)$/.exec(raw);
        if (h) {
            for (const l of wrapText(h[2], width))
                out.push(paint.bold(paint.accent(l)));
            continue;
        }
        const q = /^>\s?(.*)$/.exec(raw);
        if (q) {
            for (const l of wrapInline(inline(q[1]), width - 2, paint, "", ""))
                out.push(paint.faint("▎ ") + paint.muted(l));
            continue;
        }
        const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(raw);
        if (li) {
            const pad = " ".repeat(Math.min(6, li[1].length)), marker = /\d/.test(li[2]) ? li[2] : "•";
            const first = pad + paint.accent(marker) + " ";
            out.push(...wrapInline(inline(li[3]), width, paint, " ".repeat(pad.length + marker.length + 1), first));
            continue;
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) {
            out.push(paint.faint("─".repeat(Math.min(width, 40))));
            continue;
        }
        out.push(...wrapInline(inline(raw), width, paint, "", ""));
    }
    if (code) {
        for (const c of code)
            for (const piece of wrapText(c, width - 2))
                out.push(codeLine(piece));
        out.push(codeLine(""));
    }
    return out;
}
//# sourceMappingURL=Markdown.js.map