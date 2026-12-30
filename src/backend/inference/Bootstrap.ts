/**
 * Escolhe de onde vem a inferência ANTES de abrir a sessão, sem erro cru e sem o usuário instalar nada:
 *   1. modelo pedido que já é de nuvem, servidor registrado ou motor embutido → usa direto;
 *   2. Ollama (rodando, ou instalado — mesmo fora do PATH) com modelo que cabe na RAM;
 *   3. qualquer API key já cadastrada (neuroncode apikeys);
 *   4. modelo remoto gratuito compatível com OpenAI; não baixa runtimes nem modelos.
 * O fallback vale só para esta sessão: se o Ollama voltar, ele volta a ser usado sem ninguém mexer em configuração.
 */
import { detectRam } from "../core/HardwareProfile.js";
import { effectiveRamPercent } from "../core/MemoryPlan.js";
import { saveConfig, type NeuronConfig } from "../core/config.js";
import { autoConfigureCloudModel } from "./cloud/AutoCloud.js";
import { ensureOllamaRunning } from "./ollama/OllamaRuntime.js";
import { listOllamaModels } from "./ollama/OllamaAdapter.js";
import { ModelRegistry } from "./runtime-manager/ModelRegistry.js";
import { loadCatalog, selectStartupModel } from "./runtime-manager/Catalog.js";
import { parseManagedId } from "./managed/ManagedRuntime.js";
import { FREEAI_MODEL_PREFIX, HUGGINGFACE_PREFIX, OPENROUTER_FREE_PREFIX, PUBLIC_DEFAULT_MODEL, PUBLIC_MODEL_PREFIX } from "./public-gateway/PublicGatewayAdapter.js";

export class BackendUnavailableError extends Error {}

export interface BackendChoice {
  /** Modelo desta sessão (undefined = a Session resolve sozinha: flag --model ou config). */
  modelId?: string;
  /** Encerra o que foi iniciado aqui (servidor embutido). */
  cleanup: () => void;
}

export interface BootstrapOptions {
  cfg: NeuronConfig;
  requested: string | undefined;
  log: (s: string) => void;
  /** Contexto a pedir ao servidor embutido. */
  ctx: number;
  registry?: ModelRegistry;
  deps?: Partial<{
    ensureOllama: (host: string) => Promise<boolean>;
    listOllama: (host: string) => Promise<{ name: string }[]>;
    cloud: () => { id: string; providerId: string } | null;
    startManaged: typeof import("./managed/ManagedRuntime.js").startManaged;
    ram: () => number;
  }>;
}

const noop = (): void => {};

export function noBackendMessage(reason: string, autoRuntime: boolean): string {
  return [
    reason,
    "Um modelo remoto gratuito será usado; se estiver offline, tente novamente mais tarde.",
  ].join("\n");
}

export async function prepareBackend(o: BootstrapOptions): Promise<BackendChoice> {
  const registry = o.registry ?? new ModelRegistry();
  const ensureOllama = o.deps?.ensureOllama ?? ((h: string) => ensureOllamaRunning(h));
  const listOllama = o.deps?.listOllama ?? ((h: string) => listOllamaModels(h));
  const cloud = o.deps?.cloud ?? autoConfigureCloudModel;
  const ram = o.deps?.ram ?? detectRam;
  const { cfg, requested } = o;

  if (requested?.startsWith(PUBLIC_MODEL_PREFIX) || requested?.startsWith(FREEAI_MODEL_PREFIX) || requested?.startsWith(OPENROUTER_FREE_PREFIX) || requested?.startsWith(HUGGINGFACE_PREFIX)) return { modelId: requested, cleanup: noop };
  if (!requested && (cfg.defaultModel?.startsWith(PUBLIC_MODEL_PREFIX) || cfg.defaultModel?.startsWith(FREEAI_MODEL_PREFIX) || cfg.defaultModel?.startsWith(OPENROUTER_FREE_PREFIX) || cfg.defaultModel?.startsWith(HUGGINGFACE_PREFIX))) {
    return { modelId: cfg.defaultModel, cleanup: noop };
  }
  if (!requested && !cfg.defaultModel) {
    return { modelId: `${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`, cleanup: noop };
  }
  if (!requested && !cfg.defaultModel) return { modelId: `${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`, cleanup: noop };

  // 1. nuvem / servidor registrado / motor embutido já escolhidos
  if (requested) {
    const entry = registry.get(requested);
    if (entry?.runtime === "cloud" || entry?.runtime === "openai-compat") {
      return { cleanup: noop };
    }
    const managed = parseManagedId(requested);
    if (managed) throw new BackendUnavailableError("Modelos locais embutidos não são baixados automaticamente. Selecione um modelo gratuito ou um modelo já instalado no Ollama.");
  }

  // 2. Ollama
  let reason: string;
  if (await ensureOllama(cfg.ollamaHost)) {
    const installed = await listOllama(cfg.ollamaHost).catch(() => null);
    if (requested && (installed === null || installed.some((m) => m.name === requested || m.name === `${requested}:latest`))) return { cleanup: noop };
    if (!requested && installed?.length) {
      const selected = selectStartupModel(loadCatalog(undefined, undefined, "all"), installed.map((x) => x.name), ram(), effectiveRamPercent(cfg.maxModelRamPercent, ram()), true);
      if (selected) { cfg.defaultModel = selected; saveConfig(cfg); return { cleanup: noop }; }
    }
    reason = requested ? `O modelo ${requested} não está instalado no Ollama.` : installed?.length ? "Nenhum modelo do Ollama cabe com folga na RAM desta máquina." : "O Ollama está ativo, mas ainda não tem modelos instalados.";
  } else reason = "Usando um modelo remoto gratuito.";

  // 3. API key
  const c = cloud();
  if (c) { o.log(`${reason} — usando ${c.id} pela sua API key.`); return { modelId: c.id, cleanup: noop }; }

  return { modelId: `${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`, cleanup: noop };
}
