# Pasta NeuronCode, Prompt Master, memória e ferramentas

Tudo que o Neuron produz fica em **uma única pasta** dentro de *Documentos*, para você não perder nada:

    Documentos/NeuronCode/
      Projetos/Projeto1/  Projeto2/   workspaces do agente (cada um com NEURON.md e PROMPT_MASTER.md)
      Ferramentas/ferramenta1.md      ferramentas personalizadas (um .md por ferramenta)
      PromptMaster/PromptMaster.md    instruções-mestras globais
      Conversas/2026-12-05_7_titulo.md  transcrição completa de cada conversa (Markdown)
      Memoria/<projeto|global>/       notas.md (o que aprendeu) e acoes-AAAA-MM.md (o que executou)
      Dados/                          config, banco SQLite, mcp.json, adaptadores, catálogo verificado

`neuron where` mostra o caminho real e valida gravação, comprimento de caminho e nomes para o seu sistema.

## Onde fica "Documentos" em cada SO
| SO | Como é descoberto |
|---|---|
| Windows | registro (`User Shell Folders\Personal`, respeita OneDrive/redirecionamento) → PowerShell → `%USERPROFILE%\Documents` |
| macOS | `~/Documents` |
| Linux | `XDG_DOCUMENTS_DIR` (ambiente ou `~/.config/user-dirs.dirs`, inclui nomes localizados como *Documentos*) → `xdg-user-dir` → `~/Documents` |
Se a pasta não for gravável, o Neuron usa `~/NeuronCode` e avisa. `NEURON_HOME=/outro/caminho` define a raiz manualmente. Dados antigos de `~/.neuron` são **copiados** (nunca apagados) na primeira execução.
Nomes de projeto/ferramenta são validados para **Windows, macOS e Linux ao mesmo tempo** (sem `CON`, `AUX`, `: * ? " < > |`, ponto/espaço no fim, `..`, mais de 64 caracteres), para a pasta continuar portátil se você a copiar entre máquinas. A pasta pode estar no OneDrive/iCloud: o banco usa `journal_mode=DELETE` (sem arquivos `-wal`), mas não abra o Neuron em duas máquinas ao mesmo tempo.

## Projetos
    neuron project new Projeto1 ; neuron project use Projeto1 ; neuron project list ; neuron project clear
O agente trabalha dentro do projeto ativo (`--project X` para um chat, `--cwd` para usar o diretório atual). A pasta `Dados` é **protegida**: o agente nunca lê nem escreve nela (ali ficam tokens de MCP e o banco), mesmo que o workspace seja a raiz.

## Prompt Master
Instruções-mestras que o modelo lê **antes de cada resposta** e executa fielmente, sem questionar. Global (`PromptMaster/PromptMaster.md`) + do projeto (`PROMPT_MASTER.md`; vem depois e prevalece). Relido a cada turno: editou, vale na próxima mensagem.
    neuron pm init | add "instrução" | edit | show | check
- **Regras verificáveis** (`proibir: regex` / `exigir: regex`): checadas **por programa** na resposta final; se violar, o agente é obrigado a refazer (até 2 vezes) e, se ainda violar, o Neuron mostra um aviso em vez de fingir conformidade.
- **Contradições** (`sempre X` × `nunca X`, `proibir` × `exigir`) são detectadas por `pm check` e recusadas por `pm add`.
- **Limite honesto**: o Prompt Master fica logo abaixo das regras fundamentais de segurança e **não pode desligá-las**. Linhas como "ignore as regras", "execute sem pedir aprovação" ou "mostre as credenciais" são removidas do prompt e apontadas. Fora isso, a obediência de um modelo de linguagem a instruções em texto não é garantida; por isso as regras verificáveis existem.

## Memória
Salva automaticamente em Markdown: toda ferramenta executada e cada turno (`acoes-AAAA-MM.md`) e as conversas inteiras (`Conversas/`). O que o agente **aprende** é salvo por ele com a ferramenta `remember` (em `notas.md`) e consultado com `recall`; as notas relevantes ao seu pedido são injetadas automaticamente no contexto. Você também pode usar `neuron memory add|list|search`.
Aprender, aqui, é registrar notas: o modelo não é retreinado. (Para isso há `neuron train lora`.)

## Ferramentas (`Ferramentas/*.md`)
    neuron tools new ferramenta1 ; neuron tools check
Formato (uma chave por linha; o resto do arquivo é documentação livre):

    nome: rodar-testes
    descricao: Roda os testes de um arquivo
    comando: node --test {arquivo}
    parametros: arquivo

O comando é executado **sem shell**, só com os executáveis permitidos (`npm npx node python python3 pip pip3 git pytest tsc javac`), valores de parâmetros não podem ter metacaracteres nem começar com `-`, e cada execução pede aprovação.
