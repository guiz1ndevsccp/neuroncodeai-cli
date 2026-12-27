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

Para abrir a interface interativa em modo de testes: `npm start` (ou `npm run start`). `npm run` sem um nome de comando apenas lista os scripts disponíveis.
Para iniciar a interface interativa da forma padrão utilize: `neuroncode`

Documentação: [instalação](docs/INSTALL.md) · [uso e comandos](docs/USAGE.md) · [testes, hardware, treino e GitHub](docs/TESTING_HARDWARE_UPDATES.md) · [4 GB / modelos leves](docs/LITE_4GB.md) · [pasta NeuronCode / Prompt Master / memória](docs/NEURONCODE_FOLDER.md) · [segurança](docs/SECURITY.md) · [problemas](docs/TROUBLESHOOTING.md) · [publicação](docs/PUBLISHING.md) · [CHANGELOG](CHANGELOG.md)

## Interface e idioma
A interface interativa usa fundo preto, logo azul e um céu estrelado com constelações. Dentro da sessão, use `/language` para ver os idiomas disponíveis ou, por exemplo, `/language en` para mudar o idioma das respostas. Português brasileiro é o padrão; a escolha fica salva para as próximas sessões.

## Sem Ollama, pouca RAM, skills e artifacts

- **Sem Ollama**: rode só `neuroncode`. Se não houver Ollama (nem no PATH, nem nos locais de instalação), ele usa sua API key (`neuroncode apikeys`) ou baixa sozinho o motor local embutido (llama.cpp + Qwen3 quantizado) na primeira vez. `neuroncode runtime` mostra o estado de tudo.
- **PCs de 4 GB e 8 GB**: o plano de RAM é automático (contexto, threads, descarregar o modelo parado, KV cache q8_0). Veja com `neuroncode hardware`; ajuste com `neuroncode hardware set ram-percent <auto|30..80>`.
- **Artifacts por tarefa**: `/tarefa <tipo> <título>` (ou `neuroncode --task <tipo>`). Tipos: basica, programacao, depuracao, longa, engenharia-reversa, analise, llm-ml, documentacao, seguranca.
- **Skills**: `neuroncode skills` · crie as suas com `neuroncode skills new <id>`. **Plugins**: `neuroncode plugins`. **MCP prontos**: `neuroncode mcp presets`.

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
- **Comando renomeado:** o CLI agora é `neuroncode` (alias `neuroncodeai`).
- **API keys para provedores de nuvem:** configure chaves com `neuroncode apikeys add <provedor> <api-key>`; use `neuroncode apikeys providers`, `neuroncode apikeys list`, `neuroncode apikeys test <provedor>` e `neuroncode apikeys remove <provedor>` para gerenciar.
- **Funciona sem Ollama:** se o Ollama não estiver instalado, o agente avisa e usa automaticamente os provedores de nuvem configurados.
- **Modelos de nuvem:** `neuroncode models cloud` lista as opções; `neuroncode models add <nome> --runtime cloud --provider <id> --model <modelo> --use` cadastra e ativa um modelo de nuvem.
- **Diagnóstico:** `neuroncode doctor` e `neuroncode runtime status` mostram os provedores de nuvem configurados.

## Licença
Este projeto é distribuído sob a licença [MIT](LICENSE).

## Modelos locais e chaves (2.0.0)

```
neuroncode runtime catalog
neuroncode --model local:qwen3-4b
neuroncode --model local:hf:dono/repositorio:Q4_K_M
NEURON_NEW_KEY=... neuroncode apikeys add opencode
neuroncode apikeys add freeapi <chave> --url https://...
```
