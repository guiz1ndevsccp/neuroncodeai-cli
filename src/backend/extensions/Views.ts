import { allSkills, loadUserSkills, skillsDir } from "./Skills.js";
import { allPlugins, enabledPlugins, loadUserPlugins, pluginsDir } from "./Plugins.js";
import { TASK_TYPES, ARTIFACTS_DIR, type ActiveTask, findTaskType } from "./Tasks.js";
import { MCP_PRESETS } from "./McpPresets.js";
import { loadExt } from "./State.js";

const pad = (s: string, n: number): string => s.padEnd(n);

export function skillsText(sessionActive: string[] = []): string {
  const st = loadExt();
  const rows = allSkills().map((s) => {
    const flag = st.disabledSkills.includes(s.id) ? "off" : sessionActive.includes(s.id) || st.activeSkills.includes(s.id) ? "ATIVA" : "on";
    return `${pad(flag, 6)} ${pad(s.id, 20)} ${s.description}${s.source === "usuario" ? "  [sua]" : ""}`;
  });
  const { problems } = loadUserSkills();
  return [`Skills (${rows.length}) — "ATIVA" injeta o texto completo; "on" entra sozinha quando o pedido combina com as palavras-chave:`, ...rows,
    ...(problems.length ? ["", "Ignoradas:", ...problems.map((p) => `  ${p}`)] : []),
    "", `Usar: /skill use <id>   Criar a sua: neuroncode skills new <id>   (pasta: ${skillsDir()})`].join("\n");
}

export function pluginsText(lite: boolean): string {
  const on = new Set(enabledPlugins(lite).map((p) => p.id));
  const rows = allPlugins().map((p) => `${on.has(p.id) ? "on " : "off"} ${pad(p.id, 14)} ${pad(p.name, 30)} ${p.description}${p.source === "usuario" ? "  [seu]" : ""}\n      skills: ${p.skills.join(", ") || "-"}${p.always?.length ? ` (sempre: ${p.always.join(", ")})` : ""} | tarefas: ${p.tasks.join(", ") || "-"} | MCP: ${p.mcp.join(", ") || "-"}`);
  const { problems } = loadUserPlugins();
  return [`Plugins (${rows.length}) — ligar um plugin amplia as skills que o agente casa sozinho com o seu pedido:`, ...rows,
    ...(problems.length ? ["", "Ignorados:", ...problems.map((p) => `  ${p}`)] : []),
    "", `Ligar/desligar: neuroncode plugins enable|disable <id> [--with-mcp]   Criar o seu: neuroncode plugins new <id>   (pasta: ${pluginsDir()})`].join("\n");
}

export function taskTypesText(): string {
  return [`Tipos de tarefa (cada um cria seus artifacts em ${ARTIFACTS_DIR}/<data>-<título>/):`,
    ...TASK_TYPES.map((t) => `${pad(t.id, 19)} ${pad(t.name, 30)} ${t.artifacts.length ? t.artifacts.map((a) => a.file).join(", ") : "(sem arquivos; responde no chat)"}`),
    "", "Começar: /tarefa <tipo> <título>   ou   neuroncode --task <tipo> --task-title \"...\"   Continuar: /tarefa continuar <pasta>"].join("\n");
}

export function tasksListText(tasks: ActiveTask[], current: ActiveTask | null): string {
  if (!tasks.length) return "Nenhuma tarefa com artifacts neste workspace ainda. Comece com: /tarefa <tipo> <título>";
  return tasks.map((t) => `${current?.slug === t.slug ? "*" : " "} ${pad(t.slug, 44)} ${findTaskType(t.typeId)?.name ?? t.typeId}`).join("\n");
}

export function presetsText(): string {
  return ["Servidores MCP prontos (cada um é um processo extra: em PCs de 4 GB ligue só o necessário):",
    ...MCP_PRESETS.map((p) => `${pad(p.id, 20)} ${pad(p.needs === "uv" ? "uvx" : "npx", 4)} ${p.description}`),
    "", "Cadastrar: neuroncode mcp add-preset <id> [--allow-read]   (--allow-read autoriza só as ferramentas de leitura)"].join("\n");
}
