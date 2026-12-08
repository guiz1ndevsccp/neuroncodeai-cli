# Neuron Code CLI
```
███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███╗   ██╗    ██████╗ ██████╗ ██████╗ ███████╗
████╗  ██║██╔════╝██║   ██║██╔══██╗██╔═══██╗████╗  ██║   ██╔════╝██╔═══██╗██╔══██╗██╔════╝
██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║   ██║██╔██╗ ██║   ██║     ██║   ██║██║  ██║█████╗  
██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║██║╚██╗██║   ██║     ██║   ██║██║  ██║██╔══╝  
██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝██║ ╚████║   ╚██████╗╚██████╔╝██████╔╝███████╗
╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚═╝  ╚═══╝    ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝
```
**v1.0.0 · agente de IA local multimodelo para terminal · Desenvolvido por [@guiz1ndevsccp](https://github.com/guiz1ndevsccp)**

Inferência **local** (Ollama, llama.cpp/llama-server ou outra máquina sua). Sem API keys, sem serviços de IA externos. Em **4 GB de RAM**, use modelos pequenos como Qwen3 0.6B; os modelos gigantes do catálogo exigem hardware dedicado ou host remoto.

## Instalação
**Siga abaixo as seguintes instruções para a instalação do NeuronCode na sua máquina:**

> A instalação pelo npm só ficará disponível depois da primeira publicação. Se o site do npm mostrar `Not Found`, siga [as etapas de publicação](docs/PUBLISHING.md); enquanto isso, instale pelo GitHub.

    npm install -g neuroncodeai-cli                 # @latest
    npm install -g neuroncodeai-cli@1.0.0           # versão exata
    npm install -g github:guiz1ndevsccp/neuroncodeai-cli   # direto do GitHub
    neuron doctor && neuron models recommend
    neuron models install qwen3:0.6b --yes && neuron models use qwen3:0.6b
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

## Limites atuais do projeto (leia antes de usar)
- `npm test` e `npm run test:e2e` usam fixtures determinísticas para testar erros e permissões sem depender de uma rede ou de inferência não determinística. `npm run test:live` valida uma chamada do CLI usando Ollama e Qwen3 0.6B reais.
- **Fonte "premium"**: um aplicativo de terminal não escolhe a fonte; o logo é arte em blocos Unicode azul. A aparência das estrelas e cores depende do suporte do terminal (recomendado: Windows Terminal, iTerm2, GNOME Terminal ou VS Code).
- `neuroncode` inicia o CLI e tenta iniciar em segundo plano um Ollama que já esteja instalado e no `PATH`. Não instala runtimes, não baixa pesos em silêncio e não treina modelos ao iniciar. Treino LoRA continua sendo um comando explícito.
- Se não houver modelo padrão configurado, escolhe o menor modelo já instalado que a estimativa considera confortável para a RAM detectada. O primeiro uso ainda exige runtime e pesos instalados pelo usuário.
- **4 GB**: o CLI foi medido (pico < 200 MB; heap do V8 limitado a 96 MB nos testes); Qwen3 0.6B tem pesos quantizados de cerca de 523 MB, mas inferência pode ficar lenta conforme CPU e RAM livre. Veja docs/LITE_4GB.md.
- Treino LoRA: o script foi escrito e validado até o `--dry-run`; **o treino real não foi executado** (sem torch/GPU no ambiente de desenvolvimento).
- Tokens: sem tokenizer por modelo; contagens são estimadas, exceto as reportadas pelo runtime (rotuladas).
- RAG é lexical (BM25), sem embeddings. PDF escaneado não é lido (sem OCR). Sem detecção de GPU.
- Uso de ferramentas depende de o modelo seguir o protocolo `<tool>`; modelos pequenos podem falhar.
- Adaptadores nativos por família (Qwen/NVIDIA/gpt-oss) são perfis de configuração sobre os runtimes Ollama/OpenAI-compatível, não implementações próprias de inferência. Não há inferência C/C++ própria: usa-se o `llama-server` oficial.
- Catálogo (27 modelos) é de referência; confira parâmetros, contexto e licença com `neuron models catalog verify`. Inclui 15 modelos acima de 200B com contexto nativo ou estendido de 1M, como DeepSeek V4, ERNIE 5.5, Kimi K3, MiMo V2.6 Pro, Ling 2.5 1T e Amazon Ergo. Alguns exigem runtime dedicado (vLLM/SGLang) e os pesos ocupam centenas de GB ou mais; nenhum cabe em PC comum.
- Prompt Master: a obediência do modelo a instruções em texto não é garantida; só as regras `proibir/exigir` são impostas por programa. Ele nunca desliga as regras de segurança.
- "Aprender" = registrar notas em Markdown (`remember`); o modelo não é retreinado automaticamente.
- A pasta em Documentos foi validada por simulação para Windows/macOS/Linux (registro, XDG, nomes); só o Linux foi executado de fato.

## Licença
Este projeto é distribuído sob a licença [MIT](LICENSE).
