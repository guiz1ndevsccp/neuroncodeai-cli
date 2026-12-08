# Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| "exige Node.js >= 22.13" | Node antigo | atualize o Node |
| `Ollama inacessível` | runtime parado/host errado | `ollama serve`; `neuron config set ollamaHost URL` |
| Respostas cortadas/esquecem o início | Ollama usa 4096 por padrão | o CLI já envia `contextTokens` (8192); aumente se o modelo permitir |
| Modelo ignora o formato `<tool>` | modelo pequeno/sem instrução | use modelo maior/instruct; o engine mostra o erro de protocolo |
| `Limite diário atingido` | `dailyTokenLimit` | `neuron config tokens 0` ou espere o reset (00:01 America/Sao_Paulo) |
| PDF "não consegui extrair" | PDF escaneado/fontes codificadas | instale `pdftotext` (poppler) ou use OCR externo |
| Imagem recusada | modelo sem visão declarada | use modelo com visão |
| `update`: sem permissão | npm global em pasta do sistema | nvm ou `npm config set prefix ~/.npm-global` |
| `train lora` código 3 | faltam torch/peft | `pip install -r training/requirements.txt` |
| `train lora` código 4 | sem GPU/RAM mínima | use máquina com GPU ou `--allow-cpu` |
| Aviso "ExperimentalWarning: SQLite" | `node:sqlite` experimental | suprimido pelo launcher; inofensivo |
