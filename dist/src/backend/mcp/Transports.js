import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
const SAFE_ENV = ["HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "PATHEXT", "COMSPEC"];
/** stdio: JSON-RPC delimitado por quebra de linha, como na especificação MCP. */
export class StdioTransport {
    proc;
    msgCb = () => { };
    closeCb = () => { };
    stderr = "";
    closed = false;
    constructor(command, args, env = {}) {
        const base = {};
        for (const k of SAFE_ENV) {
            const v = process.env[k];
            if (v !== undefined)
                base[k] = v;
        }
        // Native binaries (for example node.exe) run directly. Windows command
        // shims such as npx.cmd need cmd.exe; MCP command parsing already blocks
        // shell expansion and operators, so arguments remain a fixed argv list.
        const cmdShim = process.platform === "win32" && (/\.(?:cmd|bat)$/i.test(command) || ["npm", "npx", "pnpm", "yarn"].includes(command.toLowerCase()));
        const quote = (s) => /\s|"/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s;
        this.proc = cmdShim
            ? spawn(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", `${quote(command)} ${args.map(quote).join(" ")}`], { env: { ...base, ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
            : spawn(command, args, { env: { ...base, ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
        createInterface({ input: this.proc.stdout }).on("line", (line) => {
            if (!line.trim())
                return;
            try {
                this.msgCb(JSON.parse(line));
            }
            catch { /* linha não-JSON (log): ignora */ }
        });
        this.proc.stderr.on("data", (d) => { this.stderr = (this.stderr + d.toString()).slice(-4000); });
        this.proc.on("error", (e) => this.fire(`falha ao iniciar "${command}": ${e.message}`));
        this.proc.on("exit", (code) => this.fire(`servidor MCP encerrou (código ${code})${this.stderr ? `: ${this.stderr.trim().slice(-300)}` : ""}`));
    }
    fire(reason) { if (!this.closed) {
        this.closed = true;
        this.closeCb(reason);
    } }
    onMessage(cb) { this.msgCb = cb; }
    onClose(cb) { this.closeCb = cb; }
    async send(msg) {
        if (this.closed || !this.proc.stdin?.writable)
            throw new Error("transporte stdio fechado");
        this.proc.stdin.write(JSON.stringify(msg) + "\n");
    }
    async close() {
        this.closed = true;
        this.proc.stdin?.end();
        const p = this.proc;
        await new Promise((res) => { const t = setTimeout(() => { p.kill("SIGKILL"); res(); }, 1500); p.once("exit", () => { clearTimeout(t); res(); }); p.kill(); });
    }
}
/** Streamable HTTP: POST por mensagem; a resposta é JSON ou um stream SSE com mensagens JSON-RPC. */
export class HttpTransport {
    url;
    headers;
    msgCb = () => { };
    closeCb = () => { };
    sessionId = null;
    protocolVersion = null;
    constructor(url, headers = {}) {
        this.url = url;
        this.headers = headers;
        new URL(url);
    }
    onMessage(cb) { this.msgCb = cb; }
    onClose(cb) { this.closeCb = cb; }
    async send(msg) {
        const res = await fetch(this.url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...this.headers,
                ...(this.sessionId && { "Mcp-Session-Id": this.sessionId }),
                ...(this.protocolVersion && { "MCP-Protocol-Version": this.protocolVersion }),
            },
            body: JSON.stringify(msg),
            signal: AbortSignal.timeout(120_000),
        });
        const sid = res.headers.get("mcp-session-id");
        if (sid)
            this.sessionId = sid;
        if (!res.ok)
            throw new Error(`servidor MCP respondeu HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
        if (res.status === 202 || !res.body)
            return; // notificação aceita
        const ct = res.headers.get("content-type") ?? "";
        if (ct.includes("text/event-stream")) {
            const dec = new TextDecoder();
            let buf = "";
            for await (const part of res.body) {
                buf += dec.decode(part, { stream: true });
                let i;
                while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
                    const block = buf.slice(0, i);
                    buf = buf.slice(i + (buf[i] === "\r" ? 4 : 2));
                    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
                    if (data) {
                        try {
                            this.msgCb(JSON.parse(data));
                        }
                        catch { /* evento não-JSON */ }
                    }
                }
            }
        }
        else {
            const text = await res.text();
            if (text.trim()) {
                const j = JSON.parse(text);
                for (const m of Array.isArray(j) ? j : [j])
                    this.msgCb(m);
            }
        }
    }
    async close() {
        if (this.sessionId)
            await fetch(this.url, { method: "DELETE", headers: { ...this.headers, "Mcp-Session-Id": this.sessionId }, signal: AbortSignal.timeout(3000) }).catch(() => undefined);
        this.closeCb("fechado");
    }
}
//# sourceMappingURL=Transports.js.map