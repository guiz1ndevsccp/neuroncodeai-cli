import { McpManager } from "../mcp/McpManager.js";

/**
 * Servidores MCP prontos. Cada um é um processo extra: em PCs de 4 GB ligue só o necessário.
 * Nada é autorizado automaticamente — o agente só chama uma ferramenta MCP depois de `neuroncode mcp allow` (e cada chamada pede aprovação).
 */
export interface McpPreset {
  id: string; name: string; description: string;
  /** Comando a executar; `{workspace}` vira a pasta de trabalho atual. */
  command: string;
  /** Programa externo necessário além do Node. */
  needs?: "node" | "uv";
  /** Variáveis de ambiente que o usuário precisa informar. */
  env?: string[];
  /** Ferramentas só de leitura que costumam ser seguras de autorizar. */
  readOnly?: string[];
}

export const MCP_PRESETS: readonly McpPreset[] = [
  { id: "filesystem", name: "Arquivos", description: "ler e listar arquivos fora do workspace do agente (limitado à pasta informada)", command: "npx -y @modelcontextprotocol/server-filesystem {workspace}", needs: "node", readOnly: ["read_text_file", "list_directory", "search_files", "directory_tree", "get_file_info"] },
  { id: "memory", name: "Memória em grafo", description: "grafo de conhecimento persistente (entidades e relações)", command: "npx -y @modelcontextprotocol/server-memory", needs: "node", readOnly: ["read_graph", "search_nodes", "open_nodes"] },
  { id: "sequential-thinking", name: "Raciocínio em etapas", description: "ajuda modelos a decompor problemas difíceis passo a passo", command: "npx -y @modelcontextprotocol/server-sequential-thinking", needs: "node", readOnly: ["sequentialthinking"] },
  { id: "context7", name: "Documentação de bibliotecas", description: "documentação atualizada de bibliotecas e frameworks (precisa de internet)", command: "npx -y @upstash/context7-mcp", needs: "node", readOnly: ["resolve-library-id", "get-library-docs"] },
  { id: "playwright", name: "Navegador (Playwright)", description: "abrir páginas e testar interfaces web (pesado: evite em 4 GB)", command: "npx -y @playwright/mcp@latest", needs: "node" },
  { id: "github", name: "GitHub", description: "issues, PRs e repositórios (precisa de GITHUB_PERSONAL_ACCESS_TOKEN)", command: "npx -y @modelcontextprotocol/server-github", needs: "node", env: ["GITHUB_PERSONAL_ACCESS_TOKEN"] },
  { id: "git", name: "Git", description: "status, diff, log e commits do repositório atual", command: "uvx mcp-server-git --repository {workspace}", needs: "uv", readOnly: ["git_status", "git_diff_unstaged", "git_diff_staged", "git_log", "git_show"] },
  { id: "fetch", name: "Buscar páginas web", description: "baixar uma URL e converter em texto (precisa de internet)", command: "uvx mcp-server-fetch", needs: "uv", readOnly: ["fetch"] },
  { id: "sqlite", name: "SQLite", description: "consultar e analisar um banco SQLite local", command: "uvx mcp-server-sqlite --db-path {workspace}/dados.db", needs: "uv", readOnly: ["read_query", "list_tables", "describe_table"] },
];

export const findPreset = (id: string): McpPreset | undefined => MCP_PRESETS.find((p) => p.id === id.trim().toLowerCase());

export interface PresetResult { name: string; added: boolean; note: string }

/** Cadastra o preset no mcp.json (desde que o nome esteja livre). `allowReadOnly` autoriza as ferramentas só de leitura. */
export function installPreset(m: McpManager, p: McpPreset, workspace: string, o: { allowReadOnly?: boolean; env?: Record<string, string> } = {}): PresetResult {
  if (m.servers()[p.id]) return { name: p.id, added: false, note: "já cadastrado" };
  const cmd = p.command.replaceAll("{workspace}", /\s/.test(workspace) ? `"${workspace}"` : workspace);
  m.add(p.id, { command: cmd, ...(o.env && Object.keys(o.env).length && { env: o.env }) });
  if (o.allowReadOnly && p.readOnly?.length) m.allow(p.id, p.readOnly);
  const extra = [p.needs === "uv" ? "precisa do `uv` instalado (uvx)" : "", p.env?.length && !o.env ? `defina ${p.env.join(", ")} (neuroncode mcp add com --env) ou edite mcp.json` : ""].filter(Boolean).join("; ");
  return { name: p.id, added: true, note: `${o.allowReadOnly && p.readOnly?.length ? `leitura autorizada (${p.readOnly.length})` : "nenhuma ferramenta autorizada ainda"}${extra ? `; ${extra}` : ""}` };
}
