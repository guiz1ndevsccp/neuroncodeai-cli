import type { ModelAdapter } from "./ModelAdapter.js";
import { OllamaAdapter } from "./ollama/OllamaAdapter.js";
import { OpenAICompatAdapter } from "./openai-compat/OpenAICompatAdapter.js";
import { CloudProviderAdapter } from "./cloud/CloudProviderAdapter.js";
import type { RegisteredModel } from "./runtime-manager/ModelRegistry.js";
import { FREEAI_MODEL_PREFIX, HUGGINGFACE_PREFIX, OPENROUTER_FREE_PREFIX, PUBLIC_MODEL_PREFIX, PublicGatewayAdapter } from "./public-gateway/PublicGatewayAdapter.js";

export function createAdapter(entry: RegisteredModel | undefined, id: string, defaultOllamaHost: string): ModelAdapter {
  if (id.startsWith(PUBLIC_MODEL_PREFIX) || id.startsWith(FREEAI_MODEL_PREFIX)) return new PublicGatewayAdapter(id);
  if (id.startsWith(OPENROUTER_FREE_PREFIX)) {
    return new CloudProviderAdapter(entry?.model ?? id.slice(OPENROUTER_FREE_PREFIX.length), "openrouter");
  }
  if (id.startsWith(HUGGINGFACE_PREFIX)) {
    return new CloudProviderAdapter(entry?.model ?? id.slice(HUGGINGFACE_PREFIX.length), "huggingface");
  }
  if (entry?.runtime === "openai-compat") {
    if (!entry.host) throw new Error(`modelo "${id}" (openai-compat) não tem host cadastrado`);
    return new OpenAICompatAdapter(entry.model ?? id, entry.host);
  }
  if (entry?.runtime === "cloud") {
    if (!entry.providerId) throw new Error(`modelo "${id}" (cloud) não tem providerId cadastrado`);
    return new CloudProviderAdapter(entry.model ?? id, entry.providerId);
  }
  return new OllamaAdapter(id, entry?.host ?? defaultOllamaHost);
}
