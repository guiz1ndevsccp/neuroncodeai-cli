import { OllamaAdapter } from "./ollama/OllamaAdapter.js";
import { OpenAICompatAdapter } from "./openai-compat/OpenAICompatAdapter.js";
import { CloudProviderAdapter } from "./cloud/CloudProviderAdapter.js";
export function createAdapter(entry, id, defaultOllamaHost) {
    if (entry?.runtime === "openai-compat") {
        if (!entry.host)
            throw new Error(`modelo "${id}" (openai-compat) não tem host cadastrado`);
        return new OpenAICompatAdapter(entry.model ?? id, entry.host);
    }
    if (entry?.runtime === "cloud") {
        if (!entry.providerId)
            throw new Error(`modelo "${id}" (cloud) não tem providerId cadastrado`);
        return new CloudProviderAdapter(entry.model ?? id, entry.providerId);
    }
    return new OllamaAdapter(id, entry?.host ?? defaultOllamaHost);
}
//# sourceMappingURL=AdapterFactory.js.map