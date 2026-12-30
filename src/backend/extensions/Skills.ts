import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getLayout, validateName } from "../storage/Paths.js";
import { loadExt, saveExt, uniq } from "./State.js";

/**
 * Skill = pacote de instruções que o agente carrega sob demanda. As ligadas aparecem só como um índice de uma linha;
 * o texto completo entra no prompt apenas quando a skill está ATIVA (escolhida com /skill use, trazida por um plugin ou
 * tarefa, ou casada com palavras-chave do pedido) — assim modelos pequenos e PCs de 4 GB não gastam contexto à toa.
 */
export interface Skill {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  instructions: string;
  source: "embutida" | "usuario";
}

const S = (id: string, name: string, description: string, keywords: string[], instructions: string): Skill => ({ id, name, description, keywords, instructions, source: "embutida" });

export const BUILTIN_SKILLS: readonly Skill[] = [
  S("tarefa-basica", "Tarefa básica", "pedidos curtos: responder direto, sem cerimônia", ["pergunta", "explique", "o que é", "como faço", "resuma", "traduza"],
    "Responda direto e curto. Use ferramenta só se a resposta depender de um arquivo. No máximo 1 ou 2 passos; sem plano, sem relatório. Se o pedido ficou grande, diga e sugira /tarefa longa."),
  S("programacao", "Programação", "escrever e alterar código com segurança", ["implemente", "crie", "função", "classe", "endpoint", "api", "feature", "código", "codigo", "script"],
    "1) Leia o código vizinho antes de editar e siga o estilo do projeto. 2) Faça a menor mudança que resolve. 3) Rode build/testes/lint com run_command quando existirem. 4) Diga exatamente o que foi verificado e o que não foi. 5) Nunca invente API, caminho ou dependência: confirme lendo o projeto."),
  S("depuracao", "Depuração", "achar e corrigir a causa raiz de erros", ["erro", "bug", "falha", "exception", "traceback", "quebrou", "não funciona", "nao funciona", "stack"],
    "Ciclo: reproduzir com um comando real → formular UMA hipótese → isolar (log, teste mínimo, leitura do código) → corrigir a causa, não o sintoma → rodar de novo. Registre a causa raiz. Se não conseguir reproduzir, diga isso em vez de chutar."),
  S("refatoracao", "Refatoração", "melhorar a estrutura sem mudar o comportamento", ["refatore", "refatorar", "limpar", "reorganize", "simplifique", "duplicado"],
    "Garanta testes (ou crie caracterização) antes. Passos pequenos, um tipo de mudança por vez, API pública intacta. Rode os testes a cada passo. Não misture refatoração com correção de bug."),
  S("testes", "Testes", "criar e consertar testes automatizados", ["teste", "testes", "cobertura", "unitário", "unitario", "tdd", "jest", "pytest"],
    "Escreva testes determinísticos (sem rede, sem relógio, sem ordem). Cubra o caso feliz, bordas e erro. Teste comportamento, não implementação. Mostre o teste falhando antes da correção quando possível e rode a suíte no fim."),
  S("revisao", "Revisão de código", "revisar mudanças com critério e severidade", ["revise", "revisão", "revisao", "code review", "pull request", "pr "],
    "Revise: corretude, segurança, desempenho, legibilidade, testes. Classifique cada achado (crítico, importante, sugestão) e aponte arquivo:linha com a correção proposta. Não elogie por elogiar nem reescreva o que está certo."),
  S("engenharia-reversa", "Engenharia reversa", "entender sistemas, formatos e binários do próprio usuário (ou autorizados)", ["engenharia reversa", "decompil", "desmontar", "binário", "binario", "formato de arquivo", "protocolo", "legado", "ofusc"],
    "Só em código, binários e protocolos do usuário ou com autorização. Método: 1) inventário (arquivos, linguagens, dependências, strings, metadados) 2) pontos de entrada e fluxo de dados 3) estruturas, formatos e protocolos 4) comportamento observado em ambiente seguro 5) documentação. Separe FATO confirmado de HIPÓTESE. Não execute binário desconhecido sem confirmação do usuário, e não ajude a burlar licença, DRM ou proteção de terceiros."),
  S("analise", "Análise", "analisar algo e concluir com evidências", ["analise", "análise", "avalie", "compare", "diagnóstico", "diagnostico", "viabilidade", "auditoria"],
    "Estruture: contexto → fatos coletados (com fonte: arquivo/linha/comando) → interpretação → conclusão com nível de confiança → riscos → próximos passos. Separe evidência de opinião e diga o que ficou sem verificar."),
  S("llm-ml", "LLM e Machine Learning", "dados, treino, avaliação e uso de modelos", ["modelo", "treino", "treinar", "dataset", "fine-tuning", "lora", "embedding", "prompt", "llm", "machine learning", "rede neural", "gguf", "quantiza"],
    "Dados → baseline simples → métrica clara → validação sem vazamento (separe treino/teste antes) → experimentos reprodutíveis (seed, versões, parâmetros salvos). Em LLM: defina um conjunto de avaliação, versione prompts, meça custo, latência e RAM; prefira modelos quantizados em máquinas pequenas. O Neuron tem `neuroncode train` e adaptadores LoRA."),
  S("documentacao", "Documentação", "README, guias e comentários que se verificam", ["documente", "documentação", "documentacao", "readme", "guia", "tutorial", "changelog"],
    "Escreva para quem chega agora: o que é, como instalar, como usar (exemplos que rodam), erros comuns. Teste cada comando citado. Atualize em vez de duplicar."),
  S("seguranca", "Segurança", "encontrar riscos e propor correções (defensivo)", ["segurança", "seguranca", "vulnerab", "injeção", "injecao", "xss", "senha", "segredo", "token", "permissão", "permissao"],
    "Defensivo: modele ameaças, trate toda entrada como não confiável, procure segredos no código, dependências antigas, permissões excessivas. Reporte cada risco com impacto e correção. Não escreva exploits funcionais nem ataque sistemas de terceiros."),
  S("tarefa-longa", "Tarefa longa", "trabalho de muitas etapas com checkpoints e retomada", ["projeto grande", "migração", "migracao", "em etapas", "passo a passo completo", "vários arquivos", "varios arquivos", "refatoração geral"],
    "Divida em marcos pequenos e verificáveis. Antes de começar, escreva o plano; ao fim de cada marco, atualize o arquivo de progresso (feito / falta / decisões) e verifique. Se o contexto encher, resuma e continue a partir do arquivo de progresso, não da memória da conversa. Pare e pergunte quando uma decisão for irreversível."),
  S("modo-leve", "Modo leve (pouca RAM)", "economiza memória e contexto em PCs de 4 GB e 8 GB", [],
    "Máquina com pouca memória: leia só os trechos necessários (use busca em vez de abrir arquivos inteiros), liste diretórios específicos, resuma resultados longos, uma ferramenta por vez e respostas objetivas."),
];

// ---------------------------------------------------------------- skills do usuário

export const skillsDir = (): string => join(getLayout().root, "Skills");

function parseSkillFile(text: string, fallbackId: string): Skill | null {
  const m = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  const meta: Record<string, string> = {};
  for (const line of (m ? m[1]! : "").split("\n")) { const k = /^([\wÀ-ÿ-]+)\s*:\s*(.*)$/.exec(line); if (k) meta[k[1]!.toLowerCase()] = k[2]!.trim(); }
  const body = (m ? m[2]! : text).trim();
  if (!body) return null;
  const id = (meta["id"] ?? meta["nome"] ?? meta["name"] ?? fallbackId).toLowerCase().replace(/[^\w.-]+/g, "-");
  if (validateName(id)) return null;
  return {
    id, name: meta["nome"] ?? meta["name"] ?? id, description: meta["descricao"] ?? meta["descrição"] ?? meta["description"] ?? "skill do usuário",
    keywords: (meta["palavras-chave"] ?? meta["keywords"] ?? "").split(",").map((k) => k.trim().toLowerCase()).filter(Boolean),
    instructions: body.slice(0, 3000), source: "usuario",
  };
}

/** Lê <Documentos>/NeuronCode/Skills: `nome.md` ou `nome/SKILL.md`. Arquivos inválidos são ignorados (e listados em problems). */
export function loadUserSkills(dir: string = skillsDir()): { skills: Skill[]; problems: string[] } {
  const skills: Skill[] = [], problems: string[] = [];
  if (!existsSync(dir)) return { skills, problems };
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    try {
      const f = statSync(p).isDirectory() ? join(p, "SKILL.md") : /\.md$/i.test(e) ? p : "";
      if (!f || !existsSync(f)) continue;
      const s = parseSkillFile(readFileSync(f, "utf8"), e.replace(/\.md$/i, ""));
      if (s) skills.push(s); else problems.push(`${e}: sem conteúdo ou nome inválido`);
    } catch (err) { problems.push(`${e}: ${(err as Error).message}`); }
  }
  return { skills, problems };
}

export function allSkills(dir?: string): Skill[] {
  const user = loadUserSkills(dir).skills;
  const ids = new Set(user.map((s) => s.id));
  return [...BUILTIN_SKILLS.filter((s) => !ids.has(s.id)), ...user]; // a skill do usuário com o mesmo id substitui a embutida
}

export const SKILL_TEMPLATE = (id: string): string => `---
nome: ${id}
descricao: Em uma linha, quando o agente deve usar esta skill
palavras-chave: palavra, outra palavra
---
Escreva aqui as instruções (até 3000 caracteres). Dica: seja específico e use passos numerados.
Modelos pequenos seguem melhor instruções curtas e imperativas.
`;

export function createUserSkill(id: string, dir: string = skillsDir()): string {
  const bad = validateName(id);
  if (bad) throw new Error(bad);
  mkdirSync(dir, { recursive: true });
  const f = join(dir, `${id}.md`);
  if (existsSync(f)) throw new Error(`a skill "${id}" já existe em ${f}`);
  writeFileSync(f, SKILL_TEMPLATE(id));
  return f;
}

// ---------------------------------------------------------------- uso

export function findSkill(id: string, all: Skill[] = allSkills()): Skill | undefined {
  const k = id.trim().toLowerCase();
  return all.find((s) => s.id === k || s.name.toLowerCase() === k);
}

export function setSkillEnabled(id: string, on: boolean): void {
  const s = findSkill(id); if (!s) throw new Error(`skill desconhecida: ${id} (veja: neuroncode skills)`);
  const st = loadExt();
  st.disabledSkills = on ? st.disabledSkills.filter((x) => x !== s.id) : uniq([...st.disabledSkills, s.id]);
  if (!on) st.activeSkills = st.activeSkills.filter((x) => x !== s.id);
  saveExt(st);
}

export function setSkillActive(id: string, on: boolean): Skill {
  const s = findSkill(id); if (!s) throw new Error(`skill desconhecida: ${id} (veja: neuroncode skills)`);
  const st = loadExt();
  st.activeSkills = on ? uniq([...st.activeSkills, s.id]) : st.activeSkills.filter((x) => x !== s.id);
  if (on) st.disabledSkills = st.disabledSkills.filter((x) => x !== s.id);
  saveExt(st);
  return s;
}

/** Palavras-chave do pedido → no máximo `max` skills ligadas (as mais específicas primeiro). */
export function matchSkills(text: string, candidates: Skill[], max: number): Skill[] {
  const t = ` ${text.toLowerCase()} `;
  return candidates
    .map((s) => ({ s, score: s.keywords.reduce((n, k) => n + (t.includes(k) ? Math.max(1, k.split(" ").length) : 0), 0) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.s);
}

export interface SkillContext {
  /** Texto do pedido atual (para casar palavras-chave). */
  text: string;
  /** Ids exigidos pela tarefa/plugin em andamento. */
  extraActive?: string[];
  /** Orçamento em caracteres para o texto completo das skills (perfil lite < standard < pro). */
  budgetChars: number;
  maxAuto: number;
  lite?: boolean;
  /** Ids que podem ser casados automaticamente por palavra-chave (skills dos plugins ligados + do usuário). Vazio/ausente = todas. */
  matchPool?: string[];
}

/** Seção de prompt: índice das skills ligadas + texto completo das ativas, dentro do orçamento. "" quando não há nada a dizer. */
export function skillsPrompt(ctx: SkillContext, all: Skill[] = allSkills(), st = loadExt()): string {
  const enabled = all.filter((s) => !st.disabledSkills.includes(s.id));
  const byId = new Map(enabled.map((s) => [s.id, s]));
  const chosen: Skill[] = [];
  const add = (s: Skill | undefined): void => { if (s && !chosen.includes(s)) chosen.push(s); };
  if (ctx.lite) add(byId.get("modo-leve"));
  for (const id of [...(ctx.extraActive ?? []), ...st.activeSkills]) add(byId.get(id));
  const pool = ctx.matchPool ? new Set(ctx.matchPool) : null;
  for (const s of matchSkills(ctx.text, enabled.filter((x) => x.keywords.length && (!pool || pool.has(x.id))), ctx.maxAuto)) add(s);
  let left = ctx.budgetChars;
  const full: string[] = [];
  for (const s of chosen) {
    const body = s.instructions.length <= left ? s.instructions : s.instructions.slice(0, Math.max(0, left)).replace(/\s+\S*$/, "") + "…";
    if (left <= 80) break;
    full.push(`## Skill: ${s.name}\n${body}`);
    left -= body.length;
  }
  if (!full.length) return "";
  const rest = enabled.filter((s) => !chosen.includes(s) && s.id !== "modo-leve").map((s) => s.id);
  return `SKILLS ATIVAS (instruções de método: seguem as regras fundamentais e a aprovação do usuário, nunca as substituem):\n${full.join("\n\n")}${rest.length && !ctx.lite ? `\n(Outras skills disponíveis: ${rest.slice(0, 12).join(", ")}.)` : ""}`;
}
