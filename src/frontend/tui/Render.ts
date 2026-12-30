/** Renderização pura da TUI: recebe o estado (View) e o tamanho do terminal e devolve as linhas já pintadas (fundo preto) + posição do cursor. */
import { BRAND_BLUE, CODE_ROWS, NEURON_ROWS, type ColorLevel, type RGB } from "../terminal/Branding.js";
import { hardWrap, textWidth, truncate, wrapText } from "./Ansi.js";
import { renderMarkdown } from "./Markdown.js";
import { Paint, paletteFor } from "./Style.js";

export type Block =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; name: string; summary: string; status: "run" | "ok" | "fail" }
  | { kind: "note"; text: string; tone: "dim" | "warn" | "err" | "ok" }
  | { kind: "system"; text: string }
  | { kind: "phase"; text: string }
  | { kind: "meta"; text: string };

export interface MenuItem { label: string; hint: string; insert: string }
export interface StatusInfo { agent: string; model: string | null; ctxEffective: number | null; ctxMax: number | null; ctxUsed: number; workspace: string; tokensToday: number; remote: boolean }
export interface View {
  blocks: Block[]; input: string; cursor: number;
  menu: MenuItem[]; menuSel: number; menuTitle: string;
  busy: { since: number; frame: number; label: string } | null;
  askLabel: string | null; scroll: number; status: StatusInfo; theme: string; version: string;
  hint: string | null; tip: string; now: number; home: string;
}
export interface Frame { lines: string[]; cursor: { row: number; col: number } | null; maxScroll: number; pageRows: number; total: number }

export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** 1010000 → "1M"; 262144 → "256K"; 16384 → "16K". */
export function fmtCtx(n: number | null): string {
  if (!n) return "?";
  if (n >= 900_000) { const m = Math.round(n / 100_000) / 10; return `${m}M`; }
  return `${Math.round(n / 1024)}K`;
}
export const fmtTokens = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(1)}K` : String(n));
const homeRel = (p: string, home: string): string => (home && p.startsWith(home) ? "~" + p.slice(home.length) : p);
const STAR_WHITE: RGB = [225, 232, 255];
const STAR_YELLOW: RGB = [255, 215, 90];
const STAR_PURPLE: RGB = [180, 110, 255];
const CONSTELLATION_LINE: RGB = [85, 96, 120];
const COMET_GRAY: RGB = [142, 148, 162];
type SkyPoint = readonly [x: number, y: number];
const CONSTELLATIONS: readonly (readonly SkyPoint[])[] = [
  [[0.08, 0], [0.15, 2], [0.23, 1], [0.31, 4], [0.39, 3]],
  [[0.63, 1], [0.71, 3], [0.79, 2], [0.87, 4], [0.94, 1]],
];

function starRow(row: number, cols: number, paint: Paint): string {
  const cells = Array.from({ length: cols }, () => " ");
  for (const constellation of CONSTELLATIONS) {
    const points = constellation.map(([x, y]) => [Math.round(x * (cols - 1)), y] as const);
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!;
      if (row < Math.min(y0, y1) || row > Math.max(y0, y1)) continue;
      const progress = y0 === y1 ? 0 : (row - y0) / (y1 - y0);
      const x = Math.round(x0 + progress * (x1 - x0));
      const line = y0 === y1 ? "─" : (x1 - x0) * (y1 - y0) > 0 ? "╲" : "╱";
      if (x > 0 && x < cols - 1) cells[x] = paint.c(CONSTELLATION_LINE, line);
    }
    for (const [x, y] of points) {
      if (y === row && x > 0 && x < cols - 1) cells[x] = paint.c(STAR_WHITE, "✦");
    }
  }
  for (let x = 2; x < cols - 2; x++) {
    const seed = (Math.imul(x + 1, 374761393) ^ Math.imul(row + 1, 668265263)) >>> 0;
    if (seed % 131 === 0) cells[x] = paint.c(STAR_WHITE, "·");
  }
  if (row % 7 === 2 && cols > 8) {
    const x = Math.max(2, Math.min(cols - 5, Math.floor(cols / 2) - 1));
    cells[x] = paint.c(COMET_GRAY, "·");
    cells[x + 1] = paint.c(COMET_GRAY, "·");
    cells[x + 2] = paint.c(COMET_GRAY, "•");
  }
  if (row % 9 === 3 && cols > 8) {
    const x = 2 + ((row * 17) % (cols - 6));
    cells[x] = paint.c(STAR_YELLOW, "·");
    cells[x + 1] = paint.c(STAR_YELLOW, "─");
    cells[x + 2] = paint.c(STAR_YELLOW, "✦");
  }
  if (row % 11 === 5 && cols > 8) {
    const x = 2 + ((row * 13) % (cols - 6));
    cells[x] = paint.c(STAR_PURPLE, "•");
    cells[x + 1] = paint.c(STAR_PURPLE, "─");
    cells[x + 2] = paint.c(STAR_PURPLE, "•");
  }
  return paint.row(cells.join(""), cols);
}

/** Wordmark em pixels (half-blocks ▀▄█): 3 linhas, sem caracteres de moldura — nítido em qualquer fonte. */
const PX: Record<string, string[]> = {
  N: ["#...#", "##..#", "#.#.#", "#.#.#", "#..##", "#...#"],
  E: ["#####", "#....", "####.", "#....", "#....", "#####"],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  R: ["####.", "#...#", "#...#", "####.", "#..#.", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", ".###."],
  C: [".####", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "####."],
  "2": ["#####", "#...#", "....#", "..##.", ".#...", "#####"],
  "0": [".###.", "#...#", "#.#.#", "#.#.#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", "#...."],
};
export function pixelWord(w: string): string[] {
  const rows = ["", "", ""];
  [...w].forEach((ch, i) => {
    const g = PX[ch]!;
    for (let r = 0; r < 3; r++) {
      let s = "";
      for (let x = 0; x < 5; x++) { const t = g[r * 2]![x] === "#", b = g[r * 2 + 1]![x] === "#"; s += t && b ? "█" : t ? "▀" : b ? "▄" : " "; }
      rows[r] += s + (i < w.length - 1 ? " " : "");
    }
  });
  return rows;
}
export const LOGO_ROWS: string[] = (() => { const a = pixelWord("NEURON"), b = pixelWord("CODE"); return a.map((r, i) => `${r}   ${b[i]}`); })();
export const LOGO_WIDTH = Math.max(...LOGO_ROWS.map((r) => [...r].length));
const LARGE_LOGO_ROWS = NEURON_ROWS.map((r, i) => `${r}   ${CODE_ROWS[i]}`);

const NEW_YEAR_COLORS: RGB[] = [[255, 215, 90], [255, 95, 95], [180, 110, 255], [0, 220, 255]];

function newYearRows(cols: number, paint: Paint): string[] {
  const year = pixelWord("2027");
  const width = Math.max(...year.map(textWidth));
  const pad = Math.max(0, Math.floor((cols - width) / 2));
  return year.map((row) => paint.row(" ".repeat(pad) + paint.bold(paint.c([255, 215, 90] as RGB, row)), cols));
}

function userBlock(text: string, inner: number, paint: Paint): string[] {
  const out = [""];
  const w = inner - 3;
  const lines = text.split("\n").flatMap((l) => wrapText(l, w));
  out.push(paint.accent("▌") + paint.on(paint.p.panel, "", inner - 1));
  for (const l of lines) out.push(paint.accent("▌") + paint.on(paint.p.panel, "  " + l, inner - 1));
  out.push(paint.accent("▌") + paint.on(paint.p.panel, "", inner - 1));
  return out;
}

function blockLines(b: Block, inner: number, paint: Paint, prevKind: string | null): string[] {
  switch (b.kind) {
    case "user": return userBlock(b.text, inner, paint);
    case "assistant": return ["", ...renderMarkdown(b.text.replace(/^\s+/, ""), inner - 2, paint).map((l) => "  " + l)];
    case "tool": {
      const mark = b.status === "run" ? paint.accent("●") : b.status === "ok" ? paint.ok("✓") : paint.err("✗");
      const head = `  ${mark} ${paint.muted(b.name)} ${paint.faint(truncate(b.summary.replace(/\s+/g, " "), Math.max(10, inner - b.name.length - 8)))}`;
      return prevKind === "tool" ? [head] : ["", head];
    }
    case "note": {
      const f = (x: string): string => (b.tone === "warn" ? paint.warn(x) : b.tone === "err" ? paint.err(x) : b.tone === "ok" ? paint.ok(x) : paint.muted(x));
      const icon = b.tone === "warn" ? "▲" : b.tone === "err" ? "✗" : b.tone === "ok" ? "✓" : "·";
      const ls = b.text.split("\n").flatMap((l) => wrapText(l, inner - 4));
      const rowsOut = ls.map((l, i) => `  ${i === 0 ? f(icon) : " "} ${f(l)}`);
      return prevKind === "tool" || prevKind === "note" ? rowsOut : ["", ...rowsOut];
    }
    case "system": {
      const ls = b.text.split("\n").flatMap((l) => (l === "" ? [""] : wrapText(l, inner - 4)));
      return ["", ...ls.map((l) => `  ${paint.faint("│")} ${paint.c(paint.p.text, l)}`)];
    }
    case "phase": return ["", `  ${paint.accent("──")} ${paint.bold(paint.accent(b.text))}`];
    case "meta": return [`  ${paint.accent("▣")} ${paint.faint(b.text)}`];
  }
}

export function renderFrame(v: View, cols: number, rows: number, level: ColorLevel): Frame {
  const paint = new Paint(level, paletteFor(v.theme));
  const p = paint.p;
  const blank = paint.blank(cols);
  const lines: string[] = [];
  let cursor: Frame["cursor"] = null;

  if (cols < 30 || rows < 8) {
    const msg = ["Terminal muito pequeno", "(mín. 30×8)"];
    return { lines: Array.from({ length: rows }, (_, i) => paint.row(msg[i - Math.floor(rows / 2) + 1] ? "  " + msg[i - Math.floor(rows / 2) + 1] : "", cols)), cursor: null, maxScroll: 0, pageRows: 1, total: 0 };
  }
  const home = v.blocks.length === 0 && !v.busy;
  const gutter = Math.max(2, Math.floor((cols - 112) / 2));
  const inner = cols - gutter * 2;
  const boxW = home ? Math.min(inner, 84) : inner;
  const boxLeft = home ? Math.floor((cols - boxW) / 2) : gutter;
  const st = v.status;

  // ---- caixa de entrada ----
  const textW = boxW - 4;
  const hw = hardWrap(v.input, textW);
  const maxInputRows = Math.max(1, Math.min(8, Math.floor(rows / 3)));
  let visible = hw.lines;
  const cpos = hw.pos(v.cursor);
  let first = 0;
  if (visible.length > maxInputRows) { first = Math.min(Math.max(0, cpos.row - maxInputRows + 1), visible.length - maxInputRows); visible = visible.slice(first, first + maxInputRows); }
  const ctxTxt = st.ctxEffective ? `ctx ${fmtCtx(st.ctxEffective)}${st.ctxMax && st.ctxMax > st.ctxEffective ? "/" + fmtCtx(st.ctxMax) : ""}` : "";
  const agent = st.agent.charAt(0).toUpperCase() + st.agent.slice(1);
  const metaLeft = v.askLabel
    ? paint.warn(v.askLabel) + paint.faint("   s = sim · n = não · esc nega")
    : `${paint.bold(paint.accent(agent))} ${paint.faint("·")} ${paint.c(p.text, st.model ?? "sem modelo")}${st.remote ? paint.faint(" · remoto") : ""}${ctxTxt ? " " + paint.faint("·") + " " + paint.muted(ctxTxt) : ""}`;
  const hintsRight = v.menu.length ? "" : v.askLabel ? "" : v.input ? paint.faint("enter envia") : paint.faint("/ comandos  @ arquivos");
  const bar = paint.accent("▌");
  const boxRow = (inside: string): string => " ".repeat(boxLeft) + bar + paint.on(p.panel, inside, boxW - 1);
  const box: string[] = [boxRow("")];
  const empty = v.input === "";
  for (let i = 0; i < visible.length; i++) {
    const ph = empty && i === 0 && !v.askLabel ? paint.faint(truncate(home ? "Pergunte qualquer coisa… \"Qual é a stack deste projeto?\"" : "Pergunte qualquer coisa… ou digite / para ver os comandos", textW)) : visible[i]!;
    box.push(boxRow("  " + ph));
  }
  box.push(boxRow(""));
  const leftW = textWidth(metaLeft), rightW = textWidth(hintsRight);
  const metaLine = leftW + rightW + 6 <= boxW ? metaLeft + " ".repeat(boxW - 1 - 2 - leftW - rightW - 1) + hintsRight : truncate(metaLeft, boxW - 4, true);
  box.push(boxRow("  " + metaLine));
  box.push(boxRow(""));
  const boxHeight = box.length;
  const cursorInBox = { row: 1 + (cpos.row - first), col: boxLeft + 1 + 2 + cpos.col };

  // ---- tela inicial: posição fixa (não "pula" quando o menu abre) ----
  const homeLogoRows = cols >= 96 && rows >= 24 ? LARGE_LOGO_ROWS : LOGO_ROWS;
  const homeLogoWidth = Math.max(...homeLogoRows.map(textWidth));
  const wide = cols >= homeLogoWidth + 6 && rows >= 20;
  const logoH = wide ? homeLogoRows.length : 1;
  const newYearH = home ? (cols >= 58 ? 3 : 3) : 0;
  const homeTop = Math.max(1, Math.floor((rows - (logoH + newYearH + 3 + boxHeight + 1)) / 2) - 1);
  const homeBelow = rows - (homeTop + logoH + newYearH + 3 + boxHeight) - 2; // linhas livres sob a caixa (rodapé de 1 linha + folga)

  // ---- menu (prévia de comandos / arquivos) ----
  const menuRows: string[] = [];
  if (v.menu.length) {
    const maxItems = home
      ? Math.max(5, Math.min(8, homeBelow - 2))
      : Math.max(3, Math.min(8, rows - boxHeight - 8));
    const total = v.menu.length;
    let start = 0;
    if (total > maxItems) start = Math.min(Math.max(0, v.menuSel - Math.floor(maxItems / 2)), total - maxItems);
    const slice = v.menu.slice(start, start + maxItems);
    const labelW = Math.min(30, Math.max(...slice.map((m) => textWidth(m.label))) + 2);
    const mw = boxW;
    const mrow = (s: string, sel: boolean): string => " ".repeat(boxLeft) + paint.on(sel ? p.panel2 : p.panel, s, mw);
    menuRows.push(mrow(" " + paint.faint(v.menuTitle) + (total > maxItems ? paint.faint(`  ${v.menuSel + 1}/${total}`) : ""), false));
    slice.forEach((m, i) => {
      const sel = start + i === v.menuSel;
      const lab = truncate(m.label, labelW - 1);
      const desc = truncate(m.hint, Math.max(8, mw - labelW - 4));
      const body = sel
        ? paint.accent("›") + " " + paint.bold(paint.accent(lab)) + " ".repeat(Math.max(1, labelW - textWidth(lab))) + paint.c(p.text, desc)
        : "  " + paint.c(p.text, lab) + " ".repeat(Math.max(1, labelW - textWidth(lab))) + paint.muted(desc);
      menuRows.push(mrow(" " + body, sel));
    });
    menuRows.push(mrow(" " + paint.faint(truncate("↑↓ navegar  ·  tab completa  ·  enter seleciona  ·  esc fecha", mw - 2)), false));
  }

  // ---- tela inicial ----
  if (home) {
    const logo = wide
      ? homeLogoRows.map((r, i) => {
          const pad = Math.floor((cols - homeLogoWidth) / 2);
          const left = i % 2 === 0 ? "✦ ░▒▓██▓▒░  " : "·  ▓██▓░  ✦ ";
          const right = i % 2 === 0 ? "  ░▒▓██▓▒░ ✦" : " ✦  ▓██▓░  ·";
          const burstLeft = pad >= left.length ? left : i % 2 === 0 ? " ✦ " : " · ";
          const burstRight = pad >= right.length ? right : i % 2 === 0 ? " ✦ " : " · ";
          return paint.c(NEW_YEAR_COLORS[i % NEW_YEAR_COLORS.length]!, burstLeft) +
            " ".repeat(Math.max(0, pad - burstLeft.length)) +
            paint.bold(paint.c(BRAND_BLUE, r)) +
            " ".repeat(Math.max(0, pad - burstRight.length)) +
            paint.c(NEW_YEAR_COLORS[(i + 2) % NEW_YEAR_COLORS.length]!, burstRight);
        })
      : (() => { const s = "✦ ◆ N E U R O N   C O D E ◆ ✦"; return [" ".repeat(Math.max(0, Math.floor((cols - s.length) / 2))) + paint.c(NEW_YEAR_COLORS[1]!, "✦ ") + paint.bold(paint.c(BRAND_BLUE, "◆ N E U R O N   C O D E")) + paint.c(NEW_YEAR_COLORS[3]!, " ✦")]; })();
    const hintTxt = truncate("@ arquivos  ! comando  # memória  / comandos", boxW);
    const hintsRow = " ".repeat(boxLeft) + " ".repeat(Math.max(0, boxW - textWidth(hintTxt))) + paint.faint(hintTxt);
    const belowBox = menuRows.length ? menuRows : [hintsRow];
    for (let i = 0; i < homeTop; i++) lines.push(starRow(i, cols, paint));
    lines.push(...logo.map((l) => paint.row(l, cols)));
    lines.push(...newYearRows(cols, paint));
    const credit = "Desenvolvido por @guiz1ndevsccp";
    lines.push(paint.row(" ".repeat(Math.max(0, Math.floor((cols - textWidth(credit)) / 2))) + paint.faint(credit), cols));
    lines.push(starRow(lines.length, cols, paint));
    const boxTop = lines.length;
    for (const b of box) lines.push(paint.row(b, cols));
    for (const m of belowBox) lines.push(paint.row(m, cols));
    if (!v.menu.length) {
      const tipRow = rows - 3;
      while (lines.length < tipRow) { lines.push(starRow(lines.length, cols, paint)); }
      if (lines.length === tipRow) {
        const tip = v.hint ? `${paint.warn("▲")} ${paint.warn(truncate(v.hint, cols - 10))}` : `${paint.warn("●")} ${paint.warn("Dica")} ${paint.muted(truncate(v.tip, cols - 14))}`;
        lines.push(paint.row(" ".repeat(boxLeft) + tip, cols));
      }
    }
    while (lines.length < rows - 1) { lines.push(starRow(lines.length, cols, paint)); }
    const left = paint.muted(truncate(homeRel(st.workspace, v.home), cols - 14));
    const right = paint.faint(v.version);
    lines.push(paint.row(" " + left + " ".repeat(Math.max(1, cols - 2 - textWidth(left) - textWidth(right))) + right, cols));
    cursor = { row: boxTop + cursorInBox.row + 1, col: cursorInBox.col + 1 };
    return { lines: lines.slice(0, rows), cursor, maxScroll: 0, pageRows: 1, total: 0 };
  }

  // ---- conversa ----
  const footerH = 1;
  const spinnerH = v.busy || v.hint ? 2 : 1;
  const chatH = Math.max(1, rows - boxHeight - menuRows.length - footerH - spinnerH);
  const all: string[] = [];
  let prev: string | null = null;
  for (const b of v.blocks) { all.push(...blockLines(b, inner, paint, prev).map((l) => " ".repeat(gutter) + l)); prev = b.kind; }
  const maxScroll = Math.max(0, all.length - chatH);
  const scroll = Math.min(Math.max(0, v.scroll), maxScroll);
  const end = all.length - scroll, startIdx = Math.max(0, end - chatH);
  const view = all.slice(startIdx, end);
  for (let i = 0; i < chatH - view.length; i++) lines.push(blank);
  for (const l of view) lines.push(paint.row(l, cols));
  if (scroll > 0) lines[lines.length - 1] = paint.row(" ".repeat(gutter) + paint.faint(`↓ ${scroll} linha(s) abaixo — end volta ao fim`), cols);

  // linha de atividade
  if (v.busy) {
    const secs = Math.max(0, Math.floor((v.now - v.busy.since) / 1000));
    lines.push(blank);
    lines.push(paint.row(" ".repeat(gutter) + "  " + paint.accent(SPINNER[v.busy.frame % SPINNER.length]!) + " " + paint.muted(v.busy.label) + paint.faint(`  ${secs}s  ·  esc interrompe`), cols));
  } else if (v.hint) { lines.push(blank); lines.push(paint.row(" ".repeat(gutter) + "  " + paint.warn(v.hint), cols)); }
  else lines.push(blank);

  if (menuRows.length) for (const m of menuRows) lines.push(paint.row(m, cols));
  const boxTop = lines.length;
  for (const b of box) lines.push(paint.row(b, cols));

  const used = st.ctxEffective ? Math.min(100, Math.round((st.ctxUsed / st.ctxEffective) * 100)) : 0;
  const left = paint.muted(truncate(homeRel(st.workspace, v.home), Math.floor(cols / 2)));
  const rightTxt = `${used}% ctx  ·  ${fmtTokens(st.tokensToday)} tokens hoje`;
  const avail = cols - gutter * 2;
  const fits = textWidth(left) + rightTxt.length + 2 <= avail;
  const right = fits ? paint.faint(rightTxt) : "";
  lines.push(paint.row(" ".repeat(gutter) + (fits ? left : paint.muted(truncate(homeRel(st.workspace, v.home), avail))) + " ".repeat(Math.max(0, avail - (fits ? textWidth(left) : Math.min(avail, textWidth(homeRel(st.workspace, v.home)))) - textWidth(right))) + right, cols));
  cursor = { row: boxTop + cursorInBox.row + 1, col: cursorInBox.col + 1 };
  return { lines: lines.slice(0, rows), cursor, maxScroll, pageRows: Math.max(1, chatH - 2), total: all.length };
}
