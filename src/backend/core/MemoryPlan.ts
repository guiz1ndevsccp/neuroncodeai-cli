import { availableParallelism } from "node:os";
import { detectRam } from "./HardwareProfile.js";

/**
 * Plano de memória por faixa de RAM. É o que mantém o Neuron Code leve em PCs de 4 GB e 8 GB:
 * contexto menor (o KV cache cresce com ele), poucas threads (o PC continua responsivo), modelo descarregado logo
 * depois do uso, cache KV quantizado e um único modelo carregado por vez. Vale para Ollama e para o motor embutido.
 */
export type MemoryTier = "mini" | "small" | "medium" | "large";

export interface MemoryPlan {
  tier: MemoryTier;
  /** Rótulo humano da faixa. */
  label: string;
  ramGB: number;
  /** % da RAM que pesos + runtime podem usar (substitui o 60% fixo quando maxModelRamPercent = auto). */
  ramPercent: number;
  /** Contexto padrão pedido ao runtime. */
  contextTokens: number;
  /** Tempo que o modelo fica na RAM depois do último uso (Ollama keep_alive). */
  keepAlive: string;
  /** Threads de CPU (0 = deixa o runtime decidir). */
  numThread: number;
  /** Lote lógico/físico de prompt: menor = menos RAM de pico. */
  numBatch: number;
  numUbatch: number;
  /** Quantização do KV cache: q8_0 corta ~50% da RAM do contexto. */
  kvCache: "q8_0" | "f16";
  /** Segundos de inatividade até o motor embutido liberar o modelo da RAM. */
  sleepIdleSeconds: number;
  /** Modelo do motor embutido (id em ManagedRuntime). */
  localModel: "qwen3-0.6b" | "qwen3-1.7b" | "qwen3-4b";
}

const GiB = 1024 ** 3;

export function memoryPlanFor(ramBytes: number, cores: number = availableParallelism()): MemoryPlan {
  const g = ramBytes / GiB;
  const ramGB = Math.round(g * 10) / 10;
  if (g < 6) return { tier: "mini", label: "até 4 GB", ramGB, ramPercent: 35, contextTokens: 3072, keepAlive: "30s", numThread: Math.max(1, Math.min(2, cores)), numBatch: 128, numUbatch: 64, kvCache: "q8_0", sleepIdleSeconds: 60, localModel: "qwen3-0.6b" };
  if (g < 12) return { tier: "small", label: "6 a 8 GB", ramGB, ramPercent: 45, contextTokens: 6144, keepAlive: "2m", numThread: Math.max(2, Math.floor(cores / 2)), numBatch: 256, numUbatch: 128, kvCache: "q8_0", sleepIdleSeconds: 180, localModel: "qwen3-1.7b" };
  if (g < 24) return { tier: "medium", label: "12 a 16 GB", ramGB, ramPercent: 55, contextTokens: 8192, keepAlive: "5m", numThread: 0, numBatch: 512, numUbatch: 256, kvCache: "q8_0", sleepIdleSeconds: 300, localModel: "qwen3-4b" };
  return { tier: "large", label: "24 GB ou mais", ramGB, ramPercent: 60, contextTokens: 12288, keepAlive: "10m", numThread: 0, numBatch: 512, numUbatch: 512, kvCache: "f16", sleepIdleSeconds: 600, localModel: "qwen3-4b" };
}

export const currentMemoryPlan = (env: Record<string, string | undefined> = process.env): MemoryPlan => memoryPlanFor(detectRam(env));

/**
 * maxModelRamPercent: 0 = automático (plano da faixa). 60 era o padrão antigo gravado em config.json — também vale como automático,
 * porque não dá para distinguir "nunca mexi" de "escolhi 60"; qualquer outro valor (30–80) é escolha explícita e vence.
 */
export function effectiveRamPercent(configured: number, ramBytes: number = detectRam()): number {
  return configured === 0 || configured === 60 ? memoryPlanFor(ramBytes).ramPercent : configured;
}

/** Variáveis de ambiente que enxugam o `ollama serve` quando é o Neuron Code que o inicia (nunca sobrescreve o que o usuário já definiu). */
export function ollamaServeEnv(plan: MemoryPlan, env: Record<string, string | undefined> = process.env): Record<string, string> {
  const want: Record<string, string> = {
    OLLAMA_NUM_PARALLEL: "1",
    OLLAMA_MAX_LOADED_MODELS: "1",
    OLLAMA_FLASH_ATTENTION: "1",
    OLLAMA_KEEP_ALIVE: plan.keepAlive,
    ...(plan.kvCache === "q8_0" && { OLLAMA_KV_CACHE_TYPE: "q8_0" }),
  };
  return Object.fromEntries(Object.entries(want).filter(([k]) => env[k] === undefined));
}

/** Argumentos extras do llama-server para este plano. */
export function llamaServerArgs(plan: MemoryPlan): string[] {
  return [
    "-np", "1", "--no-webui",
    "-b", String(plan.numBatch), "-ub", String(plan.numUbatch),
    ...(plan.kvCache === "q8_0" ? ["-fa", "on", "-ctk", "q8_0", "-ctv", "q8_0"] : []),
    ...(plan.numThread > 0 ? ["-t", String(plan.numThread)] : []),
    "--sleep-idle-seconds", String(plan.sleepIdleSeconds),
  ];
}
