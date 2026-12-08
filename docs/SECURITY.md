# Segurança

Princípio: o modelo propõe, o executor decide, o usuário autoriza.
- **Workspace**: diretório atual. Caminhos resolvidos por `realpath`; `..`, absolutos externos e symlinks de escape são recusados; escrita em `.git` é recusada.
- **Comandos**: sem shell; allowlist `npm npx node python python3 pip pip3 git pytest tsc javac`; metacaracteres `; & | < > \` $ ( )` recusados; subcomandos de `git`/`npm` em lista fechada; timeout (60 s padrão); saída limitada.
- **Aprovação**: toda escrita e comando perguntam (safe-mode, padrão). Sobrescrever, excluir e `git checkout --`/`branch -D` são *destrutivos*: perguntam inclusive em `--auto-approve`; sem terminal, são negados.
- **Injeção de prompt**: resultados de ferramentas, anexos e `NEURON.md` entram marcados como não confiáveis, abaixo das regras fundamentais. Isso reduz o risco mas **não o elimina**; a barreira real é a aprovação.
- **MCP**: allowlist por ferramenta + aprovação por chamada; ambiente do servidor stdio reduzido.
- **Zip**: sem extração em disco; limites contra zip bomb; nomes inseguros ignorados.
- **Logs**: toda ferramenta executada fica na tabela `tool_log` do SQLite.
- **Rede**: nada é enviado a serviços de IA externos. A internet só é usada para update (GitHub), downloads autorizados (`models install`, `models search`) e servidores MCP HTTP que você configurar.
- **Dados internos**: `NeuronCode/Dados` (config, tokens de MCP, banco) é inacessível ao agente (leitura, escrita, busca e listagem), mesmo que o workspace seja a raiz.
- **Prompt Master**: não pode desligar nenhuma das regras acima; linhas que tentem isso são removidas do prompt.
- **Memória e anexos** entram no contexto marcados como não confiáveis.
- **Modos de aprovação** (`suggest`, `auto-edit`, `full-auto`) só afetam escritas e comandos normais; destrutivos sempre perguntam e, sem terminal (modo `-p`), são negados.
- **`!comando`** (digitado por você) usa a mesma allowlist e recusa destrutivos; nada passa por shell.
- **/undo** guarda cópia dos arquivos alterados (até 2 MB cada, últimos 10 turnos) apenas em memória.
