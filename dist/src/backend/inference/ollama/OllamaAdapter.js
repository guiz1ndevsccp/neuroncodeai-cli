import { currentMemoryPlan } from "../../core/MemoryPlan.js";
export async function listOllamaModels(host, timeoutMs = 3000) {
    const res = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok)
        throw new Error(`Ollama /api/tags respondeu HTTP ${res.status}`);
    const body = (await res.json());
    return (body.models ?? []).map((m) => ({
        name: m.name,
        sizeBytes: m.size ?? null,
        parameterSize: m.details?.parameter_size ?? null,
        quantization: m.details?.quantization_level ?? null,
    }));
}
export async function pullOllamaModel(host, name, onProgress, signal) {
    const res = await fetch(`${host}/api/pull`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: name, stream: true }), ...(signal && { signal }),
    });
    if (!res.ok || !res.body)
        throw new Error(`Ollama /api/pull respondeu HTTP ${res.status}`);
    const dec = new TextDecoder();
    let buf = "";
    for await (const part of res.body) {
        buf += dec.decode(part, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line)
                continue;
            const j = JSON.parse(line);
            if (j.error)
                throw new Error(`Ollama: ${j.error}`);
            onProgress(j);
        }
    }
}
export async function deleteOllamaModel(host, name) {
    const res = await fetch(`${host}/api/delete`, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: name, name }), signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok)
        throw new Error(`Ollama /api/delete respondeu HTTP ${res.status}`);
}
export class OllamaAdapter {
    id;
    host;
    controller = null;
    show = null;
    constructor(id, host) {
        this.id = id;
        this.host = host;
    }
    async initialize() {
        const h = await this.healthCheck();
        if (!h.ok)
            throw new Error(h.detail);
        const installed = await listOllamaModels(this.host);
        if (!installed.some((m) => m.name === this.id || m.name === `${this.id}:latest`)) {
            throw new Error(`modelo "${this.id}" não está instalado no Ollama (veja: neuroncode models list)`);
        }
    }
    async load() {
        await this.post("/api/generate", { model: this.id, keep_alive: currentMemoryPlan().keepAlive });
    }
    async unload() {
        await this.post("/api/generate", { model: this.id, keep_alive: 0 });
    }
    async generate(messages, opts = {}) {
        let out = "";
        for await (const c of this.stream(messages, opts))
            out += c.text;
        return out;
    }
    async *stream(messages, opts = {}) {
        const plan = currentMemoryPlan();
        this.controller = new AbortController();
        const signals = [this.controller.signal, ...(opts.signal ? [opts.signal] : [])];
        const res = await fetch(`${this.host}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.any(signals),
            body: JSON.stringify({
                model: this.id,
                messages: messages.map((m) => ({ role: m.role, content: m.content, ...(m.images?.length && { images: m.images }) })),
                stream: true,
                // RAM: o modelo sai da memória logo depois do uso (30s em PCs de 4 GB, 2 min em 8 GB) e o lote de prompt é menor
                keep_alive: plan.keepAlive,
                options: {
                    num_batch: plan.numBatch,
                    ...(opts.temperature !== undefined && { temperature: opts.temperature }),
                    ...(opts.maxTokens !== undefined && { num_predict: opts.maxTokens }),
                    ...(opts.contextTokens !== undefined && { num_ctx: opts.contextTokens }),
                    ...((opts.numThreads ?? 0) > 0 ? { num_thread: opts.numThreads } : plan.numThread > 0 ? { num_thread: plan.numThread } : {}),
                },
            }),
        });
        if (!res.ok || !res.body)
            throw new Error(`Ollama /api/chat respondeu HTTP ${res.status}: ${await res.text().catch(() => "")}`);
        const decoder = new TextDecoder();
        let buf = "";
        try {
            for await (const part of res.body) {
                buf += decoder.decode(part, { stream: true });
                let nl;
                while ((nl = buf.indexOf("\n")) >= 0) {
                    const line = buf.slice(0, nl).trim();
                    buf = buf.slice(nl + 1);
                    if (!line)
                        continue;
                    const j = JSON.parse(line);
                    if (j.error)
                        throw new Error(`Ollama: ${j.error}`);
                    if (j.done) {
                        const final = { text: j.message?.content ?? "", done: true };
                        if (j.prompt_eval_count !== undefined)
                            final.promptTokens = j.prompt_eval_count;
                        if (j.eval_count !== undefined)
                            final.outputTokens = j.eval_count;
                        yield final;
                        return;
                    }
                    yield { text: j.message?.content ?? "", done: false };
                }
            }
        }
        finally {
            this.controller = null;
        }
    }
    cancel() {
        this.controller?.abort();
    }
    async getCapabilities() {
        const s = await this.loadShow();
        const caps = s.capabilities;
        const has = (c) => (caps ? caps.includes(c) : null);
        return { streaming: true, tools: has("tools"), vision: has("vision"), thinking: has("thinking") };
    }
    async getContextLimit() {
        const info = (await this.loadShow()).model_info ?? {};
        for (const [k, v] of Object.entries(info)) {
            if (k.endsWith(".context_length") && typeof v === "number")
                return v;
        }
        return null;
    }
    async getModelInfo() {
        return (await this.loadShow()).model_info ?? null;
    }
    async getMemoryRequirements() {
        const m = (await listOllamaModels(this.host)).find((x) => x.name === this.id || x.name === `${this.id}:latest`);
        return { diskBytes: m?.sizeBytes ?? null, ramBytes: null };
    }
    async healthCheck() {
        try {
            const res = await fetch(`${this.host}/api/version`, { signal: AbortSignal.timeout(3000) });
            if (!res.ok)
                return { ok: false, detail: `Ollama respondeu HTTP ${res.status}` };
            const v = (await res.json());
            return { ok: true, detail: `Ollama ${v.version ?? "?"} em ${this.host}` };
        }
        catch (e) {
            return { ok: false, detail: `Ollama inacessível em ${this.host} (${e.message})` };
        }
    }
    async loadShow() {
        if (this.show)
            return this.show;
        const res = await this.post("/api/show", { model: this.id });
        this.show = (await res.json());
        return this.show;
    }
    async post(path, body) {
        const res = await fetch(`${this.host}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(120_000),
        });
        if (!res.ok)
            throw new Error(`Ollama ${path} respondeu HTTP ${res.status}`);
        return res;
    }
}
//# sourceMappingURL=OllamaAdapter.js.map