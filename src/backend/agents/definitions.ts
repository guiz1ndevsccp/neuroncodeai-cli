import type { ToolName } from "../core/ToolExecutor.js";

export interface AgentDef {
  id: string;
  label: string;
  rules: string;
  tools: readonly ToolName[];
  maxSteps: number;
}

const MEM: readonly ToolName[] = ["remember", "recall"];
const READ: readonly ToolName[] = ["list_dir", "read_file", "search", "retrieve", ...MEM];
const ALL: readonly ToolName[] = ["list_dir", "read_file", "search", "retrieve", "mcp_list", "mcp_call", "tool_list", "tool_run", ...MEM, "write_file", "edit_file", "delete_file", "run_command"];

export const AGENTS: Record<string, AgentDef> = {
  build: {
    id: "build", label: "Build", tools: ALL, maxSteps: 12,
    rules: "Você é o agente BUILD (como no OpenCode): implementa de ponta a ponta. Leia o código relevante, faça mudanças mínimas e coerentes com o estilo do projeto, verifique com comandos reais e só afirme que funciona se a verificação confirmou.",
  },
  plan: {
    id: "plan", label: "Plan", tools: READ, maxSteps: 10,
    rules: "Você é o agente PLAN (somente leitura, como no OpenCode): analise o código e proponha um plano de implementação em passos numerados, com os arquivos a alterar e os riscos. Você NÃO modifica arquivos nem executa comandos; quando o plano estiver pronto, termine com a pergunta se o usuário quer executá-lo (ele usa /build).",
  },
  coding: {
    id: "coding", label: "Coding Agent", tools: ALL, maxSteps: 12,
    rules: "Você é um agente de programação. Leia o código relevante antes de editar, faça mudanças mínimas e coerentes com o estilo do projeto, e verifique com comandos reais quando houver como. Só afirme que algo funciona se um comando de verificação confirmou.",
  },
  debug: {
    id: "debug", label: "Debug Agent", tools: ALL, maxSteps: 12,
    rules: "Você é um agente de depuração. Reproduza o erro com um comando real, localize a causa na leitura do código, corrija a causa (não o sintoma) e rode de novo para confirmar. Relate o que foi e o que não foi reproduzido.",
  },
  file: {
    id: "file", label: "File Agent", tools: ["list_dir", "read_file", "search", "retrieve", ...MEM, "write_file", "edit_file"], maxSteps: 10,
    rules: "Você é um agente de arquivos e documentos. Organize, leia, resuma e edite arquivos do workspace. Você não executa comandos.",
  },
  research: {
    id: "research", label: "Research Agent", tools: READ, maxSteps: 10,
    rules: "Você é um agente de pesquisa em arquivos locais. Só leia e pesquise no workspace; cite arquivo e linha. Você não modifica nada e não acessa a internet.",
  },
  "full-power": {
    id: "full-power", label: "Full Power Agent", tools: ALL, maxSteps: 16,
    rules: "Você é o agente Full Power: siga o plano fornecido, execute com rigor, verifique com comandos reais e corrija falhas. Seja explícito sobre o que foi verificado e o que não foi.",
  },
};

/** Roteador do modo automático: heurística simples e previsível, sobrescrevível com --agent. */
export function routeAgent(text: string): AgentDef {
  const t = text.toLowerCase();
  if (/\b(erro|bug|falha|falhando|exception|traceback|stack ?trace|quebrou|não funciona|nao funciona)\b/.test(t)) return AGENTS["debug"]!;
  if (/\b(pesquis|procur|onde (está|fica|é usado)|encontre|busque)\w*/.test(t) && !/\b(crie|escreva|implemente|corrija|edite)\b/.test(t)) return AGENTS["research"]!;
  if (/\b(pdf|docx|csv|documento|planilha|resuma|resumo)\b/.test(t)) return AGENTS["file"]!;
  return AGENTS["coding"]!;
}
