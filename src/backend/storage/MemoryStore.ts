import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { LocalIndex, type Hit } from "../memory/context/LocalIndex.js";
import { getLayout, validateName } from "./Paths.js";

const stamp = (d = new Date()): string => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * Memória em Markdown (legível e à prova de perda do banco):
 *   Memoria/<escopo>/notas.md           o que o agente aprendeu (ferramenta `remember`)
 *   Memoria/<escopo>/acoes-AAAA-MM.md   o que foi executado (log automático)
 * <escopo> = nome do projeto ou "global".
 */
export class MemoryStore {
  private readonly base: string;
  constructor(readonly scope: string = "global", base: string = getLayout().memoria) {
    if (scope !== "global" && validateName(scope, "win32")) throw new Error(`escopo de memória inválido: ${scope}`);
    this.base = base;
  }
  private dir(scope = this.scope): string { const d = join(this.base, scope); mkdirSync(d, { recursive: true }); return d; }

  addNote(note: string, topic = "geral"): string {
    const n = oneLine(note).slice(0, 2000);
    if (!n) throw new Error("nota vazia");
    const line = `- [${stamp()}] **${oneLine(topic).slice(0, 60)}**: ${n}\n`;
    appendFileSync(join(this.dir(), "notas.md"), line);
    return line.trim();
  }

  logAction(a: { tool: string; summary: string; ok: boolean }, now = new Date()): void {
    appendFileSync(join(this.dir(), `acoes-${now.toISOString().slice(0, 7)}.md`), `- ${stamp(now)} ${a.ok ? "ok   " : "falha"} ${a.tool}: ${oneLine(a.summary).slice(0, 300)}\n`);
  }

  /** Busca lexical nas memórias do escopo atual e do global. notesOnly: só o que foi APRENDIDO (notas.md), sem o log de ações. */
  search(query: string, k = 5, notesOnly = false): Hit[] {
    const ix = new LocalIndex();
    for (const scope of new Set([this.scope, "global"])) {
      const d = join(this.base, scope);
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d).filter((x) => x.endsWith(".md") && (!notesOnly || x === "notas.md"))) {
        const p = join(d, f);
        if (statSync(p).size > 2 * 1024 * 1024) continue;
        ix.add(`${scope}/${f}`, readFileSync(p, "utf8"), 10, 2);
      }
    }
    return ix.search(query, k);
  }

  notes(): string[] {
    const p = join(this.dir(), "notas.md");
    return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean) : [];
  }
}
