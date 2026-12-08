/** Primitivas de terminal para a TUI: cores de fundo/frente por nível, largura de células, quebra e preenchimento. */
import { fg, stripAnsi } from "../terminal/Branding.js";
export const RESET = "\x1b[0m";
export { stripAnsi };
const to256 = ([r, g, b]) => {
    if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) {
        const gray = Math.round(((r - 8) / 247) * 24);
        return gray <= 0 ? 16 : gray >= 24 ? 231 : 232 + gray;
    }
    const c = (v) => Math.round((v / 255) * 5);
    return 16 + 36 * c(r) + 6 * c(g) + c(b);
};
/** Fundo: truecolor, 256 cores ou (16 cores) preto/cinza aproximado. */
export function bg(level, rgb) {
    if (level === 3)
        return `\x1b[48;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
    if (level === 2)
        return `\x1b[48;5;${to256(rgb)}m`;
    if (level === 1)
        return Math.max(...rgb) > 60 ? "\x1b[100m" : "\x1b[40m";
    return "";
}
export { fg };
/** Largura em células: 0 (combinantes), 2 (CJK/emoji), 1 (resto). */
export function cellWidth(ch) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0))
        return 0;
    if ((cp >= 0x300 && cp <= 0x36f) || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f))
        return 0;
    if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0x1f300 && cp <= 0x1faff))
        return 2;
    return 1;
}
export const textWidth = (s) => { let w = 0; for (const ch of stripAnsi(s))
    w += cellWidth(ch); return w; };
/** Corta o texto (sem ANSI) em no máximo `w` células, com reticências opcionais. */
export function truncate(s, w, ellipsis = true) {
    if (textWidth(s) <= w)
        return s;
    const max = ellipsis ? Math.max(0, w - 1) : w;
    let out = "", acc = 0;
    for (const ch of s) {
        const cw = cellWidth(ch);
        if (acc + cw > max)
            break;
        out += ch;
        acc += cw;
    }
    return out + (ellipsis ? "…" : "");
}
export const padRight = (s, w) => s + " ".repeat(Math.max(0, w - textWidth(s)));
/** Quebra por palavras em linhas de no máximo `w` células (texto puro, sem ANSI). Palavras maiores que a linha são partidas. */
export function wrapText(text, w) {
    const width = Math.max(1, w);
    const out = [];
    for (const raw of text.split("\n")) {
        if (raw === "") {
            out.push("");
            continue;
        }
        let line = "", lw = 0;
        const flush = () => { out.push(line.replace(/ +$/, "")); line = ""; lw = 0; };
        for (const word of raw.split(/(?<= )/)) {
            let ww = textWidth(word);
            if (lw + ww <= width || (lw + textWidth(word.trimEnd()) <= width)) {
                line += word;
                lw += ww;
                continue;
            }
            if (line)
                flush();
            if (ww <= width) {
                line = word;
                lw = ww;
                continue;
            }
            for (const ch of word) {
                const cw = cellWidth(ch);
                if (lw + cw > width)
                    flush();
                line += ch;
                lw += cw;
            }
            ww = 0;
        }
        out.push(line.replace(/ +$/, ""));
    }
    return out;
}
/** Quebra rígida (por célula) para o campo de entrada: preserva cada caractere e devolve o mapa índice → (linha, coluna). */
export function hardWrap(text, w) {
    const width = Math.max(1, w);
    const lines = [""];
    const starts = [];
    let col = 0;
    const chars = [...text];
    for (const ch of chars) {
        starts.push({ row: lines.length - 1, col });
        if (ch === "\n") {
            lines.push("");
            col = 0;
            continue;
        }
        const cw = cellWidth(ch);
        if (col + cw > width) {
            lines.push("");
            col = 0;
            starts[starts.length - 1] = { row: lines.length - 1, col };
        }
        lines[lines.length - 1] += ch;
        col += cw;
    }
    const end = { row: lines.length - 1, col };
    return { lines, pos: (idx) => (idx >= chars.length ? end : starts[idx]) };
}
//# sourceMappingURL=Ansi.js.map