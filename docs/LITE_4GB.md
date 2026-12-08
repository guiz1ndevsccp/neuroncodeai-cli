# Máquinas de 4 GB de RAM (e acima)

## Limites reais de CPU e memória
Não existe configuração capaz de garantir zero travamentos em todo i3: gerações, velocidade do disco, memória livre e processos do sistema variam. O Neuron limita o perfil lite a 4096 tokens e `models recommend` estima o uso da RAM. Ao abrir uma sessão, ele escolhe automaticamente o menor modelo já instalado que caiba com folga. Modelos conhecidos que excedam a estimativa de RAM disponível são bloqueados antes da geração. Os modelos acima de 200B do catálogo são referências para hardware dedicado/remoto e **nunca são recomendados ou iniciados em PCs de 4 GB**.

No perfil de 4 GB, use Qwen3 0.6B como primeira opção. Mesmo esse modelo pode responder devagar em CPUs i3 antigas; a ferramenta não consegue prometer uma taxa de tokens ou ausência absoluta de paginação.

## O que o Neuron faz sozinho
O perfil de hardware é escolhido pela RAM total (`neuron doctor` mostra; `neuron config set profile lite|standard|pro` força):

| Perfil | RAM | Contexto padrão | Resultado de ferramenta | Passos/pedido | Anexo máx. | Cache SQLite |
|---|---|---|---|---|---|---|
| lite | < 6 GB | 4096 | 8 000 caracteres | 8 | 20 MB | 2 MB |
| standard | 6–12 GB | 8192 | 16 000 | 12 | 50 MB | 8 MB |
| pro | ≥ 12 GB | 16384 | 32 000 | 20 | 100 MB | 16 MB |

`neuron config set contextTokens N` fixa o contexto (0 = automático). O contexto efetivo nunca passa do nativo do modelo.

## Modelos que cabem (pesos em Q4; estimativa)
| RAM | Confortável | Apertado |
|---|---|---|
| 4 GB | qwen3 0.6B/1.7B, llama3.2 1B, gemma3 1B, smollm2 1.7B, qwen2.5-coder 1.5B, deepseek-r1 1.5B | llama3.2 3B |
| 8 GB | + qwen3 4B, phi3.5 mini, gemma3 4B, nemotron-mini 4B | qwen3 8B, qwen2.5-coder 7B, deepseek-r1 7B |
| 16 GB | + qwen3 8B, qwen2.5-coder 7B, deepseek-r1 7B | — |
| 64 GB | + gpt-oss 20B | — |
Rode `neuron models recommend [--ram GB]` para a lista da sua máquina, com o comando de instalação de cada um. Os modelos grandes continuam no catálogo (`neuron models catalog --heavy`) e podem rodar em **outra máquina sua**: `neuron models add <nome> --host http://IP:11434`.

## Dicas para 4 GB
- Um modelo por vez e sem paralelismo no Ollama: `OLLAMA_MAX_LOADED_MODELS=1` e `OLLAMA_NUM_PARALLEL=1`.
- Libere a RAM do modelo quando parar: `OLLAMA_KEEP_ALIVE=0` (o Neuron também descarrega ao sair).
- Feche programas pesados. Em um i3 com 4 GB, prefira `qwen3:0.6b`; modelos maiores podem ser lentos mesmo quando a estimativa de RAM diz que cabem.
- Use `/compact` quando `/context` passar de ~80%.
- Sem GPU a geração é lenta em modelos de 3B+; o CLI mostra aviso se o modelo escolhido não cabe.

## Garantia, com honestidade
Validado nesta base: o CLI roda com o heap do V8 limitado a 96 MB e o pico de RAM medido fica abaixo de 200 MB, numa máquina de 3,9 GB. **Não** foi validado rodando modelos reais com Ollama neste ambiente: a velocidade depende do seu processador, da memória livre e do modelo. O Neuron pode iniciar em segundo plano um Ollama que já esteja instalado e no `PATH`; ele não instala runtimes nem baixa pesos sem autorização.

## Inicialização, interface e treinamento
`neuroncode` abre a sessão interativa e mostra o wordmark Neuron Code em arte ASCII colorida, ajustada à largura do terminal. A família tipográfica do terminal é escolhida pelo emulador de terminal e não pode ser imposta pelo CLI. O processo inicia o daemon Ollama em segundo plano se ele já estiver instalado e acessível; se não estiver, informe o caminho em `NEURON_OLLAMA_BIN` ou instale-o previamente.

O Neuron não treina os pesos do modelo ao iniciar. Treinar/fazer fine-tuning exige dados, tempo de CPU/GPU e bibliotecas de treinamento; fazê-lo em toda abertura de uma máquina de 4 GB poderia impedir o uso da própria interface. Os comandos de preparação e treinamento continuam explícitos em `neuron train ...`. O carregamento/inferência local é distinto de treinamento.
