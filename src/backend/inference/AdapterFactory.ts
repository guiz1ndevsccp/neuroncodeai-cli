import type { ModelAdapter } from "./ModelAdapter.js";
import { OllamaAdapter } from "./ollama/OllamaAdapter.js";
import { OpenAICompatAdapter } from "./openai-compat/OpenAICompatAdapter.js";
import type { RegisteredModel } from "./runtime-manager/ModelRegistry.js";

export function createAdapter(entry: RegisteredModel | undefined, id: string, defaultOllamaHost: string): ModelAdapter {
  if (entry?.runtime === "openai-compat") {
    if (!entry.host) throw new Error(`modelo "${id}" (openai-compat) não tem host cadastrado`);
    return new OpenAICompatAdapter(entry.model ?? id, entry.host);
  }
  return new OllamaAdapter(id, entry?.host ?? defaultOllamaHost);
}
