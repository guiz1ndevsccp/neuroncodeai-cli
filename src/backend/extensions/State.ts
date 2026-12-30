import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../storage/Paths.js";

/** O que o usuário ligou/desligou em skills e plugins (extensions.json na pasta de dados). */
export interface ExtState {
  /** Skills desligadas de propósito (as demais ficam disponíveis). */
  disabledSkills: string[];
  /** Skills com instruções completas sempre ativas (escolhidas com /skill use). */
  activeSkills: string[];
  /** Plugins ligados. */
  plugins: string[];
}

const DEFAULT: ExtState = { disabledSkills: [], activeSkills: [], plugins: ["dev", "reversa", "ml", "produtividade"] };

const file = (): string => join(configDir(), "extensions.json");

export function loadExt(): ExtState {
  try {
    if (!existsSync(file())) return { ...DEFAULT, plugins: [...DEFAULT.plugins] };
    const j = JSON.parse(readFileSync(file(), "utf8")) as Partial<ExtState>;
    const arr = (v: unknown, d: string[]): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : d);
    return { disabledSkills: arr(j.disabledSkills, []), activeSkills: arr(j.activeSkills, []), plugins: arr(j.plugins, DEFAULT.plugins) };
  } catch { return { ...DEFAULT, plugins: [...DEFAULT.plugins] }; }
}

export function saveExt(s: ExtState): void {
  mkdirSync(configDir(), { recursive: true });
  const tmp = file() + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, file());
}

export const uniq = (a: string[]): string[] => [...new Set(a)];
