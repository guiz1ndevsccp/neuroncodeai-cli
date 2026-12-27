/**
 * Escolhe de onde vem a inferência ANTES de abrir a sessão, sem erro cru e sem o usuário instalar nada:
 *   1. modelo pedido que já é de nuvem, servidor registrado ou motor embutido → usa direto;
 *   2. Ollama (rodando, ou instalado — mesmo fora do PATH) com modelo que cabe na RAM;
 *   3. qualquer API key já cadastrada (neuroncode apikeys);
 *   4. motor local embutido: baixa o llama.cpp e um Qwen3 quantizado na 1ª vez, escolhido pela RAM (4 GB → 0.6B, 8 GB → 1.7B).
 * O fallback vale só para esta sessão: se o Ollama voltar, ele volta a ser usado sem ninguém mexer em configuração.
 */
import { detectRam } from "../core/HardwareProfile.js";
import { effectiveRamPercent, currentMemoryPlan } from "../core/MemoryPlan.js";
import { saveConfig, type NeuronConfig } from "../core/config.js";
import { autoConfigureCloudModel } from "./cloud/AutoCloud.js";
import { ensureOllamaRunning } from "./ollama/OllamaRuntime.js";
import { listOllamaModels } from "./ollama/OllamaAdapter.js";
import { ModelRegistry } from "./runtime-manager/ModelRegistry.js";
import { loadCatalog, selectStartupModel } from "./runtime-manager/Catalog.js";
import { parseManagedId, pickManagedModel, startManaged, type ManagedServer } from "./managed/ManagedRuntime.js";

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
    startManaged: typeof startManaged;
    ram: () => number;
  }>;
}

const noop = (): void => {};

export function noBackendMessage(reason: string, autoRuntime: boolean): string {
  return [
    reason,
    "Escolha UMA das opções (tudo pelo próprio neuroncode, sem Ollama):",
    "  • API key de qualquer provedor:  neuroncode apikeys providers   →   neuroncode apikeys add <provedor> <chave>",
    autoRuntime
      ? "  • Modelo local embutido:         neuroncode runtime install   (baixa o motor e um modelo leve; funciona offline depois)"
      : "  • Modelo local embutido:         neuroncode config set autoRuntime true   e depois   neuroncode runtime install",
    "  • Ollama (opcional):             https://ollama.com/download",
  ].join("\n");
}

export async function prepareBackend(o: BootstrapOptions): Promise<BackendChoice> {
  const registry = o.registry ?? new ModelRegistry();
  const ensureOllama = o.deps?.ensureOllama ?? ((h: string) => ensureOllamaRunning(h));
  const listOllama = o.deps?.listOllama ?? ((h: string) => listOllamaModels(h));
  const cloud = o.deps?.cloud ?? autoConfigureCloudModel;
  const start = o.deps?.startManaged ?? startManaged;
  const ram = o.deps?.ram ?? detectRam;
  const { cfg, requested } = o;

  const useManaged = async (spec = pickManagedModel(ram(), cfg.localModel || undefined)): Promise<BackendChoice> => {
    const srv: ManagedServer = await start(spec, o.ctx, { log: o.log });
    registry.upsert(srv.modelId, srv.base, "openai-compat");
    return { modelId: srv.modelId, cleanup: srv.stop };
  };

  // 1. nuvem / servidor registrado / motor embutido já escolhidos
  if (requested) {
    const entry = registry.get(requested);
    if (entry?.runtime === "cloud" || entry?.runtime === "openai-compat") {
      const managed = parseManagedId(requested);
      if (managed) return useManaged(managed); // o endereço do embutido muda a cada início
      return { cleanup: noop };
    }
    const managed = parseManagedId(requested);
    if (managed) return useManaged(managed);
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
  } else reason = "Ollama não encontrado (tudo bem: ele é opcional)";

  // 3. API key
  const c = cloud();
  if (c) { o.log(`${reason} — usando ${c.id} pela sua API key.`); return { modelId: c.id, cleanup: noop }; }

  // 4. motor embutido
  if (cfg.autoRuntime) {
    const plan = currentMemoryPlan();
    o.log(`${reason} — usando o motor local embutido (otimizado para ${plan.label} de RAM).`);
    return useManaged();
  }
  throw new BackendUnavailableError(noBackendMessage(reason, cfg.autoRuntime));
}
