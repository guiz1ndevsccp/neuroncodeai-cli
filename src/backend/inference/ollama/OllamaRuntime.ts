import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { currentMemoryPlan, ollamaServeEnv } from "../../core/MemoryPlan.js";

const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLocalOllamaHost(host: string): boolean {
  try { return LOCAL_NAMES.has(new URL(host).hostname.toLowerCase()); } catch { return false; }
}

async function ready(host: string): Promise<boolean> {
  try {
    const r = await fetch(`${host.replace(/\/+$/, "")}/api/version`, { signal: AbortSignal.timeout(700) });
    return r.ok;
  } catch { return false; }
}

/**
 * Onde o instalador oficial do Ollama grava o executável em cada SO. No Windows o instalador não atualiza o PATH de terminais
 * já abertos, então `ollama` pode existir e mesmo assim dar ENOENT: o Neuron Code procura nesses lugares sozinho.
 */
export function ollamaCandidates(env: Record<string, string | undefined> = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string[] {
  const out: string[] = env["NEURON_OLLAMA_BIN"] ? [env["NEURON_OLLAMA_BIN"]] : [];
  if (platform === "win32") {
    for (const base of [env["LOCALAPPDATA"], env["ProgramFiles"], env["ProgramFiles(x86)"], join(home, "AppData", "Local")]) {
      if (base) out.push(join(base, "Programs", "Ollama", "ollama.exe"), join(base, "Ollama", "ollama.exe"));
    }
  } else if (platform === "darwin") {
    out.push("/Applications/Ollama.app/Contents/Resources/ollama", "/opt/homebrew/bin/ollama", "/usr/local/bin/ollama", join(home, "Applications", "Ollama.app", "Contents", "Resources", "ollama"));
  } else {
    out.push("/usr/local/bin/ollama", "/usr/bin/ollama", "/opt/ollama/bin/ollama", join(home, ".local", "bin", "ollama"), "/snap/bin/ollama");
  }
  return [...new Set(out)];
}

export function findOllamaBinary(env: Record<string, string | undefined> = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string | null {
  return ollamaCandidates(env, platform).find((p) => exists(p)) ?? null;
}

export interface OllamaRuntimeHooks {
  ready(host: string): Promise<boolean>;
  launch(host: string): Promise<void>;
}

function spawnServe(bin: string, host: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const js = /\.(?:mjs|cjs|js)$/i.test(bin);
    const child = spawn(js ? process.execPath : bin, js ? [bin, "serve"] : ["serve"], {
      detached: true, windowsHide: true, stdio: "ignore",
      // OLLAMA_* enxutas (1 modelo, 1 requisição, KV quantizado) para não pesar na RAM; o que o usuário já definiu vence
      env: { ...process.env, ...ollamaServeEnv(currentMemoryPlan()), OLLAMA_HOST: host },
    });
    child.once("spawn", () => { child.unref(); resolve(); });
    child.once("error", reject);
  });
}

const systemHooks: OllamaRuntimeHooks = {
  ready,
  launch: async (host) => {
    const first = process.env["NEURON_OLLAMA_BIN"] ?? "ollama";
    try { await spawnServe(first, host); return; }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      const found = findOllamaBinary(); // fora do PATH: procura nos lugares do instalador oficial
      if (!found || found === first) throw e;
      await spawnServe(found, host);
    }
  },
};

/**
 * Inicia um Ollama já instalado, sem janela e sem baixar nada. Devolve true quando o Ollama responde.
 * Nunca lança nem imprime "spawn ollama ENOENT": quem chama decide o plano B (API key ou motor local embutido).
 */
export async function ensureOllamaRunning(host: string, timeoutMs = 8000, hooks: OllamaRuntimeHooks = systemHooks): Promise<boolean> {
  const base = host.replace(/\/+$/, "");
  if (!isLocalOllamaHost(base)) return true; // host remoto: não cabe ao CLI iniciar nada
  if (await hooks.ready(base)) return true;

  let spawnError: Error | null = null;
  try { await hooks.launch(base); } catch (e) { spawnError = e as Error; }
  if (spawnError) return false; // sem executável (ou sem permissão): não adianta esperar

  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await hooks.ready(base)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}
