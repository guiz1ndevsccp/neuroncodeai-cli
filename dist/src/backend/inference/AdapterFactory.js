import { OllamaAdapter } from "./ollama/OllamaAdapter.js";
import { OpenAICompatAdapter } from "./openai-compat/OpenAICompatAdapter.js";
export function createAdapter(entry, id, defaultOllamaHost) {
    if (entry?.runtime === "openai-compat") {
        if (!entry.host)
            throw new Error(`modelo "${id}" (openai-compat) não tem host cadastrado`);
        return new OpenAICompatAdapter(entry.model ?? id, entry.host);
    }
    return new OllamaAdapter(id, entry?.host ?? defaultOllamaHost);
}
//# sourceMappingURL=AdapterFactory.js.map