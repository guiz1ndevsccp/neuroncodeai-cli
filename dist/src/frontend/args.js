export function parseArgs(argv) {
    const positionals = [];
    const flags = new Map();
    const multi = new Map();
    const put = (k, v) => { flags.set(k, v); multi.set(k, [...(multi.get(k) ?? []), v]); };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--") {
            positionals.push(...argv.slice(i + 1));
            break;
        }
        if (a.startsWith("--")) {
            const eq = a.indexOf("=");
            if (eq > 0) {
                put(a.slice(2, eq), a.slice(eq + 1));
                continue;
            }
            const next = argv[i + 1];
            if (next !== undefined && !next.startsWith("--") && VALUE_FLAGS.has(a.slice(2))) {
                put(a.slice(2), next);
                i++;
            }
            else
                flags.set(a.slice(2), true);
        }
        else if (/^-[a-zA-Z]$/.test(a)) { // atalhos curtos, como no Claude Code/Codex: -p -c -r -m -v -h -y
            const long = SHORT[a[1]];
            if (!long) {
                positionals.push(a);
                continue;
            }
            const next = argv[i + 1];
            if (VALUE_FLAGS.has(long) && next !== undefined && !next.startsWith("-")) {
                put(long, next);
                i++;
            }
            else
                flags.set(long, true);
        }
        else
            positionals.push(a);
    }
    return { positionals, flags, multi };
}
const SHORT = { p: "print", c: "continue", r: "resume", m: "model", v: "version", h: "help", y: "yes" };
/** Flags que consomem o próximo argumento. Os demais são booleanos. */
const VALUE_FLAGS = new Set(["task", "task-title", "skill", "model", "temperature", "file", "format", "agent", "host", "ctx", "bin", "port", "runtime", "command", "url", "header", "out", "base", "data", "name", "min-params", "min-context", "project", "topic", "approval", "resume", "source", "ram", "output-format", "max-turns", "append-system-prompt", "days", "provider"]);
export function flagString(a, name) {
    const v = a.flags.get(name);
    return typeof v === "string" ? v : undefined;
}
//# sourceMappingURL=args.js.map