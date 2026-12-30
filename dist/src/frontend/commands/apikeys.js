import { flagString } from "../args.js";
import { loadApiKeys, setApiKey, removeApiKey, testApiKey, listApiKeys, getActiveProviders } from "../../backend/storage/ApiKeys.js";
import { AI_PROVIDERS, getProvider, canonicalProvider } from "../../backend/inference/providers/providers.js";
export async function apikeysCommand(args) {
    const [, sub = "list", rawId] = args.positionals;
    const providerId = rawId ? canonicalProvider(rawId) : undefined;
    if (sub === "list") {
        const keys = listApiKeys();
        const activeProviders = getActiveProviders();
        if (!keys.length) {
            console.log("Nenhuma API key configurada.");
            console.log("\nProvedores disponíveis:");
            for (const p of AI_PROVIDERS) {
                const active = activeProviders.includes(p.id) ? " ✓" : "";
                console.log(`  ${p.id.padEnd(16)} ${p.name}${active}`);
            }
            console.log("\nUse: neuroncode apikeys add <provedor> <api-key>");
            return 0;
        }
        console.log("API Keys configuradas:");
        for (const key of keys) {
            const provider = getProvider(key.providerId);
            const status = key.isActive ? "ativo" : "inativo";
            const url = key.baseUrl ? ` (${key.baseUrl})` : "";
            console.log(`  ${key.providerId.padEnd(16)} ${provider?.name ?? key.providerId}  [${status}]${url}`);
            console.log(`    Key: ${maskKey(key.apiKey)}  |  Atualizado: ${new Date(key.updatedAt).toLocaleString()}`);
        }
        return 0;
    }
    if (sub === "providers") {
        console.log("Provedores de IA suportados:\n");
        for (const p of AI_PROVIDERS) {
            const env = p.apiKeyEnv ? ` (env: ${p.apiKeyEnv})` : "";
            const models = p.defaultModels.slice(0, 3).join(", ") + (p.defaultModels.length > 3 ? "..." : "");
            console.log(`${p.id.padEnd(16)} ${p.name}${env}`);
            console.log(`  ${p.description}`);
            console.log(`  Website: ${p.website}`);
            console.log(`  Modelos padrão: ${models}`);
            console.log(`  Streaming: ${p.supportsStreaming ? "sim" : "não"} | Tools: ${p.supportsTools ? "sim" : "não"} | Visão: ${p.supportsVision ? "sim" : "não"}`);
            console.log();
        }
        return 0;
    }
    if (sub === "add") {
        if (!providerId) {
            console.error("uso: neuroncode apikeys add <provedor> <api-key> [--url <base-url>]");
            return 2;
        }
        // Sem a chave no comando, lê de NEURON_NEW_KEY para não ficar no histórico do shell.
        const apiKey = args.positionals[3] ?? process.env["NEURON_NEW_KEY"];
        if (!apiKey) {
            console.error("uso: neuroncode apikeys add <provedor> <api-key> [--url <base-url>]");
            return 2;
        }
        const provider = getProvider(providerId);
        if (!provider) {
            console.error(`Provedor "${providerId}" não encontrado. Use: neuroncode apikeys providers`);
            return 1;
        }
        const baseUrl = flagString(args, "url");
        if (!provider.baseUrl && !baseUrl) {
            console.error(`${provider.name} exige --url <base-url>`);
            return 2;
        }
        if (baseUrl && !/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)([:/]|$))/.test(baseUrl)) {
            console.error("por segurança, --url deve ser https (http só em localhost)");
            return 2;
        }
        setApiKey(providerId, apiKey, baseUrl);
        console.log(`API key para ${provider.name} salva com sucesso.`);
        return 0;
    }
    if (sub === "remove") {
        if (!providerId) {
            console.error("uso: neuroncode apikeys remove <provedor>");
            return 2;
        }
        const removed = removeApiKey(providerId);
        if (!removed) {
            console.error(`Provedor "${providerId}" não estava configurado.`);
            return 1;
        }
        console.log(`API key para ${providerId} removida.`);
        return 0;
    }
    if (sub === "test") {
        if (!providerId) {
            console.error("uso: neuroncode apikeys test <provedor>");
            return 2;
        }
        const keys = loadApiKeys();
        const key = keys.find(k => k.providerId === providerId && k.isActive);
        if (!key) {
            console.error(`Nenhuma API key ativa para "${providerId}". Use: neuroncode apikeys add`);
            return 1;
        }
        const provider = getProvider(providerId);
        console.log(`Testando conexão com ${provider?.name ?? providerId}...`);
        const result = await testApiKey(providerId, key.apiKey, key.baseUrl);
        if (result.ok) {
            console.log(`✓ ${result.detail}`);
            return 0;
        }
        else {
            console.error(`✗ ${result.detail}`);
            return 1;
        }
    }
    console.error(`subcomando desconhecido: apikeys ${sub} (disponíveis: list providers add remove test)`);
    return 2;
}
function maskKey(key) {
    if (key.length <= 8)
        return "********";
    return key.slice(0, 4) + "..." + key.slice(-4);
}
//# sourceMappingURL=apikeys.js.map