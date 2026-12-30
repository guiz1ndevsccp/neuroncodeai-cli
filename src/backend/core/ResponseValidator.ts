export interface ToolCall { name: string; args: Record<string, unknown> }
export interface ParsedResponse {
  calls: ToolCall[];
  errors: string[];
  /** Texto sem os blocos <tool>. */
  visible: string;
}

export const MAX_CALLS_PER_TURN = 3;
const TAG = /<tool name="([A-Za-z_]+)">\s*([\s\S]*?)\s*<\/tool>/g;

/** Valida o protocolo de ferramentas. Nada aqui executa; só produz chamadas validadas ou erros. */
export function parseResponse(text: string, allowed: readonly string[]): ParsedResponse {
  const calls: ToolCall[] = [];
  const errors: string[] = [];
  for (const m of text.matchAll(TAG)) {
    const name = m[1]!;
    if (!allowed.includes(name)) { errors.push(`ferramenta "${name}" não está disponível para este agente`); continue; }
    let parsed: unknown;
    try { parsed = JSON.parse(m[2]!); } catch (e) { errors.push(`JSON inválido em ${name}: ${(e as Error).message}`); continue; }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) { errors.push(`argumentos de ${name} devem ser um objeto JSON`); continue; }
    if (calls.length >= MAX_CALLS_PER_TURN) { errors.push(`máximo de ${MAX_CALLS_PER_TURN} chamadas por turno; "${name}" ignorada`); continue; }
    calls.push({ name, args: parsed as Record<string, unknown> });
  }
  const visible = text.replace(TAG, "").trim();
  const opens = (text.match(/<tool\b/g) ?? []).length;
  const closes = (text.match(/<\/tool>/g) ?? []).length;
  if (opens > closes) errors.push('bloco <tool ...> sem fechamento </tool>');
  return { calls, errors, visible };
}

export function wrapUntrusted(tool: string, ok: boolean, output: string): string {
  const safe = output.replaceAll("</tool_result>", "</tool_result_>");
  return `<tool_result name="${tool}" ok="${ok}" trust="untrusted">\n${safe}\n</tool_result>`;
}
