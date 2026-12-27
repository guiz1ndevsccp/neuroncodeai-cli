import type { ParsedArgs } from "../args.js";

export const TOP = ["chat", "models", "agents", "history", "config", "mcp", "llama", "update", "doctor", "init", "version", "help", "completion", "adapters", "train", "project", "tools", "memory", "pm", "where", "run", "exec", "stats", "sessions", "upgrade", "about", "hardware", "runtime", "apikeys"];
export const SUB: Record<string, string[]> = {
  models: ["list", "recommend", "add", "remove", "install", "use", "info", "catalog", "search", "cloud"],
  history: ["list", "search", "export", "delete", "rename", "pin", "unpin", "archive", "unarchive"],
  config: ["get", "set", "tokens"],
  mcp: ["list", "add", "remove", "enable", "disable", "allow", "deny", "tools", "resources", "read", "call"],
  project: ["list", "new", "use", "clear", "path"], tools: ["list", "new", "show", "check", "path"], memory: ["list", "add", "search", "path"], pm: ["show", "init", "add", "edit", "check", "path"],
  agents: ["list"], llama: ["serve"], completion: ["bash", "zsh", "powershell"], adapters: ["import", "list", "modelfile"], train: ["prepare", "validate", "eval", "lora", "quantize", "export", "setup", "doctor"], hardware: ["show", "set", "reset"], runtime: ["status", "start"],
  apikeys: ["list", "add", "remove", "test", "providers"],
};

export function completionScript(shell: string): string | null {
  const top = TOP.join(" ");
  if (shell === "bash") {
    const cases = Object.entries(SUB).map(([k, v]) => `    ${k}) COMPREPLY=( $(compgen -W "${v.join(" ")}" -- "$cur") ) ;;`).join("\n");
    return `_neuroncode_complete() {
  local cur="\${COMP_WORDS[COMP_CWORD]}"
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=( $(compgen -W "${top}" -- "$cur") )
  elif [ "$COMP_CWORD" -eq 2 ]; then
    case "\${COMP_WORDS[1]}" in
${cases}
    esac
  fi
}
complete -F _neuroncode_complete neuroncode neuroncodeai
`;
  }
  if (shell === "zsh") {
    const cases = Object.entries(SUB).map(([k, v]) => `      ${k}) _values 'subcomando' ${v.join(" ")} ;;`).join("\n");
    return `#compdef neuroncode neuroncodeai
_neuroncode() {
  if (( CURRENT == 2 )); then
    _values 'comando' ${top}
  elif (( CURRENT == 3 )); then
    case "$words[2]" in
${cases}
    esac
  fi
}
compdef _neuroncode neuroncode
`;
  }
  if (shell === "powershell") {
    const map = Object.entries(SUB).map(([k, v]) => `    '${k}' = @(${v.map((x) => `'${x}'`).join(",")})`).join("\n");
    return `Register-ArgumentCompleter -Native -CommandName neuroncode,neuroncodeai -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $tokens = $commandAst.CommandElements | ForEach-Object { $_.ToString() }
  $sub = @{
${map}
  }
  $list = if ($tokens.Count -le 1 -or ($tokens.Count -eq 2 -and $wordToComplete)) { @(${TOP.map((x) => `'${x}'`).join(",")}) } elseif ($sub.ContainsKey($tokens[1])) { $sub[$tokens[1]] } else { @() }
  $list | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_) }
}
`;
  }
  return null;
}

export function completionCommand(args: ParsedArgs): number {
  const s = completionScript(args.positionals[1] ?? "");
  if (s === null) { console.error("uso: neuroncode completion bash|zsh|powershell   (ex.: source <(neuroncode completion bash))"); return 2; }
  process.stdout.write(s);
  return 0;
}
