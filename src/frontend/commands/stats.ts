import { openDb } from "../../backend/memory/database/Database.js";
import { flagString, type ParsedArgs } from "../args.js";

/** Estatísticas de uso (como `opencode stats`): tokens por dia/modelo, conversas e ferramentas. Tudo local. */
export function statsCommand(args: ParsedArgs): number {
  const days = Number(flagString(args, "days") ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 365) { console.error("--days deve estar entre 1 e 365"); return 2; }
  const db = openDb();
  try {
    const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
    const perDay = db.prepare("SELECT day, SUM(input_tokens) i, SUM(output_tokens) o, SUM(estimated) est, COUNT(*) n FROM token_usage WHERE day >= ? GROUP BY day ORDER BY day").all(since) as unknown as { day: string; i: number; o: number; est: number; n: number }[];
    const perModel = db.prepare("SELECT model, SUM(input_tokens) i, SUM(output_tokens) o FROM token_usage WHERE day >= ? GROUP BY model ORDER BY i + o DESC").all(since) as unknown as { model: string; i: number; o: number }[];
    const convs = db.prepare("SELECT COUNT(*) c FROM conversations").get() as { c: number };
    const tools = db.prepare("SELECT tool, COUNT(*) n, SUM(ok) ok, ROUND(AVG(duration_ms)) ms FROM tool_log WHERE created_at >= ? GROUP BY tool ORDER BY n DESC").all(since) as unknown as { tool: string; n: number; ok: number; ms: number }[];
    console.log(`Neuron Code — estatísticas dos últimos ${days} dia(s) (dados locais; custo financeiro: R$ 0,00)\n`);
    console.log("Tokens por dia");
    if (!perDay.length) console.log("  (sem uso registrado)");
    for (const d of perDay) console.log(`  ${d.day}  ${String(d.i).padStart(9)} entrada  ${String(d.o).padStart(9)} saída  ${d.n} chamada(s)${d.est ? `  (${d.est} estimada(s))` : ""}`);
    console.log("\nPor modelo");
    for (const m of perModel) console.log(`  ${m.model.padEnd(32)} ${m.i + m.o} tokens`);
    console.log(`\nFerramentas`);
    if (!tools.length) console.log("  (nenhuma executada)");
    for (const t of tools) console.log(`  ${t.tool.padEnd(16)} ${String(t.n).padStart(5)}x  ${Math.round((100 * t.ok) / t.n)}% ok  ~${t.ms} ms`);
    console.log(`\nConversas salvas: ${convs.c}`);
    return 0;
  } finally { db.close(); }
}
