import { loadConfig, saveConfig, setConfigValue, configPath } from "../../backend/core/config.js";
import { openDb } from "../../backend/memory/database/Database.js";
import { TokenLedger, formatReset } from "../../backend/memory/tokens/TokenLedger.js";
export function configCommand(args) {
    const [, sub, key, ...rest] = args.positionals;
    const cfg = loadConfig();
    if (!sub) {
        console.log(`# ${configPath()}`);
        console.log(JSON.stringify(cfg, null, 2));
        return 0;
    }
    if (sub === "tokens") {
        if (key !== undefined) {
            try {
                saveConfig(setConfigValue(cfg, "dailyTokenLimit", key));
            }
            catch (e) {
                console.error(e.message);
                return 1;
            }
            console.log(`Limite diário: ${Number(key) === 0 ? "sem limite" : key + " tokens"}`);
            return 0;
        }
        const ledger = new TokenLedger(openDb());
        const c = ledger.check(cfg.dailyTokenLimit);
        const u = ledger.usageToday();
        console.log(`Hoje: ${u.input} entrada + ${u.output} saída = ${u.total}${u.estimatedRows ? ` (${u.estimatedRows} registro(s) estimado(s))` : ""}`);
        console.log(`Limite: ${cfg.dailyTokenLimit === 0 ? "sem limite" : cfg.dailyTokenLimit} | Saldo: ${c.remaining ?? "ilimitado"}`);
        console.log(`Próximo reset: ${formatReset(c.resetAt)}`);
        for (const m of ledger.byModelToday())
            console.log(`  ${m.model}: ${m.total}`);
        console.log("Cota é política local do CLI; nenhum provedor externo cobra.");
        return 0;
    }
    if (sub === "get") {
        if (!key || !(key in cfg)) {
            console.error("uso: neuroncode config get <chave>");
            return 2;
        }
        console.log(String(cfg[key]));
        return 0;
    }
    if (sub === "set") {
        if (!key || rest.length === 0) {
            console.error("uso: neuroncode config set <chave> <valor>");
            return 2;
        }
        try {
            saveConfig(setConfigValue(cfg, key, rest.join(" ")));
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
        console.log(`${key} atualizado.`);
        return 0;
    }
    console.error(`subcomando desconhecido: config ${sub}`);
    return 2;
}
//# sourceMappingURL=config.js.map