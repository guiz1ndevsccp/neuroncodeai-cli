import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../../core/config.js";
export const MAX_MODELS = 20;
export const isLoopback = (host) => {
    try {
        const h = new URL(host).hostname;
        return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
    }
    catch {
        return false;
    }
};
export class ModelRegistry {
    file;
    constructor(file = join(configDir(), "models.json")) {
        this.file = file;
    }
    list() {
        if (!existsSync(this.file))
            return [];
        const j = JSON.parse(readFileSync(this.file, "utf8"));
        return j.models ?? [];
    }
    save(models) {
        mkdirSync(configDir(), { recursive: true });
        const tmp = this.file + ".tmp";
        writeFileSync(tmp, JSON.stringify({ version: 1, models }, null, 2));
        renameSync(tmp, this.file);
    }
    add(id, host = null, runtime = "ollama", model, providerId) {
        if (host)
            new URL(host);
        const models = this.list();
        const dup = models.find((m) => m.id === id);
        if (dup)
            return dup;
        if (models.length >= MAX_MODELS)
            throw new Error(`limite de ${MAX_MODELS} modelos cadastrados atingido; remova algum antes`);
        const entry = { id, runtime, host: host ? host.replace(/\/+$/, "") : null, ...(model && { model }), ...(providerId && { providerId }), addedAt: new Date().toISOString() };
        this.save([...models, entry]);
        return entry;
    }
    /** Cria ou atualiza o endereço de um modelo (o motor embutido muda de porta a cada início). */
    upsert(id, host, runtime = "openai-compat") {
        const models = this.list();
        const entry = { id, runtime, host: host.replace(/\/+$/, ""), addedAt: models.find((m) => m.id === id)?.addedAt ?? new Date().toISOString() };
        this.save([...models.filter((m) => m.id !== id), entry]);
        return entry;
    }
    remove(id) {
        const models = this.list();
        const next = models.filter((m) => m.id !== id);
        if (next.length === models.length)
            return false;
        this.save(next);
        return true;
    }
    get(id) { return this.list().find((m) => m.id === id); }
    /** Host efetivo e se a inferência é local ou em outra máquina do usuário (cloud = remoto). */
    resolve(id, defaultHost) {
        const entry = this.get(id);
        const host = entry?.host ?? defaultHost;
        return { host, remote: entry?.runtime === "cloud" ? true : !isLoopback(host) };
    }
}
//# sourceMappingURL=ModelRegistry.js.map