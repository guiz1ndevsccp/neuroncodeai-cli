import type { ChatMessage, GenerateOptions, MemoryRequirements, ModelAdapter, ModelCapabilities, StreamChunk } from "../src/backend/inference/ModelAdapter.js";

/** Adaptador roteirizado: devolve respostas pré-definidas e registra o que recebeu. */
export class ScriptedAdapter implements ModelAdapter {
  readonly id = "scripted";
  calls: ChatMessage[][] = [];
  cancelled = 0;
  constructor(private script: (string | ((msgs: ChatMessage[]) => string))[], private opts: { report?: boolean; delayMs?: number } = {}) {}
  async initialize(): Promise<void> {}
  async load(): Promise<void> {}
  async unload(): Promise<void> {}
  async generate(m: ChatMessage[], o?: GenerateOptions): Promise<string> { let t = ""; for await (const c of this.stream(m, o)) t += c.text; return t; }
  async *stream(msgs: ChatMessage[], o: GenerateOptions = {}): AsyncGenerator<StreamChunk> {
    this.calls.push(msgs.map((m) => ({ ...m })));
    const next = this.script.shift();
    if (next === undefined) throw new Error("roteiro esgotado");
    const text = typeof next === "function" ? next(msgs) : next;
    if (this.opts.delayMs) await new Promise((r) => setTimeout(r, this.opts.delayMs));
    if (o.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    const mid = Math.floor(text.length / 2);
    yield { text: text.slice(0, mid), done: false };
    yield { text: text.slice(mid), done: false };
    yield this.opts.report === false ? { text: "", done: true } : { text: "", done: true, promptTokens: 10, outputTokens: 5 };
  }
  cancel(): void { this.cancelled++; }
  async getCapabilities(): Promise<ModelCapabilities> { return { streaming: true, tools: null, vision: null, thinking: null }; }
  async getContextLimit(): Promise<number | null> { return null; }
  async getMemoryRequirements(): Promise<MemoryRequirements> { return { diskBytes: null, ramBytes: null }; }
  async healthCheck(): Promise<{ ok: boolean; detail: string }> { return { ok: true, detail: "scripted" }; }
}
