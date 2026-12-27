export interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string | true>;
  /** Todas as ocorrências de cada flag com valor (ex.: --file a --file b). */
  multi: Map<string, string[]>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  const multi = new Map<string, string[]>();
  const put = (k: string, v: string): void => { flags.set(k, v); multi.set(k, [...(multi.get(k) ?? []), v]); };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") { positionals.push(...argv.slice(i + 1)); break; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) { put(a.slice(2, eq), a.slice(eq + 1)); continue; }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--") && VALUE_FLAGS.has(a.slice(2))) { put(a.slice(2), next); i++; }
      else flags.set(a.slice(2), true);
    } else if (/^-[a-zA-Z]$/.test(a)) { // atalhos curtos, como no Claude Code/Codex: -p -c -r -m -v -h -y
      const long = SHORT[a[1]!];
      if (!long) { positionals.push(a); continue; }
      const next = argv[i + 1];
      if (VALUE_FLAGS.has(long) && next !== undefined && !next.startsWith("-")) { put(long, next); i++; }
      else flags.set(long, true);
    } else positionals.push(a);
  }
  return { positionals, flags, multi };
}

const SHORT: Record<string, string> = { p: "print", c: "continue", r: "resume", m: "model", v: "version", h: "help", y: "yes" };

/** Flags que consomem o próximo argumento. Os demais são booleanos. */
const VALUE_FLAGS = new Set(["task", "task-title", "skill", "model", "temperature", "file", "format", "agent", "host", "ctx", "bin", "port", "runtime", "command", "url", "header", "out", "base", "data", "name", "min-params", "min-context", "project", "topic", "approval", "resume", "source", "ram", "output-format", "max-turns", "append-system-prompt", "days", "provider"]);

export function flagString(a: ParsedArgs, name: string): string | undefined {
  const v = a.flags.get(name);
  return typeof v === "string" ? v : undefined;
}
