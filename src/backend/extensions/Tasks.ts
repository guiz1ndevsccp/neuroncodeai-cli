import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Tipos de tarefa e seus ARTIFACTS: arquivos Markdown que o agente cria e mantém atualizados dentro do workspace
 * (artefatos/<tarefa>/…). Eles dão estrutura ao trabalho, servem de memória entre sessões (principalmente em tarefas longas
 * e em máquinas com pouco contexto) e ficam como entrega final que o usuário pode ler, versionar e compartilhar.
 */
export interface ArtifactFile { file: string; purpose: string; template: string }
export interface TaskType {
  id: string; name: string; aliases: string[]; description: string;
  keywords: string[];
  /** Agente preferido quando o modo é automático. */
  agent: string;
  /** Skills ativas enquanto a tarefa estiver em andamento. */
  skills: string[];
  guidance: string;
  artifacts: ArtifactFile[];
}

const T = (title: string, body: string): string => `# ${title} — {{titulo}}\n\n_Tipo: {{tipo}} · Criado em {{data}}_\n\n${body}\n`;

export const TASK_TYPES: readonly TaskType[] = [
  { id: "basica", name: "Tarefa básica", aliases: ["simples", "rapida", "rápida", "basico", "básica"], description: "pedido curto e direto, sem arquivos extras",
    keywords: ["o que é", "explique", "resuma", "traduza", "como faço"], agent: "auto", skills: ["tarefa-basica"],
    guidance: "Tarefa básica: resolva em poucos passos e responda direto no chat. Não crie arquivos de relatório.", artifacts: [] },
  { id: "programacao", name: "Programação", aliases: ["codigo", "código", "dev", "feature", "implementar"], description: "implementar ou alterar código com plano, mudanças e verificação",
    keywords: ["implemente", "crie uma função", "adicione", "novo endpoint", "nova feature", "desenvolva"], agent: "coding", skills: ["programacao", "testes"],
    guidance: "Tarefa de programação: 1) escreva o PLANO antes de editar; 2) implemente em passos pequenos; 3) rode build/testes; 4) feche o RELATORIO com o que mudou e o que foi realmente verificado.",
    artifacts: [
      { file: "PLANO.md", purpose: "objetivo, arquivos a alterar, passos e critérios de aceite", template: T("Plano", "## Objetivo\n\n## Arquivos a alterar\n- \n\n## Passos\n1. \n\n## Critérios de aceite\n- [ ] \n\n## Riscos\n") },
      { file: "RELATORIO.md", purpose: "o que mudou, como verificar e resultado dos comandos", template: T("Relatório", "## O que mudou\n- \n\n## Como verificar\n```\n\n```\n\n## Verificado (comando → resultado)\n- \n\n## Não verificado / pendências\n- \n") },
    ] },
  { id: "depuracao", name: "Depuração", aliases: ["bug", "debug", "erro", "correcao", "correção"], description: "reproduzir, achar a causa raiz e corrigir",
    keywords: ["erro", "bug", "exception", "traceback", "quebrou", "não funciona", "nao funciona"], agent: "debug", skills: ["depuracao"],
    guidance: "Depuração: registre a REPRODUCAO (comando e saída reais) antes de mexer; teste uma hipótese por vez; ao corrigir, atualize CAUSA-RAIZ.md com a causa, a correção e a verificação (rodar de novo).",
    artifacts: [
      { file: "REPRODUCAO.md", purpose: "como reproduzir: ambiente, passos, comando e saída do erro", template: T("Reprodução", "## Ambiente\n\n## Passos\n1. \n\n## Comando e saída do erro\n```\n\n```\n") },
      { file: "CAUSA-RAIZ.md", purpose: "hipóteses testadas, causa raiz, correção e verificação", template: T("Causa raiz", "## Hipóteses testadas\n| # | Hipótese | Como testei | Resultado |\n|---|----------|-------------|-----------|\n\n## Causa raiz\n\n## Correção\n\n## Verificação (rodei de novo?)\n") },
    ] },
  { id: "longa", name: "Tarefa longa", aliases: ["grande", "projeto", "etapas", "migracao", "migração"], description: "trabalho de muitas etapas, com marcos e retomada entre sessões",
    keywords: ["projeto grande", "migração", "migracao", "em etapas", "vários arquivos", "varios arquivos"], agent: "coding", skills: ["tarefa-longa", "programacao"],
    guidance: "Tarefa longa: no começo da sessão LEIA PROGRESSO.md e continue de onde parou. Trabalhe um marco por vez; ao fim de cada marco, atualize PROGRESSO.md (feito, falta, decisões, próximo passo) ANTES de seguir. Não dependa da memória da conversa.",
    artifacts: [
      { file: "PLANO.md", purpose: "marcos pequenos e verificáveis, em ordem", template: T("Plano", "## Objetivo final\n\n## Marcos\n- [ ] M1: \n- [ ] M2: \n- [ ] M3: \n\n## Fora do escopo\n") },
      { file: "PROGRESSO.md", purpose: "estado atual para retomar: feito, falta, decisões, próximo passo", template: T("Progresso", "## Feito\n- \n\n## Falta\n- \n\n## Decisões\n- \n\n## Próximo passo (comece por aqui)\n- \n") },
    ] },
  { id: "engenharia-reversa", name: "Engenharia reversa completa", aliases: ["reversa", "re", "reverse", "legado", "decompilar"], description: "entender um sistema, formato ou binário: inventário, arquitetura, protocolos e achados",
    keywords: ["engenharia reversa", "decompil", "legado", "formato de arquivo", "protocolo", "ofusc", "binário", "binario", "sem documentação"], agent: "coding", skills: ["engenharia-reversa", "analise", "tarefa-longa"],
    guidance: "Engenharia reversa (apenas em material do usuário ou autorizado): preencha na ordem INVENTARIO → ARQUITETURA → FORMATOS-E-PROTOCOLOS → ACHADOS, citando arquivo e linha/offset de cada fato. Marque FATO confirmado ou HIPÓTESE. Não execute binários desconhecidos sem confirmação e não ajude a burlar licenças ou proteções de terceiros.",
    artifacts: [
      { file: "INVENTARIO.md", purpose: "arquivos, linguagens, dependências, pontos de entrada, strings e metadados", template: T("Inventário", "## Alvo e autorização\n\n## Arquivos e linguagens\n\n## Dependências\n\n## Pontos de entrada\n\n## Strings, configurações e metadados relevantes\n") },
      { file: "ARQUITETURA.md", purpose: "módulos, fluxo de dados, estado e integrações", template: T("Arquitetura", "## Visão geral\n\n## Módulos e responsabilidades\n\n## Fluxo principal (passo a passo)\n\n## Estado e persistência\n\n## Integrações externas\n") },
      { file: "FORMATOS-E-PROTOCOLOS.md", purpose: "estruturas de dados, formatos de arquivo e mensagens", template: T("Formatos e protocolos", "## Estruturas de dados\n| Campo | Offset/posição | Tipo | Significado | Fato/Hipótese |\n|-------|----------------|------|-------------|---------------|\n\n## Mensagens / protocolo\n") },
      { file: "ACHADOS.md", purpose: "fatos confirmados × hipóteses, riscos e lacunas", template: T("Achados", "## Fatos confirmados (com evidência)\n- \n\n## Hipóteses (a confirmar)\n- \n\n## Riscos e pontos frágeis\n- \n\n## O que ficou sem analisar\n- \n\n## Próximos passos\n") },
    ] },
  { id: "analise", name: "Análise", aliases: ["analisar", "avaliacao", "avaliação", "auditoria", "comparar"], description: "analisar algo e concluir com evidências e nível de confiança",
    keywords: ["analise", "análise", "avalie", "compare", "diagnóstico", "diagnostico", "viabilidade", "auditoria"], agent: "file", skills: ["analise"],
    guidance: "Análise: colete fatos primeiro e registre cada um em EVIDENCIAS.md (fonte: arquivo/linha/comando). Só então escreva o RELATORIO.md com conclusão, nível de confiança, riscos e próximos passos. Não conclua além das evidências.",
    artifacts: [
      { file: "EVIDENCIAS.md", purpose: "cada fato coletado com sua fonte", template: T("Evidências", "| # | Fato | Fonte (arquivo:linha / comando) |\n|---|------|----------------------------------|\n") },
      { file: "RELATORIO.md", purpose: "contexto, interpretação, conclusão com confiança, riscos e próximos passos", template: T("Relatório", "## Contexto e pergunta\n\n## Interpretação\n\n## Conclusão (confiança: alta/média/baixa)\n\n## Riscos\n\n## Próximos passos\n\n## Não verificado\n") },
    ] },
  { id: "llm-ml", name: "LLM e Machine Learning", aliases: ["ml", "llm", "ia", "treino", "modelo"], description: "experimentos com dados e modelos: baseline, métricas, avaliação e model card",
    keywords: ["treinar", "treino", "dataset", "fine-tuning", "lora", "embedding", "llm", "machine learning", "rede neural", "gguf", "quantiza", "avaliar modelo"], agent: "coding", skills: ["llm-ml", "analise"],
    guidance: "LLM/ML: defina a métrica e o baseline ANTES de treinar; separe treino/teste antes de qualquer ajuste; registre seed, versões e parâmetros em EXPERIMENTO.md; compare resultados em AVALIACAO.md; descreva uso previsto, limites e RAM necessária no MODEL-CARD.md. Em máquinas pequenas prefira modelos quantizados.",
    artifacts: [
      { file: "EXPERIMENTO.md", purpose: "objetivo, dados, baseline, métricas e configuração reproduzível", template: T("Experimento", "## Objetivo e métrica\n\n## Dados (origem, tamanho, divisão treino/validação/teste)\n\n## Baseline\n\n## Configuração (seed, versões, hiperparâmetros)\n\n## Comandos para reproduzir\n```\n\n```\n") },
      { file: "AVALIACAO.md", purpose: "resultados, comparação com o baseline e análise de erros", template: T("Avaliação", "## Resultados\n| Modelo/execução | Métrica | Valor |\n|------------------|---------|-------|\n\n## Comparação com o baseline\n\n## Erros típicos\n\n## Conclusão e limites\n") },
      { file: "MODEL-CARD.md", purpose: "uso previsto, limitações, riscos e requisitos de RAM/quantização", template: T("Model card", "## Uso previsto\n\n## Fora do escopo\n\n## Limitações e vieses\n\n## Requisitos (RAM, CPU/GPU, quantização, contexto)\n\n## Como carregar e usar\n") },
    ] },
  { id: "documentacao", name: "Documentação", aliases: ["docs", "readme", "guia"], description: "README e guias cujos comandos foram realmente testados",
    keywords: ["documente", "documentação", "documentacao", "readme", "tutorial", "changelog"], agent: "file", skills: ["documentacao"],
    guidance: "Documentação: defina público e estrutura em ESTRUTURA.md, escreva o documento no workspace e registre em VERIFICACAO.md cada comando citado que você realmente conseguiu testar.",
    artifacts: [
      { file: "ESTRUTURA.md", purpose: "público, objetivo e seções planejadas", template: T("Estrutura", "## Público e objetivo\n\n## Seções\n1. \n") },
      { file: "VERIFICACAO.md", purpose: "comandos citados e se foram testados", template: T("Verificação", "| Comando/trecho | Testado? | Resultado |\n|----------------|----------|-----------|\n") },
    ] },
  { id: "seguranca", name: "Segurança (defensiva)", aliases: ["seguranca", "security", "pentest-defensivo", "vulnerabilidades"], description: "modelo de ameaças, achados com severidade e plano de correção",
    keywords: ["vulnerab", "segurança", "seguranca", "injeção", "injecao", "xss", "segredo vazado", "hardening"], agent: "file", skills: ["seguranca", "revisao"],
    guidance: "Segurança defensiva: liste ameaças em AMEACAS.md, registre cada achado em ACHADOS.md com severidade, evidência (arquivo:linha) e correção, e priorize no PLANO-DE-CORRECAO.md. Não escreva exploits funcionais nem teste sistemas de terceiros.",
    artifacts: [
      { file: "AMEACAS.md", purpose: "ativos, fronteiras de confiança e ameaças", template: T("Modelo de ameaças", "## Ativos\n\n## Fronteiras de confiança\n\n## Ameaças\n") },
      { file: "ACHADOS.md", purpose: "achados com severidade, evidência e correção", template: T("Achados", "| # | Severidade | Onde (arquivo:linha) | Descrição | Correção |\n|---|-----------|----------------------|-----------|----------|\n") },
      { file: "PLANO-DE-CORRECAO.md", purpose: "ordem de correção por risco", template: T("Plano de correção", "1. \n") },
    ] },
];

export const ARTIFACTS_DIR = "artefatos";

export function findTaskType(input: string): TaskType | undefined {
  const k = input.trim().toLowerCase();
  return TASK_TYPES.find((t) => t.id === k || t.name.toLowerCase() === k || t.aliases.some((a) => a.toLowerCase() === k));
}

/** Tipo mais provável para um pedido (null se nada se destacar). Só serve de sugestão: arquivos só são criados em /tarefa. */
export function detectTaskType(text: string): TaskType | null {
  const t = ` ${text.toLowerCase()} `;
  let best: { t: TaskType; n: number } | null = null;
  for (const tt of TASK_TYPES) {
    if (tt.id === "basica") continue;
    const n = tt.keywords.reduce((s, k) => s + (t.includes(k) ? 1 : 0), 0);
    if (n > 0 && (!best || n > best.n)) best = { t: tt, n };
  }
  return best && best.n >= 1 ? best.t : null;
}

export interface ActiveTask { typeId: string; title: string; slug: string; /** relativo ao workspace, com "/" */ dir: string; created: string }

export const slugify = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "tarefa";

const fill = (tpl: string, vars: Record<string, string>): string => tpl.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => vars[k] ?? "");

/** Cria artefatos/<AAAA-MM-DD>-<título>/ com os modelos. Não sobrescreve arquivos que já existem (retomar é seguro). */
export function startTask(root: string, type: TaskType, title: string, now = new Date()): { task: ActiveTask; created: string[]; existing: string[] } {
  const date = now.toISOString().slice(0, 10);
  const slug = `${date}-${slugify(title)}`;
  const rel = `${ARTIFACTS_DIR}/${slug}`;
  const dir = join(root, ARTIFACTS_DIR, slug);
  const created: string[] = [], existing: string[] = [];
  if (type.artifacts.length) {
    mkdirSync(dir, { recursive: true });
    const vars = { titulo: title, tipo: type.name, data: date };
    for (const a of type.artifacts) {
      const f = join(dir, a.file);
      if (existsSync(f)) { existing.push(`${rel}/${a.file}`); continue; }
      writeFileSync(f, fill(a.template, vars));
      created.push(`${rel}/${a.file}`);
    }
    const meta: ActiveTask = { typeId: type.id, title, slug, dir: rel, created: now.toISOString() };
    const mf = join(dir, "TAREFA.json");
    if (!existsSync(mf)) writeFileSync(mf, JSON.stringify(meta, null, 2) + "\n");
  }
  return { task: { typeId: type.id, title, slug, dir: rel, created: now.toISOString() }, created, existing };
}

/** Tarefas já criadas no workspace (mais recentes primeiro). */
export function listTasks(root: string): ActiveTask[] {
  const base = join(root, ARTIFACTS_DIR);
  if (!existsSync(base)) return [];
  const out: ActiveTask[] = [];
  for (const e of readdirSync(base)) {
    try { const j = JSON.parse(readFileSync(join(base, e, "TAREFA.json"), "utf8")) as ActiveTask; if (j.typeId && findTaskType(j.typeId)) out.push({ ...j, dir: `${ARTIFACTS_DIR}/${e}`, slug: e }); } catch { /* pasta sem TAREFA.json */ }
  }
  return out.sort((a, b) => b.slug.localeCompare(a.slug));
}

export function resumeTask(root: string, ref: string): ActiveTask | null {
  const all = listTasks(root);
  const k = ref.trim().toLowerCase();
  return all.find((t) => t.slug === k) ?? all.find((t) => t.slug.includes(slugify(k))) ?? null;
}

/** Seção de prompt da tarefa em andamento. */
export function taskPrompt(task: ActiveTask | null): string {
  if (!task) return "";
  const t = findTaskType(task.typeId); if (!t) return "";
  const files = t.artifacts.map((a) => `- ${task.dir}/${a.file}: ${a.purpose}`).join("\n");
  return `TAREFA EM ANDAMENTO: ${t.name} — "${task.title}".\n${t.guidance}${files ? `\nARTEFATOS (já criados com modelos; preencha e mantenha atualizados com edit_file/write_file, caminhos relativos ao workspace; antes de afirmar que terminou, confira se refletem o que foi feito):\n${files}` : ""}`;
}
