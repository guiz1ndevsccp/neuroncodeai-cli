import { loadConfig, saveConfig } from "../../backend/core/config.js";
import { PM_TEMPLATE } from "../../backend/core/PromptMaster.js";
import { createProject, findProject, listProjects, projectPath } from "../../backend/storage/Projects.js";
export function projectCommand(args) {
    const [, sub = "list", name] = args.positionals;
    const cfg = loadConfig();
    try {
        switch (sub) {
            case "list": {
                const all = listProjects();
                if (!all.length) {
                    console.log("Nenhum projeto. Crie com: neuroncode project new <nome>");
                    return 0;
                }
                for (const p of all)
                    console.log(`${p === cfg.activeProject ? "*" : " "} ${p}`);
                return 0;
            }
            case "new": {
                if (!name) {
                    console.error("uso: neuroncode project new <nome>");
                    return 2;
                }
                const dir = createProject(name, PM_TEMPLATE);
                console.log(`Projeto criado em ${dir}\n(contém NEURON.md e PROMPT_MASTER.md). Para trabalhar nele: neuroncode project use ${name}`);
                return 0;
            }
            case "use": {
                if (!name) {
                    console.error("uso: neuroncode project use <nome>");
                    return 2;
                }
                const real = findProject(name);
                if (!real) {
                    console.error(`projeto "${name}" não existe (veja: neuroncode project list)`);
                    return 1;
                }
                saveConfig({ ...cfg, activeProject: real });
                console.log(`Projeto ativo: ${real} (o agente trabalha em ${projectPath(real)}). Use --cwd num chat para ignorar.`);
                return 0;
            }
            case "clear":
                saveConfig({ ...cfg, activeProject: null });
                console.log("Nenhum projeto ativo: o agente usa o diretório atual.");
                return 0;
            case "path":
                console.log(projectPath(name ?? cfg.activeProject ?? ""));
                return 0;
            default:
                console.error(`subcomando desconhecido: project ${sub} (list new use clear path)`);
                return 2;
        }
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
}
//# sourceMappingURL=project.js.map