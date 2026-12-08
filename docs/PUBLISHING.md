# Publicação (npm + GitHub)

Objetivo: qualquer pessoa instalar com `npm install -g neuroncodeai-cli@<versão>` (ou `@latest`) e também direto do GitHub.

## Uma vez só
1. **Nome no npm**: confira se está livre com `npm view neuroncodeai-cli` (erro E404 = livre). Se já existir, publique com escopo (`guiz1ndevsccp/neuroncodeai-cli`): troque `name` em `package.json` e a constante `PACKAGE` em `src/backend/updates/Updater.ts`.
2. **Repositório GitHub**: crie `guiz1ndevsccp/neuroncodeai-cli` (ou ajuste `repository` em `package.json` e `neuron config set updateRepo dono/repo`).
3. **npm**: conta em npmjs.com → *Access Tokens* → token "Automation" → salve no GitHub em *Settings → Secrets → Actions* como `NPM_TOKEN`.
4. `git init && git add -A && git commit -m "v1.0.0" && git remote add origin ... && git push -u origin main`.

## Cada versão
    npm install
    npm run release -- patch        # ou minor | major | 1.0.0 | 2.0.0-rc.1
Isso atualiza `package.json` e `src/version.ts` (precisam ser iguais), compila, roda os testes e mostra os comandos seguintes:

    git add -A && git commit -m "v1.0.1" && git tag v1.0.1 && git push && git push --tags

O workflow `release.yml` (ao receber a tag `v*`) confere tag = versão, compila, testa, publica no npm (`--tag next` se for pré-release; senão `latest`) e cria a Release no GitHub com o `.tgz`. Sem o workflow: `npm publish` (o `prepublishOnly` compila e testa).

## Por que o repositório versiona `dist/src`
`npm install -g github:dono/repo` não precisa compilar, então funciona mesmo sem devDependencies. **Sempre rode `npm run compile` e commite `dist/src` antes de taguear**; o CI falha se `dist/src` estiver desatualizado. (O script se chama `compile`, não `build`, porque no npm 10 a presença de `scripts.build` fez a instalação global de dependências git criar um link quebrado — validado em `tests/integration/npm-registry.sh`.)

## Conferir depois de publicar
    npm view neuroncodeai-cli version dist-tags
    npm install -g neuroncodeai-cli@latest && neuron version
    npx neuroncodeai-cli@<versão> version

## O que foi e não foi validado aqui
`npm run test:npm` usa o cliente npm **real** contra um registro local: `@latest`, sem sufixo, `@0.9.0`, `@7.5.8`, `@1.0.0`, `@next`, `^0.9.0`, versão inexistente, `npm view`, `npx`, os dois binários, `neuron update --yes` de ponta a ponta e a instalação de um repositório git. **Não foi possível** publicar no npmjs.org nem acessar o GitHub a partir do ambiente de desenvolvimento: a disponibilidade do nome no npm e a existência do repositório não foram verificadas.
