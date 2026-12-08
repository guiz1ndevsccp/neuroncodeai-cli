# Testes, hardware, runtime e atualizações

Este guia cobre Windows CMD/PowerShell, Linux e macOS. O mesmo projeto pode rodar em várias máquinas, mas nenhum modelo local pode ser garantido em qualquer combinação de RAM, CPU, GPU, disco e sistema operacional. Use os diagnósticos antes de baixar pesos.

## Testar no Windows CMD

Pré-requisitos: Node.js 22.13 ou mais recente; Git for Windows (o E2E e o teste do cliente npm usam Git Bash); Python 3.11+ para testes Python/treino.

```bat
cd C:\caminho\para\neuroncodeai-cli
set "NEURON_BASH=C:\Program Files\Git\bin\bash.exe"
npm ci
npm test
npm run test:py
npm run test:e2e
npm run test:npm
```

Para rodar todas as suítes: `npm run test:all`. O wrapper localiza Git Bash; `NEURON_BASH` pode apontar para outro `bash.exe`. Para testar somente a compilação: `npm run compile`.

## Testar no PowerShell

```powershell
Set-Location 'C:\caminho\para\neuroncodeai-cli'
$env:NEURON_BASH = 'C:\Program Files\Git\bin\bash.exe'
npm ci
npm test
npm run test:py
npm run test:e2e
npm run test:npm
```

Também é possível executar `npm run test:all`. Para configurar o Python se não estiver no PATH, use `$env:NEURON_PYTHON = 'C:\Python313\python.exe'` antes de `npm run test:py`.

## Linux e macOS

Instale Node 22.13+, Python 3.11+ (para treino/testes Python) e Bash, depois rode `npm ci`, `npm test`, `npm run test:py`, `npm run test:e2e`, `npm run test:npm` ou `npm run test:all`.

Os testes unitários e E2E usam respostas fixas para validar protocolos, segurança e erros de forma repetível. Para testar uma inferência real com pesos reais, instale Ollama e rode `npm run test:live`; o teste baixa Qwen3 0.6B (cerca de 523 MB) se ainda não estiver instalado. `npm run demo` usa o mesmo modelo e abre a TUI interativa. Esses testes reais ainda não substituem uma avaliação longa no hardware de destino.

`npm run` sem argumento é o comando padrão do npm para listar scripts, não para abrir o app. Use `npm start` ou `npm run start` para abrir a interface TUI diretamente.

## Ver o que o computador aguenta

```text
neuron doctor
neuron hardware show
neuron models recommend
neuron runtime status
```

`hardware show` informa CPU e núcleos lógicos, RAM total/livre, espaço em disco, tentativa de detectar GPU, perfil e limites salvos. Também estima o espaço de pesos quantizados Q4 e mostra modelos confortáveis/apertados. A estimativa inclui margem para runtime e KV cache, mas não é uma medição ou reserva de memória do sistema.

Influenciam a execução: tamanho e quantização dos pesos, RAM livre, janela de contexto (cresce o KV cache), CPU/instruções e largura de banda da RAM, GPU/VRAM, temperatura/limites de energia e espaço de disco. CPU i3 varia muito entre gerações; não há como prometer a mesma velocidade ou ausência absoluta de paginação.

Os modelos acima de 200B adicionados ao catálogo exigem muita memória e runtime especializado. Não são adequados a PCs de 4 GB e serão recusados pela recomendação/checagem de RAM quando estiverem no catálogo. `hardware show` não converte requisito de hardware em promessa de desempenho.

## Limites de hardware persistentes

Os overrides ficam salvos no `config.json` sob `Documentos/NeuronCode/Dados` (ou na pasta definida por `NEURON_HOME`):

```text
neuron hardware set ram-percent 50
neuron hardware set threads 2
neuron hardware set context 2048
neuron hardware show
neuron hardware reset
```

`ram-percent` aceita 30–80 e controla o limite de recomendação/bloqueio, sem reservar RAM no Windows/Linux/macOS. `threads auto` deixa o Ollama decidir; `threads 2` fixa o número de threads CPU solicitado em cada geração. `context auto` volta ao limite automático do perfil; um valor fixo é limitado ao contexto nativo do modelo. `reset` restaura esses três valores ao padrão e mantém os demais ajustes/configurações.

## Runtime Ollama e modelo real

O pacote Neuron gerencia o processo, mas o runtime Ollama e os pesos continuam sendo componentes separados. Uma distribuição Node pequena não consegue incluir Ollama, todas as bibliotecas de GPU, dezenas de GB de pesos e funcionar offline em todo sistema/arquitetura. Instale o Ollama uma vez pelo [canal oficial de download](https://ollama.com/download) e verifique `ollama --version`. O Neuron tenta iniciar o daemon instalado em segundo plano quando a sessão começa.

CMD/PowerShell:

```text
neuron runtime status
neuron runtime start
ollama pull qwen3:0.6b
npm run test:live
npm run demo
neuron hardware show
neuroncode
```

O Qwen3 0.6B ocupa cerca de 523 MB no catálogo do Ollama, mas há também memória de runtime/contexto. Esse tamanho não promete velocidade num i3; em 4 GB, feche aplicações pesadas e mantenha contexto pequeno. [Ollama: tags/tamanhos de Qwen3](https://ollama.com/library/qwen3/tags)

Se o executável não estiver no PATH, defina `NEURON_OLLAMA_BIN` com o caminho completo do binário antes de iniciar. `neuron runtime start` não baixa nem instala software. A página oficial documenta a instalação PowerShell (`irm https://ollama.com/install.ps1 | iex`) e downloads manuais; revise e execute a instalação oficial por sua conta. [Instruções oficiais para Windows](https://docs.ollama.com/windows)

## Preparar e testar treinamento LoRA

Treinamento modifica/gera um adaptador a partir de dados; não é o carregamento/inferência que acontece em um chat. O treinamento automático ao iniciar é desativado porque pode consumir CPU/GPU, memória e espaço e impedir que a própria interface abra.

Instale Python 3.11+ e rode uma vez:

```text
neuron train setup
neuron train doctor
```

O comando cria um venv isolado em `Documentos/NeuronCode/Runtime/training-venv`, instala PyTorch CPU e as dependências listadas em `training/requirements.txt`; pode baixar vários GB. Não altera o Python global. O modo CPU pode ser muito lento. O script exige pelo menos 8 GB de RAM e bloqueia máquinas abaixo desse limite mesmo com `--allow-cpu`; para bases maiores, use GPU compatível e RAM/VRAM/disco conforme o modelo.

Exemplo de validação antes de treinar:

```text
neuron train validate dataset.jsonl
neuron train lora --base Qwen/Qwen3-0.6B --dataset dataset.jsonl --out adapter-qwen --dry-run
```

Remova `--dry-run` somente quando a previsão estiver correta e o computador tiver recursos suficientes. Para CUDA, substitua o PyTorch CPU no venv pela variante indicada pelo [seletor oficial de PyTorch](https://pytorch.org/get-started/locally/). O teste unitário não executa um fine-tuning real: esse teste baixa pesos e depende de recursos específicos da máquina.

## GitHub, releases e avisos de atualização

1. Crie seu repositório no GitHub e envie o projeto (branch principal `main`). Se usar outro repositório, configure o identificador em cada instalação: `neuron config set updateRepo seu-usuario/seu-repositorio`. A opção fica salva no `config.json`.
2. Mantenha `package.json` e `src/version.ts` na mesma versão. Rode `npm ci`, `npm test` e `npm run compile`; inclua `dist/src` atualizado no commit.
3. Incremente a versão, faça commit, crie uma tag `vX.Y.Z` igual ao `package.json`, e envie branch e tag. Exemplo após 1.0.0: `npm run release -- patch`, depois `git add -A`, `git commit -m "v1.0.1"`, `git tag v1.0.1`, `git push`, `git push --tags`.
4. O workflow `.github/workflows/release.yml` executa testes, confere a tag e publica npm + GitHub Release. Para a publicação npm, configure `NPM_TOKEN` como GitHub Actions secret. Sem esse secret, o workflow de release que publica no npm falhará; para GitHub-only, crie a Release manualmente e ajuste o workflow para não exigir publicação npm.

Em uma sessão interativa com TTY, o Neuron verifica Releases do `updateRepo` e a tag `latest` do npm em paralelo, e avisa se encontrar uma versão nova (a consulta usa cache e não instala sozinha). Quando confirmar uma atualização, o padrão instala a versão exata do npm. Para verificar manualmente:

```text
neuron update --check
neuron update
neuron update --source github
```

`--check` retorna código 10 quando há atualização, 0 quando está atualizado/offline e 1 em erro de configuração. `neuron update` pede autorização no terminal; `--yes` instala explicitamente. Offline, a sessão continua funcionando sem atualizar. O repositório informado está configurado como `guiz1ndevsccp/neuroncodeai-cli`; a verificação de releases só funcionará após o primeiro push e uma release pública. O fallback do npm só detectará versões depois de o pacote ser publicado lá.
