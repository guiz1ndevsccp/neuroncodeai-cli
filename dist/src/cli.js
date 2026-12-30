import { parseArgs } from "./frontend/args.js";
import { agentsCommand } from "./frontend/commands/agents.js";
import { apikeysCommand } from "./frontend/commands/apikeys.js";
import { chatCommand } from "./frontend/commands/chat.js";
import { configCommand } from "./frontend/commands/config.js";
import { doctorCommand } from "./frontend/commands/doctor.js";
import { historyCommand } from "./frontend/commands/history.js";
import { llamaCommand } from "./frontend/commands/llama.js";
import { mcpCommand } from "./frontend/commands/mcp.js";
import { modelsCommand } from "./frontend/commands/models.js";
import { updateCommand } from "./frontend/commands/update.js";
import { initCommand } from "./frontend/commands/init.js";
import { completionCommand } from "./frontend/commands/completion.js";
import { adaptersCommand } from "./frontend/commands/adapters.js";
import { trainCommand } from "./frontend/commands/train.js";
import { projectCommand } from "./frontend/commands/project.js";
import { toolsCommand } from "./frontend/commands/tools.js";
import { memoryCommand } from "./frontend/commands/memory.js";
import { pmCommand } from "./frontend/commands/pm.js";
import { whereCommand } from "./frontend/commands/where.js";
import { statsCommand } from "./frontend/commands/stats.js";
import { hardwareCommand } from "./frontend/commands/hardware.js";
import { runtimeCommand } from "./frontend/commands/runtime.js";
import { artifactsCommand, pluginsCommand, skillsCommand } from "./frontend/commands/extensions.js";
import { currentProfile } from "./backend/core/HardwareProfile.js";
import { loadConfig } from "./backend/core/config.js";
import { CREATOR, detectColor, renderBanner } from "./frontend/terminal/Branding.js";
import { VERSION } from "./version.js";
const HELP = `neuroncode ${VERSION} — agente de IA multimodelo para terminal, criado por ${CREATOR}

USO
  neuroncode | neuroncodeai sessão interativa com o wordmark Neuron Code
  neuroncode "pedido"                     abre a sessão já executando o pedido
  neuroncode -p "pedido"                  modo não interativo: imprime só a resposta (aceita stdin: cat x | neuroncode -p "resuma")
  neuroncode run|exec "pedido"            o mesmo que -p (nomes do OpenCode e do Codex)
  neuroncode -c | --continue              retoma a última conversa      neuroncode -r <id> | --resume <id>   retoma uma específica

OPÇÕES DA SESSÃO
  -m, --model <m>        modelo               --agent auto|build|plan|coding|debug|file|research
  --full-power           plano → execução → verificação real → revisão
  --approval suggest|auto-edit|full-auto   (padrão suggest; destrutivo SEMPRE pergunta)
  --project <nome> | --cwd                 workspace (NeuronCode/Projetos/<nome> ou diretório atual)
  --file <arq> (repetível)  anexa           --output-format text|json   (com -p)
  --max-turns <n>  --append-system-prompt "texto"  --verbose  --no-update-check

COMANDOS
  models [list|recommend|catalog|add|install|use|info|remove|search]   agents   agent
  history|sessions   stats   config   project   tools   memory   pm   mcp   llama   adapters   train
  update|upgrade   doctor   where   init   about   completion   version   help
  hardware [show|set|reset]   runtime [status|start|install|remove]   train setup|doctor|lora|...
  apikeys [list|add|remove|test|providers]   gerencia chaves de API de provedores de IA
  ollama [status|start]   Ollama é opcional (sem ele: API keys ou o motor local embutido)
  skills [list|show|use|new]   plugins [list|enable|disable|new]   mcp presets|add-preset <id>
  artifacts [types|list|new <tipo> <título>]   artifacts por tipo de tarefa (programação, longa, engenharia reversa...)
  chat/run: --task <tipo> [--task-title "..."]   --skill <id,id>
Na sessão: /help lista os comandos de barra (/model /agent /plan /build /compact /undo /diff /status /cost ...).
`;
const KNOWN = ["chat", "run", "exec", "models", "model", "config", "llama", "mcp", "agents", "agent", "history", "sessions", "ls", "stats", "project", "tools", "memory", "pm", "prompt-master", "where", "adapters", "train", "update", "upgrade", "init", "completion", "doctor", "about", "version", "help", "hardware", "runtime", "apikeys", "ollama", "skills", "plugins", "artifacts", "tarefas"];
function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++)
        d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
}
/** "neuroncode modles" → sugere "models" em vez de tratar como pedido ao modelo. */
export const suggestCommand = (w) => (w.length >= 3 && w.length <= 12 && !/\s/.test(w) ? KNOWN.find((k) => lev(w, k) <= (w.length <= 4 ? 1 : 2) && k !== w) ?? null : null);
function aboutText() {
    const cfg = loadConfig();
    const level = detectColor(process.env, Boolean(process.stdout.isTTY));
    const ascii = process.env["NEURON_ASCII"] === "1" || process.env["TERM"] === "dumb";
    return renderBanner({ version: VERSION, model: cfg.defaultModel, agent: "build", profile: currentProfile(cfg.profile).name, context: null, workspace: process.cwd(), theme: cfg.theme, approval: cfg.approvalMode, remote: false }, { columns: process.stdout.columns ?? 100, theme: cfg.theme, level, ascii });
}
export async function main() {
    const args = parseArgs(process.argv.slice(2));
    const [first, ...rest] = args.positionals;
    if (args.flags.has("version") || first === "version") {
        console.log(VERSION);
        return 0;
    }
    if (args.flags.has("help") || first === "help") {
        console.log(HELP);
        return 0;
    }
    const print = args.flags.has("print");
    const joined = (xs) => (xs.length ? xs.join(" ") : undefined);
    const mode = (prompt, forcePrint = false) => ({ print: print || forcePrint, ...(prompt !== undefined && { prompt }) });
    const sub = (name, extra = []) => ({ ...args, positionals: [name, ...extra] });
    switch (first) {
        case undefined: return chatCommand(args, mode(undefined));
        case "chat": return chatCommand(args, mode(joined(rest)));
        case "run":
        case "exec": return chatCommand(args, mode(joined(rest), true));
        case "models": return modelsCommand(args);
        case "model":
            return modelsCommand(rest.length ? sub("models", ["use", ...rest]) : sub("models", ["list"]));
        case "config": return configCommand(args);
        case "llama": return llamaCommand(args);
        case "mcp": return mcpCommand(args);
        case "agents":
        case "agent": return agentsCommand();
        case "history": return historyCommand(args);
        case "sessions":
        case "ls": return historyCommand(sub("history", rest.length ? rest : ["list"]));
        case "stats": return statsCommand(args);
        case "hardware": return hardwareCommand(args);
        case "runtime": return runtimeCommand(args);
        case "skills":
        case "skill": return skillsCommand(args);
        case "plugins":
        case "plugin": return pluginsCommand(args);
        case "artifacts":
        case "artifact":
        case "artefatos":
        case "tarefas":
        case "tasks": return artifactsCommand(args);
        case "ollama": return runtimeCommand(sub("runtime", rest.length ? rest : ["status"]));
        case "project": return projectCommand(args);
        case "tools": return toolsCommand(args);
        case "memory": return memoryCommand(args);
        case "pm":
        case "prompt-master": return pmCommand(args);
        case "where": return whereCommand();
        case "adapters": return adaptersCommand(args);
        case "train": return trainCommand(process.argv.slice(3));
        case "update": return updateCommand(args);
        case "upgrade": return updateCommand(sub("update", rest));
        case "init": return initCommand();
        case "completion": return completionCommand(args);
        case "doctor": return doctorCommand();
        case "apikeys": return apikeysCommand(args);
        case "about":
            console.log(aboutText());
            return 0;
        default: {
            // palavra desconhecida: erro de digitação de comando ou pedido em linguagem natural (como `claude "..."`).
            const guess = args.positionals.length === 1 ? suggestCommand(first) : null;
            if (guess) {
                console.error(`comando desconhecido: ${first}. Você quis dizer "${guess}"? (para enviar como pedido use: neuroncode -p "${first}")`);
                return 2;
            }
            return chatCommand(args, mode(joined(args.positionals)));
        }
    }
}
//# sourceMappingURL=cli.js.map