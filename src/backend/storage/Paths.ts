import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export interface DocsCtx {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  home: string;
  /** Executa um comando; devolve stdout ou null em falha. Injetável para testar cada SO. */
  exec: (cmd: string, args: string[]) => string | null;
  readFile: (p: string) => string | null;
}

export function realCtx(): DocsCtx {
  return {
    platform: process.platform, env: process.env, home: homedir(),
    exec: (cmd, args) => { const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 5000, windowsHide: true }); return r.status === 0 && typeof r.stdout === "string" ? r.stdout : null; },
    readFile: (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } },
  };
}

export interface DocsResult { path: string; source: string; warnings: string[] }

const expandWin = (s: string, env: Record<string, string | undefined>): string | null => {
  let ok = true;
  const out = s.trim().replace(/%([^%]+)%/g, (m, n: string) => { const v = env[n] ?? env[n.toUpperCase()]; if (v === undefined) ok = false; return v ?? m; });
  return ok ? out : null;
};

/**
 * Pasta "Documentos" do usuário em cada SO:
 *  - Windows: registro (Documentos pode estar redirecionado para OneDrive/outro disco) → PowerShell → %USERPROFILE%\Documents
 *  - macOS: ~/Documents
 *  - Linux/BSD: XDG_DOCUMENTS_DIR (env ou user-dirs.dirs; nome localizado, ex. "Documentos") → xdg-user-dir → ~/Documents
 */
export function resolveDocuments(ctx: DocsCtx): DocsResult {
  const warnings: string[] = [];
  if (ctx.platform === "win32") {
    const P = path.win32;
    const reg = ctx.exec("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders", "/v", "Personal"]);
    const m = reg ? /Personal\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(reg) : null;
    const fromReg = m ? expandWin(m[1]!, ctx.env) : null;
    if (fromReg && P.isAbsolute(fromReg)) return { path: P.normalize(fromReg), source: "registro do Windows (User Shell Folders)", warnings };
    const ps = ctx.exec("powershell", ["-NoProfile", "-Command", "[Environment]::GetFolderPath('MyDocuments')"])?.trim();
    if (ps && P.isAbsolute(ps)) return { path: P.normalize(ps), source: "PowerShell (GetFolderPath)", warnings };
    warnings.push("não consegui consultar a pasta Documentos do Windows; usando %USERPROFILE%\\Documents");
    return { path: P.join(ctx.env["USERPROFILE"] ?? ctx.home, "Documents"), source: "padrão %USERPROFILE%\\Documents", warnings };
  }
  const P = path.posix;
  if (ctx.platform === "darwin") return { path: P.join(ctx.home, "Documents"), source: "macOS ~/Documents", warnings };
  const fix = (v: string): string => v.replace(/^\$HOME|^~(?=\/|$)/, ctx.home).replace(/\/+$/, "");
  const usable = (v: string | null | undefined): string | null => { if (!v) return null; const f = fix(v.trim()); return P.isAbsolute(f) && f !== ctx.home ? f : null; }; // XDG == $HOME significa "desativada"
  const fromEnv = usable(ctx.env["XDG_DOCUMENTS_DIR"]);
  if (fromEnv) return { path: fromEnv, source: "XDG_DOCUMENTS_DIR (ambiente)", warnings };
  const cfgHome = ctx.env["XDG_CONFIG_HOME"] ?? P.join(ctx.home, ".config");
  const file = ctx.readFile(P.join(cfgHome, "user-dirs.dirs"));
  const fm = file ? /^XDG_DOCUMENTS_DIR="?([^"\n]+)"?/m.exec(file) : null;
  const fromFile = usable(fm?.[1]);
  if (fromFile) return { path: fromFile, source: "user-dirs.dirs (XDG)", warnings };
  const fromCmd = usable(ctx.exec("xdg-user-dir", ["DOCUMENTS"])?.trim());
  if (fromCmd) return { path: fromCmd, source: "xdg-user-dir", warnings };
  return { path: P.join(ctx.home, "Documents"), source: "padrão ~/Documents", warnings };
}

const RESERVED_WIN = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Nome de projeto/ferramenta seguro NO SO informado (e portável entre eles). */
export function validateName(name: string, platform: NodeJS.Platform = process.platform): string | null {
  if (!name || name.trim() !== name) return "nome vazio ou com espaços nas pontas";
  if (name.length > 64) return "nome acima de 64 caracteres";
  if (name === "." || name === ".." || name.includes("..")) return 'nome não pode conter ".."';
  if (/[\/\\\0-\x1f]/.test(name)) return "nome não pode conter / \\ ou caracteres de controle";
  if (platform === "win32") {
    if (/[<>:"|?*]/.test(name)) return 'nome não pode conter < > : " | ? * no Windows';
    if (/[. ]$/.test(name)) return "nome não pode terminar com ponto ou espaço no Windows";
    if (RESERVED_WIN.test(name)) return `"${name}" é um nome reservado do Windows`;
  }
  if (name.startsWith("-")) return 'nome não pode começar com "-"';
  return null;
}

export function validatePathLength(p: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === "win32" && p.length > 240) return `caminho com ${p.length} caracteres excede o limite seguro do Windows (240)`;
  return null;
}

export function probeWritable(dir: string): string | null {
  try {
    mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `.neuron-probe-${process.pid}`);
    writeFileSync(f, "ok"); rmSync(f);
    return null;
  } catch (e) { return (e as Error).message; }
}

export interface Layout {
  root: string; projetos: string; ferramentas: string; conversas: string; memoria: string; promptMaster: string; dados: string;
  source: string; warnings: string[];
}
export const SUBDIRS = { projetos: "Projetos", ferramentas: "Ferramentas", conversas: "Conversas", memoria: "Memoria", promptMaster: "PromptMaster", dados: "Dados" } as const;

export function buildLayout(root: string, source: string, warnings: string[] = []): Layout {
  return { root, projetos: path.join(root, SUBDIRS.projetos), ferramentas: path.join(root, SUBDIRS.ferramentas), conversas: path.join(root, SUBDIRS.conversas), memoria: path.join(root, SUBDIRS.memoria), promptMaster: path.join(root, SUBDIRS.promptMaster), dados: path.join(root, SUBDIRS.dados), source, warnings };
}

/** Copia (não move) dados do local antigo ~/.neuron para NeuronCode/Dados, uma única vez. */
export function migrateLegacy(legacy: string, dados: string): boolean {
  if (!existsSync(legacy)) return false;
  mkdirSync(dados, { recursive: true });
  if (readdirSync(dados).length > 0) return false;
  cpSync(legacy, dados, { recursive: true });
  writeFileSync(path.join(dados, ".migrado-de-.neuron"), `copiado de ${legacy} em ${new Date().toISOString()}\n`);
  return true;
}

let memo: { key: string; layout: Layout } | null = null;

/** Raiz = $NEURON_HOME (se definido) ou <Documentos>/NeuronCode. Cai para ~/NeuronCode se Documentos não for gravável. */
export function getLayout(ctx?: DocsCtx): Layout {
  const real = ctx === undefined;
  const c = ctx ?? realCtx();
  const key = c.env["NEURON_HOME"] ?? "";
  if (real && memo && memo.key === key) return memo.layout;
  const custom = c.env["NEURON_HOME"];
  let layout: Layout;
  if (custom) layout = buildLayout(custom, "variável NEURON_HOME");
  else {
    const docs = resolveDocuments(c);
    let root = path.join(docs.path, "NeuronCode");
    const warnings = [...docs.warnings];
    const bad = probeWritable(root);
    if (bad) {
      warnings.push(`Documentos não gravável (${bad}); usando ${path.join(c.home, "NeuronCode")}`);
      root = path.join(c.home, "NeuronCode");
    }
    layout = buildLayout(root, docs.source, warnings);
  }
  for (const d of [layout.root, layout.projetos, layout.ferramentas, layout.conversas, layout.memoria, layout.promptMaster, layout.dados]) {
    try { mkdirSync(d, { recursive: true }); }
    catch (e) {
      if (custom || layout.root === path.join(c.home, "NeuronCode")) throw e;
      const fallback = path.join(c.home, "NeuronCode");
      layout = buildLayout(fallback, "fallback em ~/NeuronCode", [...layout.warnings, `Documentos não gravável (${(e as Error).message}); usando ${fallback}`]);
      for (const target of [layout.root, layout.projetos, layout.ferramentas, layout.conversas, layout.memoria, layout.promptMaster, layout.dados]) mkdirSync(target, { recursive: true });
      break;
    }
  }
  if (!custom) {
    try { if (migrateLegacy(path.join(c.home, ".neuron"), layout.dados)) layout.warnings.push(`dados antigos copiados de ~/.neuron para ${layout.dados} (o original foi mantido)`); }
    catch (e) { layout.warnings.push(`migração de ~/.neuron falhou: ${(e as Error).message}`); }
  }
  if (real) memo = { key, layout };
  return layout;
}
export const configDir = (): string => getLayout().dados;
