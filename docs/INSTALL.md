# Instalação

## Mínimo: 4 GB de RAM
O Neuron em si usa poucas dezenas de MB. O que define o que roda é o **modelo**: com 4 GB use os modelos leves (0,6B–3B). `neuron models recommend` mostra o que cabe na sua máquina. Veja [LITE_4GB.md](LITE_4GB.md).

## Pelo npm (após a primeira publicação)
No momento, `npm view neuroncodeai-cli` responde E404. Publique o pacote seguindo [PUBLISHING.md](PUBLISHING.md) para estes comandos ficarem disponíveis:

    npm install -g neuroncodeai-cli            # versão mais recente (= @latest)
    npm install -g neuroncodeai-cli@latest     # mais recente, explícito
    npm install -g neuroncodeai-cli@1.0.0      # versão exata
    npm install -g neuroncodeai-cli@next       # pré-releases (1.0.0-rc.1)
    npx neuroncodeai-cli@latest                # sem instalar
Comandos instalados: `neuron`, `neuroncodeai` e `neuroncode` (iguais). Atualizar: `neuron update` (pede autorização) ou repita o `npm install -g ...@latest`. Remover: `npm uninstall -g neuroncodeai-cli`.

## Direto do GitHub (sem esperar publicação no npm)
    npm install -g github:guiz1ndevsccp/neuroncodeai-cli              # branch padrão
    npm install -g github:guiz1ndevsccp/neuroncodeai-cli#v1.0.0       # tag/versão
    npm install -g https://github.com/guiz1ndevsccp/neuroncodeai-cli/releases/download/v1.0.0/neuroncodeai-cli-1.0.0.tgz   # arquivo da Release
O repositório versiona `dist/src` (já compilado), então a instalação não depende de compilar na sua máquina. Para atualizar a partir do GitHub: `neuron update --source github`.
> Os endereços acima assumem o repositório `guiz1ndevsccp/neuroncodeai-cli`. Se o seu for outro, troque e rode `neuron config set updateRepo dono/repo`.

## Requisitos
**Node.js >= 22.13** (o histórico usa `node:sqlite`). Python 3 é opcional (só `neuron train`). Um runtime de modelos: **Ollama** ou **llama.cpp (llama-server)**.

## Abrir a interface antes de instalar globalmente
Em um clone do projeto, `npm start` ou `npm run start` abre a interface TUI. `npm run` sem argumentos só lista os scripts do npm. `npm run demo` baixa Qwen3 0.6B real pelo Ollama, se necessário, e abre a interface usando esse modelo; `npm run test:live` faz uma resposta curta real e verifica que o CLI recebeu a geração.

## Windows (CMD, PowerShell, Windows Terminal, Git Bash)
- Instale Node 22+ (nodejs.org ou `winget install OpenJS.NodeJS.LTS`) e o Ollama (ollama.com).
- PowerShell: `neuron completion powershell | Out-String | Invoke-Expression` (adicione ao `$PROFILE`).
- Comandos de `npm/npx/tsc/pytest` rodam via shell no Windows (arquivos .cmd); a validação de metacaracteres acontece antes.
- Se `npm install -g` falhar por permissão, abra o terminal como administrador ou mude o prefixo: `npm config set prefix %APPDATA%\npm`.
- Testes: `npm test` funciona pelo CMD ou PowerShell; `npm run test:e2e`, `test:npm` e `test:all` usam Git Bash, que o wrapper procura automaticamente. Se não achar, configure `NEURON_BASH` para o caminho de `bash.exe`.

## Linux (Ubuntu/Debian/Fedora)
- Instale Node 22+ (nvm recomendado: evita `sudo`): `nvm install 22`.
- `source <(neuron completion bash)` no `~/.bashrc`; zsh: `neuron completion zsh > ~/.zfunc/_neuron`.
- PDF: `sudo apt install poppler-utils` (melhora a extração; sem ele há um extrator básico).

## macOS
- `brew install node@22 ollama poppler`.
- zsh é o padrão: `neuron completion zsh > "${fpath[1]}/_neuron"`.
- Status de teste: **não testado em macOS** pelo autor.

## Runtime de modelos
- **Ollama**: `ollama serve`, depois `neuron models install <modelo> --yes` e `neuron models use <modelo>`.
- **llama.cpp**: compile/baixe `llama-server`; `neuron llama serve modelo.gguf --bin /caminho/llama-server --ctx 8192`.
- **Outra máquina sua**: `neuron models add <nome> --host http://192.168.0.20:11434` (Ollama) ou `--runtime openai-compat --host http://IP:8080`.
