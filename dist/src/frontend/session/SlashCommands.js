import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { LANGUAGES, loadConfig, resolveLanguage, saveConfig } from "../../backend/core/config.js";
import { AGENTS } from "../../backend/agents/definitions.js";
import { estimateTokens, formatReset } from "../../backend/memory/tokens/TokenLedger.js";
import { listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { publicModels } from "../../backend/inference/public-gateway/PublicGatewayAdapter.js";
import { ModelRegistry } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { loadTools } from "../../backend/storage/CustomTools.js";
import { NEURON_MD } from "../../backend/storage/Projects.js";
import { APPROVAL_MODES } from "../components/ApprovalPrompt.js";
import { THEMES, themeNames } from "../terminal/Branding.js";
import { findTaskType } from "../../backend/extensions/Tasks.js";
import { pluginsText, skillsText, taskTypesText, tasksListText } from "../../backend/extensions/Views.js";
export function parseSlash(line) {
    const m = /^\/([A-Za-zÀ-ÿ?][\w-]*)\s*([\s\S]*)$/.exec(line.trim());
    return m ? { name: m[1].toLowerCase(), arg: m[2].trim() } : null;
}
const bar = (frac, w = 20) => `[${"█".repeat(Math.round(frac * w)).padEnd(w, "░")}]`;
export const COMMANDS = [
    { name: "help", aliases: ["?", "h"], desc: "mostra esta ajuda", run: async (_s, _a, io) => { io.print(helpText()); } },
    { name: "exit", aliases: ["quit", "q"], desc: "sai do Neuron", run: async () => "exit" },
    { name: "clear", aliases: ["new", "reset"], desc: "nova conversa (limpa o contexto; a anterior continua salva)", run: async (s, _a, io) => { s.newConversation(); io.print("Nova conversa iniciada. A anterior ficou salva em Conversas/."); } },
    { name: "compact", args: "[foco]", desc: "resume o histórico para liberar contexto", run: async (s, a, io) => {
            const r = await s.engine.compactNow(2, a);
            if (!r) {
                io.print("Nada a compactar.");
                return;
            }
            s.ledger.record({ conversationId: s.conversationId, model: s.modelId, input: r.usage.input, output: r.usage.output, estimated: r.usage.estimated });
            io.print(`Compactado: ${r.dropped} mensagem(ns) viraram um resumo.`);
        } },
    { name: "model", aliases: ["models"], args: "<model-name>", desc: "lista ou troca o modelo (ex.: /model qwen3:1.7b)", run: async (s, a, io) => {
            if (a) {
                await s.switchModel(a);
                io.print(`Modelo: ${s.modelId} (contexto efetivo ${s.ctx.effectiveTokens})`);
                return;
            }
            const reg = new ModelRegistry();
            const rows = [];
            try {
                for (const m of await listOllamaModels(s.cfg.ollamaHost, 3000))
                    rows.push(`${m.name === s.modelId ? "*" : " "} ${m.name}  ${m.parameterSize ?? ""}`);
            }
            catch { /* Ollama é opcional */ }
            for (const r of reg.list().filter((x) => x.runtime === "openai-compat"))
                rows.push(`${r.id === s.modelId ? "*" : " "} ${r.id}  (openai-compat ${r.host})`);
            for (const r of reg.list().filter((x) => x.runtime === "cloud"))
                rows.push(`${r.id === s.modelId ? "*" : " "} ${r.id}  (${r.providerId})`);
            for (const id of await publicModels())
                rows.push(`${s.modelId === id ? "*" : " "} ${id}`);
            io.print(rows.join("\n") + `\n\nPadrão atual: ${s.modelId}\nTroque na sessão: /model <modelo>\nTroque no terminal: neuroncode models use <modelo>\nExemplo: /model pollinations:openai-fast`);
        } },
    { name: "tarefa", aliases: ["task", "artefatos"], args: "[tipo título | lista | continuar <pasta> | encerrar]", desc: "inicia uma tarefa com artifacts (programação, longa, engenharia reversa, análise, LLM/ML...)", run: async (s, a, io) => {
            const [first = "", ...restWords] = a.split(/\s+/).filter(Boolean);
            const rest = restWords.join(" ");
            if (!first) {
                io.print(`${s.task ? `Tarefa atual: ${s.task.title} (${s.task.typeId}) em ${s.task.dir}/\n\n` : ""}${taskTypesText()}`);
                return;
            }
            if (["lista", "list", "ls"].includes(first)) {
                io.print(tasksListText(s.listTasks(), s.task));
                return;
            }
            if (["encerrar", "fim", "end", "off"].includes(first)) {
                s.endTask();
                io.print("Tarefa encerrada (os arquivos em artefatos/ continuam no projeto).");
                return;
            }
            if (["continuar", "retomar", "resume"].includes(first)) {
                const t = s.continueTask(rest);
                io.print(`Retomando "${t.title}" (${t.typeId}). O agente vai ler os artefatos em ${t.dir}/ e seguir de onde parou.`);
                return;
            }
            if (!findTaskType(first)) {
                io.print(`tipo desconhecido: ${first}\n\n${taskTypesText()}`);
                return;
            }
            const r = s.beginTask(first, rest);
            io.print(`Tarefa "${r.task.title}" iniciada (${findTaskType(first).name}).${r.created.length ? `\nArtefatos criados:\n${r.created.map((f) => `  ${f}`).join("\n")}` : ""}${r.existing.length ? `\nJá existiam (mantidos):\n${r.existing.map((f) => `  ${f}`).join("\n")}` : ""}\nAgora descreva o que precisa; o agente preenche e atualiza os artefatos.`);
        } },
    { name: "skill", aliases: ["skills"], args: "[use <id> | off <id> | list]", desc: "lista skills ou ativa uma nesta sessão (instruções de método carregadas no prompt)", run: async (s, a, io) => {
            const [cmd = "", id = ""] = a.split(/\s+/);
            if (!cmd || cmd === "list") {
                io.print(skillsText(s.sessionSkills));
                return;
            }
            if (cmd === "use" && id) {
                io.print(`Skill "${s.useSkill(id)}" ativa nesta sessão.`);
                return;
            }
            if ((cmd === "off" || cmd === "drop") && id) {
                s.dropSkill(id);
                io.print("Skill desativada nesta sessão.");
                return;
            }
            io.print("uso: /skill [list | use <id> | off <id>]");
        } },
    { name: "plugins", aliases: ["plugin"], desc: "mostra os plugins ligados (gerencie com: neuroncode plugins enable|disable <id>)", run: async (s, _a, io) => { io.print(pluginsText(s.profile.name === "lite")); } },
    { name: "agent", args: "[id|auto]", desc: "lista ou troca o agente (build, plan, coding, debug, file, research)", run: async (s, a, io) => {
            if (a) {
                s.setAgent(a);
                io.print(`Agente: ${a}`);
                return;
            }
            io.print(["auto", ...Object.keys(AGENTS)].map((k) => `${k === s.agentMode ? "*" : " "} ${k}`).join("\n"));
        } },
    { name: "plan", desc: "modo somente leitura: o agente só analisa e propõe um plano", run: async (s, _a, io) => { s.setAgent("plan"); io.print("Agente PLAN (somente leitura). Volte com /build."); } },
    { name: "build", desc: "agente que implementa (padrão do OpenCode)", run: async (s, _a, io) => { s.setAgent("build"); io.print("Agente BUILD."); } },
    { name: "fullpower", aliases: ["fp"], desc: "liga/desliga o pipeline plano → execução → verificação → revisão", run: async (s, _a, io) => { s.fullPower = !s.fullPower; io.print(`Full Power: ${s.fullPower ? "ligado" : "desligado"}`); } },
    { name: "approval", args: "[suggest|auto-edit|full-auto]", desc: "modo de aprovação de escritas/comandos", run: async (s, a, io) => {
            if (!a) {
                io.print(`Aprovação: ${s.approval}  (opções: ${APPROVAL_MODES.join(", ")})`);
                return;
            }
            if (!APPROVAL_MODES.includes(a)) {
                io.print(`modo inválido: ${a} (use ${APPROVAL_MODES.join(", ")})`);
                return;
            }
            s.setApproval(a);
            io.print(`Aprovação: ${a}. Operações destrutivas sempre perguntam.`);
        } },
    { name: "status", desc: "modelo, agente, perfil, contexto, aprovação e pasta", run: async (s, _a, io) => {
            const t = s.tokensToday();
            io.print([
                `modelo:     ${s.modelId} (${s.remote ? "remoto " + s.host : "local"})`,
                `agente:     ${s.fullPower ? "full-power" : s.agentMode}   aprovação: ${s.approval}`,
                `perfil:     ${s.profile.name} (${s.profile.ramGB} GB de RAM)`,
                `contexto:   configurado ${s.ctx.configuredTokens} | nativo ${s.ctx.nativeTokens ?? "?"} | efetivo ${s.ctx.effectiveTokens}`,
                `workspace:  ${s.root}${s.projectName ? ` (projeto ${s.projectName})` : ""}`,
                `Prompt Master: ${s.pm.sources.length ? s.pm.sources.join(", ") : "nenhum"} (${s.pm.rules.length} regra(s) verificável(is))`,
                `conversa:   ${s.conversationId ?? "(nova)"}${s.transcript ? "  " + s.transcript.path : ""}`,
                `tokens hoje: ${t.used}${t.limit ? "/" + t.limit : ""}`,
            ].join("\n"));
        } },
    { name: "cost", aliases: ["tokens"], desc: "tokens consumidos hoje (inferência local: custo zero)", run: async (s, _a, io) => {
            const t = s.tokensToday();
            io.print(`Hoje: ${t.used} tokens${t.limit ? ` de ${t.limit} (saldo ${t.remaining})` : " (sem limite)"} | reset ${formatReset(t.resetAt)}\n${t.byModel.map((m) => `  ${m.model}: ${m.total}`).join("\n") || "  (nada ainda)"}\nCusto financeiro: R$ 0,00 — a inferência é local.`);
        } },
    { name: "context", desc: "uso estimado da janela de contexto", run: async (s, _a, io) => {
            const used = s.engine.messages.reduce((a, m) => a + estimateTokens(m.content) + 4, 0);
            const frac = Math.min(1, used / s.ctx.effectiveTokens);
            io.print(`${bar(frac)} ${Math.round(frac * 100)}%  ≈ ${used} de ${s.ctx.effectiveTokens} tokens (estimativa; use /compact se estiver alto)\nnativo do modelo: ${s.ctx.nativeTokens ?? "desconhecido"}`);
        } },
    { name: "config", desc: "configuração efetiva", run: async (s, _a, io) => { io.print(JSON.stringify(loadConfig(), null, 2)); void s; } },
    { name: "theme", args: "[neon|aurora|sunset|mono]", desc: "tema de cores", run: async (s, a, io) => {
            if (!a) {
                io.print(themeNames().map((t) => `${t === s.cfg.theme ? "*" : " "} ${t}  ${THEMES[t].label}`).join("\n"));
                return;
            }
            if (!THEMES[a]) {
                io.print(`tema inválido: ${a}`);
                return;
            }
            saveConfig({ ...loadConfig(), theme: a });
            s.cfg.theme = a;
            io.setTheme(a);
            io.print(`Tema: ${a}`);
        } },
    { name: "language", aliases: ["lang"], args: "[pt-BR|en|es|fr|de|it|ja|zh-CN]", desc: "idioma das respostas do agente", run: async (s, a, io) => {
            if (!a) {
                io.print(`Idioma atual: ${s.cfg.language}\n${Object.entries(LANGUAGES).map(([id, language]) => `${id === s.cfg.language ? "*" : " "} ${id}  ${language.label}`).join("\n")}\nTroque com: /language <idioma>`);
                return;
            }
            const language = resolveLanguage(a);
            if (!language) {
                io.print(`idioma inválido: ${a} (use ${Object.keys(LANGUAGES).join(", ")})`);
                return;
            }
            s.setLanguage(language);
            io.print(`Idioma das respostas: ${language} (${LANGUAGES[language].label}).`);
        } },
    { name: "init", desc: "cria NEURON.md (instruções do projeto) no workspace", run: async (s, _a, io) => {
            const p = join(s.root, "NEURON.md");
            if (existsSync(p)) {
                io.print("NEURON.md já existe.");
                return;
            }
            writeFileSync(p, NEURON_MD);
            io.print(`Criado ${p}`);
        } },
    { name: "memory", desc: "notas salvas na memória do projeto/global", run: async (s, _a, io) => { const n = s.memory.notes(); io.print(n.length ? n.join("\n") : "Sem notas. Use /remember <nota> ou #nota."); } },
    { name: "remember", args: "<nota>", desc: "salva uma nota na memória (atalho: #nota)", run: async (s, a, io) => { if (!a) {
            io.print("uso: /remember <nota>");
            return;
        } io.print(s.memory.addNote(a, "manual")); } },
    { name: "pm", desc: "mostra o Prompt Master em uso e valida", run: async (s, _a, io) => {
            s.refreshPm();
            io.print(`${s.pm.sources.length ? "Arquivos: " + s.pm.sources.join(", ") : "Nenhum Prompt Master (neuroncode pm init)"}\nRegras verificáveis: ${s.pm.rules.length}\n${[...s.pm.errors.map((e) => "ERRO: " + e), ...s.pm.warnings.map((w) => "AVISO: " + w)].join("\n")}`.trim());
        } },
    { name: "mcp", desc: "servidores MCP configurados", run: async (s, _a, io) => { const e = Object.entries(s.mcp.servers()); io.print(e.length ? e.map(([n, c]) => `${c.enabled ? "on " : "off"} ${n}  [autorizadas: ${c.allow.join(", ") || "nenhuma"}]`).join("\n") : "Nenhum servidor MCP (neuroncode mcp add)."); } },
    { name: "tools", desc: "ferramentas personalizadas (NeuronCode/Ferramentas)", run: async (_s, _a, io) => { const { tools, problems } = loadTools(); io.print([...tools.map((t) => `${t.name}(${t.params.join(", ")})  ${t.description}`), ...problems.map((p) => `INVÁLIDA ${p.file}: ${p.errors.join("; ")}`)].join("\n") || "Nenhuma (neuroncode tools new <nome>)."); } },
    { name: "sessions", aliases: ["ls"], desc: "conversas salvas recentes", run: async (s, _a, io) => { const l = s.store.list().slice(0, 15); io.print(l.length ? l.map((c) => `${String(c.id).padStart(4)}  ${c.updated_at.slice(0, 16).replace("T", " ")}  ${c.model.padEnd(18)} ${c.title}`).join("\n") + "\nRetome com: /resume <id>" : "Sem conversas."); } },
    { name: "resume", aliases: ["continue"], args: "[id]", desc: "retoma uma conversa salva (sem id: a mais recente)", run: async (s, a, io) => {
            const id = a ? Number(a) : s.store.list()[0]?.id;
            if (!id || !Number.isInteger(id)) {
                io.print("Nenhuma conversa para retomar.");
                return;
            }
            s.newConversation();
            s.resume(id);
            io.print(`Retomada a conversa ${id} (${s.store.messages(id).length} mensagens).`);
        } },
    { name: "export", args: "[arquivo.md]", desc: "exporta a conversa atual em Markdown", run: async (s, a, io) => {
            if (!s.conversationId) {
                io.print("Nada para exportar ainda.");
                return;
            }
            const out = a ? resolve(a) : join(s.layout.conversas, `export-${s.conversationId}.md`);
            writeFileSync(out, s.store.exportConversation(s.conversationId, "md") ?? "");
            io.print(`Exportada para ${out}`);
        } },
    { name: "undo", desc: "desfaz as alterações de arquivo do último turno", run: async (s, _a, io) => {
            const r = s.executor.undo();
            if (!r) {
                io.print("Nada a desfazer.");
                return;
            }
            io.print([r.restored.length ? `restaurados: ${r.restored.join(", ")}` : "", r.removed.length ? `removidos (eram novos): ${r.removed.join(", ")}` : "", r.skipped.length ? `não desfazíveis (arquivo grande): ${r.skipped.join(", ")}` : ""].filter(Boolean).join("\n"));
        } },
    { name: "diff", desc: "arquivos alterados nesta sessão (linhas +/− aproximadas)", run: async (s, _a, io) => { const c = s.executor.changesSummary(); io.print(c.length ? c.map((x) => `${x.status.padEnd(9)} +${x.added} −${x.removed}  ${x.path}`).join("\n") : "Nenhuma alteração nesta sessão."); } },
    { name: "attach", args: "<arquivo>", desc: "anexa um arquivo ao próximo pedido (atalho: @arquivo)", run: async (s, a, io) => { if (!a)
            io.print("uso: /attach <arquivo>");
        else
            s.addFiles([a]); } },
    { name: "about", aliases: ["version"], desc: "versão e créditos", run: async (_s, _a, io) => { io.print(io.about()); } },
];
export function helpText() {
    const rows = COMMANDS.map((c) => [`/${c.name}${c.args ? " " + c.args : ""}`, c.desc]);
    const w = Math.max(...rows.map((r) => r[0].length));
    return rows.map(([a, b]) => `  ${a.padEnd(w)}  ${b}`).join("\n") + "\n\n  !comando    executa um comando permitido (npm, git, node, python...) sem pedir ao modelo\n  #nota       salva uma nota na memória\n  @arquivo    anexa um arquivo ao pedido (Tab completa)\n  linha terminada em \\  continua na linha seguinte";
}
export function findCommand(name) {
    return COMMANDS.find((c) => c.name === name || c.aliases?.includes(name));
}
/** Tab: completa /comandos e @arquivos do workspace. */
export function makeCompleter(root) {
    return (line) => {
        const slash = /^\/([\w-]*)$/.exec(line);
        if (slash) {
            const names = COMMANDS.flatMap((c) => [c.name, ...(c.aliases ?? [])]).map((n) => "/" + n).filter((n) => n.startsWith("/" + slash[1]));
            return [names, line];
        }
        const at = /(?:^|\s)@([^\s@]*)$/.exec(line);
        if (at) {
            const frag = at[1];
            const slashIdx = frag.lastIndexOf("/");
            const dir = frag.slice(0, slashIdx + 1), base = frag.slice(slashIdx + 1);
            try {
                const abs = resolve(root(), dir);
                const hits = readdirSync(abs, { withFileTypes: true }).filter((d) => d.name.startsWith(base) && !d.name.startsWith(".") && d.name !== "node_modules").slice(0, 50).map((d) => "@" + dir + d.name + (d.isDirectory() ? "/" : ""));
                return [hits, "@" + frag];
            }
            catch {
                return [[], "@" + frag];
            }
        }
        return [[], line];
    };
}
void statSync;
//# sourceMappingURL=SlashCommands.js.map