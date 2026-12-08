import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

export type JsonRpcMessage = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { code: number; message: string } };

export interface Transport {
  send(msg: JsonRpcMessage): Promise<void>;
  onMessage(cb: (m: JsonRpcMessage) => void): void;
  onClose(cb: (reason: string) => void): void;
  close(): Promise<void>;
}

const SAFE_ENV = ["HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "PATHEXT", "COMSPEC"];

/** stdio: JSON-RPC delimitado por quebra de linha, como na especificação MCP. */
export class StdioTransport implements Transport {
  private proc: ChildProcess;
  private msgCb: (m: JsonRpcMessage) => void = () => {};
  private closeCb: (r: string) => void = () => {};
  private stderr = "";
  private closed = false;

  constructor(command: string, args: string[], env: Record<string, string> = {}) {
    const base: Record<string, string> = {};
    for (const k of SAFE_ENV) { const v = process.env[k]; if (v !== undefined) base[k] = v; }
    // Native binaries (for example node.exe) run directly. Windows command
    // shims such as npx.cmd need cmd.exe; MCP command parsing already blocks
    // shell expansion and operators, so arguments remain a fixed argv list.
    const cmdShim = process.platform === "win32" && (/\.(?:cmd|bat)$/i.test(command) || ["npm", "npx", "pnpm", "yarn"].includes(command.toLowerCase()));
    const quote = (s: string): string => /\s|"/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s;
    this.proc = cmdShim
      ? spawn(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", `${quote(command)} ${args.map(quote).join(" ")}`], { env: { ...base, ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
      : spawn(command, args, { env: { ...base, ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    createInterface({ input: this.proc.stdout! }).on("line", (line) => {
      if (!line.trim()) return;
      try { this.msgCb(JSON.parse(line) as JsonRpcMessage); } catch { /* linha não-JSON (log): ignora */ }
    });
    this.proc.stderr!.on("data", (d: Buffer) => { this.stderr = (this.stderr + d.toString()).slice(-4000); });
    this.proc.on("error", (e) => this.fire(`falha ao iniciar "${command}": ${e.message}`));
    this.proc.on("exit", (code) => this.fire(`servidor MCP encerrou (código ${code})${this.stderr ? `: ${this.stderr.trim().slice(-300)}` : ""}`));
  }

  private fire(reason: string): void { if (!this.closed) { this.closed = true; this.closeCb(reason); } }
  onMessage(cb: (m: JsonRpcMessage) => void): void { this.msgCb = cb; }
  onClose(cb: (r: string) => void): void { this.closeCb = cb; }
  async send(msg: JsonRpcMessage): Promise<void> {
    if (this.closed || !this.proc.stdin?.writable) throw new Error("transporte stdio fechado");
    this.proc.stdin.write(JSON.stringify(msg) + "\n");
  }
  async close(): Promise<void> {
    this.closed = true;
    this.proc.stdin?.end();
    const p = this.proc;
    await new Promise<void>((res) => { const t = setTimeout(() => { p.kill("SIGKILL"); res(); }, 1500); p.once("exit", () => { clearTimeout(t); res(); }); p.kill(); });
  }
}

/** Streamable HTTP: POST por mensagem; a resposta é JSON ou um stream SSE com mensagens JSON-RPC. */
export class HttpTransport implements Transport {
  private msgCb: (m: JsonRpcMessage) => void = () => {};
  private closeCb: (r: string) => void = () => {};
  sessionId: string | null = null;
  protocolVersion: string | null = null;

  constructor(private readonly url: string, private readonly headers: Record<string, string> = {}) { new URL(url); }
  onMessage(cb: (m: JsonRpcMessage) => void): void { this.msgCb = cb; }
  onClose(cb: (r: string) => void): void { this.closeCb = cb; }

  async send(msg: JsonRpcMessage): Promise<void> {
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
    if (sid) this.sessionId = sid;
    if (!res.ok) throw new Error(`servidor MCP respondeu HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
    if (res.status === 202 || !res.body) return; // notificação aceita
    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("text/event-stream")) {
      const dec = new TextDecoder(); let buf = "";
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(part, { stream: true });
        let i: number;
        while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + (buf[i] === "\r" ? 4 : 2));
          const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
          if (data) { try { this.msgCb(JSON.parse(data) as JsonRpcMessage); } catch { /* evento não-JSON */ } }
        }
      }
    } else {
      const text = await res.text();
      if (text.trim()) {
        const j = JSON.parse(text) as JsonRpcMessage | JsonRpcMessage[];
        for (const m of Array.isArray(j) ? j : [j]) this.msgCb(m);
      }
    }
  }

  async close(): Promise<void> {
    if (this.sessionId) await fetch(this.url, { method: "DELETE", headers: { ...this.headers, "Mcp-Session-Id": this.sessionId }, signal: AbortSignal.timeout(3000) }).catch(() => undefined);
    this.closeCb("fechado");
  }
}
