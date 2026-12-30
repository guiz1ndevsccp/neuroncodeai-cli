import type { ChatMessage, GenerateOptions, MemoryRequirements, ModelAdapter, ModelCapabilities, StreamChunk } from "../ModelAdapter.js";
import { OpenAICompatAdapter } from "../openai-compat/OpenAICompatAdapter.js";

/**
 * Adapta endpoints remotos compatíveis com OpenAI.
 */
export const PUBLIC_GATEWAYS = [
  "https://text.pollinations.ai",
  "https://freeaixyz4all.vercel.app",
  "https://freeaixyz4all-three.vercel.app",
] as const;
export const POLLINATIONS_HOST = "https://text.pollinations.ai";
/** Único modelo anônimo confirmado pelo catálogo ativo do Pollinations. */
export const PUBLIC_DEFAULT_MODEL = "openai-fast";
export const PUBLIC_MODEL_PREFIX = "pollinations:";
export const FREEAI_MODEL_PREFIX = "freeai:";
export const OPENROUTER_FREE_PREFIX = "openrouter-free:";
export const HUGGINGFACE_PREFIX = "huggingface:";
const REMOTE_NATIVE_CONTEXT = new Map<string, number>();

export function remoteNativeContext(modelId: string): number | null {
  return REMOTE_NATIVE_CONTEXT.get(modelId) ?? null;
}

export const HUGGINGFACE_FALLBACK = [
  "meta-llama/Llama-3.2-1B-Instruct",
  "meta-llama/Llama-3.2-3B-Instruct",
  "Qwen/Qwen2.5-Coder-7B-Instruct",
  "Qwen/Qwen2.5-7B-Instruct",
  "mistralai/Mistral-7B-Instruct-v0.3",
  "microsoft/Phi-3.5-mini-instruct",
  "google/gemma-3-4b-it",
  "HuggingFaceH4/zephyr-7b-beta",
  "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B",
  "TinyLlama/TinyLlama-1.1B-Chat-v1.0",
  "meta-llama/Llama-3.1-8B-Instruct",
  "meta-llama/Llama-3.3-70B-Instruct",
  "Qwen/Qwen2.5-Coder-32B-Instruct",
  "Qwen/Qwen3-14B",
  "google/gemma-3-12b-it",
  "google/gemma-3-27b-it",
  "microsoft/phi-4",
  "deepseek-ai/DeepSeek-R1-0528",
  "deepseek-ai/DeepSeek-V3",
  "openai/gpt-oss-20b",
] as const;

export const OPENROUTER_FREE_FALLBACK = [
  "prime-intellect/intellect-4:free",
  "~recursive/flint-latest:free",
  "recursive/flint-v1.1:free",
  "scaledown/toolcall:free",
  "liquid/lfm-3-1.7b:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "~z-ai/glm-latest:free",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-4-26b-a4b-it:free",
] as const;

export async function publicModels(timeoutMs = 5000): Promise<string[]> {
  const ids = new Set<string>([`${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`]);
  for (const id of HUGGINGFACE_FALLBACK) ids.add(`${HUGGINGFACE_PREFIX}${id}`);
  for (const id of OPENROUTER_FREE_FALLBACK) ids.add(`${OPENROUTER_FREE_PREFIX}${id}`);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) { 
      const json = await res.json() as { data?: { id?: unknown; context_length?: unknown; pricing?: { prompt?: unknown; completion?: unknown } }[] };
      for (const model of json.data ?? []) {
        if (typeof model.id !== "string") continue;
        if (typeof model.context_length === "number" && model.context_length > 0) REMOTE_NATIVE_CONTEXT.set(`${OPENROUTER_FREE_PREFIX}${model.id}`, model.context_length);
        const zeroCost = model.pricing?.prompt === "0" && model.pricing?.completion === "0";
        if (model.id.endsWith(":free") || zeroCost) ids.add(`${OPENROUTER_FREE_PREFIX}${model.id}`);
      }
    }
  } catch { /* fallback stays usable */ }

  try {
    const res = await fetch("https://router.huggingface.co/v1/models", { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const json = await res.json() as { data?: { id?: unknown; context_length?: unknown }[] };
      const live = new Set((json.data ?? []).map((model) => model.id).filter((id): id is string => typeof id === "string"));
      for (const model of json.data ?? []) {
        if (typeof model.id === "string" && HUGGINGFACE_FALLBACK.includes(model.id as typeof HUGGINGFACE_FALLBACK[number])) ids.add(`${HUGGINGFACE_PREFIX}${model.id}`);
        if (typeof model.id === "string" && typeof model.context_length === "number" && model.context_length > 0) REMOTE_NATIVE_CONTEXT.set(`${HUGGINGFACE_PREFIX}${model.id}`, model.context_length);
      }
      for (const id of HUGGINGFACE_FALLBACK) if (live.has(id)) ids.add(`${HUGGINGFACE_PREFIX}${id}`);
    }
  } catch { /* fallback stays usable */ }
  try {
    const res = await fetch(`${POLLINATIONS_HOST}/models`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const json = await res.json() as { name?: unknown }[];
      for (const model of json) {
        if (typeof model.name === "string" && /^[\w./:-]{1,160}$/.test(model.name)) {
          ids.add(`${PUBLIC_MODEL_PREFIX}${model.name}`);
        }
      }
    }
  } catch { /* Pollinations fallback remains available */ }
  try {
    const res = await fetch("https://gen.pollinations.ai/v1/models", { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const json = await res.json() as { data?: { id?: unknown; aliases?: unknown[]; context_length?: unknown }[] };
      for (const model of json.data ?? []) {
        if (typeof model.context_length !== "number" || model.context_length <= 0) continue;
        if (typeof model.id === "string") REMOTE_NATIVE_CONTEXT.set(`${PUBLIC_MODEL_PREFIX}${model.id}`, model.context_length);
        for (const alias of model.aliases ?? []) {
          if (typeof alias === "string") REMOTE_NATIVE_CONTEXT.set(`${PUBLIC_MODEL_PREFIX}${alias}`, model.context_length);
        }
      }
    }
  } catch { /* Pollinations legacy catalog remains usable */ }

  for (const host of PUBLIC_GATEWAYS.slice(1)) {
    try {
      const res = await fetch(`${host}/v1/models`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) continue;
      const json = await res.json() as { data?: { id?: unknown }[] };
      for (const id of (json.data ?? []).map((m) => m.id)) {
        if (typeof id === "string" && /^[\w./:-]{1,160}$/.test(id)) ids.add(`${FREEAI_MODEL_PREFIX}${id}`);
      }
    } catch { /* try secondary endpoint */ }
  }
  return [...ids];
}

export class PublicGatewayAdapter implements ModelAdapter {
  readonly id: string;
  private active: OpenAICompatAdapter | null = null;
  private readonly adapters: OpenAICompatAdapter[];
  constructor(modelId: string, hosts: readonly string[] = PUBLIC_GATEWAYS) {
    this.id = modelId;
    let model: string;
    let providerHosts: readonly string[];
    if (modelId.startsWith(PUBLIC_MODEL_PREFIX)) {
      model = modelId.slice(PUBLIC_MODEL_PREFIX.length);
      providerHosts = [POLLINATIONS_HOST];
    } else if (modelId.startsWith(FREEAI_MODEL_PREFIX)) {
      model = modelId.slice(FREEAI_MODEL_PREFIX.length);
      providerHosts = hosts.slice(1);
    } else {
      model = modelId;
      providerHosts = hosts.slice(1);
    }
    if (!model || model.length > 160 || model.includes("..") || !/^[\w./:-]+$/.test(model)) throw new Error("id de modelo público inválido");
    this.adapters = providerHosts.map((host) => new OpenAICompatAdapter(
      model,
      host,
      host === POLLINATIONS_HOST ? "/openai" : "/v1/chat/completions",
    ));
  }
  private async choose(): Promise<OpenAICompatAdapter> {
    if (this.active) return this.active;
    const errors: string[] = [];
    for (const adapter of this.adapters) {
      const h = await adapter.healthCheck();
      if (h.ok) return this.active = adapter;
      errors.push(h.detail);
    }
    throw new Error(`serviço remoto indisponível: ${errors.join("; ")}`);
  }
  async initialize(): Promise<void> {
    // Não bloqueia a inicialização por /health ou /v1/models. O gateway será
    // validado pela chamada de chat, que é o fluxo real usado pela sessão.
    this.active ??= this.adapters[0] ?? null;
  }
  async load(): Promise<void> {}
  async unload(): Promise<void> {}
  async generate(messages: ChatMessage[], opts?: GenerateOptions): Promise<string> { let s = ""; for await (const c of this.stream(messages, opts)) s += c.text; return s; }
  async *stream(messages: ChatMessage[], opts?: GenerateOptions): AsyncGenerator<StreamChunk> {
    let last: unknown;
    for (let i = 0; i < this.adapters.length; i++) {
      const adapter = this.active ?? this.adapters[i]!;
      let emitted = false;
      try {
        for await (const chunk of adapter.stream(messages, opts)) { if (chunk.text || chunk.done) emitted = true; yield chunk; }
        this.active = adapter;
        return;
      } catch (e) {
        last = e;
        if (emitted || opts?.signal?.aborted) throw e;
        this.active = null;
      }
    }
    throw new Error(`falha nos serviços remotos: ${(last as Error | undefined)?.message ?? "sem resposta"}`);
  }
  cancel(): void { for (const a of this.adapters) a.cancel(); }
  async getCapabilities(): Promise<ModelCapabilities> { return (await this.choose()).getCapabilities(); }
  async getContextLimit(): Promise<number | null> {
    const known = remoteNativeContext(this.id);
    if (known) return known;
    await publicModels(5000).catch(() => []);
    return remoteNativeContext(this.id);
  }
  async getMemoryRequirements(): Promise<MemoryRequirements> { return { diskBytes: 0, ramBytes: 0 }; }
  async healthCheck(): Promise<{ ok: boolean; detail: string }> { try { return await (await this.choose()).healthCheck(); } catch (e) { return { ok: false, detail: (e as Error).message }; } }
}
