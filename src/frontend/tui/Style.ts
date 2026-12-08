/** Paleta e pincel da TUI. Nunca usa SGR 0/39 no meio da linha: o fundo preto e a cor do texto são sempre restaurados explicitamente
 *  (assim o fundo vale em qualquer tema do terminal, claro ou escuro). */
import { THEMES, type ColorLevel, type RGB } from "../terminal/Branding.js";
import { bg, fg, RESET, textWidth } from "./Ansi.js";

export interface Palette { base: RGB; panel: RGB; panel2: RGB; text: RGB; muted: RGB; faint: RGB; ok: RGB; warn: RGB; err: RGB; code: RGB; accent: RGB; stops: RGB[] }

export function paletteFor(themeName: string): Palette {
  const th = THEMES[themeName] ?? THEMES["neon"]!;
  return {
    base: [10, 10, 10], panel: [22, 22, 24], panel2: [38, 38, 44],
    text: [232, 232, 232], muted: [140, 140, 148], faint: [84, 84, 92],
    ok: [95, 215, 135], warn: [255, 184, 76], err: [255, 95, 95], code: [255, 203, 122],
    accent: th.accent, stops: th.stops,
  };
}

export class Paint {
  constructor(readonly level: ColorLevel, readonly p: Palette) {}
  private get t(): string { return fg(this.level, this.p.text); }
  c(color: RGB, s: string): string { return fg(this.level, color) + s + this.t; }
  accent(s: string): string { return this.c(this.p.accent, s); }
  muted(s: string): string { return this.c(this.p.muted, s); }
  faint(s: string): string { return this.c(this.p.faint, s); }
  ok(s: string): string { return this.c(this.p.ok, s); }
  warn(s: string): string { return this.c(this.p.warn, s); }
  err(s: string): string { return this.c(this.p.err, s); }
  bold(s: string): string { return `\x1b[1m${s}\x1b[22m`; }
  /** Segmento sobre outro fundo, com largura fixa; devolve ao fundo base no fim. */
  on(color: RGB, s: string, width: number): string {
    return bg(this.level, color) + this.t + s + " ".repeat(Math.max(0, width - textWidth(s))) + bg(this.level, this.p.base);
  }
  /** Linha completa: fundo preto, texto padrão, preenchida até `cols`. */
  row(content: string, cols: number): string {
    return bg(this.level, this.p.base) + this.t + content + " ".repeat(Math.max(0, cols - textWidth(content))) + RESET;
  }
  blank(cols: number): string { return this.row("", cols); }
  /** Degradê do tema por coluna sobre um texto de uma linha (sem reset de fundo). */
  gradient(s: string, from = 0, total = Math.max(1, [...s].length)): string {
    if (this.level === 0) return s;
    const stops = this.p.stops;
    let out = "", last = "", i = from;
    for (const ch of s) {
      if (ch === " ") { out += ch; i++; continue; }
      const t = Math.min(1, Math.max(0, i / Math.max(1, total - 1)));
      const x = t * (stops.length - 1), k = Math.min(Math.floor(x), stops.length - 2), f = x - k;
      const a = stops[k]!, b = stops[k + 1] ?? a;
      const col: RGB = [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
      const code = fg(this.level, col);
      if (code !== last) { out += code; last = code; }
      out += ch; i++;
    }
    return out + this.t;
  }
}
