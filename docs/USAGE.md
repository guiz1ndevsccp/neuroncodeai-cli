# Uso

## Pasta, projetos, Prompt Master, memória e ferramentas
Veja [NEURONCODE_FOLDER.md](NEURONCODE_FOLDER.md). Resumo: tudo fica em `Documentos/NeuronCode/`; `neuron where`, `neuron project`, `neuron pm`, `neuron memory`, `neuron tools`.

## Modelos
    neuron models list | catalog | search <termo>
    neuron models install <modelo> --yes      # baixa (autorização explícita)
    neuron models add <m> [--host URL] [--runtime openai-compat]
    neuron models use <m> | info [m] [--ctx N] | remove <m> [--purge --yes]
`info` mostra contexto **nativo**, **configurado** e **efetivo** (= mínimo dos dois; nunca acima do nativo), KV cache estimado e compatibilidade (Compatível / com limitações / Incompatível / requer memória / GPU). Sem detecção de GPU, "incompatível" significa "não cabe na RAM".
`neuron models catalog [--min-params 200] [--min-context 1000000] [--native] [--reasoning]` lista 27 modelos de referência (15 acima de 200B com contexto de 1M ou mais, nativo ou estendido e rotulado), incluindo modelos de DeepSeek, Baidu, Moonshot, Xiaomi, Inclusion AI e Amazon; `neuron models catalog verify [id] [--write]` confere parâmetros, contexto e licença no Hugging Face (repositórios restritos exigem `HF_TOKEN`). Esses modelos exigem infraestrutura de GPU/RAM muito acima de um PC comum (estimativa genérica de ~113 GB a ~1,6 TB de pesos Q4); alguns exigem vLLM/SGLang ou kernels próprios. Use `models add --host` para conectá-los em outra máquina sua.
O catálogo (`models/registry/models.json`) é de **referência**; a fonte da verdade é `models info` depois de instalar. Famílias: gpt-oss (pesos abertos; GPT-4/5 não existem localmente), Qwen, NVIDIA Nemotron, qualquer modelo do Ollama.

## Comandos (inspirados em Claude Code, OpenCode e Codex)
| Você quer... | Comando | Equivalente |
|---|---|---|
| Sessão interativa | `neuron` | `claude`, `opencode`, `codex` |
| Sessão já com um pedido | `neuron "refatore @src/app.ts"` | `claude "..."`, `codex "..."` |
| Uma resposta e sair (scripts/CI) | `neuron -p "pedido"` · `neuron run "pedido"` · `neuron exec "pedido"` | `claude -p`, `opencode run`, `codex exec` |
| Usar pipe | `cat erro.log \| neuron -p "explique"` | `cat x \| claude -p` |
| Saída para máquinas | `neuron -p "..." --output-format json` | `--output-format json` |
| Continuar / retomar | `neuron -c` · `neuron -r 12` · `/resume` | `claude -c`, `-r` |
| Escolher modelo / agente | `-m qwen3:1.7b` · `--agent plan` | `-m`, `--agent` |
| Aprovação | `--approval suggest\|auto-edit\|full-auto` | `codex --suggest/--auto-edit/--full-auto` |
| Limitar passos / prompt extra | `--max-turns 5` · `--append-system-prompt "..."` | `--max-turns`, `--append-system-prompt` |
| Estatísticas de uso | `neuron stats [--days 30]` | `opencode stats` |
| Conversas salvas | `neuron sessions` · `neuron history ...` | `opencode session list` |
| Diagnóstico / atualização | `neuron doctor` · `neuron update` (`upgrade`) | `claude doctor`, `claude update` |
Em modo `-p` não há terminal para aprovar: com o padrão `suggest` nada é escrito. Use `--approval auto-edit` (arquivos) ou `full-auto` (arquivos e comandos). Operações destrutivas continuam negadas sem terminal.

## Dentro da sessão
Digite `/help`. Resumo: `/model` `/agent` `/plan` (somente leitura) `/build` `/fullpower` `/approval` `/compact [foco]` `/context` `/status` `/cost` `/undo` `/diff` `/clear` `/resume` `/sessions` `/export` `/memory` `/remember` `/pm` `/mcp` `/tools` `/theme` `/language` `/init` `/attach` `/about` `/exit`.
- `@arquivo` anexa (Tab completa nomes) · `!comando` roda um comando permitido direto · `#nota` salva na memória · linha terminada em `\` continua na seguinte · `Ctrl+C` cancela a geração.
- **Agentes**: `build` (implementa), `plan` (só lê e propõe plano), `coding`, `debug`, `file`, `research`; `auto` escolhe pelo texto.
- **Aprovação** (`/approval`): `suggest` pergunta tudo; `auto-edit` cria/edita arquivos sozinho; `full-auto` também comandos. Sobrescrever/excluir/`git checkout --` sempre perguntam.
- **/undo** desfaz as alterações de arquivo do último turno (restaura o antigo, apaga o que era novo); **/diff** lista o que mudou na sessão (+/− linhas aproximadas).
- **Tema**: `/theme neon|aurora|sunset|mono` (ou `neuron config set theme sunset`). `NO_COLOR=1` desliga cores; `NEURON_ASCII=1` usa só ASCII.
- **Idioma das respostas do agente**: português brasileiro é o padrão. Use `/language` para listar opções ou `/language en`, `/language es`, `/language fr`, `/language de`, `/language it`, `/language ja` ou `/language zh-CN` para trocar; a preferência fica salva. Também aceita `neuron config set language en`.
Ferramentas do agente: `list_dir read_file search retrieve write_file edit_file delete_file run_command remember recall tool_list tool_run mcp_list mcp_call`. O modelo as chama com blocos `<tool name="..">{json}</tool>` (protocolo em texto; modelos pequenos podem errar o formato — o engine devolve o erro a eles). Esses blocos não aparecem na tela: você vê `⏺ nome resumo` e `✓`.

## Full Power
Plano (modelo) → execução com ferramentas → **verificação real** (`npm test`, `pytest`, `node --check`, `py_compile`, só se existir no projeto; até 2 ciclos de correção) → revisão (modelo). Sem comando de verificação aplicável, ele diz que não verificou.

## Contexto
`neuron config set contextTokens 16384`. O histórico é compactado por janela deslizante + resumo feito pelo modelo quando passa do orçamento; aviso na tela. Contagem de tokens é **estimada** (≈4 caracteres/token) exceto quando o runtime reporta valores reais (rotulado "runtime"/"estimado"). Anexos grandes vão para um índice BM25 local (lexical) consultado pela ferramenta `retrieve`.

## Anexos
txt md csv json xml html css js ts py java c cpp, **pdf** (pdftotext se instalado), **docx**, **xlsx**, **zip** (limites: 500 entradas, 10 MB/entrada, 50 MB total, razão 100:1, sem criptografados, nomes inseguros ignorados), **png jpg webp** (só se o modelo declarar visão). Conteúdo é tratado como dado não confiável.

## Histórico, tokens, config
    neuron history [list|search t|export id --format md|json|delete id --yes|rename|pin|archive]
    neuron config tokens 200000      # limite diário (0 = sem); reset 00:01 America/Sao_Paulo
    neuron config set personality tecnico | tone direto | instructions "..." | systemPrompt "..."
A cota é política local do CLI, não cobrança de provedor.

## MCP
    neuron mcp add git --command "uvx mcp-server-git"      # stdio
    neuron mcp add api --url https://host/mcp --header "Authorization: Bearer X"
    neuron mcp tools git ; neuron mcp allow git git_status ; neuron mcp call git git_status --data '{"repo_path":"."}'
O agente só chama ferramentas **autorizadas** (`allow`) e cada chamada pede aprovação. Credenciais ficam em `mcp.json` (permissão 600). Testado apenas contra servidores MCP de teste do próprio projeto.

## Atualização
`neuron update [--check|--force|--yes]`. Configure `neuron config set updateRepo dono/repo`. Em sessões interativas, consulta Releases e a tag `latest` do npm, e avisa se houver nova versão; instala a versão exata do npm somente depois de autorização. Veja [GitHub, avisos e testes em CMD/PowerShell](TESTING_HARDWARE_UPDATES.md).

## Treino (Python opcional)
    neuron train validate dados.jsonl ; neuron train prepare dados.jsonl --out ds
    neuron train lora --base org/modelo --dataset ds/train.jsonl --out meu-adapter [--dry-run]
    neuron train eval ds/val.jsonl --model qwen3:8b ; neuron train quantize <dir-hf> --out m.gguf --llama-cpp-dir ~/llama.cpp
    neuron train export meu-adapter ; neuron adapters import meu-adapter ; neuron adapters modelfile meu-adapter --base <modelo>
O treino salva só o adaptador (nunca altera pesos originais) e recusa máquinas sem GPU/RAM mínima.

## Projeto
`neuron init` cria `NEURON.md` (instruções do projeto lidas pelo agente).
