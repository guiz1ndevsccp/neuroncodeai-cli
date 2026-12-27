import { createUserSkill, findSkill, setSkillActive, setSkillEnabled } from "../../backend/extensions/Skills.js";
import { createUserPlugin, findPlugin, setPluginEnabled } from "../../backend/extensions/Plugins.js";
import { findTaskType, listTasks, startTask, ARTIFACTS_DIR } from "../../backend/extensions/Tasks.js";
import { findPreset, installPreset } from "../../backend/extensions/McpPresets.js";
import { pluginsText, presetsText, skillsText, taskTypesText, tasksListText } from "../../backend/extensions/Views.js";
import { currentProfile } from "../../backend/core/HardwareProfile.js";
import { loadConfig } from "../../backend/core/config.js";
import { McpManager } from "../../backend/mcp/McpManager.js";
import { findProject, projectPath } from "../../backend/storage/Projects.js";
import { flagString } from "../args.js";
/** neuroncode skills [list|use|off|enable|disable|show|new] */
export async function skillsCommand(args) {
    const [, sub = "list", id] = args.positionals;
    try {
        switch (sub) {
            case "list":
            case "ls":
                console.log(skillsText());
                return 0;
            case "show": {
                const s = id ? findSkill(id) : undefined;
                if (!s) {
                    console.error("uso: neuroncode skills show <id>");
                    return 2;
                }
                console.log(`${s.name} (${s.id}) — ${s.description}\npalavras-chave: ${s.keywords.join(", ") || "-"}\n\n${s.instructions}`);
                return 0;
            }
            case "use":
            case "activate":
                if (!id) {
                    console.error("uso: neuroncode skills use <id>");
                    return 2;
                }
                console.log(`Skill "${setSkillActive(id, true).name}" sempre ativa (permanente; só nesta sessão: /skill use ${id}).`);
                return 0;
            case "off":
            case "deactivate":
                if (!id) {
                    console.error("uso: neuroncode skills off <id>");
                    return 2;
                }
                setSkillActive(id, false);
                console.log("Skill não fica mais sempre ativa.");
                return 0;
            case "enable":
            case "disable":
                if (!id) {
                    console.error(`uso: neuroncode skills ${sub} <id>`);
                    return 2;
                }
                setSkillEnabled(id, sub === "enable");
                console.log("OK");
                return 0;
            case "new":
            case "create":
                if (!id) {
                    console.error("uso: neuroncode skills new <id>");
                    return 2;
                }
                console.log(`Skill criada: ${createUserSkill(id)}\nEdite o arquivo (nome, descrição, palavras-chave e instruções).`);
                return 0;
            default:
                console.error("uso: neuroncode skills [list|show <id>|use <id>|off <id>|enable <id>|disable <id>|new <id>]");
                return 2;
        }
    }
    catch (e) {
        console.error(e.message);
        return 1;
    }
}
/** neuroncode plugins [list|enable|disable|new] */
export async function pluginsCommand(args) {
    const [, sub = "list", id] = args.positionals;
    try {
        switch (sub) {
            case "list":
            case "ls":
                console.log(pluginsText(currentProfile(loadConfig().profile).name === "lite"));
                return 0;
            case "enable":
            case "disable": {
                if (!id) {
                    console.error(`uso: neuroncode plugins ${sub} <id> [--with-mcp]`);
                    return 2;
                }
                const p = setPluginEnabled(id, sub === "enable");
                console.log(`Plugin "${p.name}" ${sub === "enable" ? "ligado" : "desligado"}.`);
                if (sub === "enable" && p.mcp.length) {
                    if (args.flags.has("with-mcp")) {
                        const m = new McpManager();
                        for (const pid of p.mcp) {
                            const pr = findPreset(pid);
                            if (pr) {
                                const r = installPreset(m, pr, activeWorkspace(args), { allowReadOnly: args.flags.has("allow-read") });
                                console.log(`  MCP ${r.name}: ${r.added ? "cadastrado" : r.note}${r.added ? ` (${r.note})` : ""}`);
                            }
                        }
                    }
                    else
                        console.log(`MCPs sugeridos (opcional, cada um é um processo extra): ${p.mcp.join(", ")} — cadastre com: neuroncode plugins enable ${p.id} --with-mcp`);
                }
                return 0;
            }
            case "new":
            case "create":
                if (!id) {
                    console.error("uso: neuroncode plugins new <id>");
                    return 2;
                }
                console.log(`Plugin criado em ${createUserPlugin(id)}\nEdite plugin.json e coloque skills próprias em skills/*.md.`);
                return 0;
            case "show": {
                const p = id ? findPlugin(id) : undefined;
                if (!p) {
                    console.error("uso: neuroncode plugins show <id>");
                    return 2;
                }
                console.log(JSON.stringify(p, null, 2));
                return 0;
            }
            default:
                console.error("uso: neuroncode plugins [list|enable <id> [--with-mcp [--allow-read]]|disable <id>|new <id>|show <id>]");
                return 2;
        }
    }
    catch (e) {
        console.error(e.message);
        return 1;
    }
}
/** neuroncode artifacts [types|new <tipo> <título>|list] — cria os artifacts fora da sessão de chat. */
export async function artifactsCommand(args) {
    const [, sub = "types", type, ...title] = args.positionals;
    const root = activeWorkspace(args);
    try {
        switch (sub) {
            case "types":
            case "tipos":
                console.log(taskTypesText());
                return 0;
            case "list":
            case "ls":
                console.log(tasksListText(listTasks(root), null));
                return 0;
            case "new":
            case "create":
            case "criar": {
                const t = type ? findTaskType(type) : undefined;
                if (!t) {
                    console.error(`uso: neuroncode artifacts new <tipo> <título>\n\n${taskTypesText()}`);
                    return 2;
                }
                const r = startTask(root, t, (flagString(args, "task-title") ?? title.join(" ")) || t.name);
                console.log(r.created.length ? `Criado em ${r.task.dir}/:\n${r.created.map((f) => `  ${f}`).join("\n")}` : t.artifacts.length ? "Os artefatos já existiam." : `"${t.name}" não usa arquivos (${ARTIFACTS_DIR}/): responde no chat.`);
                console.log(`Abra o agente com: neuroncode --task ${t.id} --task-title "${r.task.title}"`);
                return 0;
            }
            default:
                console.error("uso: neuroncode artifacts [types|list|new <tipo> <título>]");
                return 2;
        }
    }
    catch (e) {
        console.error(e.message);
        return 1;
    }
}
/** Mesma regra da sessão: --project <nome> ou a pasta atual. */
function activeWorkspace(args) {
    const wanted = args ? flagString(args, "project") : undefined;
    const name = wanted ? findProject(wanted) : null;
    return name ? projectPath(name) : process.cwd();
}
export { presetsText };
//# sourceMappingURL=extensions.js.map