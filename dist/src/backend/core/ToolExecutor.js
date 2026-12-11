import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync, lstatSync, openSync, readSync, closeSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { PathGuard, ToolError } from "../tools/security/PathGuard.js";
import { planArgv, planCommand } from "../tools/security/CommandPolicy.js";
import { getLayout } from "../storage/Paths.js";
import { buildArgv, loadTools } from "../storage/CustomTools.js";
import { LocalIndex } from "../memory/context/LocalIndex.js";
export const ALL_TOOLS = ["list_dir", "read_file", "write_file", "edit_file", "delete_file", "search", "retrieve", "mcp_list", "mcp_call", "remember", "recall", "tool_list", "tool_run", "run_command"];
const MAX_WRITE = 1024 * 1024;
const MAX_SNAPSHOT = 2 * 1024 * 1024;
export const DEFAULT_LIMITS = { maxResultChars: 16_000, maxReadBytes: 256 * 1024, wsIndexFiles: 3000, wsIndexFileBytes: 200 * 1024 };
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "__pycache__", ".venv"]);
export const TOOL_HELP = {
    list_dir: '{"path": "." }  — lista um diretório do workspace',
    read_file: '{"path": "a.txt", "start_line"?: 1, "end_line"?: 200}  — lê um arquivo de texto',
    write_file: '{"path": "a.txt", "content": "..."}  — cria ou sobrescreve (pede aprovação)',
    edit_file: '{"path": "a.txt", "old": "trecho único", "new": "novo"}  — substitui um trecho que ocorre exatamente uma vez',
    delete_file: '{"path": "a.txt"}  — exclui um arquivo (pede aprovação)',
    search: '{"query": "texto literal", "path"?: "."}  — busca literal em arquivos de texto',
    retrieve: '{"query": "pergunta", "k"?: 5, "scope"?: "attachments"|"workspace"}  — busca lexical (BM25) por trechos relevantes em anexos grandes ou no workspace',
    mcp_list: '{}  — lista as ferramentas MCP autorizadas pelo usuário',
    mcp_call: '{"server": "nome", "tool": "ferramenta", "arguments": {}}  — chama uma ferramenta MCP autorizada (pede aprovação)',
    remember: '{"note": "o que aprendeu", "topic"?: "assunto"}  — salva um aprendizado na memória permanente (Memoria/*.md); sem aprovação',
    recall: '{"query": "assunto", "k"?: 5}  — busca nas memórias salvas (do projeto e globais)',
    tool_list: '{}  — lista as ferramentas personalizadas do usuário (pasta Ferramentas)',
    tool_run: '{"name": "ferramenta", "args": {}}  — executa uma ferramenta personalizada (pede aprovação)',
    run_command: '{"command": "npm test", "timeout_s"?: 60}  — executável permitido, sem shell; pede aprovação',
};
function str(a, k, optional = false) {
    const v = a[k];
    if (v === undefined && optional)
        return "";
    if (typeof v !== "string")
        throw new ToolError(`argumento "${k}" deve ser string`);
    return v;
}
function num(a, k) {
    const v = a[k];
    if (v === undefined)
        return undefined;
    if (typeof v !== "number" || !Number.isFinite(v))
        throw new ToolError(`argumento "${k}" deve ser número`);
    return v;
}
const clip = (s, n = DEFAULT_LIMITS.maxResultChars) => (s.length > n ? s.slice(0, n) + `\n[... truncado: ${s.length - n} caracteres]` : s);
function looksBinary(abs) {
    const fd = openSync(abs, "r");
    try {
        const buf = Buffer.alloc(8192);
        const n = readSync(fd, buf, 0, 8192, 0);
        return buf.subarray(0, n).includes(0);
    }
    finally {
        closeSync(fd);
    }
}
export class ToolExecutor {
    opts;
    guard;
    changed = new Set();
    approver;
    wsIndex = null;
    lim;
    turns = [];
    constructor(opts) {
        this.opts = opts;
        this.guard = new PathGuard(opts.root, opts.protectedDirs ?? [getLayout().dados]);
        this.lim = opts.limits ?? DEFAULT_LIMITS;
        this.approver = opts.approver;
    }
    async run(tool, args, signal) {
        const t0 = Date.now();
        let summary = tool;
        let res;
        try {
            if (!ALL_TOOLS.includes(tool))
                throw new ToolError(`ferramenta desconhecida: ${tool}`);
            summary = this.describe(tool, args);
            res = await this.dispatch(tool, args, summary, signal);
        }
        catch (e) {
            res = { ok: false, output: e instanceof ToolError ? e.message : `erro interno: ${e.message}` };
        }
        res = { ok: res.ok, output: clip(res.output, this.lim.maxResultChars) };
        this.opts.onEvent?.({ tool, summary, ok: res.ok, ms: Date.now() - t0 });
        return res;
    }
    // ---- desfazer (/undo) e resumo de alterações (/diff) ----
    startTurn() { this.turns.push(new Map()); if (this.turns.length > 10)
        this.turns.shift(); }
    snap(abs) {
        const cur = this.turns.at(-1);
        if (!cur || cur.has(abs))
            return;
        if (!existsSync(abs)) {
            cur.set(abs, null);
            return;
        }
        cur.set(abs, statSync(abs).size <= MAX_SNAPSHOT ? readFileSync(abs) : false); // arquivo grande demais: não desfazível
    }
    /** Desfaz o último turno que alterou arquivos. null = nada a desfazer. */
    undo() {
        while (this.turns.length && this.turns.at(-1).size === 0)
            this.turns.pop();
        const last = this.turns.pop();
        if (!last)
            return null;
        const r = { restored: [], removed: [], skipped: [] };
        for (const [abs, orig] of last) {
            const rel = this.guard.rel(abs);
            if (orig === false) {
                r.skipped.push(rel);
                continue;
            }
            if (orig === null) {
                if (existsSync(abs))
                    unlinkSync(abs);
                r.removed.push(rel);
            }
            else {
                mkdirSync(dirname(abs), { recursive: true });
                writeFileSync(abs, orig);
                r.restored.push(rel);
            }
            this.changed.delete(rel);
        }
        return r;
    }
    /** Alterações da sessão (comparando o estado original guardado com o atual). Contagem de linhas aproximada (multiconjunto). */
    changesSummary() {
        const first = new Map();
        for (const t of this.turns)
            for (const [k, v] of t)
                if (!first.has(k))
                    first.set(k, v);
        const out = [];
        for (const [abs, orig] of first) {
            if (orig === false)
                continue;
            const now = existsSync(abs) ? readFileSync(abs, "utf8") : null;
            const before = orig === null ? null : orig.toString("utf8");
            if (before === now)
                continue;
            const count = (s) => { const m = new Map(); if (s === null)
                return m; for (const l of s.replace(/\n$/, "").split("\n"))
                m.set(l, (m.get(l) ?? 0) + 1); return m; };
            const a = count(before), b = count(now);
            let added = 0, removed = 0;
            for (const [l, n] of b)
                added += Math.max(0, n - (a.get(l) ?? 0));
            for (const [l, n] of a)
                removed += Math.max(0, n - (b.get(l) ?? 0));
            out.push({ path: this.guard.rel(abs), status: before === null ? "novo" : now === null ? "excluído" : "modificado", added, removed });
        }
        return out;
    }
    /** Comando digitado PELO USUÁRIO (!cmd): mesma allowlist, sem pedir aprovação; destrutivos não passam por aqui. */
    async runUserCommand(command, signal) {
        const t0 = Date.now();
        let res;
        try {
            const plan = planCommand(command);
            if (plan.risk === "destructive")
                throw new ToolError("comando destrutivo: peça ao agente (ele pede confirmação)");
            res = await this.exec(plan.file, plan.args, this.opts.commandTimeoutS ?? 60, signal);
        }
        catch (e) {
            res = { ok: false, output: e instanceof ToolError ? e.message : e.message };
        }
        res = { ok: res.ok, output: clip(res.output, this.lim.maxResultChars) };
        this.opts.onEvent?.({ tool: "user_command", summary: command, ok: res.ok, ms: Date.now() - t0 });
        return res;
    }
    workspaceIndex() {
        if (this.wsIndex && this.wsIndex.stamp === this.changed.size)
            return this.wsIndex.ix;
        const ix = new LocalIndex();
        let files = 0;
        const walk = (dir) => {
            for (const d of readdirSync(dir, { withFileTypes: true })) {
                if (files >= this.lim.wsIndexFiles)
                    return;
                const full = join(dir, d.name);
                if (this.guard.isProtected(full))
                    continue;
                if (d.isDirectory()) {
                    if (!SKIP_DIRS.has(d.name))
                        walk(full);
                    continue;
                }
                if (!d.isFile())
                    continue;
                try {
                    if (statSync(full).size > this.lim.wsIndexFileBytes || looksBinary(full))
                        continue;
                    ix.add(this.guard.rel(full), readFileSync(full, "utf8"));
                    files++;
                }
                catch { /* ilegível */ }
            }
        };
        walk(this.guard.root);
        this.wsIndex = { ix, stamp: this.changed.size };
        return ix;
    }
    describe(tool, a) {
        const p = typeof a["path"] === "string" ? a["path"] : "";
        if (tool === "tool_run")
            return `${tool}: ${String(a["name"])}`;
        if (tool === "mcp_call")
            return `${tool}: ${String(a["server"])}.${String(a["tool"])}`;
        if (tool === "run_command")
            return `${tool}: ${typeof a["command"] === "string" ? a["command"] : "?"}`;
        if (tool === "search" || tool === "retrieve")
            return `${tool}: ${typeof a["query"] === "string" ? a["query"] : "?"}`;
        return `${tool}: ${p || "."}`;
    }
    async dispatch(tool, a, summary, signal) {
        switch (tool) {
            case "list_dir": {
                const abs = this.guard.resolve(str(a, "path", true) || ".");
                if (!statSync(abs).isDirectory())
                    throw new ToolError("não é um diretório");
                const items = readdirSync(abs, { withFileTypes: true }).map((d) => d.name + (d.isDirectory() ? "/" : "")).sort();
                return { ok: true, output: items.slice(0, 300).join("\n") + (items.length > 300 ? `\n[... +${items.length - 300}]` : "") || "(vazio)" };
            }
            case "read_file": {
                const abs = this.guard.resolve(str(a, "path"));
                const st = statSync(abs);
                if (!st.isFile())
                    throw new ToolError("não é um arquivo");
                if (looksBinary(abs))
                    throw new ToolError("arquivo binário; leitura recusada");
                let text = readFileSync(abs, "utf8");
                let note = "";
                if (text.length > this.lim.maxReadBytes) {
                    text = text.slice(0, this.lim.maxReadBytes);
                    note = `\n[truncado em ${this.lim.maxReadBytes} caracteres]`;
                }
                const s = num(a, "start_line"), e = num(a, "end_line");
                if (s !== undefined || e !== undefined) {
                    const lines = text.split("\n");
                    text = lines.slice(Math.max(0, (s ?? 1) - 1), e ?? lines.length).join("\n");
                }
                return { ok: true, output: text + note };
            }
            case "search": {
                const q = str(a, "query");
                if (!q)
                    throw new ToolError("query vazia");
                const start = this.guard.resolve(str(a, "path", true) || ".");
                const hits = [];
                const walk = (dir) => {
                    if (hits.length >= 50)
                        return;
                    for (const d of readdirSync(dir, { withFileTypes: true })) {
                        if (hits.length >= 50)
                            return;
                        const full = join(dir, d.name);
                        if (this.guard.isProtected(full))
                            continue;
                        if (d.isDirectory()) {
                            if (!SKIP_DIRS.has(d.name))
                                walk(full);
                            continue;
                        }
                        if (!d.isFile())
                            continue; // ignora symlinks para não escapar do workspace
                        try {
                            if (statSync(full).size > 1024 * 1024 || looksBinary(full))
                                continue;
                            readFileSync(full, "utf8").split("\n").forEach((line, i) => {
                                if (hits.length < 50 && line.includes(q))
                                    hits.push(`${this.guard.rel(full)}:${i + 1}: ${line.trim().slice(0, 200)}`);
                            });
                        }
                        catch { /* arquivo ilegível: pula */ }
                    }
                };
                const st = statSync(start);
                if (st.isDirectory())
                    walk(start);
                else if (!looksBinary(start))
                    readFileSync(start, "utf8").split("\n").forEach((l, i) => { if (l.includes(q))
                        hits.push(`${this.guard.rel(start)}:${i + 1}: ${l.trim().slice(0, 200)}`); });
                return { ok: true, output: hits.length ? hits.join("\n") : "nenhuma ocorrência" };
            }
            case "retrieve": {
                const q = str(a, "query");
                const k = Math.min(Math.max(num(a, "k") ?? 5, 1), 10);
                const att = this.opts.attachmentIndex;
                const scope = str(a, "scope", true) || (att && att.size > 0 ? "attachments" : "workspace");
                if (scope !== "attachments" && scope !== "workspace")
                    throw new ToolError('scope deve ser "attachments" ou "workspace"');
                const ix = scope === "attachments" ? att : this.workspaceIndex();
                if (!ix || ix.size === 0)
                    return { ok: true, output: "índice vazio" };
                const hits = ix.search(q, k);
                if (!hits.length)
                    return { ok: true, output: "nenhum trecho relevante" };
                return { ok: true, output: hits.map((h) => `${h.chunk.source}:${h.chunk.startLine}-${h.chunk.endLine} (relevância ${h.score.toFixed(2)})\n${h.chunk.text.slice(0, 700)}`).join("\n---\n") };
            }
            case "mcp_list": {
                if (!this.opts.mcp)
                    return { ok: true, output: "MCP não configurado" };
                return { ok: true, output: await this.opts.mcp.describeAllowed() };
            }
            case "mcp_call": {
                const mcp = this.opts.mcp;
                if (!mcp)
                    throw new ToolError("MCP não configurado");
                const server = str(a, "server"), name = str(a, "tool");
                const args = a["arguments"] ?? {};
                if (typeof args !== "object" || args === null || Array.isArray(args))
                    throw new ToolError('"arguments" deve ser um objeto');
                if (!mcp.isAllowed(server, name))
                    throw new ToolError(`ferramenta "${name}" não autorizada no servidor "${server}" (o usuário autoriza com: neuroncode mcp allow ${server} ${name})`);
                const ok = await this.approver.approve({ tool, summary: `mcp ${server}.${name} ${JSON.stringify(args).slice(0, 200)}`, risk: "command" });
                if (!ok)
                    return { ok: false, output: "negado pelo usuário" };
                try {
                    const r = await mcp.callAllowed(server, name, args);
                    return { ok: !r.isError, output: r.isError ? `[erro da ferramenta MCP] ${r.text}` : r.text };
                }
                catch (e) {
                    throw new ToolError(`MCP: ${e.message}`);
                }
            }
            case "remember": {
                const mem = this.opts.memory;
                if (!mem)
                    throw new ToolError("memória não configurada");
                const topic = str(a, "topic", true) || "geral";
                return { ok: true, output: `salvo: ${mem.addNote(str(a, "note"), topic)}` };
            }
            case "recall": {
                const mem = this.opts.memory;
                if (!mem)
                    throw new ToolError("memória não configurada");
                const hits = mem.search(str(a, "query"), Math.min(Math.max(num(a, "k") ?? 5, 1), 10));
                return { ok: true, output: hits.length ? hits.map((h) => `${h.chunk.source}:${h.chunk.startLine}\n${h.chunk.text.slice(0, 600)}`).join("\n---\n") : "nada encontrado na memória" };
            }
            case "tool_list": {
                const { tools, problems } = (this.opts.customTools ?? loadTools)();
                const lines = tools.map((t) => `${t.name}(${t.params.join(", ")}): ${t.description}`);
                for (const p of problems)
                    lines.push(`[inválida] ${p.file}: ${p.errors.join("; ")}`);
                return { ok: true, output: lines.length ? lines.join("\n") : "nenhuma ferramenta personalizada" };
            }
            case "tool_run": {
                const name = str(a, "name");
                const ct = (this.opts.customTools ?? loadTools)().tools.find((t) => t.name === name);
                if (!ct)
                    throw new ToolError(`ferramenta personalizada "${name}" não existe (use tool_list)`);
                const inner = a["args"] ?? {};
                if (typeof inner !== "object" || inner === null || Array.isArray(inner))
                    throw new ToolError('"args" deve ser um objeto');
                const argv = buildArgv(ct, inner);
                const plan = planArgv(argv); // mesma allowlist e classificação de risco do run_command
                if (plan.risk !== "read") {
                    const ok = await this.approver.approve({ tool, summary: `ferramenta ${name}: ${argv.join(" ")}`, risk: plan.risk === "destructive" ? "destructive" : "command" });
                    if (!ok)
                        return { ok: false, output: "negado pelo usuário" };
                }
                return this.exec(plan.file, plan.args, Math.min(this.opts.commandTimeoutS ?? 60, 600), signal);
            }
            case "write_file": {
                const abs = this.guard.resolve(str(a, "path"));
                this.guard.assertWritable(abs);
                const content = str(a, "content");
                if (content.length > MAX_WRITE)
                    throw new ToolError(`conteúdo acima de ${MAX_WRITE} caracteres`);
                let existed = false;
                try {
                    existed = lstatSync(abs).isFile();
                    if (lstatSync(abs).isDirectory())
                        throw new ToolError("é um diretório");
                }
                catch (e) {
                    if (e instanceof ToolError)
                        throw e;
                }
                const ok = await this.approver.approve({ tool, summary: `${existed ? "SOBRESCREVER" : "criar"} ${this.guard.rel(abs)} (${content.length} caracteres)`, risk: existed ? "destructive" : "write" });
                if (!ok)
                    return { ok: false, output: "negado pelo usuário" };
                this.snap(abs);
                mkdirSync(dirname(abs), { recursive: true });
                writeFileSync(abs, content);
                this.changed.add(this.guard.rel(abs));
                return { ok: true, output: `${existed ? "sobrescrito" : "criado"}: ${this.guard.rel(abs)}` };
            }
            case "edit_file": {
                const abs = this.guard.resolve(str(a, "path"));
                this.guard.assertWritable(abs);
                const oldS = str(a, "old"), newS = str(a, "new");
                if (!oldS)
                    throw new ToolError('"old" vazio');
                if (!statSync(abs).isFile())
                    throw new ToolError("não é um arquivo");
                const text = readFileSync(abs, "utf8");
                const n = text.split(oldS).length - 1;
                if (n !== 1)
                    throw new ToolError(n === 0 ? "trecho \"old\" não encontrado" : `trecho "old" ocorre ${n} vezes; torne-o único`);
                const ok = await this.approver.approve({ tool, summary: `editar ${this.guard.rel(abs)}: -${oldS.length} +${newS.length} caracteres`, risk: "write" });
                if (!ok)
                    return { ok: false, output: "negado pelo usuário" };
                this.snap(abs);
                writeFileSync(abs, text.replace(oldS, () => newS));
                this.changed.add(this.guard.rel(abs));
                return { ok: true, output: `editado: ${this.guard.rel(abs)}` };
            }
            case "delete_file": {
                const abs = this.guard.resolve(str(a, "path"));
                this.guard.assertWritable(abs);
                if (!lstatSync(abs).isFile())
                    throw new ToolError("só arquivos podem ser excluídos");
                const ok = await this.approver.approve({ tool, summary: `EXCLUIR ${this.guard.rel(abs)}`, risk: "destructive" });
                if (!ok)
                    return { ok: false, output: "negado pelo usuário" };
                this.snap(abs);
                unlinkSync(abs);
                this.changed.add(this.guard.rel(abs));
                return { ok: true, output: `excluído: ${this.guard.rel(abs)}` };
            }
            case "run_command": {
                const plan = planCommand(str(a, "command"));
                if (plan.risk !== "read") {
                    const ok = await this.approver.approve({ tool, summary: str(a, "command"), risk: plan.risk === "destructive" ? "destructive" : "command" });
                    if (!ok)
                        return { ok: false, output: "negado pelo usuário" };
                }
                const timeout = Math.min(Math.max(num(a, "timeout_s") ?? this.opts.commandTimeoutS ?? 60, 1), 600);
                return this.exec(plan.file, plan.args, timeout, signal);
            }
        }
    }
    exec(file, args, timeoutS, signal) {
        return new Promise((resolveP) => {
            // Comando já validado (sem metacaracteres). Execute arquivos .cmd via
            // cmd.exe, mas deixe executáveis nativos como node.exe sem shell para
            // que timeout mate o processo real em vez de só o wrapper.
            const isCmd = process.platform === "win32" && (/\.(?:cmd|bat)$/i.test(file) || ["npm", "npx", "tsc"].includes(file.toLowerCase()));
            const windowsArgs = (s) => /\s|"/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s;
            const child = isCmd
                ? spawn(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", `${windowsArgs(file)}${args.length ? ` ${args.map(windowsArgs).join(" ")}` : ""}`], { cwd: this.guard.root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
                : spawn(file, args, { cwd: this.guard.root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
            let out = "";
            const add = (d) => { if (out.length < 64 * 1024)
                out += d.toString("utf8"); };
            child.stdout.on("data", add);
            child.stderr.on("data", add);
            let timedOut = false;
            const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutS * 1000);
            const onAbort = () => { child.kill("SIGKILL"); };
            signal?.addEventListener("abort", onAbort, { once: true });
            const done = (r) => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); resolveP(r); };
            child.on("error", (e) => done({ ok: false, output: `falha ao iniciar ${file}: ${e.message}` }));
            child.on("close", (code) => {
                if (timedOut)
                    return done({ ok: false, output: `timeout após ${timeoutS}s\n${clip(out)}` });
                done({ ok: code === 0, output: `exit ${code}\n${clip(out)}` });
            });
        });
    }
}
//# sourceMappingURL=ToolExecutor.js.map