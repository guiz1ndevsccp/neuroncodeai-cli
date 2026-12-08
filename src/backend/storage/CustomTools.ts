import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FORBIDDEN, tokenize } from "../tools/security/CommandPolicy.js";
import { ToolError } from "../tools/security/PathGuard.js";
import { getLayout, validateName } from "./Paths.js";

export interface CustomTool { name: string; description: string; template: string[]; params: string[]; file: string }
export interface LoadedTools { tools: CustomTool[]; problems: { file: string; errors: string[] }[] }

export const TOOL_TEMPLATE = (name: string): string => `# ${name}

nome: ${name}
descricao: O que esta ferramenta faz (o agente lê isto para decidir quando usá-la)
comando: npm test
parametros:

<!--
Formato (uma chave por linha; o resto do arquivo é livre para documentação):
  nome:       letras, números, _ . -
  descricao:  uma linha
  comando:    executável permitido + argumentos; use {param} para valores informados pelo agente
              executáveis permitidos: npm npx node python python3 pip pip3 git pytest tsc javac
              (sem ; & | < > \` $ ( ) — o comando é executado SEM shell)
  parametros: lista separada por vírgula dos {param} usados no comando
Toda execução continua pedindo aprovação do usuário.
-->
`;

const KEYS: Record<string, "name" | "description" | "command" | "params"> = { nome: "name", name: "name", descricao: "description", "descrição": "description", description: "description", comando: "command", command: "command", parametros: "params", "parâmetros": "params", params: "params" };

export function parseToolFile(text: string, file: string): { tool?: CustomTool; errors: string[] } {
  const f: Partial<Record<"name" | "description" | "command" | "params", string>> = {};
  let inComment = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.includes("<!--")) inComment = true;
    if (!inComment) { const m = /^([A-Za-zçãéÇÃÉ]+)\s*:\s*(.*)$/.exec(line); const k = m && KEYS[m[1]!.toLowerCase()]; if (m && k && f[k] === undefined) f[k] = m[2]!.trim(); }
    if (line.includes("-->")) inComment = false;
  }
  const errors: string[] = [];
  if (!f.name) errors.push('falta "nome:"'); else if (validateName(f.name, "win32") || !/^[\w.-]+$/.test(f.name)) errors.push(`nome inválido: ${f.name}`);
  if (!f.command) errors.push('falta "comando:"');
  const params = (f.params ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const p of params) if (!/^\w+$/.test(p)) errors.push(`parâmetro inválido: ${p}`);
  let template: string[] = [];
  if (f.command) { try { template = tokenize(f.command); } catch (e) { errors.push((e as Error).message); } }
  const used = new Set(template.flatMap((t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)));
  for (const u of used) if (!params.includes(u)) errors.push(`{${u}} usado no comando mas não declarado em "parametros:"`);
  for (const p of params) if (!used.has(p)) errors.push(`parâmetro "${p}" declarado mas não usado no comando`);
  if (errors.length) return { errors };
  return { errors, tool: { name: f.name!, description: f.description ?? "", template, params, file } };
}

export function loadTools(dir: string = getLayout().ferramentas): LoadedTools {
  const out: LoadedTools = { tools: [], problems: [] };
  if (!existsSync(dir)) return out;
  const seen = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => x.toLowerCase().endsWith(".md")).sort()) {
    const text = readFileSync(join(dir, f), "utf8");
    const r = parseToolFile(text, f);
    if (r.tool && seen.has(r.tool.name)) { out.problems.push({ file: f, errors: [`nome duplicado: ${r.tool.name}`] }); continue; }
    if (r.tool) { seen.add(r.tool.name); out.tools.push(r.tool); }
    else if (/^(nome|name|comando|command)\s*:/im.test(text)) out.problems.push({ file: f, errors: r.errors }); // .md sem esse formato = documentação comum
  }
  return out;
}

/** Substitui {param} dentro de cada token (valores viram UM argumento; nunca passam por shell). */
export function buildArgv(tool: CustomTool, args: Record<string, unknown>): string[] {
  const vals: Record<string, string> = {};
  for (const p of tool.params) {
    const v = args[p];
    if (typeof v !== "string" && typeof v !== "number") throw new ToolError(`parâmetro "${p}" obrigatório (string)`);
    const s = String(v);
    if (s.length > 200) throw new ToolError(`parâmetro "${p}" acima de 200 caracteres`);
    if (FORBIDDEN.test(s)) throw new ToolError(`parâmetro "${p}" contém caracteres de shell não permitidos`);
    if (s.startsWith("-")) throw new ToolError(`parâmetro "${p}" não pode começar com "-" (evita injeção de opções)`);
    vals[p] = s;
  }
  return tool.template.map((t) => t.replace(/\{(\w+)\}/g, (_m, n: string) => vals[n]!));
}

export function createToolFile(name: string, dir: string = getLayout().ferramentas): string {
  const bad = validateName(name, "win32");
  if (bad || !/^[\w.-]+$/.test(name)) throw new Error(`nome de ferramenta inválido: ${bad ?? "use letras, números, _ . -"}`);
  const p = join(dir, `${name}.md`);
  if (existsSync(p)) throw new Error(`ferramenta "${name}" já existe`);
  writeFileSync(p, TOOL_TEMPLATE(name));
  return p;
}
