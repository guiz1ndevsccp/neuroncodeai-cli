import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getLayout } from "./Paths.js";

export const slugify = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "conversa";

export interface TurnRecord {
  user: string; answer: string; stopped: string; agent: string;
  tools: { name: string; summary: string; ok: boolean }[];
  usage: { input: number; output: number; estimated: boolean };
  changed: string[];
}

/** Transcrição completa em Markdown, gravada a cada turno (inclusive cancelado/erro). */
export class TranscriptWriter {
  readonly path: string;
  constructor(readonly conversationId: number, title: string, model: string, project: string | null, dir: string = getLayout().conversas, now = new Date()) {
    this.path = join(dir, `${now.toISOString().slice(0, 10)}_${conversationId}_${slugify(title)}.md`);
    if (!existsSync(this.path)) writeFileSync(this.path, `# ${title.replace(/\s+/g, " ").slice(0, 120)}\n\n- Conversa: ${conversationId}\n- Modelo: ${model}\n- Projeto: ${project ?? "(nenhum; diretório atual)"}\n- Início: ${now.toISOString()}\n\n`);
  }
  appendTurn(t: TurnRecord, now = new Date()): void {
    const tools = t.tools.length ? "\n**Ferramentas:**\n" + t.tools.map((x) => `- ${x.ok ? "ok" : "falhou"} \`${x.name}\` ${x.summary}`).join("\n") + "\n" : "";
    const files = t.changed.length ? `\n**Arquivos alterados:** ${t.changed.join(", ")}\n` : "";
    appendFileSync(this.path, `---\n### ${now.toISOString().slice(11, 19)} — agente: ${t.agent} — status: ${t.stopped}\n\n**Você:**\n\n${t.user}\n${tools}\n**Resposta:**\n\n${t.answer || "(sem resposta final)"}\n${files}\n*tokens: ${t.usage.input} entrada / ${t.usage.output} saída (${t.usage.estimated ? "estimado" : "runtime"})*\n\n`);
  }
}
