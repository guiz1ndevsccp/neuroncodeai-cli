import { AI_PROVIDERS, getProvider, providerAuthHeaders, providerModelsUrl } from "../providers/providers.js";
import { getProviderConfig } from "../../storage/ApiKeys.js";
function toWire(m) {
    if (!m.images?.length)
        return { role: m.role, content: m.content };
    return {
        role: m.role,
        content: [{ type: "text", text: m.content }, ...m.images.map((b) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b}` } }))],
    };
}
/** Conversa com APIs de nuvem. Suporta OpenAI-compatíveis, Anthropic (Messages) e Google Gemini. */
export class CloudProviderAdapter {
    controller = null;
    config;
    provider;
    constructor(modelId, providerId) {
        this.config = { modelId, providerId, baseUrl: "", apiKey: "" };
        const provider = getProvider(providerId);
        if (!provider)
            throw new Error(`provedor "${providerId}" desconhecido`);
        this.provider = provider;
    }
    get id() {
        return `${this.config.providerId}/${this.config.modelId}`;
    }
    ensureConfig() {
        if (this.config.apiKey && this.config.baseUrl)
            return;
        const stored = getProviderConfig(this.config.providerId);
        if (!stored) {
            if (this.provider.id === "openrouter" && (this.config.modelId.endsWith(":free") || this.config.modelId === "openrouter/free")) {
                this.config.baseUrl = this.provider.baseUrl;
                return;
            }
            throw new Error(`API key não configurada para ${this.config.providerId}. Use: neuroncode apikeys add ${this.config.providerId} <key>`);
        }
        this.config.apiKey = stored.apiKey;
        this.config.baseUrl = (stored.baseUrl || this.provider.baseUrl).replace(/\/+$/, "");
    }
    async initialize() {
        this.ensureConfig();
        const h = await this.healthCheck();
        if (!h.ok)
            throw new Error(h.detail);
    }
    async load() { }
    async unload() { }
    async generate(messages, opts = {}) {
        let out = "";
        for await (const c of this.stream(messages, opts))
            out += c.text;
        return out;
    }
    async *stream(messages, opts = {}) {
        this.ensureConfig();
        this.controller = new AbortController();
        try {
            if (this.provider.id === "anthropic") {
                yield* this.streamAnthropic(messages, opts);
                return;
            }
            if (this.provider.id === "google") {
                yield* this.streamGoogle(messages, opts);
                return;
            }
            yield* this.streamOpenAI(messages, opts);
        }
        finally {
            this.controller = null;
        }
    }
    signal(opts) {
        return AbortSignal.any([this.controller.signal, ...(opts.signal ? [opts.signal] : [])]);
    }
    async *streamOpenAI(messages, opts) {
        const provider = this.provider;
        const url = `${this.config.baseUrl}${provider.chatEndpoint}`;
        const res = await fetch(url, {
            method: "POST",
            headers: providerAuthHeaders(provider, this.config.apiKey),
            signal: this.signal(opts),
            body: JSON.stringify({
                model: this.config.modelId,
                messages: messages.map(toWire),
                stream: true,
                stream_options: { include_usage: true },
                ...(opts.temperature !== undefined && { temperature: opts.temperature }),
                ...(opts.maxTokens !== undefined && { max_tokens: opts.maxTokens }),
            }),
        });
        if (!res.ok || !res.body) {
            const text = await res.text().catch(() => "");
            throw new Error(`${provider.name} respondeu HTTP ${res.status}: ${text}`);
        }
        const dec = new TextDecoder();
        let buf = "";
        let usage;
        const final = () => ({
            text: "", done: true,
            ...(usage?.prompt_tokens !== undefined && usage.completion_tokens !== undefined && { promptTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens }),
        });
        for await (const part of res.body) {
            buf += dec.decode(part, { stream: true });
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith("data:"))
                    continue;
                const data = line.slice(5).trim();
                if (data === "[DONE]") {
                    yield final();
                    return;
                }
                try {
                    const j = JSON.parse(data);
                    if (j.error)
                        throw new Error(`servidor: ${j.error.message ?? "erro"}`);
                    if (j.usage)
                        usage = j.usage;
                    const t = j.choices?.[0]?.delta?.content;
                    if (t)
                        yield { text: t, done: false };
                }
                catch (e) {
                    if (e instanceof Error && e.message.startsWith("servidor:"))
                        throw e;
                }
            }
        }
        yield final();
    }
    async *streamAnthropic(messages, opts) {
        const systems = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
        const chat = messages.filter((m) => m.role !== "system").map((m) => {
            const images = m.images?.length
                ? m.images.map((b) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: b } }))
                : [];
            return {
                role: m.role === "assistant" ? "assistant" : "user",
                content: images.length ? [...images, { type: "text", text: m.content }] : m.content,
            };
        });
        const url = `${this.config.baseUrl}${this.provider.chatEndpoint}`;
        const res = await fetch(url, {
            method: "POST",
            headers: providerAuthHeaders(this.provider, this.config.apiKey),
            signal: this.signal(opts),
            body: JSON.stringify({
                model: this.config.modelId,
                max_tokens: opts.maxTokens ?? 4096,
                messages: chat,
                ...(systems && { system: systems }),
                stream: true,
                ...(opts.temperature !== undefined && { temperature: opts.temperature }),
            }),
        });
        if (!res.ok || !res.body) {
            const text = await res.text().catch(() => "");
            throw new Error(`${this.provider.name} respondeu HTTP ${res.status}: ${text}`);
        }
        const dec = new TextDecoder();
        let buf = "";
        let promptTokens;
        let outputTokens;
        for await (const part of res.body) {
            buf += dec.decode(part, { stream: true });
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith("data:"))
                    continue;
                const data = line.slice(5).trim();
                try {
                    const j = JSON.parse(data);
                    if (j.type === "error")
                        throw new Error(`servidor: ${j.error?.message ?? "erro"}`);
                    if (j.type === "message_start" && j.message?.usage?.input_tokens !== undefined)
                        promptTokens = j.message.usage.input_tokens;
                    if (j.type === "content_block_delta" && j.delta?.type === "text_delta" && j.delta.text)
                        yield { text: j.delta.text, done: false };
                    if (j.type === "message_delta" && j.usage?.output_tokens !== undefined)
                        outputTokens = j.usage.output_tokens;
                    if (j.type === "message_stop") {
                        yield { text: "", done: true, ...(promptTokens !== undefined && outputTokens !== undefined && { promptTokens, outputTokens }) };
                        return;
                    }
                }
                catch (e) {
                    if (e instanceof Error && e.message.startsWith("servidor:"))
                        throw e;
                }
            }
        }
        yield { text: "", done: true, ...(promptTokens !== undefined && outputTokens !== undefined && { promptTokens, outputTokens }) };
    }
    async *streamGoogle(messages, opts) {
        const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
        const contents = messages.filter((m) => m.role !== "system").map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [
                ...(m.images?.length ? m.images.map((b) => ({ inline_data: { mime_type: "image/png", data: b } })) : []),
                { text: m.content },
            ],
        }));
        const url = `${this.config.baseUrl}/models/${encodeURIComponent(this.config.modelId)}:streamGenerateContent?alt=sse`;
        const res = await fetch(url, {
            method: "POST",
            headers: providerAuthHeaders(this.provider, this.config.apiKey),
            signal: this.signal(opts),
            body: JSON.stringify({
                contents,
                ...(system && { systemInstruction: { parts: [{ text: system }] } }),
                generationConfig: {
                    ...(opts.temperature !== undefined && { temperature: opts.temperature }),
                    ...(opts.maxTokens !== undefined && { maxOutputTokens: opts.maxTokens }),
                },
            }),
        });
        if (!res.ok || !res.body) {
            const text = await res.text().catch(() => "");
            throw new Error(`${this.provider.name} respondeu HTTP ${res.status}: ${text}`);
        }
        const dec = new TextDecoder();
        let buf = "";
        let promptTokens;
        let outputTokens;
        for await (const part of res.body) {
            buf += dec.decode(part, { stream: true });
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                if (!line.startsWith("data:"))
                    continue;
                const data = line.slice(5).trim();
                try {
                    const j = JSON.parse(data);
                    if (j.error)
                        throw new Error(`servidor: ${j.error.message ?? "erro"}`);
                    if (j.usageMetadata?.promptTokenCount !== undefined)
                        promptTokens = j.usageMetadata.promptTokenCount;
                    if (j.usageMetadata?.candidatesTokenCount !== undefined)
                        outputTokens = j.usageMetadata.candidatesTokenCount;
                    for (const candidate of j.candidates ?? []) {
                        for (const p of candidate.content?.parts ?? [])
                            if (p.text)
                                yield { text: p.text, done: false };
                    }
                }
                catch (e) {
                    if (e instanceof Error && e.message.startsWith("servidor:"))
                        throw e;
                }
            }
        }
        yield { text: "", done: true, ...(promptTokens !== undefined && outputTokens !== undefined && { promptTokens, outputTokens }) };
    }
    cancel() { this.controller?.abort(); }
    async getCapabilities() {
        return {
            streaming: this.provider.supportsStreaming,
            tools: this.provider.supportsTools,
            vision: this.provider.supportsVision,
            thinking: null,
        };
    }
    async getContextLimit() {
        try {
            this.ensureConfig();
            const res = await fetch(`${this.config.baseUrl}${this.provider.modelsEndpoint}`, {
                headers: providerAuthHeaders(this.provider, this.config.apiKey),
                signal: AbortSignal.timeout(5000),
            });
            if (!res.ok)
                return null;
            const json = await res.json();
            const match = (json.data ?? []).find((m) => m.id === this.config.modelId);
            return typeof match?.context_length === "number" && match.context_length > 0 ? match.context_length : null;
        }
        catch {
            return null;
        }
    }
    async getMemoryRequirements() {
        return { diskBytes: null, ramBytes: null };
    }
    /** Valida a API key consultando o endpoint de modelos do provedor. */
    async healthCheck() {
        try {
            this.ensureConfig();
        }
        catch (e) {
            return { ok: false, detail: e.message };
        }
        const url = providerModelsUrl(this.provider, this.config.baseUrl);
        try {
            const res = await fetch(url, {
                headers: providerAuthHeaders(this.provider, this.config.apiKey),
                signal: AbortSignal.timeout(5000),
            });
            if (res.ok)
                return { ok: true, detail: `${this.provider.name} acessível` };
            if (res.status === 401 || res.status === 403)
                return { ok: false, detail: `API Key inválida para ${this.provider.name}` };
            if (res.status === 404)
                return { ok: true, detail: `${this.provider.name} respondeu, endpoint de modelos não listado (HTTP 404)` };
            return { ok: false, detail: `${this.provider.name} respondeu HTTP ${res.status}` };
        }
        catch (e) {
            return { ok: false, detail: `Erro de conexão com ${this.provider.name}: ${e.message}` };
        }
    }
}
export function createCloudAdapter(providerId, modelId) {
    return new CloudProviderAdapter(modelId, providerId);
}
export function listAvailableCloudModels() {
    const results = [];
    for (const provider of AI_PROVIDERS) {
        if (provider.id === "ollama")
            continue;
        const config = getProviderConfig(provider.id);
        if (config) {
            for (const model of provider.defaultModels) {
                results.push({ provider: provider.id, model, name: `${provider.name} - ${model}` });
            }
        }
    }
    return results;
}
//# sourceMappingURL=CloudProviderAdapter.js.map