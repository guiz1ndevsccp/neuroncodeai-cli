# Neuron Code CLI
```
███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███╗   ██╗    ██████╗ ██████╗ ██████╗ ███████╗
████╗  ██║██╔════╝██║   ██║██╔══██╗██╔═══██╗████╗  ██║   ██╔════╝██╔═══██╗██╔══██╗██╔════╝
██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║   ██║██╔██╗ ██║   ██║     ██║   ██║██║  ██║█████╗  
██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║██║╚██╗██║   ██║     ██║   ██║██║  ██║██╔══╝  
██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝██║ ╚████║   ╚██████╗╚██████╔╝██████╔╝███████╗
╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚═╝  ╚═══╝    ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝
```
**v2.0.1 · agente de IA multimodelo para terminal · Desenvolvido por [@guiz1ndevsccp](https://github.com/guiz1ndevsccp)**

Inferência **local** (Ollama, llama.cpp/llama-server ou outra máquina sua) ou **remota** com API keys de 40 provedores e modelos gratuitos. O Ollama é opcional: sem ele, o CLI seleciona automaticamente o modelo remoto leve padrão, sem downloads ou pesos locais. Em **4 GB de RAM**, use modelos pequenos como Qwen3 0.6B; os modelos gigantes do catálogo exigem hardware dedicado ou host remoto.

## Instalação
**Siga abaixo as seguintes instruções para a instalação do NeuronCode na sua máquina:**

    npm install -g neuroncodeai-cli                 # @latest
    npm install -g neuroncodeai-cli@2.0.1           # versão exata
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

- **Sem Ollama e sem downloads**: rode `neuroncode`; sem modelo local ou chave configurada, usa o modelo remoto leve `pollinations:openai-fast`. `neuroncode models free` lista os modelos disponíveis; o CLI não baixa Ollama, runtimes ou pesos.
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

## Novidades da versão 2.0.1
- **Modelo padrão leve:** `pollinations:openai-fast` é selecionado automaticamente quando não há modelo local/configurado. O usuário pode trocar a qualquer momento.
- **Mais modelos disponíveis:** `neuroncode models list` e `neuroncode models free` mostram os modelos remotos gratuitos e os modelos já presentes no CLI.
- **Troca simples:**
  - Terminal: `neuroncode models use <modelo>`
  - Alias curto: `neuroncode model <modelo>`
  - Dentro da sessão: `/model <modelo>`
  - Exemplo: `neuroncode models use openrouter-free:liquid/lfm-3-1.7b:free`
- **FreeAIXYZ como opção secundária:** a integração continua disponível sem interferir na seleção padrão.
- **Catálogo atualizado:** modelos `:free` da OpenRouter são descobertos pelo catálogo ao vivo e pelo menos 12 opções ficam disponíveis como fallback.
- **Ollama opcional:** ausência do Ollama não gera mensagem de erro nem exige instalação.
- **Uso responsável dos serviços remotos:** o CLI respeita os limites, usa timeouts, não envia credenciais para serviços remotos gratuitos e mantém nomes exatos na interface.
- **Contexto remoto nativo:** modelos remotos não são reduzidos pelo perfil de RAM ou pelo contexto local. Quando o catálogo informa o limite nativo, ele é usado integralmente.
- **Contagem de tokens:** estimativas internas usam `1 palavra = 1 token` (cinco palavras são contadas como cinco tokens).

### Integrações gratuitas

| Serviço | Função no CLI | Observação |
|---|---|---|
| [Pollinations](https://github.com/pollinations/pollinations) | Modelo padrão `pollinations:openai-fast` e descoberta anônima de modelos | Projeto open source MIT; sujeito às políticas e limites do serviço |
| [OpenRouter](https://openrouter.ai) | Modelos marcados `:free` e modelo gratuito agregado `openrouter/free` | Catálogo validado ao vivo; disponibilidade e cotas podem variar |
| [Hugging Face](https://huggingface.co/inference-providers) | Modelos open source pelo Router compatível com OpenAI | Requer um `HF_TOKEN` gratuito; configure com `neuroncode apikeys add huggingface <token>` |
| FreeAIXYZ | Opção secundária compatível com `/v1/chat/completions` | Mantido como fallback, sem alterar o modelo padrão |

O catálogo inclui pelo menos 20 modelos open source do Hugging Face e 12 modelos gratuitos da OpenRouter. Modelos disponíveis ao vivo são filtrados pelo catálogo atual; se o serviço estiver indisponível, os modelos curados permanecem na lista. Um `HF_TOKEN` gratuito é necessário para inferência pelo Hugging Face.

Os créditos e links permanecem visíveis nesta documentação para que os criadores dos serviços possam identificar a integração. O uso deve seguir os termos e limites de cada provedor. A implementação não contorna CAPTCHA, bloqueios, cotas ou autenticação.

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
