import { closeSync, openSync, readSync, statSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";

/** Valida o magic "GGUF" do arquivo (os 4 primeiros bytes). */
export function assertGguf(path: string): number {
  let st;
  try { st = statSync(path); } catch { throw new Error(`arquivo não encontrado: ${path}`); }
  if (!st.isFile()) throw new Error(`não é um arquivo: ${path}`);
  const fd = openSync(path, "r");
  try {
    const b = Buffer.alloc(4);
    readSync(fd, b, 0, 4, 0);
    if (b.toString("latin1") !== "GGUF") throw new Error(`${path} não é um arquivo GGUF (magic inválido)`);
  } finally { closeSync(fd); }
  return st.size;
}

export interface LlamaServerOptions { bin: string; model: string; port: number; ctx: number; host?: string; extraArgs?: string[] }

export function llamaArgs(o: LlamaServerOptions): string[] {
  return ["-m", o.model, "--host", o.host ?? "127.0.0.1", "--port", String(o.port), "-c", String(o.ctx), ...(o.extraArgs ?? [])];
}

/** Inicia o llama-server (binário oficial do llama.cpp) e espera /health. */
export async function startLlamaServer(o: LlamaServerOptions, timeoutS = 120): Promise<{ proc: ChildProcess; base: string }> {
  const host = o.host ?? "127.0.0.1";
  const base = `http://${host}:${o.port}`;
  // Also accept JS fake servers used by tests and local wrappers. Windows cannot
  // execute .mjs/.js files directly; run them through the current Node binary.
  const jsEntry = /\.(?:mjs|cjs|js)$/i.test(o.bin);
  const proc = spawn(jsEntry ? process.execPath : o.bin, jsEntry ? [o.bin, ...llamaArgs(o)] : llamaArgs(o), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let stderr = "";
  proc.stderr?.on("data", (d: Buffer) => { if (stderr.length < 8000) stderr += d.toString(); });
  let exited: number | null | undefined;
  let spawnErr: Error | undefined;
  proc.on("exit", (c) => { exited = c; });
  proc.on("error", (e) => { spawnErr = e; });
  const deadline = Date.now() + timeoutS * 1000;
  while (Date.now() < deadline) {
    if (spawnErr) throw new Error(`não foi possível iniciar "${o.bin}": ${spawnErr.message} (instale o llama.cpp e passe --bin)`);
    if (exited !== undefined) throw new Error(`llama-server encerrou com código ${exited}\n${stderr.slice(-800)}`);
    try {
      const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return { proc, base };
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new Error(`llama-server não ficou pronto em ${timeoutS}s`);
}
