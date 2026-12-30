import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getLayout, validateName } from "../storage/Paths.js";
import { loadExt, saveExt, uniq } from "./State.js";
import { loadUserSkills } from "./Skills.js";
export const BUILTIN_PLUGINS = [
    { id: "dev", name: "Desenvolvimento", description: "programar, depurar, refatorar, testar e revisar código", skills: ["programacao", "depuracao", "refatoracao", "testes", "revisao", "documentacao"], tasks: ["programacao", "depuracao", "documentacao"], mcp: ["filesystem", "git", "context7"], source: "embutido" },
    { id: "reversa", name: "Engenharia reversa e análise", description: "entender sistemas legados, formatos e binários; analisar e auditar com evidências", skills: ["engenharia-reversa", "analise", "seguranca"], tasks: ["engenharia-reversa", "analise", "seguranca"], mcp: ["filesystem", "sequential-thinking"], source: "embutido" },
    { id: "ml", name: "LLM e Machine Learning", description: "dados, treino/LoRA, avaliação e quantização de modelos", skills: ["llm-ml", "analise", "testes"], tasks: ["llm-ml", "analise"], mcp: ["filesystem", "sqlite"], source: "embutido" },
    { id: "produtividade", name: "Produtividade", description: "tarefas básicas rápidas e tarefas longas com checkpoints", skills: ["tarefa-basica", "tarefa-longa", "documentacao"], tasks: ["basica", "longa"], mcp: ["memory"], source: "embutido" },
    { id: "leve", name: "Modo leve", description: "para PCs de 4 GB e 8 GB: contexto e passos enxutos", skills: ["tarefa-basica"], always: ["modo-leve"], tasks: ["basica"], mcp: [], source: "embutido" },
];
export const pluginsDir = () => join(getLayout().root, "Plugins");
export function loadUserPlugins(dir = pluginsDir()) {
    const plugins = [], problems = [];
    if (!existsSync(dir))
        return { plugins, problems };
    for (const e of readdirSync(dir)) {
        const d = join(dir, e), f = join(d, "plugin.json");
        try {
            if (!statSync(d).isDirectory() || !existsSync(f))
                continue;
            const j = JSON.parse(readFileSync(f, "utf8"));
            const id = String(j.id ?? e).toLowerCase();
            const bad = validateName(id);
            if (bad) {
                problems.push(`${e}: ${bad}`);
                continue;
            }
            const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
            plugins.push({ id, name: String(j.name ?? id), description: String(j.description ?? "plugin do usuário"), skills: arr(j.skills), always: arr(j.always), tasks: arr(j.tasks), mcp: arr(j.mcp), source: "usuario", dir: d });
        }
        catch (err) {
            problems.push(`${e}: ${err.message}`);
        }
    }
    return { plugins, problems };
}
export function allPlugins(dir) {
    const user = loadUserPlugins(dir).plugins;
    const ids = new Set(user.map((p) => p.id));
    return [...BUILTIN_PLUGINS.filter((p) => !ids.has(p.id)), ...user];
}
export const findPlugin = (id, all = allPlugins()) => all.find((p) => p.id === id.trim().toLowerCase());
export function setPluginEnabled(id, on) {
    const p = findPlugin(id);
    if (!p)
        throw new Error(`plugin desconhecido: ${id} (veja: neuroncode plugins)`);
    const st = loadExt();
    st.plugins = on ? uniq([...st.plugins, p.id]) : st.plugins.filter((x) => x !== p.id);
    saveExt(st);
    return p;
}
/** Plugins efetivamente ligados (o "leve" liga sozinho em máquinas pequenas). */
export function enabledPlugins(lite, all = allPlugins(), st = loadExt()) {
    const ids = new Set(st.plugins);
    if (lite)
        ids.add("leve");
    return all.filter((p) => ids.has(p.id));
}
/** Skills trazidas por plugins do usuário (pasta skills/ dentro do plugin) — só valem com o plugin ligado. */
export function pluginOwnSkills(plugins) {
    return plugins.flatMap((p) => (p.dir ? loadUserSkills(join(p.dir, "skills")).skills.map((s) => ({ ...s, source: "usuario" })) : []));
}
export function createUserPlugin(id, dir = pluginsDir()) {
    const bad = validateName(id);
    if (bad)
        throw new Error(bad);
    const d = join(dir, id);
    if (existsSync(d))
        throw new Error(`o plugin "${id}" já existe em ${d}`);
    mkdirSync(join(d, "skills"), { recursive: true });
    writeFileSync(join(d, "plugin.json"), JSON.stringify({ id, name: id, description: "O que este plugin faz", skills: ["programacao"], always: [], tasks: ["programacao"], mcp: ["filesystem"] }, null, 2) + "\n");
    return d;
}
//# sourceMappingURL=Plugins.js.map