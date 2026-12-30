import type { ChatMessage, GenerateOptions, MemoryRequirements, ModelAdapter, ModelCapabilities, StreamChunk } from "../ModelAdapter.js";

interface Props {
  default_generation_settings?: { n_ctx?: number };
  modalities?: { vision?: boolean };
}

function toWire(m: ChatMessage): unknown {
  if (!m.images?.length) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [{ type: "text", text: m.content }, ...m.images.map((b) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b}` } }))],
  };
}

/**
 * Qualquer servidor com /v1/chat/completions (llama.cpp llama-server, LM Studio, vLLM...).
 * O contexto reportado é o CONFIGURADO NO SERVIDOR (n_ctx), não o nativo do modelo.
 */
export class OpenAICompatAdapter implements ModelAdapter {
  private controller: AbortController | null = null;
  private props: Props | null | undefined;
  constructor(
    readonly id: string,
    private readonly base: string,
    private readonly chatPath = "/v1/chat/completions",
  ) {}

  async initialize(): Promise<void> {
    const h = await this.healthCheck();
    if (!h.ok) throw new Error(h.detail);
  }
  async load(): Promise<void> {}
  async unload(): Promise<void> {}

  async generate(messages: ChatMessage[], opts: GenerateOptions = {}): Promise<string> {
    let out = "";
    for await (const c of this.stream(messages, opts)) out += c.text;
    return out;
  }

  async *stream(messages: ChatMessage[], opts: GenerateOptions = {}): AsyncGenerator<StreamChunk> {
    this.controller = new AbortController();
    const res = await fetch(`${this.base}${this.chatPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([this.controller.signal, ...(opts.signal ? [opts.signal] : [])]),
      body: JSON.stringify({
        model: this.id, messages: messages.map(toWire), stream: true, stream_options: { include_usage: true },
        ...(opts.temperature !== undefined && { temperature: opts.temperature }),
        ...(opts.maxTokens !== undefined && { max_tokens: opts.maxTokens }),
      }),
    });
    if (!res.ok || !res.body) throw new Error(`/v1/chat/completions respondeu HTTP ${res.status}: ${await res.text().catch(() => "")}`);
    const dec = new TextDecoder();
    let buf = "";
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
    const final = (): StreamChunk => ({
      text: "", done: true,
      ...(usage?.prompt_tokens !== undefined && usage.completion_tokens !== undefined && { promptTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens }),
    });
    try {
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(part, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") { yield final(); return; }
          const j = JSON.parse(data) as { error?: { message?: string }; usage?: typeof usage; choices?: { delta?: { content?: string | null } }[] };
          if (j.error) throw new Error(`servidor: ${j.error.message ?? "erro"}`);
          if (j.usage) usage = j.usage;
          const t = j.choices?.[0]?.delta?.content;
          if (t) yield { text: t, done: false };
        }
      }
      yield final(); // servidor fechou sem [DONE]
    } finally { this.controller = null; }
  }

  cancel(): void { this.controller?.abort(); }

  private async loadProps(): Promise<Props | null> {
    if (this.props !== undefined) return this.props;
    try {
      const r = await fetch(`${this.base}/props`, { signal: AbortSignal.timeout(3000) });
      this.props = r.ok ? ((await r.json()) as Props) : null;
    } catch { this.props = null; }
    return this.props;
  }

  async getCapabilities(): Promise<ModelCapabilities> {
    const v = (await this.loadProps())?.modalities?.vision;
    return { streaming: true, tools: null, vision: v ?? null, thinking: null };
  }
  async getContextLimit(): Promise<number | null> { return (await this.loadProps())?.default_generation_settings?.n_ctx ?? null; }
  async getMemoryRequirements(): Promise<MemoryRequirements> { return { diskBytes: null, ramBytes: null }; }
  async getModelInfo(): Promise<Record<string, unknown> | null> { return null; }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    for (const path of ["/health", "/v1/models"]) {
      try {
        const r = await fetch(`${this.base}${path}`, { signal: AbortSignal.timeout(3000) });
        if (r.ok) return { ok: true, detail: `servidor OpenAI-compatível em ${this.base}` };
        if (path === "/health" && r.status === 503) return { ok: false, detail: `servidor em ${this.base} ainda carregando o modelo (HTTP 503)` };
      } catch (e) { if (path === "/v1/models") return { ok: false, detail: `servidor inacessível em ${this.base} (${(e as Error).message})` }; }
    }
    return { ok: false, detail: `servidor em ${this.base} não respondeu a /health nem a /v1/models` };
  }
}
