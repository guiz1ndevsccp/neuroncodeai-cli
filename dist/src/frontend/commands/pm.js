import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { PM_TEMPLATE, loadPromptMaster, parsePromptMaster } from "../../backend/core/PromptMaster.js";
import { getLayout } from "../../backend/storage/Paths.js";
import { projectPath } from "../../backend/storage/Projects.js";
import { flagString } from "../args.js";
export function pmCommand(args) {
    const [, sub = "show", ...rest] = args.positionals;
    try {
        const project = flagString(args, "project");
        const file = project ? join(projectPath(project), "PROMPT_MASTER.md") : join(getLayout().promptMaster, "PromptMaster.md");
        switch (sub) {
            case "path":
                console.log(file);
                return 0;
            case "init":
                if (existsSync(file)) {
                    console.log(`${file} já existe; nada foi alterado.`);
                    return 0;
                }
                writeFileSync(file, PM_TEMPLATE);
                console.log(`Criado: ${file}`);
                return 0;
            case "show":
                console.log(existsSync(file) ? readFileSync(file, "utf8") : `(não existe) crie com: neuroncode pm init${project ? ` --project ${project}` : ""}`);
                return 0;
            case "add": {
                if (!rest.length) {
                    console.error('uso: neuroncode pm add "instrução" [--project p]');
                    return 2;
                }
                if (!existsSync(file))
                    writeFileSync(file, PM_TEMPLATE);
                const before = parsePromptMaster(readFileSync(file, "utf8")).errors.length;
                const line = `- ${rest.join(" ")}\n`;
                const probe = parsePromptMaster(readFileSync(file, "utf8") + "\n" + line);
                if (probe.errors.length > before) {
                    console.error(`Não adicionada: ${probe.errors.slice(before).join("; ")}`);
                    return 1;
                }
                appendFileSync(file, `\n${line}`);
                console.log("Adicionada.");
                return 0;
            }
            case "edit": {
                if (!existsSync(file))
                    writeFileSync(file, PM_TEMPLATE);
                const ed = process.env["VISUAL"] ?? process.env["EDITOR"];
                if (!ed) {
                    console.log(`Defina EDITOR ou edite manualmente: ${file}`);
                    return 0;
                }
                return spawnSync(ed, [file], { stdio: "inherit", shell: process.platform === "win32" }).status ?? 1;
            }
            case "check": {
                const pm = loadPromptMaster(project ? projectPath(project) : null);
                if (!pm.sources.length) {
                    console.log("Nenhum Prompt Master encontrado (neuroncode pm init).");
                    return 0;
                }
                console.log(`Arquivos: ${pm.sources.join(", ")}\nRegras verificáveis: ${pm.rules.length}`);
                for (const w of pm.warnings)
                    console.log(`AVISO: ${w}`);
                for (const e of pm.errors)
                    console.error(`ERRO: ${e}`);
                console.log(pm.errors.length ? "Há problemas: corrija antes de depender do Prompt Master." : "Prompt Master consistente.");
                return pm.errors.length ? 1 : 0;
            }
            default:
                console.error(`subcomando desconhecido: pm ${sub} (show init add edit check path)`);
                return 2;
        }
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
}
//# sourceMappingURL=pm.js.map