# Neuron Code CLI
```
███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███╗   ██╗    ██████╗ ██████╗ ██████╗ ███████╗
████╗  ██║██╔════╝██║   ██║██╔══██╗██╔═══██╗████╗  ██║   ██╔════╝██╔═══██╗██╔══██╗██╔════╝
██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║   ██║██╔██╗ ██║   ██║     ██║   ██║██║  ██║█████╗  
██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║██║╚██╗██║   ██║     ██║   ██║██║  ██║██╔══╝  
██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝██║ ╚████║   ╚██████╗╚██████╔╝██████╔╝███████╗
╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚═╝  ╚═══╝    ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝
```
**v1.1.0 · agente de IA multimodelo para terminal · Desenvolvido por [@guiz1ndevsccp](https://github.com/guiz1ndevsccp)**

Inferência **local** (Ollama, llama.cpp/llama-server ou outra máquina sua) ou **em nuvem** com API keys de 40 provedores. Sem Ollama instalado, o CLI avisa e usa automaticamente os provedores de nuvem configurados. Em **4 GB de RAM**, use modelos pequenos como Qwen3 0.6B; os modelos gigantes do catálogo exigem hardware dedicado ou host remoto.

## Instalação
**Siga abaixo as seguintes instruções para a instalação do NeuronCode na sua máquina:**

    npm install -g neuroncodeai-cli                 # @latest
    npm install -g neuroncodeai-cli@1.1.0           # versão exata
    npm install -g github:guiz1ndevsccp/neuroncodeai-cli   # direto do GitHub
    neuroncode doctor && neuroncode models recommend
    neuroncode models install qwen3:0.6b --yes && neuroncode models use qwen3:0.6b
    neuroncode                                      # sessão interativa com wordmark personalizado (/help)

Para abrir a interface interativa: `npm start` (ou `npm run start`). `npm run` sem um nome de comando apenas lista os scripts disponíveis.

Documentação: [instalação](docs/INSTALL.md) · [uso e comandos](docs/USAGE.md) · [testes, hardware, treino e GitHub](docs/TESTING_HARDWARE_UPDATES.md) · [4 GB / modelos leves](docs/LITE_4GB.md) · [pasta NeuronCode / Prompt Master / memória](docs/NEURONCODE_FOLDER.md) · [segurança](docs/SECURITY.md) · [problemas](docs/TROUBLESHOOTING.md) · [publicação](docs/PUBLISHING.md) · [CHANGELOG](CHANGELOG.md)

## Interface e idioma
A interface interativa usa fundo preto, logo azul e um céu estrelado com constelações. Dentro da sessão, use `/language` para ver os idiomas disponíveis ou, por exemplo, `/language en` para mudar o idioma das respostas. Português brasileiro é o padrão; a escolha fica salva para as próximas sessões.

## Desenvolvimento
    npm install && npm test        # compila + testes unitários (Node)
    npm start                      # abre a interface TUI interativa
    npm run compile                # só src → dist/src (versionado: o GitHub install depende disso)
    npm run test:py                # testes dos scripts Python
    npm run test:e2e               # CLI compilado contra Ollama/llama-server/MCP/GitHub/npm de teste
    npm run test:npm               # cliente npm REAL contra um registro local (@latest, @versão, update, git)
    npm run test:live              # testa uma inferência real via Ollama + Qwen3 0.6B
    npm run demo                   # abre a TUI interativa com o modelo real Qwen3 0.6B
    npm run release -- patch       # sobe a versão (package.json + src/version.ts)
    npm run test:all

## Novidades da versão 1.1.0
- **Comando renomeado:** o CLI agora é `neuroncode` (alias `neuroncodeai`). O comando antigo `neuron` foi removido.
- **API keys para 40 provedores de nuvem:** OpenRouter, InfinityRouter, NVIDIA, OpenAI, Anthropic, Google Gemini, Unorouter, Groq, Together, Fireworks, Perplexity, DeepInfra, Cohere, Mistral, DeepSeek, xAI, Cerebras, DashScope, Novita, MiniMax, Modal, Ollama e outros.
  - `neuroncode apikeys providers` lista todos os provedores disponíveis
  - `neuroncode apikeys add <provedor> <api-key>` salva a chave localmente
  - `neuroncode apikeys list`, `neuroncode apikeys test <provedor>` e `neuroncode apikeys remove <provedor>` gerenciam as chaves
- **Funciona sem Ollama:** se o Ollama não estiver instalado, o CLI não falha mais — avisa e usa automaticamente os provedores de nuvem configurados (o primeiro modelo disponível é selecionado como padrão).
- **Modelos de nuvem:** `neuroncode models cloud` lista as opções; `neuroncode models add <nome> --runtime cloud --provider <id> --model <modelo> --use` cadastra e ativa um modelo de nuvem.
- **Diagnóstico sem Ollama:** `neuroncode doctor` e `neuroncode runtime status` mostram os provedores de nuvem configurados e não falham quando o Ollama está ausente.
- **Segurança:** as chaves ficam apenas em `NeuronCode/Dados/apikeys.json` na sua máquina; nunca são commitadas, versionadas ou enviadas a terceiros.
- **Qualidade:** build TypeScript limpo e 136 testes unitários passando.

## Licença
Este projeto é distribuído sob a licença [MIT](LICENSE).
