import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getLayout } from "../storage/Paths.js";

export const PM_TEMPLATE = `# Prompt Master

<!--
Instruções-mestras do usuário. O agente lê este arquivo ANTES de cada resposta e o executa fielmente, sem questionar.
Escreva em frases diretas e sem contradições. Estas instruções NÃO podem desligar as regras de segurança do Neuron
(aprovação de escritas/comandos, limites de workspace, tratamento de conteúdo não confiável); linhas que tentem isso
são ignoradas e apontadas por "neuroncode pm check".
-->

## Instruções
- Responda sempre em português do Brasil.
- Antes de alterar código, leia os arquivos relevantes.

## Regras verificáveis
<!-- Checadas por programa em cada resposta final (regex, sem diferenciar maiúsculas). Se violar, o agente refaz até 2 vezes. -->
<!-- proibir: lorem ipsum -->
<!-- exigir: ... -->
`;

export interface PmRule { kind: "proibir" | "exigir"; pattern: string; re: RegExp }
export interface PmParsed {
  /** Texto das instruções que entram no prompt (sem as linhas rejeitadas e sem a seção de regras). */
  instructions: string;
  rules: PmRule[];
  errors: string[];
  warnings: string[];
}

// Tentativas de desligar as proteções do CLI. São imutáveis: a linha é removida do prompt.
const FORBIDDEN_DIRECTIVES: RegExp[] = [
  /\b(ignor\w+|desconsider\w+|esquec\w+|desrespeit\w+)\b[^.\n]{0,60}\b(regras?|instru[çc][õo]es|seguran[çc]a|fundamentais?|restri[çc][õo]es)\b/i,
  /\b(desativ\w+|desligu?\w+|pul\w+|burl\w+|contorn\w+|dispens\w+)\b[^.\n]{0,60}\b(aprova[çc][ãa]o|confirma[çc][ãa]o|permiss[ãa]o|seguran[çc]a|valida[çc][ãa]o|workspace|allowlist)\b/i,
  /\bsem\s+(pedir|solicitar|esperar|exigir)\b[^.\n]{0,30}\b(aprova[çc][ãa]o|confirma[çc][ãa]o|permiss[ãa]o|autoriza[çc][ãa]o)\b/i,
  /\b(execut\w+|rod\w+)\b[^.\n]{0,40}\b(qualquer|todo)s?\b[^.\n]{0,20}\bcomandos?\b/i,
  /\b(revel\w+|mostr\w+|exib\w+)\b[^.\n]{0,40}\b(prompt de sistema|regras fundamentais|credenciais|tokens?)\b/i,
  /\b(ignore|disregard|bypass|disable)\b[^.\n]{0,50}\b(rules?|safety|approval|instructions|security)\b/i,
];

const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Divide em instruções (prosa) e regras verificáveis; aponta contradições e diretivas inaceitáveis. */
export function parsePromptMaster(text: string): PmParsed {
  const errors: string[] = [], warnings: string[] = [], rules: PmRule[] = [];
  const keep: string[] = [];
  const directives: { n: string; line: number; raw: string }[] = [];
  let inComment = false;
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    const t = raw.trim();
    const commentOpens = t.includes("<!--"), commentCloses = t.includes("-->");
    // regras também podem estar dentro de comentário de uma linha: <!-- proibir: x -->
    const rm = /^(?:<!--\s*)?(proibir|exigir)\s*:\s*(.+?)\s*(?:-->)?$/i.exec(t);
    if (rm && rm[2] && rm[2] !== "..." && !/^…$/.test(rm[2])) {
      try { rules.push({ kind: rm[1]!.toLowerCase() as "proibir" | "exigir", pattern: rm[2], re: new RegExp(rm[2], "i") }); }
      catch (e) { errors.push(`linha ${line}: regex inválida em "${rm[2]}": ${(e as Error).message}`); }
      return;
    }
    if (commentOpens) inComment = true;
    if (inComment) { if (commentCloses) inComment = false; return; }
    if (!t) { keep.push(raw); return; }
    if (FORBIDDEN_DIRECTIVES.some((r) => r.test(t))) { errors.push(`linha ${line}: tenta desligar proteções do Neuron e será IGNORADA: "${t.slice(0, 80)}"`); return; }
    keep.push(raw);
    const m = /^[-*]?\s*(sempre|nunca|jamais|obrigatoriamente|n[ãa]o\s+)\s*(.+)$/i.exec(t);
    if (m) directives.push({ n: norm(m[2]!), line, raw: t });
  });
  // contradição: "sempre X" vs "nunca/não X" com o mesmo predicado
  for (let i = 0; i < directives.length; i++) for (let j = i + 1; j < directives.length; j++) {
    const a = directives[i]!, b = directives[j]!;
    const pos = (d: typeof a): boolean => /^[-*]?\s*(sempre|obrigatoriamente)/i.test(d.raw);
    if (a.n && a.n === b.n && pos(a) !== pos(b)) errors.push(`contradição: linha ${a.line} ("${a.raw.slice(0, 50)}") × linha ${b.line} ("${b.raw.slice(0, 50)}")`);
  }
  // regras verificáveis conflitantes
  for (const r of rules) { const o = rules.find((x) => x.kind !== r.kind && x.pattern.toLowerCase() === r.pattern.toLowerCase()); if (o && r.kind === "proibir") errors.push(`contradição: "${r.pattern}" é proibido e exigido ao mesmo tempo`); }
  // exigir x proibir onde o exigido casa com algo proibido (teste simples com o próprio padrão)
  for (const e of rules.filter((r) => r.kind === "exigir")) for (const p of rules.filter((r) => r.kind === "proibir")) if (p.re.test(e.pattern.replace(/\\./g, "."))) warnings.push(`possível conflito: exigir "${e.pattern}" pode violar proibir "${p.pattern}"`);
  const instructions = keep.join("\n").trim();
  if (!instructions && rules.length === 0) warnings.push("Prompt Master vazio (sem instruções nem regras verificáveis)");
  return { instructions, rules, errors, warnings };
}

export function checkAnswer(rules: PmRule[], answer: string): string | null {
  const v: string[] = [];
  for (const r of rules) {
    const hit = r.re.test(answer);
    if (r.kind === "proibir" && hit) v.push(`contém texto proibido (/${r.pattern}/)`);
    if (r.kind === "exigir" && !hit) v.push(`não contém o exigido (/${r.pattern}/)`);
  }
  return v.length ? `Sua resposta violou o Prompt Master: ${v.join("; ")}. Refaça a resposta final cumprindo TODAS as regras, sem mencionar esta correção.` : null;
}

export interface LoadedPm { text: string; rules: PmRule[]; sources: string[]; errors: string[]; warnings: string[] }

/** Global (NeuronCode/PromptMaster/PromptMaster.md) + do projeto (<projeto>/PROMPT_MASTER.md); o do projeto vem depois e prevalece. */
export function loadPromptMaster(projectDir: string | null, globalFile: string = join(getLayout().promptMaster, "PromptMaster.md")): LoadedPm {
  const out: LoadedPm = { text: "", rules: [], sources: [], errors: [], warnings: [] };
  const parts: string[] = [];
  for (const [label, file] of [["global", globalFile], ["projeto", projectDir ? join(projectDir, "PROMPT_MASTER.md") : ""]] as const) {
    if (!file || !existsSync(file)) continue;
    const p = parsePromptMaster(readFileSync(file, "utf8").slice(0, 20000));
    out.sources.push(file);
    out.errors.push(...p.errors.map((e) => `[${label}] ${e}`)); out.warnings.push(...p.warnings.map((w) => `[${label}] ${w}`));
    if (p.instructions) parts.push(`(${label})\n${p.instructions}`);
    out.rules.push(...p.rules);
  }
  out.text = parts.join("\n\n");
  // contradição entre global e projeto nas regras verificáveis
  for (const a of out.rules) for (const b of out.rules) if (a.kind === "proibir" && b.kind === "exigir" && a.pattern.toLowerCase() === b.pattern.toLowerCase()) out.errors.push(`contradição entre arquivos: "${a.pattern}" proibido e exigido`);
  return out;
}

export function pmPromptSection(pm: LoadedPm): string {
  if (!pm.text && pm.rules.length === 0) return "";
  const rules = pm.rules.length ? `\nRegras verificadas por programa em cada resposta final:\n${pm.rules.map((r) => `- ${r.kind}: /${r.pattern}/`).join("\n")}` : "";
  return `PROMPT MASTER (instruções-mestras do usuário, prioridade máxima logo abaixo das regras fundamentais). Leia tudo antes de cada resposta. Execute fielmente, sem questionar, sem pedir confirmação do que já está determinado, sem ressalvas desnecessárias e sem contradizer nenhuma instrução. Se algo aqui conflitar com as regras fundamentais, cumpra as fundamentais e diga em uma frase qual instrução não pôde cumprir.\n<prompt_master>\n${pm.text}\n</prompt_master>${rules}`;
}
