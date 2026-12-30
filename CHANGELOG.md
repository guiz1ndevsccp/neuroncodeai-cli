# Changelog

## 2.0.1
- Inicialização sem Ollama não gera erro nem baixa llama.cpp/pesos automaticamente; usa `pollinations:openai-fast`, o modelo leve confirmado no catálogo ativo, como padrão até o usuário trocar.
- `neuroncode models list` e `neuroncode models free` mostram em uma única interface os modelos remotos disponíveis, os modelos Ollama instalados e os servidores ou provedores já registrados.
- Incluídos modelos gratuitos descobertos ao vivo na OpenRouter, com nomes `openrouter-free:<modelo>:free`, atualização dinâmica e fallback mínimo de 12 modelos.
- Incluídos 20 modelos open source no catálogo Hugging Face, com prefixo `huggingface:<modelo>` e inferência pelo Hugging Face Router.
- Incluídos modelos open source do Hugging Face Router com prefixo `huggingface:<modelo>` e fallback de 10 modelos leves.
- Corrigida a troca de modelos OpenRouter/Hugging Face para não depender do Ollama e informar diretamente a chave necessária.
- Contextos remotos não são reduzidos pelo perfil de RAM ou pela configuração local; o catálogo nativo de OpenRouter/Hugging Face/Pollinations é usado integralmente.
- Estimativa interna padronizada em uma palavra por token.
- Comandos de troca documentados e validados: `neuroncode models use <modelo>`, `neuroncode model <modelo>` e `/model <modelo>`.
- FreeAIXYZ permanece como opção secundária compatível com `/v1/chat/completions`, sem alterar o modelo padrão.
- Transparência de integração: Pollinations MIT é aberto no GitHub; OpenRouter fornece o catálogo `:free`; limites, cotas e disponibilidade variam e são respeitados pelo cliente.
- Removidas da interface das telas de modelos referências a Ollama ausente e à expressão “gateway público”.
- `neuroncode models install` e `neuroncode runtime install` recusam downloads automáticos.

## 2.0.0
- Catálogo local ampliado (`neuroncode runtime catalog`) e suporte a `local:hf:dono/repo`, com verificação SHA-256.
- Provedores OpenCode, FreeAPI e personalizado; apelidos grok/gemini/claude; chaves com permissão 0600.
- Tema de Ano Novo 2027.
- Aviso opcional de atualização e atualização via GitHub Releases.

## Unreleased
- **Menos RAM em PCs de 4 GB e 8 GB** (plano por faixa de RAM): contexto menor (3072 / 6144), poucas threads, modelo descarregado da RAM após 30 s / 2 min parado, KV cache quantizado (q8_0), lote de prompt menor, um modelo carregado por vez, reserva automática de 35% / 45% da RAM (`maxModelRamPercent` agora é `auto` por padrão). Veja `neuroncode hardware` e `neuroncode runtime`.
- **Skills, plugins e MCP personalizados**: 13 skills embutidas (e as suas em `Documentos/NeuronCode/Skills`), 5 plugins (dev, reversa, ml, produtividade, leve; e os seus em `.../Plugins`) e 9 presets de MCP (`neuroncode mcp presets` / `add-preset`). Comandos: `neuroncode skills|plugins`, `/skill`, `/plugins`, `--skill`.
- **Artifacts por tipo de tarefa**: `/tarefa`, `neuroncode artifacts` e `--task` criam arquivos Markdown em `artefatos/<data>-<título>/` que o agente mantém atualizados: básica, programação, depuração, longa, engenharia reversa completa, análise, LLM e ML, documentação e segurança.
- `neuroncode ollama [status|start]` passa a existir (Ollama é opcional).
- Interface TUI com fundo preto, logo azul ampliado, constelações, estrelas cadentes e pontos em estilo de neurônios/cometas; créditos do desenvolvedor exibidos sob o logo.
- Novo comando `/language` para escolher o idioma das respostas do agente; português brasileiro é o padrão, com suporte a inglês, espanhol, francês, alemão, italiano, japonês e chinês simplificado.
- Licença MIT documentada no arquivo `LICENSE`.

## 1.0.0
**Correções de validação e interface**
- `npm start` / `npm run start` abre a interface TUI; `npm run demo` e `npm run test:live` usam inferência Ollama real com Qwen3 0.6B e baixam o modelo se necessário.
- E2E não depende da RAM detectada no PC para fixtures de protocolo; verificações de aprovação agora correspondem à saída real do executor. Teste unitário de branding corrigido para a versão 1.0.0.
- Créditos e URLs alinhados para `guiz1ndevsccp`; atualizações consultam GitHub Releases e npm, com fallback para o pacote `latest` do npm.

**Estabilidade e compatibilidade**
- Corrigida a inicialização de servidores de teste e wrappers Node no Windows; MCP agora inicia comandos sem shell quando executáveis diretamente, e timeout de comandos encerra o processo em vez de deixar filhos rodando.
- Corrigida a instalação de atualização quando `NEURON_NPM` aponta para script JavaScript e o fallback para `~/NeuronCode` quando Documentos não pode ser gravado.
- Testes de permissões MCP agora respeitam ACLs do Windows; fixtures e verificação da conclusão Bash funcionam em ambientes Windows sem Bash.
- Versão do pacote, lockfile e CLI alinhadas em 1.0.0.
- Adicionado o comando `neuroncode`; a sessão tenta iniciar em segundo plano um Ollama local já instalado e escolhe o menor modelo instalado que caiba confortavelmente. Modelos conhecidos acima do limite estimado de RAM são bloqueados.
- Adicionados `neuron hardware show|set|reset` e `neuron runtime status|start`; limites de RAM, threads e contexto são persistidos no config, e o orçamento de RAM passa a ser aplicado às recomendações e ao uso de modelos conhecidos.
- Adicionado `neuron train setup|doctor` para preparar e diagnosticar um ambiente Python isolado de LoRA, com bloqueio preventivo de treino abaixo de 8 GB de RAM.
- Guia `docs/TESTING_HARDWARE_UPDATES.md` documenta testes em CMD/PowerShell/Linux/macOS, instalação de Ollama, limites físicos, treinamento, GitHub Releases e avisos de atualização. Wrappers de teste e instalação npm local foram ajustados para Windows.
- Mantidos os 20 ids de modelos do catálogo original e os 15 modelos leves. Treinamento continua sendo explícito; o programa não faz downloads ou fine-tuning ao iniciar.

**Modelos locais**
- Catálogo ampliado de 20 para 27 modelos; adicionados DeepSeek-V4 Flash/Pro, ERNIE 5.5 Flash, Kimi K3, MiMo V2.6 Pro, Ling 2.5 1T e Amazon Ergo, todos com pesos publicados e contexto de 1M anunciado, com requisitos de runtime documentados.

## 0.9.0
**Instalação**
- Pacote renomeado para `neuroncodeai-cli`: `npm install -g neuroncodeai-cli`, `@latest`, `@0.9.0`, `@7.5.8`, `@next`, faixas semver; comandos `neuron` e `neuroncodeai`.
- Instalação direta do GitHub: `npm install -g github:guiz1ndevsccp/neuroncodeai-cli` (ou `#v0.9.0`); `dist/src` é versionado.
- `neuron update [--source npm|github]`; `npm run release -- <patch|minor|major|x.y.z>` mantém `package.json` e `src/version.ts` iguais; pré-releases vão para `@next`.
- Workflows de CI e de publicação (npm + GitHub Release).

**Interface**
- Logo "NEURON CODE" em degradê (temas neon, aurora, sunset, mono), versão e criador `guiz1ndevsccp`; prompt com barra lateral e linha de status (agente · modelo · contexto · perfil · pasta), estilo OpenCode. Fallback para 256/16 cores, sem cor e ASCII puro.
- Spinner, chamadas de ferramenta exibidas como `⏺ nome resumo` (sem o markup bruto).

**Comandos (inspirados em Claude Code, OpenCode e Codex)**
- `neuron "pedido"`, `-p`/`--print`, `run`, `exec`, stdin (`cat x | neuron -p`), `--output-format json`, `-c/--continue`, `-r/--resume <id>`, `-m`, `--max-turns`, `--append-system-prompt`, `--approval suggest|auto-edit|full-auto`, `neuron stats`, `neuron sessions`, `neuron about`, `neuron upgrade`, sugestão de comando com erro de digitação.
- Sessão: `/help /clear /compact /model /agent /plan /build /fullpower /approval /status /cost /context /config /theme /init /memory /remember /pm /mcp /tools /sessions /resume /export /undo /diff /attach /about`, `!comando`, `#nota`, `@arquivo`, linha terminada em `\`, Tab completa comandos e arquivos.
- Agentes `plan` (somente leitura) e `build`; `/undo` desfaz o último turno e `/diff` resume as alterações.

**Máquinas de 4 GB**
- Perfis de hardware (lite < 6 GB, standard < 12 GB, pro): contexto, limites de leitura, índice, passos, cache do SQLite e anexos se ajustam sozinhos.
- 15 modelos leves no catálogo (0,6B a 8B) e `neuron models recommend` por RAM; aviso quando o modelo escolhido não cabe. Nenhum modelo foi removido.
- Pico de memória do CLI medido (< 200 MB) e execução com heap limitado a 96 MB nos testes.

## 0.3.0
Pasta única `Documentos/NeuronCode` (Projetos, Ferramentas, Conversas, Memoria, PromptMaster, Dados), Prompt Master com regras verificáveis, memória em Markdown, 15 modelos gigantes no catálogo, `catalog verify`.

## 0.2.0
Anexos (PDF, DOCX, XLSX, ZIP, imagens), MCP, atualizador, treino Python (LoRA), adaptadores, llama.cpp via `llama-server`, contexto e RAG local.

## 0.1.0
CLI base: Ollama, agentes, Full Power, ferramentas com aprovação, histórico SQLite e tokens diários.
