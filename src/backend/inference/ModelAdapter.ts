export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /** Imagens em base64 (sem prefixo data:). Só para modelos com visão. */
  images?: string[];
}

export interface GenerateOptions {
  temperature?: number;
  maxTokens?: number;
  /** Janela de contexto a pedir ao runtime (Ollama: num_ctx). */
  contextTokens?: number;
  /** Ollama only: limit CPU threads; 0/unset lets runtime choose. */
  numThreads?: number;
  signal?: AbortSignal;
}

export interface StreamChunk {
  text: string;
  done: boolean;
  /** Contagens reais reportadas pelo runtime; presentes só no chunk final. */
  promptTokens?: number;
  outputTokens?: number;
}

export interface ModelCapabilities {
  /** null = o runtime não informou. Nunca assumir. */
  streaming: boolean;
  tools: boolean | null;
  vision: boolean | null;
  thinking: boolean | null;
}

export interface MemoryRequirements {
  /** Tamanho em disco dos pesos, em bytes. Não é a RAM necessária. */
  diskBytes: number | null;
  ramBytes: number | null;
}

export interface ModelAdapter {
  readonly id: string;
  initialize(): Promise<void>;
  load(): Promise<void>;
  unload(): Promise<void>;
  generate(messages: ChatMessage[], opts?: GenerateOptions): Promise<string>;
  stream(messages: ChatMessage[], opts?: GenerateOptions): AsyncGenerator<StreamChunk>;
  cancel(): void;
  getCapabilities(): Promise<ModelCapabilities>;
  /** Contexto nativo informado pelo modelo; null se desconhecido. */
  getContextLimit(): Promise<number | null>;
  getMemoryRequirements(): Promise<MemoryRequirements>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
  /** Metadados brutos do modelo quando o runtime os expõe (usado para estimar KV cache). */
  getModelInfo?(): Promise<Record<string, unknown> | null>;
}
