import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { configDir } from "../core/config.js";

export const PLACEHOLDER_REPO = "SEU_USUARIO/neuroncodeai-cli";
export const PACKAGE = "neuroncodeai-cli";
const TTL_MS = 6 * 3600 * 1000;
const SNOOZE_MS = 24 * 3600 * 1000;

export interface Semver { major: number; minor: number; patch: number; pre: string | null }
export function parseSemver(v: string): Semver {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  if (!m) throw new Error(`versão inválida: "${v}"`);
  return { major: +m[1]!, minor: +m[2]!, patch: +m[3]!, pre: m[4] ?? null };
}
/** -1, 0, 1. Pré-release é menor que a release; pré-releases comparam por identificadores. */
export function compareSemver(a: string, b: string): number {
  const x = parseSemver(a), y = parseSemver(b);
  for (const k of ["major", "minor", "patch"] as const) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  const pa = x.pre.split("."), pb = y.pre.split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const ia = pa[i], ib = pb[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = /^\d+$/.test(ia), nb = /^\d+$/.test(ib);
    if (na && nb) { if (+ia !== +ib) return +ia < +ib ? -1 : 1; }
    else if (na !== nb) return na ? -1 : 1;
    else if (ia !== ib) return ia < ib ? -1 : 1;
  }
  return 0;
}

export interface LatestRelease { version: string; url: string }
export async function fetchLatest(repo: string, apiBase = process.env["NEURON_GITHUB_API"] ?? "https://api.github.com"): Promise<LatestRelease | null> {
  const res = await fetch(`${apiBase}/repos/${repo}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "neuroncodeai-cli" }, signal: AbortSignal.timeout(4000),
  });
  if (res.status === 404) return null; // sem releases publicadas
  if (!res.ok) throw new Error(`GitHub respondeu HTTP ${res.status}`);
  const j = (await res.json()) as { tag_name?: string; html_url?: string };
  if (!j.tag_name) throw new Error("resposta de release sem tag_name");
  parseSemver(j.tag_name);
  return { version: j.tag_name.replace(/^v/, ""), url: j.html_url ?? "" };
}

/** Consulta a versão latest publicada no npm, como fallback para repositórios sem GitHub Release. */
export async function fetchLatestNpm(packageName = PACKAGE, registryBase = process.env["NEURON_NPM_REGISTRY"] ?? "https://registry.npmjs.org"): Promise<LatestRelease | null> {
  const res = await fetch(`${registryBase.replace(/\/+$/, "")}/${encodeURIComponent(packageName)}/latest`, {
    headers: { Accept: "application/json", "User-Agent": "neuroncodeai-cli" }, signal: AbortSignal.timeout(4000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`npm registry respondeu HTTP ${res.status}`);
  const j = (await res.json()) as { version?: string };
  if (!j.version) throw new Error("resposta do npm registry sem version");
  parseSemver(j.version);
  return { version: j.version, url: `https://www.npmjs.com/package/${packageName}/v/${j.version}` };
}

export interface UpdateState { checkedAt: string | null; latest: LatestRelease | null; ignoredVersion: string | null; remindAfter: string | null }
const stateFile = (): string => join(configDir(), "update.json");
export function loadState(): UpdateState {
  const empty: UpdateState = { checkedAt: null, latest: null, ignoredVersion: null, remindAfter: null };
  try { return { ...empty, ...(JSON.parse(readFileSync(stateFile(), "utf8")) as Partial<UpdateState>) }; } catch { return empty; }
}
export function saveState(s: UpdateState): void {
  mkdirSync(configDir(), { recursive: true });
  const tmp = stateFile() + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, stateFile());
}

export type CheckStatus = "unconfigured" | "offline" | "no-releases" | "up-to-date" | "available";
export interface CheckResult { status: CheckStatus; installed: string; latest: LatestRelease | null; fromCache: boolean; detail?: string }

export async function checkForUpdate(o: { repo: string; installed: string; useCache: boolean; now?: Date; npmRegistryBase?: string }): Promise<CheckResult> {
  const now = o.now ?? new Date();
  if (o.repo === PLACEHOLDER_REPO) return { status: "unconfigured", installed: o.installed, latest: null, fromCache: false, detail: "repositório não configurado: neuroncode config set updateRepo <owner/repo>" };
  const st = loadState();
  let latest = st.latest, fromCache = false;
  const fresh = st.checkedAt !== null && now.getTime() - Date.parse(st.checkedAt) < TTL_MS;
  if (o.useCache && fresh) fromCache = true;
  else {
    const [github, npm] = await Promise.allSettled([
      fetchLatest(o.repo),
      fetchLatestNpm(PACKAGE, o.npmRegistryBase),
    ]);
    const candidates = [
      github.status === "fulfilled" ? github.value : null,
      npm.status === "fulfilled" ? npm.value : null,
    ].filter((x): x is LatestRelease => x !== null);
    if (candidates.length) {
      latest = candidates.reduce((a, b) => compareSemver(b.version, a.version) > 0 ? b : a);
      saveState({ ...st, checkedAt: now.toISOString(), latest });
    } else if (github.status === "rejected" && npm.status === "rejected") {
      return { status: "offline", installed: o.installed, latest: st.latest, fromCache: false, detail: `GitHub: ${github.reason instanceof Error ? github.reason.message : github.reason}; npm: ${npm.reason instanceof Error ? npm.reason.message : npm.reason}` };
    } else {
      latest = null;
      saveState({ ...st, checkedAt: now.toISOString(), latest });
    }
  }
  if (!latest) return { status: "no-releases", installed: o.installed, latest: null, fromCache };
  return { status: compareSemver(latest.version, o.installed) > 0 ? "available" : "up-to-date", installed: o.installed, latest, fromCache };
}

/** Avisar no início do chat? Respeita "ignorar esta versão" e "lembrar depois". */
export function shouldNotify(r: CheckResult, st: UpdateState, now = new Date()): boolean {
  if (r.status !== "available" || !r.latest) return false;
  if (st.ignoredVersion === r.latest.version) return false;
  if (st.remindAfter && Date.parse(st.remindAfter) > now.getTime()) return false;
  return true;
}
export const ignoreVersion = (v: string): void => saveState({ ...loadState(), ignoredVersion: v });
export const remindLater = (now = new Date()): void => saveState({ ...loadState(), remindAfter: new Date(now.getTime() + SNOOZE_MS).toISOString() });

function npmBin(): { file: string; shell: boolean } {
  return { file: process.env["NEURON_NPM"] ?? "npm", shell: process.platform === "win32" && !process.env["NEURON_NPM"] };
}
function run(args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  const { file, shell } = npmBin();
  const jsEntry = /\.(?:mjs|cjs|js)$/i.test(file);
  return new Promise((res) => {
    const winCmdShim = process.platform === "win32" && !jsEntry && (shell || /\.(?:cmd|bat)$/i.test(file));
    const quote = (s: string): string => /\s|"/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s;
    const c = winCmdShim
      ? spawn(process.env["ComSpec"] ?? "cmd.exe", ["/d", "/s", "/c", `${quote(file)} ${args.map(quote).join(" ")}`], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
      : spawn(jsEntry ? process.execPath : file, jsEntry ? [file, ...args] : args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    c.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    c.stderr.on("data", (d: Buffer) => { err += d.toString(); });
    c.on("error", (e) => res({ code: null, out, err: err + e.message }));
    c.on("close", (code) => res({ code, out, err }));
  });
}

export type InstallSource = { kind: "npm" } | { kind: "github"; repo: string };

/** O que vai para `npm install -g`: neuroncodeai-cli@1.2.3 (registro npm) ou github:dono/repo#v1.2.3 (direto do GitHub). */
export function installSpec(version: string, source: InstallSource = { kind: "npm" }): string {
  parseSemver(version);
  if (source.kind === "npm") return `${PACKAGE}@${version}`;
  if (!/^[\w.-]+\/[\w.-]+$/.test(source.repo)) throw new Error(`repositório inválido: ${source.repo}`);
  return `github:${source.repo}#v${version}`;
}

export interface InstallResult { ok: boolean; message: string; installedVersion: string | null }
/** Instala a versão EXATA verificada na release (npm valida a integridade do tarball) e confere a versão instalada. */
export async function installVersion(version: string, source: InstallSource = { kind: "npm" }): Promise<InstallResult> {
  const r = await run(["install", "-g", installSpec(version, source)]);
  if (r.code !== 0) {
    const perm = /EACCES|EPERM|permission denied/i.test(r.err + r.out);
    const notFound = source.kind === "npm" && /E404|404 Not Found|is not in this registry/i.test(r.err + r.out);
    if (notFound) return { ok: false, installedVersion: null, message: `${PACKAGE}@${version} ainda não está publicado no npm. Instale direto do GitHub: neuroncode update --source github   (ou: npm install -g github:<dono>/<repo>#v${version})` };
    return { ok: false, installedVersion: null, message: perm
      ? `sem permissão para instalar globalmente. Opções: (1) sudo npm install -g ${PACKAGE}@${version}; (2) configure um prefixo de usuário: npm config set prefix ~/.npm-global e adicione ~/.npm-global/bin ao PATH; (3) use nvm.`
      : `npm falhou (código ${r.code}): ${r.err.trim().slice(-400)}` };
  }
  const ls = await run(["ls", "-g", PACKAGE, "--depth=0", "--json"]);
  let installed: string | null = null;
  try { installed = (JSON.parse(ls.out) as { dependencies?: Record<string, { version?: string }> }).dependencies?.[PACKAGE]?.version ?? null; } catch { /* sem json */ }
  if (installed !== version) return { ok: false, installedVersion: installed, message: `a verificação pós-instalação falhou: esperado ${version}, encontrado ${installed ?? "nenhum"}` };
  return { ok: true, installedVersion: installed, message: `Atualizado para ${installed}. Reinicie o terminal/comando para usar a nova versão. Configurações, histórico e modelos foram preservados.` };
}
