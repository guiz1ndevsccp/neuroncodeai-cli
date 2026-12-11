import { spawn } from "node:child_process";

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

export interface OllamaRuntimeHooks {
  ready(host: string): Promise<boolean>;
  launch(host: string): Promise<void>;
}

const systemHooks: OllamaRuntimeHooks = {
  ready,
  launch: (host) => new Promise<void>((resolve, reject) => {
    const bin = process.env["NEURON_OLLAMA_BIN"] ?? "ollama";
    const js = /\.(?:mjs|cjs|js)$/i.test(bin);
    const child = spawn(js ? process.execPath : bin, js ? [bin, "serve"] : ["serve"], {
      detached: true, windowsHide: true, stdio: "ignore",
      env: { ...process.env, OLLAMA_HOST: host },
    });
    child.once("spawn", () => { child.unref(); resolve(); });
    child.once("error", reject);
  }),
};

/** Starts an already installed local Ollama daemon invisibly; never downloads or installs software. */
export async function ensureOllamaRunning(host: string, timeoutMs = 8000, hooks: OllamaRuntimeHooks = systemHooks): Promise<void> {
  const base = host.replace(/\/+$/, "");
  if (!isLocalOllamaHost(base) || await hooks.ready(base)) return;

  let spawnError: Error | null = null;
  try { await hooks.launch(base); } catch (e) { spawnError = e as Error; }

  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await hooks.ready(base)) return;
    if (spawnError) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  const reason = spawnError ? ` (${spawnError.message})` : "";
  // Não lança erro, apenas avisa que Ollama não está disponível
  // O sistema fará fallback para provedores de nuvem
  console.warn(`Aviso: Ollama não iniciou em ${base}${reason}. Usando provedores de nuvem configurados.`);
}
