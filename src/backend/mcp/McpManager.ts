import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../core/config.js";
import { tokenize } from "../tools/security/CommandPolicy.js";
import { McpClient, type McpCallResult } from "./McpClient.js";
import { HttpTransport, StdioTransport } from "./Transports.js";

export interface McpServerConfig {
  transport: "stdio" | "http";
  command?: string; args?: string[]; env?: Record<string, string>;
  url?: string; headers?: Record<string, string>;
  enabled: boolean;
  /** Ferramentas que o AGENTE pode chamar (ainda sujeitas à aprovação a cada chamada). */
  allow: string[];
}
export class McpPolicyError extends Error {}

export class McpManager {
  private clients = new Map<string, McpClient>();
  constructor(private readonly file: string = join(configDir(), "mcp.json")) {}

  servers(): Record<string, McpServerConfig> {
    if (!existsSync(this.file)) return {};
    return (JSON.parse(readFileSync(this.file, "utf8")) as { servers?: Record<string, McpServerConfig> }).servers ?? {};
  }
  private save(servers: Record<string, McpServerConfig>): void {
    mkdirSync(configDir(), { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify({ servers }, null, 2), { mode: 0o600 }); // pode conter tokens em headers/env
    renameSync(tmp, this.file);
  }

  add(name: string, spec: { command?: string; url?: string; headers?: Record<string, string>; env?: Record<string, string> }): void {
    if (!/^[\w.-]+$/.test(name)) throw new Error("nome inválido (use letras, números, _ . -)");
    const servers = this.servers();
    if (servers[name]) throw new Error(`servidor "${name}" já existe`);
    if (spec.command && spec.url || !spec.command && !spec.url) throw new Error("informe exatamente um entre --command e --url");
    if (spec.url) { new URL(spec.url); servers[name] = { transport: "http", url: spec.url, ...(spec.headers && { headers: spec.headers }), enabled: true, allow: [] }; }
    else { const [cmd, ...args] = tokenize(spec.command!); if (!cmd) throw new Error("comando vazio"); servers[name] = { transport: "stdio", command: cmd, args, ...(spec.env && { env: spec.env }), enabled: true, allow: [] }; }
    this.save(servers);
  }
  remove(name: string): boolean { const s = this.servers(); if (!s[name]) return false; delete s[name]; this.save(s); void this.disconnect(name); return true; }
  private update(name: string, f: (c: McpServerConfig) => void): void {
    const s = this.servers(); const c = s[name];
    if (!c) throw new Error(`servidor "${name}" não existe`);
    f(c); this.save(s);
  }
  setEnabled(name: string, v: boolean): void { this.update(name, (c) => { c.enabled = v; }); if (!v) void this.disconnect(name); }
  allow(name: string, tools: string[]): void { this.update(name, (c) => { c.allow = [...new Set([...c.allow, ...tools])]; }); }
  deny(name: string, tools: string[]): void { this.update(name, (c) => { c.allow = c.allow.filter((t) => !tools.includes(t)); }); }

  async connect(name: string): Promise<McpClient> {
    const cfg = this.servers()[name];
    if (!cfg) throw new McpPolicyError(`servidor MCP "${name}" não existe`);
    if (!cfg.enabled) throw new McpPolicyError(`servidor MCP "${name}" está desativado`);
    const cached = this.clients.get(name);
    if (cached) return cached;
    const t = cfg.transport === "stdio" ? new StdioTransport(cfg.command!, cfg.args ?? [], cfg.env) : new HttpTransport(cfg.url!, cfg.headers);
    const c = new McpClient(t);
    try { await c.initialize(); } catch (e) { await t.close().catch(() => undefined); throw e; }
    this.clients.set(name, c);
    return c;
  }
  async disconnect(name: string): Promise<void> { const c = this.clients.get(name); this.clients.delete(name); await c?.close().catch(() => undefined); }
  async closeAll(): Promise<void> { await Promise.all([...this.clients.keys()].map((n) => this.disconnect(n))); }

  isAllowed(name: string, tool: string): boolean { const c = this.servers()[name]; return !!c && c.enabled && c.allow.includes(tool); }

  /** Chamada feita pelo AGENTE: só ferramentas na allow list do servidor. */
  async callAllowed(name: string, tool: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const cfg = this.servers()[name];
    if (!cfg) throw new McpPolicyError(`servidor MCP "${name}" não existe`);
    if (!cfg.enabled) throw new McpPolicyError(`servidor MCP "${name}" está desativado`);
    if (!cfg.allow.includes(tool)) throw new McpPolicyError(`ferramenta "${tool}" não autorizada no servidor "${name}" (o usuário autoriza com: neuroncode mcp allow ${name} ${tool})`);
    return (await this.connect(name)).callTool(tool, args);
  }

  /** Ferramentas autorizadas de servidores ativos, para o agente descobrir o que existe. */
  async describeAllowed(): Promise<string> {
    const lines: string[] = [];
    for (const [name, cfg] of Object.entries(this.servers())) {
      if (!cfg.enabled || cfg.allow.length === 0) continue;
      try {
        const tools = (await (await this.connect(name)).listTools()).filter((t) => cfg.allow.includes(t.name));
        for (const t of tools) lines.push(`${name}.${t.name}: ${t.description ?? ""} schema=${JSON.stringify(t.inputSchema ?? {}).slice(0, 400)}`);
      } catch (e) { lines.push(`${name}: indisponível (${(e as Error).message})`); }
    }
    return lines.length ? lines.join("\n") : "nenhuma ferramenta MCP autorizada";
  }
}
