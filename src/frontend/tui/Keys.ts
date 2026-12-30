/** Converte os bytes do stdin (modo raw) em eventos de tecla. Entende setas, Home/End, Del, PgUp/PgDn, Ctrl+tecla, colagem (bracketed paste) e roda do mouse (SGR). */
export interface Key { name: string; ctrl?: boolean; alt?: boolean; shift?: boolean; text?: string }

const CSI: Record<string, string> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", Z: "shift-tab" };
const TILDE: Record<string, string> = { "1": "home", "3": "delete", "4": "end", "5": "pgup", "6": "pgdn", "7": "home", "8": "end" };

export class KeyParser {
  private buf = "";
  private pasting = false;
  private paste = "";

  feed(chunk: string): Key[] {
    this.buf += chunk;
    const out: Key[] = [];
    for (;;) {
      if (this.pasting) {
        const end = this.buf.indexOf("\x1b[201~");
        if (end < 0) { this.paste += this.buf; this.buf = ""; break; }
        this.paste += this.buf.slice(0, end); this.buf = this.buf.slice(end + 6);
        out.push({ name: "paste", text: this.paste.replace(/\r\n?/g, "\n") }); this.pasting = false; this.paste = "";
        continue;
      }
      if (!this.buf) break;
      const r = this.one();
      if (r === null) break; // sequência incompleta: espera mais bytes
      if (r) out.push(r);
    }
    return out;
  }

  /** Esc isolado só pode ser decidido por tempo: o chamador chama isto após uma pausa curta. */
  flushEscape(): Key[] {
    if (this.buf === "\x1b") { this.buf = ""; return [{ name: "escape" }]; }
    return [];
  }
  get pendingEscape(): boolean { return this.buf === "\x1b"; }

  private one(): Key | null | undefined {
    const b = this.buf;
    const c = b[0]!;
    if (c === "\x1b") {
      if (b.length === 1) return null;
      if (b.startsWith("\x1b[200~")) { this.buf = b.slice(6); this.pasting = true; return undefined; }
      if (b[1] === "[" || b[1] === "O") {
        const m = /^\x1b(?:\[|O)(<[\d;]*[Mm]|[\d;]*[~A-Za-z])/.exec(b);
        if (!m) return b.length > 24 ? (this.buf = "", undefined) : null;
        this.buf = b.slice(m[0].length);
        const body = m[1]!;
        if (body.startsWith("<")) { // mouse SGR: <btn;x;yM
          const btn = Number(body.slice(1).split(";")[0]);
          if (btn === 64) return { name: "wheel-up" };
          if (btn === 65) return { name: "wheel-down" };
          return undefined;
        }
        const last = body[body.length - 1]!;
        const params = body.slice(0, -1).split(";");
        const mod = Number(params[1] ?? 1) - 1; // 1 = nenhum; 2 = shift; 3 = alt; 5 = ctrl
        const key: Key = { name: "" };
        if (last === "~") key.name = TILDE[params[0]!] ?? "";
        else key.name = CSI[last] ?? "";
        if (!key.name) return undefined;
        if (mod > 0) { if (mod & 1) key.shift = true; if (mod & 2) key.alt = true; if (mod & 4) key.ctrl = true; }
        return key;
      }
      // Alt+tecla
      const ch = [...b.slice(1)][0]!;
      this.buf = b.slice(1 + ch.length);
      if (ch === "\r" || ch === "\n") return { name: "enter", alt: true };
      if (ch === "\x7f") return { name: "backspace", alt: true };
      return { name: ch, alt: true, text: ch };
    }
    if (c === "\r" || c === "\n") { this.buf = b.slice(1); if (b[1] === "\n" && c === "\r") this.buf = b.slice(2); return { name: "enter" }; }
    if (c === "\t") { this.buf = b.slice(1); return { name: "tab" }; }
    if (c === "\x7f" || c === "\b") { this.buf = b.slice(1); return { name: "backspace" }; }
    const code = c.charCodeAt(0);
    if (code < 32) { this.buf = b.slice(1); return { name: String.fromCharCode(code + 96), ctrl: true }; }
    // texto comum: consome o trecho imprimível inteiro (colagem sem bracketed paste vira um bloco de texto)
    const m = /^[^\x00-\x1f\x7f\x1b]+/.exec(b)!;
    this.buf = b.slice(m[0].length);
    return { name: "text", text: m[0] };
  }
}
