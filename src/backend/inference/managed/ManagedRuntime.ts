/**
 * Runtime embutido: o Neuron Code roda modelos locais SEM Ollama.
 * Na primeira vez que não há Ollama nem API key, ele baixa sozinho (1) o llama-server oficial do llama.cpp e (2) um modelo
 * Qwen3 em GGUF escolhido pela RAM da máquina; depois sobe o servidor em 127.0.0.1 numa porta livre e encerra junto com a sessão.
 * Tudo vai para uma pasta de dados do usuário (fora de Documentos, para não entupir OneDrive) e é reaproveitado nas próximas vezes.
 */
import { spawn } from "node:child_process";
import { chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { totalmem } from "node:os";
import { LOCAL_CATALOG } from "./LocalCatalog.js";
import { once } from "node:events";
import { createServer } from "node:net";
import type { ChildProcess } from "node:child_process";
import { listZip, readEntry, type ZipLimits } from "../../memory/attachments/Zip.js";
import { assertGguf, startLlamaServer } from "../llama/LlamaServer.js";
import { currentMemoryPlan, llamaServerArgs, memoryPlanFor } from "../../core/MemoryPlan.js";

/** Versão do llama.cpp testada com este CLI. NEURON_LLAMA_TAG troca (ex.: b13200). */
export const LLAMA_TAG = "b13146";

export interface ManagedSource { repo: string; file: string }
export interface ManagedModelSpec { id: string; label: string; repo: string; file: string; approxBytes: number; minRamGB: number; /** Fontes alternativas se a primeira falhar (404/fora do ar). */ fallbacks: ManagedSource[]; /** Quantização: os arquivos são resolvidos na API do Hugging Face. */ quant?: string }

/**
 * Modelos pequenos e QUANTIZADOS em 4 bits (Q4): o 0.6B pesa ~0,4 GB e o 1.7B ~1,1 GB, então cabem em PCs de 4 GB e 8 GB.
 * Q8_0 só entra como plano B. A escolha automática vem do MemoryPlan (faixa de RAM).
 */
export const MANAGED_MODELS: readonly ManagedModelSpec[] = [
  { id: "qwen3-0.6b", label: "Qwen3 0.6B (Q4)", repo: "unsloth/Qwen3-0.6B-GGUF", file: "Qwen3-0.6B-Q4_K_S.gguf", approxBytes: 400_000_000, minRamGB: 0, fallbacks: [{ repo: "Qwen/Qwen3-0.6B-GGUF", file: "Qwen3-0.6B-Q8_0.gguf" }] },
  { id: "qwen3-1.7b", label: "Qwen3 1.7B (Q4_K_M)", repo: "unsloth/Qwen3-1.7B-GGUF", file: "Qwen3-1.7B-Q4_K_M.gguf", approxBytes: 1_110_000_000, minRamGB: 6, fallbacks: [{ repo: "Qwen/Qwen3-1.7B-GGUF", file: "Qwen3-1.7B-Q8_0.gguf" }] },
  { id: "qwen3-4b", label: "Qwen3 4B (Q4_K_M)", repo: "Qwen/Qwen3-4B-GGUF", file: "Qwen3-4B-Q4_K_M.gguf", approxBytes: 2_500_000_000, minRamGB: 12, fallbacks: [{ repo: "unsloth/Qwen3-4B-GGUF", file: "Qwen3-4B-Q4_K_M.gguf" }] },
  { id: "qwen3-8b", label: "Qwen3 8B (Q4_K_M)", repo: "Qwen/Qwen3-8B-GGUF", file: "Qwen3-8B-Q4_K_M.gguf", approxBytes: 5_030_000_000, minRamGB: 24, fallbacks: [{ repo: "unsloth/Qwen3-8B-GGUF", file: "Qwen3-8B-Q4_K_M.gguf" }] },
];

export const LOCAL_PREFIX = "local:";
export const managedModelId = (s: ManagedModelSpec): string => `${LOCAL_PREFIX}${s.id}`;
const dynamicSpec = (id: string, repo: string, b: number): ManagedModelSpec => ({ id, label: `${id} (Q4)`, repo, file: "", approxBytes: b * 0.6e9, minRamGB: Math.ceil(b * 0.7), fallbacks: [], quant: "Q4_K_M" });

/** Aceita local:<id> do catálogo ou local:hf:dono/repositorio[:QUANT] (qualquer GGUF do Hugging Face). */
export function parseManagedId(id: string | null | undefined): ManagedModelSpec | null {
  if (!id?.startsWith(LOCAL_PREFIX)) return null;
  const name = id.slice(LOCAL_PREFIX.length);
  const hf = /^hf:([\w-][\w.-]*\/[\w-][\w.-]*)(?::([\w.-]+))?$/.exec(name);
  if (hf) return { ...dynamicSpec(name, hf[1]!, 0), quant: hf[2] ?? "Q4_K_M" };
  const fixed = MANAGED_MODELS.find((m) => m.id === name);
  if (fixed) return fixed;
  const c = LOCAL_CATALOG.find((m) => m[0] === name);
  return c ? dynamicSpec(c[0], c[1], c[2]) : null;
}

/** Modelo do motor embutido: o do plano de memória da faixa de RAM. `wanted` força um específico. */
export function pickManagedModel(ramBytes: number, wanted?: string): ManagedModelSpec {
  const id = wanted ? wanted.replace(LOCAL_PREFIX, "") : memoryPlanFor(ramBytes).localModel;
  const m = parseManagedId(LOCAL_PREFIX + id);
  if (!m) throw new Error(`modelo local desconhecido: ${id} (veja: neuroncode runtime catalog, ou use hf:dono/repositorio)`);
  return m;
}

async function sha256(file: string): Promise<string> {
  const h = createHash("sha256");
  for await (const c of createReadStream(file)) h.update(c as Buffer);
  return h.digest("hex");
}

/** Lista o repositório, escolhe os arquivos da quantização (inclusive partes), baixa e confere o SHA-256. */
async function ensureDynamicModel(s: ManagedModelSpec, o: EnsureOpts): Promise<string> {
  const dir = join(runtimeRoot(), "models", s.repo.replace("/", "--"));
  const manifest = join(dir, `${s.quant}.manifest.json`);
  try {
    const names = JSON.parse(readFileSync(manifest, "utf8")) as string[];
    if (names.length && names.every((n) => existsSync(join(dir, n)))) return join(dir, names[0]!);
  } catch { /* ainda não baixado */ }
  if (s.approxBytes > totalmem() && !process.env["NEURON_FORCE"]) throw new Error(`${s.id} precisa de cerca de ${Math.round(s.approxBytes / 1e9)} GB de memória, mais do que esta máquina tem. Escolha um menor, use uma API key ou defina NEURON_FORCE=1.`);
  const res = await fetch(`${hfBase()}/api/models/${s.repo}/tree/main?recursive=true`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`repositório ${s.repo} indisponível (HTTP ${res.status}). Tente local:hf:dono/repositorio com outro GGUF.`);
  const tree = (await res.json()) as { path: string; lfs?: { oid?: string } }[];
  const q = s.quant!.toLowerCase();
  const files = tree.filter((f) => /\.gguf$/i.test(f.path) && f.path.toLowerCase().includes(q) && !/(^|\/)(mmproj|mtp)/i.test(f.path) && !f.path.split("/").includes("..")).sort((a, b) => a.path.localeCompare(b.path));
  if (!files.length) throw new Error(`nenhum GGUF ${s.quant} em ${s.repo}`);
  const names: string[] = [];
  for (const f of files) {
    const name = basename(f.path), dest = join(dir, name);
    if (!existsSync(dest)) await downloadFile(modelUrl({ repo: s.repo, file: f.path }), dest, (o.progress ?? consoleProgress)(name));
    if (f.lfs?.oid && (await sha256(dest)) !== f.lfs.oid) { rmSync(dest, { force: true }); throw new Error(`SHA-256 não confere em ${name}; arquivo apagado`); }
    assertGguf(dest);
    names.push(name);
  }
  writeFileSync(manifest, JSON.stringify(names));
  return join(dir, names[0]!);
}

/** Pasta dos binários e modelos baixados. */
export function runtimeRoot(env: Record<string, string | undefined> = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env["NEURON_RUNTIME_DIR"]) return resolve(env["NEURON_RUNTIME_DIR"]);
  if (env["NEURON_HOME"]) return join(env["NEURON_HOME"], "Runtime");
  if (platform === "win32") return join(env["LOCALAPPDATA"] ?? join(home, "AppData", "Local"), "NeuronCode", "Runtime");
  if (platform === "darwin") return join(home, "Library", "Application Support", "NeuronCode", "Runtime");
  return join(env["XDG_DATA_HOME"] ?? join(home, ".local", "share"), "NeuronCode", "Runtime");
}

/** Nome do pacote oficial do llama.cpp para este SO/CPU (versão sem GPU: roda em qualquer máquina). */
export function llamaAssetName(tag: string, platform: NodeJS.Platform = process.platform, arch: string = process.arch): string | null {
  const a = arch === "arm64" ? "arm64" : arch === "x64" ? "x64" : null;
  if (!a) return null;
  if (platform === "win32") return `llama-${tag}-bin-win-cpu-${a}.zip`;
  if (platform === "darwin") return `llama-${tag}-bin-macos-${a}.tar.gz`;
  if (platform === "linux") return `llama-${tag}-bin-ubuntu-${a}.tar.gz`;
  return null;
}

const ghBase = (): string => (process.env["NEURON_GH_DOWNLOAD_BASE"] ?? "https://github.com").replace(/\/+$/, "");
const hfBase = (): string => (process.env["NEURON_HF_BASE"] ?? "https://huggingface.co").replace(/\/+$/, "");
export const llamaUrl = (tag: string, asset: string): string => `${ghBase()}/ggml-org/llama.cpp/releases/download/${tag}/${asset}`;
export const modelUrl = (s: { repo: string; file: string }): string => `${hfBase()}/${s.repo}/resolve/main/${s.file}`;

const SERVER = process.platform === "win32" ? "llama-server.exe" : "llama-server";

export function findServerBinary(dir: string, depth = 3): string | null {
  if (!existsSync(dir)) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name === SERVER) return join(dir, e.name);
  }
  if (depth <= 0) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { const f = findServerBinary(join(dir, e.name), depth - 1); if (f) return f; }
  }
  return null;
}

// ---------------------------------------------------------------- download

export type ProgressFn = (done: number, total: number | null) => void;

export function consoleProgress(label: string, out: NodeJS.WriteStream = process.stderr): ProgressFn {
  let last = 0, lastPct = -10;
  const mb = (n: number): string => (n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : (n / 1e6).toFixed(0) + " MB");
  return (done, total) => {
    const now = Date.now();
    const pct = total ? Math.floor((done / total) * 100) : -1;
    if (out.isTTY) {
      if (now - last < 250 && done !== total) return;
      last = now;
      out.write(`\r  ↓ ${label}  ${total ? `${pct}%  ${mb(done)} / ${mb(total)}` : mb(done)}   `);
      if (total && done >= total) out.write("\n");
    } else if (total && pct >= lastPct + 10) { lastPct = pct; out.write(`  ↓ ${label} ${pct}%\n`); }
  };
}

/** Baixa com retomada (.part + Range) e até 3 tentativas em falha de rede. Só renomeia para o destino quando o tamanho confere. */
export async function downloadFile(url: string, dest: string, onProgress?: ProgressFn, signal?: AbortSignal): Promise<void> {
  mkdirSync(dirname(dest), { recursive: true });
  const part = dest + ".part";
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let start = existsSync(part) ? statSync(part).size : 0;
      const res = await fetch(url, { redirect: "follow", ...(start > 0 && { headers: { Range: `bytes=${start}-` } }), ...(signal && { signal }) });
      if (res.status === 416) { renameSync(part, dest); return; } // o .part já estava completo
      if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status} em ${new URL(url).host}`);
      if (start > 0 && res.status === 200) start = 0; // servidor ignorou o Range: recomeça
      const len = Number(res.headers.get("content-length") ?? "0");
      const total = len > 0 ? start + len : null;
      if (!res.body) throw new Error("resposta sem corpo");
      const ws = createWriteStream(part, { flags: start > 0 ? "a" : "w" });
      let done = start;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          if (!ws.write(chunk)) await once(ws, "drain");
          done += chunk.length; onProgress?.(done, total);
        }
      } finally { ws.end(); await once(ws, "close").catch(() => undefined); }
      if (total && statSync(part).size !== total) throw new Error(`download incompleto (${statSync(part).size} de ${total} bytes)`);
      renameSync(part, dest);
      return;
    } catch (e) {
      lastErr = e as Error;
      if (signal?.aborted) break;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw new Error(`não consegui baixar ${basename(dest)}: ${lastErr?.message ?? "erro desconhecido"}. Verifique a internet (ou use uma API key: neuroncode apikeys).`);
}

const BIG_ZIP: ZipLimits = { maxEntries: 4000, maxEntryBytes: 600 * 1024 ** 2, maxTotalBytes: 2 * 1024 ** 3, maxRatio: 2000 };

/** Extrai .zip em Node puro (sem unzip/PowerShell) e .tar.gz com o `tar` presente no Linux, macOS e Windows 10+. */
export async function extractArchive(archive: string, dest: string): Promise<void> {
  mkdirSync(dest, { recursive: true });
  if (/\.zip$/i.test(archive)) {
    const buf = readFileSync(archive);
    const root = resolve(dest) + sep;
    for (const e of listZip(buf, BIG_ZIP)) {
      if (e.unsafe) continue;
      const out = resolve(dest, e.name);
      if (!out.startsWith(root)) continue; // zip-slip
      if (e.name.endsWith("/")) { mkdirSync(out, { recursive: true }); continue; }
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, readEntry(buf, e));
    }
    return;
  }
  await new Promise<void>((res, rej) => {
    const p = spawn("tar", ["-xzf", archive, "-C", dest], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr?.on("data", (d: Buffer) => { if (err.length < 2000) err += d.toString(); });
    p.once("error", (e) => rej(new Error(`não consegui extrair ${basename(archive)}: o comando tar não está disponível (${e.message})`)));
    p.once("close", (c) => (c === 0 ? res() : rej(new Error(`tar falhou (${c}): ${err.trim()}`))));
  });
}

// ---------------------------------------------------------------- binário e modelo

export interface EnsureOpts { log?: (s: string) => void; progress?: (label: string) => ProgressFn }
const defaultLog = (s: string): void => { process.stderr.write(s + "\n"); };

export async function ensureLlamaBinary(o: EnsureOpts = {}): Promise<string> {
  const log = o.log ?? defaultLog;
  const override = process.env["NEURON_LLAMA_BIN"];
  if (override && existsSync(override)) return override;
  const tag = process.env["NEURON_LLAMA_TAG"] ?? LLAMA_TAG;
  const dir = join(runtimeRoot(), "llama.cpp", tag);
  const have = findServerBinary(dir);
  if (have) return have;
  const asset = llamaAssetName(tag);
  if (!asset) throw new Error(`não há llama.cpp pronto para ${process.platform}/${process.arch}. Use uma API key: neuroncode apikeys`);
  log(`Preparando o motor local (llama.cpp ${tag}) — só na primeira vez…`);
  const archive = join(runtimeRoot(), "downloads", asset);
  await downloadFile(llamaUrl(tag, asset), archive, (o.progress ?? consoleProgress)("llama.cpp"));
  const tmp = dir + ".tmp";
  rmSync(tmp, { recursive: true, force: true });
  await extractArchive(archive, tmp);
  const bin = findServerBinary(tmp);
  if (!bin) { rmSync(tmp, { recursive: true, force: true }); throw new Error(`o pacote ${asset} não contém ${SERVER}`); }
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  rmSync(archive, { force: true });
  const final = findServerBinary(dir)!;
  if (process.platform !== "win32") for (const f of readdirSync(dirname(final))) if (f.startsWith("llama-") && !f.includes(".")) { try { chmodSync(join(dirname(final), f), 0o755); } catch { /* ignora */ } }
  return final;
}

export function modelPath(s: ManagedModelSpec, file: string = s.file): string { return join(runtimeRoot(), "models", file); }

export async function ensureManagedModel(s: ManagedModelSpec, o: EnsureOpts = {}): Promise<string> {
  if (s.quant) return ensureDynamicModel(s, o);
  const log = o.log ?? defaultLog;
  const sources: ManagedSource[] = [{ repo: s.repo, file: s.file }, ...s.fallbacks];
  for (const src of sources) { // já baixado (de qualquer uma das fontes)?
    const f = modelPath(s, src.file);
    if (existsSync(f)) { try { assertGguf(f); return f; } catch { rmSync(f, { force: true }); } }
  }
  log(`Baixando o modelo ${s.label} (≈ ${(s.approxBytes / 1e9).toFixed(1)} GB) — só na primeira vez; depois funciona offline.`);
  let last: Error | null = null;
  for (const src of sources) {
    const f = modelPath(s, src.file);
    try { await downloadFile(modelUrl(src), f, (o.progress ?? consoleProgress)(src.file)); assertGguf(f); return f; }
    catch (e) { last = e as Error; rmSync(f + ".part", { force: true }); }
  }
  throw last ?? new Error("falha ao baixar o modelo");
}

// ---------------------------------------------------------------- servidor

export interface ManagedServer { modelId: string; spec: ManagedModelSpec; base: string; owned: boolean; stop(): void }

const statePath = (): string => join(runtimeRoot(), "server.json");
interface State { pid: number; port: number; model: string }

async function healthy(base: string): Promise<boolean> {
  try { return (await fetch(`${base}/health`, { signal: AbortSignal.timeout(800) })).ok; } catch { return false; }
}

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
  });
}

const WIN_MISSING_DLL = new Set([3221225781, -1073741515]);

/** Sobe (ou reaproveita) o servidor local. Quem chamar `stop()` só encerra o que ele próprio iniciou. */
export async function startManaged(spec: ManagedModelSpec, ctx: number, o: EnsureOpts = {}): Promise<ManagedServer> {
  const log = o.log ?? defaultLog;
  // reaproveita um servidor deste mesmo modelo que já esteja de pé (outra janela do Neuron Code)
  try {
    const st = JSON.parse(readFileSync(statePath(), "utf8")) as State;
    const base = `http://127.0.0.1:${st.port}`;
    if (st.model === spec.id && await healthy(base)) return { modelId: managedModelId(spec), spec, base, owned: false, stop() {} };
  } catch { /* sem estado válido */ }

  const bin = await ensureLlamaBinary(o);
  const model = await ensureManagedModel(spec, o);
  const port = await freePort();
  log(`Iniciando o modelo local ${spec.label}…`);
  let srv: { proc: ChildProcess; base: string };
  try { srv = await startLlamaServer({ bin, model, port, ctx, extraArgs: llamaServerArgs(currentMemoryPlan()) }, 240); }
  catch (e) {
    const m = (e as Error).message;
    const code = /código (-?\d+)/.exec(m);
    if (code && WIN_MISSING_DLL.has(Number(code[1]))) throw new Error("o motor local precisa do \"Microsoft Visual C++ Redistributable\" (instale o pacote x64 pela página oficial da Microsoft, ou use uma API key: neuroncode apikeys).");
    throw e;
  }
  mkdirSync(runtimeRoot(), { recursive: true });
  try { writeFileSync(statePath(), JSON.stringify({ pid: srv.proc.pid ?? 0, port, model: spec.id } satisfies State)); } catch { /* só otimização */ }
  let stopped = false;
  const stop = (): void => { if (stopped) return; stopped = true; try { srv.proc.kill(); } catch { /* já saiu */ } try { rmSync(statePath(), { force: true }); } catch { /* ignora */ } };
  process.once("exit", stop);
  for (const sig of ["SIGTERM", "SIGHUP"] as const) process.once(sig, () => { stop(); process.exit(143); });
  return { modelId: managedModelId(spec), spec, base: srv.base, owned: true, stop };
}

export interface ManagedStatus { root: string; binary: string | null; models: { spec: ManagedModelSpec; installed: boolean; bytes: number }[]; running: boolean }

export function managedStatus(): ManagedStatus {
  const tag = process.env["NEURON_LLAMA_TAG"] ?? LLAMA_TAG;
  const root = runtimeRoot();
  return {
    root,
    binary: process.env["NEURON_LLAMA_BIN"] && existsSync(process.env["NEURON_LLAMA_BIN"]) ? process.env["NEURON_LLAMA_BIN"] : findServerBinary(join(root, "llama.cpp", tag)),
    models: MANAGED_MODELS.map((spec) => { const p = [spec.file, ...spec.fallbacks.map((f) => f.file)].map((f) => modelPath(spec, f)).find((x) => existsSync(x)); return { spec, installed: !!p, bytes: p ? statSync(p).size : 0 }; }),
    running: existsSync(statePath()),
  };
}

export function removeManaged(): void { rmSync(runtimeRoot(), { recursive: true, force: true }); }
