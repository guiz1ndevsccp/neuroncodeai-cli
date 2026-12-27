import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getLayout, validateName, validatePathLength } from "./Paths.js";

export const NEURON_MD = `# Instruções do projeto para o Neuron Code

<!-- Lido pelo agente como contexto do projeto. NÃO substitui as regras de segurança do CLI. -->

## Stack e comandos
- Linguagem/framework:
- Build:
- Testes:

## Convenções
-

## Áreas sensíveis (não mexer sem pedir)
-
`;

export const caseInsensitiveFs = (): boolean => process.platform === "win32" || process.platform === "darwin";

export function listProjects(): string[] {
  return readdirSync(getLayout().projetos, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name).sort((a, b) => a.localeCompare(b));
}

/** Nome exato do projeto (Windows/macOS ignoram caixa), ou null. */
export function findProject(name: string): string | null {
  const all = listProjects();
  return all.find((n) => n === name) ?? (caseInsensitiveFs() ? all.find((n) => n.toLowerCase() === name.toLowerCase()) ?? null : null);
}

export function projectPath(name: string): string {
  const n = findProject(name);
  if (!n) throw new Error(`projeto "${name}" não existe (veja: neuroncode project list)`);
  return join(getLayout().projetos, n);
}

export function createProject(name: string, pmTemplate: string, platform: NodeJS.Platform = process.platform): string {
  const bad = validateName(name, platform);
  if (bad) throw new Error(`nome de projeto inválido: ${bad}`);
  // Validamos para o SO atual E para o Windows: a pasta é sincronizável entre máquinas.
  const portable = validateName(name, "win32");
  if (portable && platform !== "win32") throw new Error(`nome "${name}" não funcionaria no Windows (${portable}); escolha outro para manter a pasta portátil`);
  const dir = join(getLayout().projetos, name);
  const long = validatePathLength(join(dir, "src", "components", "exemplo"), platform);
  if (long) throw new Error(long);
  if (existsSync(dir) || findProject(name) !== null) throw new Error(`projeto "${name}" já existe`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "NEURON.md"), NEURON_MD);
  writeFileSync(join(dir, "PROMPT_MASTER.md"), pmTemplate);
  return dir;
}
