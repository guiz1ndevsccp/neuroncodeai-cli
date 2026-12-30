import { VERSION } from "../../version.js";
import type { JsonRpcMessage, Transport } from "./Transports.js";
import { HttpTransport } from "./Transports.js";

export const PROTOCOL_VERSION = "2025-06-18";
export interface McpTool { name: string; description?: string; inputSchema?: unknown }
export interface McpResource { uri: string; name?: string; mimeType?: string; description?: string }
export interface McpCallResult { isError: boolean; text: string }

export class McpError extends Error { constructor(msg: string, readonly code?: number) { super(msg); } }

export class McpClient {
  private nextId = 1;
  private pending = new Map<number | string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private dead: string | null = null;
  serverInfo: { name?: string; version?: string } = {};
  capabilities: Record<string, unknown> = {};

  constructor(private readonly t: Transport) {
    t.onMessage((m) => this.handle(m));
    t.onClose((r) => this.fail(r));
  }

  private fail(reason: string): void {
    this.dead = reason;
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new McpError(reason)); }
    this.pending.clear();
  }

  private handle(m: JsonRpcMessage): void {
    if (m.id !== undefined && m.method === undefined) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id); clearTimeout(p.timer);
      if (m.error) p.reject(new McpError(m.error.message, m.error.code)); else p.resolve(m.result);
    } else if (m.id !== undefined && m.method) { // requisição do servidor
      const reply: JsonRpcMessage = m.method === "ping" ? { jsonrpc: "2.0", id: m.id, result: {} } : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `cliente não implementa ${m.method}` } };
      void this.t.send(reply).catch(() => undefined);
    }
  }

  request<T = unknown>(method: string, params?: unknown, timeoutMs = 30_000): Promise<T> {
    if (this.dead) return Promise.reject(new McpError(this.dead));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new McpError(`timeout (${timeoutMs} ms) em ${method}`)); }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.t.send({ jsonrpc: "2.0", id, method, ...(params !== undefined && { params }) }).catch((e: Error) => { this.pending.delete(id); clearTimeout(timer); reject(new McpError(e.message)); });
    });
  }

  notify(method: string, params?: unknown): Promise<void> {
    return this.t.send({ jsonrpc: "2.0", method, ...(params !== undefined && { params }) });
  }

  async initialize(): Promise<void> {
    const r = await this.request<{ protocolVersion?: string; capabilities?: Record<string, unknown>; serverInfo?: { name?: string; version?: string } }>("initialize", {
      protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "neuroncodeai-cli", version: VERSION },
    });
    this.serverInfo = r.serverInfo ?? {};
    this.capabilities = r.capabilities ?? {};
    if (this.t instanceof HttpTransport) this.t.protocolVersion = r.protocolVersion ?? PROTOCOL_VERSION;
    await this.notify("notifications/initialized");
  }

  private async paged<T>(method: string, key: string): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const r = await this.request<Record<string, unknown> & { nextCursor?: string }>(method, cursor ? { cursor } : {});
      out.push(...((r[key] as T[] | undefined) ?? []));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return out;
  }

  listTools(): Promise<McpTool[]> { return this.paged<McpTool>("tools/list", "tools"); }
  async listResources(): Promise<McpResource[]> {
    if (!this.capabilities["resources"]) return [];
    return this.paged<McpResource>("resources/list", "resources");
  }
  async readResource(uri: string): Promise<string> {
    const r = await this.request<{ contents?: { text?: string; blob?: string; mimeType?: string }[] }>("resources/read", { uri });
    return (r.contents ?? []).map((c) => c.text ?? (c.blob ? `[binário ${c.mimeType ?? ""}, ${c.blob.length} chars base64]` : "")).join("\n");
  }
  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const r = await this.request<{ content?: { type: string; text?: string }[]; isError?: boolean }>("tools/call", { name, arguments: args }, 60_000);
    const text = (r.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : `[conteúdo ${c.type} omitido]`)).join("\n");
    return { isError: r.isError === true, text };
  }
  close(): Promise<void> { return this.t.close(); }
}
