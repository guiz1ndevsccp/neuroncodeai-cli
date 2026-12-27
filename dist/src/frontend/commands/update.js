import { createInterface } from "node:readline/promises";
import { loadConfig } from "../../backend/core/config.js";
import { checkForUpdate, ignoreVersion, installSpec, installVersion, remindLater } from "../../backend/updates/Updater.js";
import { VERSION } from "../../version.js";
import { theme } from "../terminal/TerminalTheme.js";
import { flagString } from "../args.js";
export function printUpdateBox(r) {
    console.log(`\n${theme.cyan("NEURON CODE CLI")}\nVersão instalada: ${r.installed}\nNova versão: ${r.latest?.version}\nUma atualização está disponível.${r.latest?.url ? "\n" + r.latest.url : ""}`);
}
/** Aplica a escolha do usuário. Nunca instala sem a opção "1" (ou --yes explícito). */
export async function applyChoice(choice, target, source = { kind: "npm" }) {
    if (choice === "2") {
        remindLater();
        console.log("Ok, lembro em 24h.");
        return { installed: false, code: 0 };
    }
    if (choice === "3") {
        ignoreVersion(target);
        console.log(`Versão ${target} ignorada. Atualize manualmente com: npm install -g ${installSpec(target, source)}`);
        return { installed: false, code: 0 };
    }
    if (choice !== "1") {
        console.log("Nada foi alterado.");
        return { installed: false, code: 0 };
    }
    console.log(`Instalando ${installSpec(target, source)}...`);
    const res = await installVersion(target, source);
    console.log(res.ok ? theme.green(res.message) : theme.red(res.message));
    return { installed: res.ok, code: res.ok ? 0 : 1 };
}
export async function updateCommand(args) {
    const cfg = loadConfig();
    const r = await checkForUpdate({ repo: cfg.updateRepo, installed: VERSION, useCache: false });
    const force = args.flags.has("force");
    if (r.status === "unconfigured") {
        console.error(r.detail);
        return 1;
    }
    if (r.status === "offline") {
        console.log(`Sem conexão com GitHub nem npm (${r.detail}). O CLI continua funcionando normalmente offline.`);
        return args.flags.has("check") ? 0 : 1;
    }
    if (r.status === "no-releases") {
        console.log("Nenhuma release publicada neste repositório.");
        return 0;
    }
    if (r.status === "up-to-date" && !force) {
        console.log(`Você já está na versão mais recente (${r.installed}).`);
        return 0;
    }
    if (r.status === "up-to-date")
        console.log(`--force: reinstalando ${r.installed} (autorização ainda necessária).`);
    else
        printUpdateBox(r);
    if (args.flags.has("check"))
        return r.status === "available" ? 10 : 0; // 10 = atualização disponível
    const target = r.latest.version;
    let choice = args.flags.has("yes") ? "1" : null;
    if (choice === null) {
        if (!process.stdin.isTTY) {
            console.log(`\nNenhuma atualização foi feita (precisa de autorização). Rode em um terminal interativo ou use --yes.`);
            return 0;
        }
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        choice = (await rl.question("\n[1] Atualizar agora\n[2] Lembrar depois\n[3] Ignorar esta versão\n> ")).trim();
        rl.close();
    }
    const srcFlag = flagString(args, "source") ?? "npm";
    if (srcFlag !== "npm" && srcFlag !== "github") {
        console.error("--source deve ser npm ou github");
        return 2;
    }
    return (await applyChoice(choice, target, srcFlag === "github" || (!srcFlag && r.latest?.url.includes("github.com")) ? { kind: "github", repo: cfg.updateRepo } : { kind: "npm" })).code;
}
//# sourceMappingURL=update.js.map