import { VERSION } from "../../version.js";
import { HttpTransport } from "./Transports.js";
export const PROTOCOL_VERSION = "2025-06-18";
export class McpError extends Error {
    code;
    constructor(msg, code) {
        super(msg);
        this.code = code;
    }
}
export class McpClient {
    t;
    nextId = 1;
    pending = new Map();
    dead = null;
    serverInfo = {};
    capabilities = {};
    constructor(t) {
        this.t = t;
        t.onMessage((m) => this.handle(m));
        t.onClose((r) => this.fail(r));
    }
    fail(reason) {
        this.dead = reason;
        for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new McpError(reason));
        }
        this.pending.clear();
    }
    handle(m) {
        if (m.id !== undefined && m.method === undefined) {
            const p = this.pending.get(m.id);
            if (!p)
                return;
            this.pending.delete(m.id);
            clearTimeout(p.timer);
            if (m.error)
                p.reject(new McpError(m.error.message, m.error.code));
            else
                p.resolve(m.result);
        }
        else if (m.id !== undefined && m.method) { // requisição do servidor
            const reply = m.method === "ping" ? { jsonrpc: "2.0", id: m.id, result: {} } : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `cliente não implementa ${m.method}` } };
            void this.t.send(reply).catch(() => undefined);
        }
    }
    request(method, params, timeoutMs = 30_000) {
        if (this.dead)
            return Promise.reject(new McpError(this.dead));
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { this.pending.delete(id); reject(new McpError(`timeout (${timeoutMs} ms) em ${method}`)); }, timeoutMs);
            this.pending.set(id, { resolve: resolve, reject, timer });
            this.t.send({ jsonrpc: "2.0", id, method, ...(params !== undefined && { params }) }).catch((e) => { this.pending.delete(id); clearTimeout(timer); reject(new McpError(e.message)); });
        });
    }
    notify(method, params) {
        return this.t.send({ jsonrpc: "2.0", method, ...(params !== undefined && { params }) });
    }
    async initialize() {
        const r = await this.request("initialize", {
            protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "neuroncodeai-cli", version: VERSION },
        });
        this.serverInfo = r.serverInfo ?? {};
        this.capabilities = r.capabilities ?? {};
        if (this.t instanceof HttpTransport)
            this.t.protocolVersion = r.protocolVersion ?? PROTOCOL_VERSION;
        await this.notify("notifications/initialized");
    }
    async paged(method, key) {
        const out = [];
        let cursor;
        for (let i = 0; i < 20; i++) {
            const r = await this.request(method, cursor ? { cursor } : {});
            out.push(...(r[key] ?? []));
            cursor = r.nextCursor;
            if (!cursor)
                break;
        }
        return out;
    }
    listTools() { return this.paged("tools/list", "tools"); }
    async listResources() {
        if (!this.capabilities["resources"])
            return [];
        return this.paged("resources/list", "resources");
    }
    async readResource(uri) {
        const r = await this.request("resources/read", { uri });
        return (r.contents ?? []).map((c) => c.text ?? (c.blob ? `[binário ${c.mimeType ?? ""}, ${c.blob.length} chars base64]` : "")).join("\n");
    }
    async callTool(name, args) {
        const r = await this.request("tools/call", { name, arguments: args }, 60_000);
        const text = (r.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : `[conteúdo ${c.type} omitido]`)).join("\n");
        return { isError: r.isError === true, text };
    }
    close() { return this.t.close(); }
}
//# sourceMappingURL=McpClient.js.map