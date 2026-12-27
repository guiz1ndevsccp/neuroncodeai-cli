/** Identidade visual do Neuron Code: wordmark azul, tema, créditos e linha de status (estilo OpenCode). */
export const CREATOR = "guiz1ndevsccp";
export const PRODUCT = "Neuron Code";
export const BRAND_BLUE: RGB = [67, 143, 255];

export type ColorLevel = 0 | 1 | 2 | 3; // nenhuma, 16 cores, 256 cores, truecolor
export type RGB = readonly [number, number, number];

export interface Env { [k: string]: string | undefined }

export function detectColor(env: Env, isTTY: boolean, platform: NodeJS.Platform = process.platform): ColorLevel {
  const f = env["FORCE_COLOR"];
  if (f !== undefined && f !== "") { const n = Number(f); if (n === 0 || f === "false") return 0; if (n >= 1 && n <= 3) return n as ColorLevel; return 1; }
  if (!isTTY || env["NO_COLOR"] !== undefined || env["TERM"] === "dumb") return 0;
  const ct = (env["COLORTERM"] ?? "").toLowerCase();
  if (ct === "truecolor" || ct === "24bit" || env["WT_SESSION"] || env["TERM_PROGRAM"] === "vscode" || env["TERM_PROGRAM"] === "iTerm.app") return 3;
  if (/256color/.test(env["TERM"] ?? "") || env["TERM_PROGRAM"] === "Apple_Terminal") return 2;
  return platform === "win32" ? 2 : 1;
}

export const THEMES: Record<string, { label: string; stops: RGB[]; accent: RGB }> = {
  neon: { label: "Neon (ciano → azul → violeta)", stops: [[0, 229, 255], [41, 121, 255], [156, 99, 255]], accent: [0, 229, 255] },
  aurora: { label: "Aurora (verde → ciano → índigo)", stops: [[0, 255, 170], [0, 200, 255], [120, 120, 255]], accent: [0, 255, 170] },
  sunset: { label: "Sunset (âmbar → coral → magenta)", stops: [[255, 200, 0], [255, 95, 95], [200, 60, 255]], accent: [255, 160, 60] },
  mono: { label: "Mono (branco → cinza)", stops: [[255, 255, 255], [150, 150, 150]], accent: [255, 255, 255] },
};
export const themeNames = (): string[] => Object.keys(THEMES);

const lerp = (a: number, b: number, t: number): number => Math.round(a + (b - a) * t);
export function colorAt(stops: readonly RGB[], t: number): RGB {
  if (stops.length === 1) return stops[0]!;
  const x = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2), f = x - i;
  const a = stops[i]!, b = stops[i + 1]!;
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
}

const to256 = ([r, g, b]: RGB): number => {
  if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) { const gray = Math.round(((r - 8) / 247) * 24); return gray <= 0 ? 16 : gray >= 24 ? 231 : 232 + gray; }
  const c = (v: number): number => Math.round((v / 255) * 5);
  return 16 + 36 * c(r) + 6 * c(g) + c(b);
};
const to16 = ([r, g, b]: RGB): number => {
  const bright = Math.max(r, g, b) > 170;
  const code = (r > 127 ? 1 : 0) | (g > 127 ? 2 : 0) | (b > 127 ? 4 : 0);
  const base = code === 0 ? (bright ? 7 : 0) : code; // preto-ish vira branco/cinza em fundo escuro
  return (bright ? 90 : 30) + base;
};
export function fg(level: ColorLevel, rgb: RGB): string {
  if (level === 3) return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
  if (level === 2) return `\x1b[38;5;${to256(rgb)}m`;
  if (level === 1) return `\x1b[${to16(rgb)}m`;
  return "";
}
const RESET = "\x1b[0m";

export const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, "");

/** Degradê por coluna (mesma coluna = mesma cor), com leve deslocamento por linha. */
export function gradientLines(lines: string[], stops: readonly RGB[], level: ColorLevel): string[] {
  if (level === 0) return lines;
  const width = Math.max(...lines.map((l) => [...l].length), 1);
  return lines.map((line, row) => {
    let out = "", last = "";
    [...line].forEach((ch, x) => {
      if (ch === " ") { out += ch; return; }
      const c = fg(level, colorAt(stops, (x + row * 1.5) / (width + 8)));
      if (c !== last) { out += c; last = c; }
      out += ch;
    });
    return out + RESET;
  });
}

// ---- Wordmark "ANSI Shadow" ---------------------------------------------------------------
const G: Record<string, string[]> = {
  N: ["███╗   ██╗", "████╗  ██║", "██╔██╗ ██║", "██║╚██╗██║", "██║ ╚████║", "╚═╝  ╚═══╝"],
  E: ["███████╗", "██╔════╝", "█████╗  ", "██╔══╝  ", "███████╗", "╚══════╝"],
  U: ["██╗   ██╗", "██║   ██║", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "],
  R: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔══██╗", "██║  ██║", "╚═╝  ╚═╝"],
  O: [" ██████╗ ", "██╔═══██╗", "██║   ██║", "██║   ██║", "╚██████╔╝", " ╚═════╝ "],
  C: [" ██████╗", "██╔════╝", "██║     ", "██║     ", "╚██████╗", " ╚═════╝"],
  D: ["██████╗ ", "██╔══██╗", "██║  ██║", "██║  ██║", "██████╔╝", "╚═════╝ "],
};
export const GLYPHS = G;
export const word = (w: string): string[] => Array.from({ length: 6 }, (_, r) => [...w].map((ch) => G[ch]![r]!).join(""));
export const NEURON_ROWS = word("NEURON");
export const CODE_ROWS = word("CODE");

export const toAscii = (s: string): string => s.replace(/█/g, "#").replace(/[╗╔╝╚]/g, "+").replace(/║/g, "|").replace(/═/g, "=").replace(/[┃│]/g, "|").replace(/❯/g, ">").replace(/[·•]/g, "-").replace(/→/g, "->").replace(/◆/g, "*");

const FESTIVE: RGB[] = [[255, 215, 0], [255, 80, 120], [120, 90, 255], [0, 220, 255]];
const YEAR = [
  "██████╗  ██████╗ ██████╗ ███████╗",
  "╚════██╗██╔═████╗╚════██╗╚════██║",
  " █████╔╝██║██╔██║ █████╔╝    ██╔╝",
  "██╔═══╝ ████╔╝██║██╔═══╝    ██╔╝ ",
  "███████╗╚██████╔╝███████╗   ██║  ",
  "╚══════╝ ╚═════╝ ╚══════╝   ╚═╝  ",
];
/** Tema de Ano Novo: fogos, "2027" grande e subtítulo. */
export function renderNewYear(o: LogoOpts): string[] {
  const sky = ["    .  *  .        \\ | /         .  *", "  -- ✦ --    ·    -- ✺ --    ·    -- ✦ --", "    '  *  '        / | \\         '  *"];
  const rows = [...sky, ...(o.columns >= 40 ? YEAR : ["✦ 2 0 2 7 ✦"]), "", "✨ FELIZ 2027 · NOVO ANO, NOVO CÓDIGO ✨"];
  const painted = gradientLines(rows, FESTIVE, o.level).map((l) => `  ${l}`);
  return o.ascii ? painted.map((l) => toAscii(l).replace(/[✦✺✨]/g, "*")) : painted;
}

export interface LogoOpts { columns: number; theme: string; level: ColorLevel; ascii?: boolean }

/** ≥ 92 colunas: uma linha de 6 rows; 58–91: NEURON sobre CODE; < 58: wordmark compacto. */
export function renderLogo(o: LogoOpts): string[] {
  let rows: string[];
  if (o.columns >= 92) rows = NEURON_ROWS.map((r, i) => `${r}   ${CODE_ROWS[i]}`);
  else if (o.columns >= 58) rows = [...NEURON_ROWS, ...CODE_ROWS];
  else rows = ["◆ N E U R O N   C O D E"];
  const painted = gradientLines(rows, [BRAND_BLUE], o.level);
  return o.ascii ? painted.map(toAscii) : painted;
}

export interface BannerInfo { version: string; model: string | null; agent: string; profile: string; context: number | null; workspace: string; theme: string; approval: string; remote: boolean }

const dim = (level: ColorLevel, s: string): string => (level === 0 ? s : `\x1b[2m${s}\x1b[22m`);
const bold = (level: ColorLevel, s: string): string => (level === 0 ? s : `\x1b[1m${s}\x1b[22m`);

export function renderBanner(info: BannerInfo, o: LogoOpts): string {
  const th = THEMES[o.theme] ?? THEMES["neon"]!;
  const a = (s: string): string => (o.level === 0 ? s : `${fg(o.level, th.accent)}${s}${RESET}`);
  const grad = (s: string): string => gradientLines([s], th.stops, o.level)[0]!;
  const lines: string[] = ["", ...renderNewYear(o), "", ...renderLogo(o), ""];
  lines.push(`  ${dim(o.level, "Desenvolvido por")} ${grad(`@${CREATOR}`)}`);
  lines.push(`  ${grad(`v${info.version}`)} ${dim(o.level, "·")} ${bold(o.level, "agente de IA local multimodelo")}`);
  lines.push(dim(o.level, `  ${info.remote ? "inferência remota" : "100% local"} · perfil ${info.profile} · aprovação ${info.approval} · tema ${info.theme}`));
  lines.push("");
  lines.push(dim(o.level, `  /help comandos  ·  @arquivo anexa  ·  !comando executa  ·  #nota memoriza  ·  ctrl+c cancela`));
  lines.push("");
  const out = lines.join("\n");
  return o.ascii ? toAscii(out) : out;
}

/** Linha de status sob o prompt, como no OpenCode: agente · modelo · contexto · diretório. */
export function statusLine(info: Pick<BannerInfo, "agent" | "model" | "context" | "workspace" | "profile" | "theme">, level: ColorLevel, home = ""): string {
  const th = THEMES[info.theme] ?? THEMES["neon"]!;
  const ws = home && info.workspace.startsWith(home) ? "~" + info.workspace.slice(home.length) : info.workspace;
  const parts = [info.agent, info.model ?? "sem modelo", info.context ? `ctx ${info.context}` : "", info.profile, ws].filter(Boolean);
  const body = parts.join("  ·  ");
  return level === 0 ? body : `${fg(level, th.accent)}${parts[0]}${RESET}${dim(level, "  ·  " + parts.slice(1).join("  ·  "))}`;
}

export function promptPrefix(level: ColorLevel, theme: string, ascii = false): { top: string; input: string } {
  const th = THEMES[theme] ?? THEMES["neon"]!;
  const bar = ascii ? "|" : "┃", arrow = ascii ? ">" : "❯";
  const c = (s: string): string => (level === 0 ? s : `${fg(level, th.accent)}${s}${RESET}`);
  return { top: c(bar), input: `${c(bar)} ${c(arrow)} ` };
}
