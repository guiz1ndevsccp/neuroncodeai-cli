#!/usr/bin/env bash
# Valida a "conexão com o npm" com o cliente npm REAL contra um registro local:
#   npm install -g neuroncodeai-cli@latest | @<versão> | @next | sem versão, npx, bins, neuron update, e a instalação direta de um repositório git.
# Uso (na raiz, após `npm run compile`): bash tests/integration/npm-registry.sh
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
W="$(mktemp -d)"; PORT=${PORT:-$((45000 + RANDOM % 14000))}; FAIL=0
WIN=0; [[ "${OSTYPE:-}" == msys* || "${OSTYPE:-}" == cygwin* ]] && WIN=1
node_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
export npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false
if [[ $WIN == 1 ]]; then export npm_config_cache="$(node_path "$W/cache")" NEURON_HOME="$(node_path "$W/home")"; else export npm_config_cache="$W/cache" NEURON_HOME="$W/home"; fi
check() { if eval "$2"; then echo "PASS  $1"; else echo "FAIL  $1"; echo "      ${out:-}" | head -c 300; FAIL=$((FAIL+1)); fi; }
trap 'kill ${RP:-} ${GP:-} 2>/dev/null' EXIT

run_main() {
  local prefix="$1"; shift
  if [[ $WIN == 1 ]]; then node "$prefix/node_modules/neuroncodeai-cli/dist/src/main.js" "$@";
  else "$prefix/bin/neuron" "$@"; fi
}
has_bins() {
  if [[ $WIN == 1 ]]; then [[ -f "$1/neuron.cmd" && -f "$1/neuroncodeai.cmd" && -f "$1/neuroncode.cmd" ]];
  else [[ -x "$1/bin/neuron" && -x "$1/bin/neuroncodeai" && -x "$1/bin/neuroncode" ]]; fi
}

mkdir -p "$W/reg" "$W/work"
cd "$ROOT" && npm pack --ignore-scripts --pack-destination "$W/reg" >/dev/null 2>&1
BASE="$W/reg/neuroncodeai-cli-$(node -p "require('./package.json').version").tgz"
check "npm pack gera neuroncodeai-cli-<versão>.tgz" '[[ -f "$BASE" ]]'
# versões para a matriz de instalação e atualização: 0.9.0, 7.5.8, 1.0.0, 1.0.1-rc.1
for V in 0.9.0 7.5.8 1.0.0 1.0.1-rc.1; do
  rm -rf "$W/work/p" && mkdir "$W/work/p" && tar -xzf "$BASE" -C "$W/work/p"
  PKG_DIR=$(node_path "$W/work/p/package")
  node -e 'const p=require("node:path"),fs=require("node:fs"),root=process.argv[1],V=process.argv[2],f=p.join(root,"package.json"),j=require(f);j.version=V;fs.writeFileSync(f,JSON.stringify(j,null,2));const v=p.join(root,"dist/src/version.js");fs.writeFileSync(v,fs.readFileSync(v,"utf8").replace(/VERSION = "[^"]+"/,`VERSION = "${V}"`))' "$PKG_DIR" "$V"
  (cd "$W/work/p/package" && npm pack --ignore-scripts --pack-destination "$W/reg" >/dev/null 2>&1)
done
echo '{"neuroncodeai-cli":{"latest":"1.0.0","next":"1.0.1-rc.1"}}' > "$W/reg/dist-tags.json"
node "$ROOT/tests/integration/fake-registry.mjs" $PORT "$W/reg" & RP=$!
sleep 1
REG="--registry=http://127.0.0.1:$PORT"
export NEURON_NPM_REGISTRY="http://127.0.0.1:$PORT"
inst() { local P="$W/prefix-$RANDOM" rc; npm install -g "$@" $REG --prefix "$P" >"$W/last.log" 2>&1; rc=$?; INSTALLED="$P"; return $rc; }
ver() { run_main "$INSTALLED" version 2>/dev/null; }

inst neuroncodeai-cli@latest; out=$(ver); check "npm install -g neuroncodeai-cli@latest → versão mais recente (1.0.0)" '[[ "$out" == "1.0.0" ]]'
inst neuroncodeai-cli; out=$(ver); check "sem sufixo = @latest" '[[ "$out" == "1.0.0" ]]'
inst neuroncodeai-cli@0.9.0; out=$(ver); check "npm install -g neuroncodeai-cli@0.9.0 (versão exata)" '[[ "$out" == "0.9.0" ]]'
inst neuroncodeai-cli@7.5.8; out=$(ver); check "npm install -g neuroncodeai-cli@7.5.8 (outra versão exata)" '[[ "$out" == "7.5.8" ]]'
inst neuroncodeai-cli@1.0.0; out=$(ver); check "npm install -g neuroncodeai-cli@1.0.0" '[[ "$out" == "1.0.0" ]]'
inst neuroncodeai-cli@next; out=$(ver); check "@next instala a pré-release (1.0.1-rc.1), @latest não" '[[ "$out" == "1.0.1-rc.1" ]]'
inst neuroncodeai-cli@^0.9.0; out=$(ver); check "faixa semver (^0.9.0) resolve para 0.9.x" '[[ "$out" == 0.9.* ]]'
inst neuroncodeai-cli@9.9.9; rc=$?; out=$(tail -3 "$W/last.log"); check "versão inexistente falha com erro do npm" '[[ $rc -ne 0 ]]'
inst neuroncodeai-cli@latest
check "bins instalados: neuron, neuroncodeai e neuroncode" 'has_bins "$INSTALLED" && [[ "$(run_main "$INSTALLED" version)" == "1.0.0" ]]'
out=$(npm view neuroncodeai-cli version $REG 2>&1); check "npm view mostra a versão publicada (latest)" '[[ "$out" == "1.0.0" ]]'
out=$(npm view neuroncodeai-cli versions --json $REG 2>&1); check "npm view versions lista todas" '[[ "$out" == *"7.5.8"* && "$out" == *"1.0.1-rc.1"* ]]'
out=$(npx $REG --yes neuroncodeai-cli@7.5.8 version 2>&1 | tail -1); check "npx neuroncodeai-cli@7.5.8 executa direto, sem instalar" '[[ "$out" == "7.5.8" ]]'
inst neuroncodeai-cli@latest; run_main "$INSTALLED" doctor >/dev/null 2>&1; check "instalação do registro roda o doctor (arquivos models/docs presentes)" '[[ $? -eq 0 || $? -eq 1 ]] && run_main "$INSTALLED" models catalog --lite 2>&1 | grep -q qwen3-1.7b'

# neuron update de ponta a ponta: GitHub falso (release v1.0.0) + npm REAL + registro local
UP="$W/prefix-up"; inst neuroncodeai-cli@0.9.0; UP="$INSTALLED"
LATEST=1.0.0 node "$ROOT/tests/integration/fake-github.mjs" $((PORT+1)) & GP=$!; sleep 0.5
export NEURON_GITHUB_API=http://127.0.0.1:$((PORT+1)) npm_config_registry="http://127.0.0.1:$PORT" npm_config_prefix="$(node_path "$UP")"
run_main "$UP" config set updateRepo o/r >/dev/null 2>&1
out=$(run_main "$UP" update --check 2>&1); rc=$?; check "neuron update --check (instalado 0.9.0) vê 1.0.0 no GitHub: código 10" '[[ $rc -eq 10 && "$out" == *"Nova versão: 1.0.0"* ]]'
out=$(run_main "$UP" update 2>&1 </dev/null); check "neuron update sem autorização não instala" '[[ "$out" == *"Nenhuma atualização foi feita"* ]]'
out=$(PATH="$UP/bin:$PATH" run_main "$UP" update --yes 2>&1 </dev/null); rc=$?; check "neuron update --yes roda npm install -g neuroncodeai-cli@1.0.0 de verdade e confere" '[[ $rc -eq 0 && "$out" == *"Atualizado para 1.0.0"* && "$(run_main "$UP" version)" == "1.0.0" ]]'
unset NEURON_GITHUB_API npm_config_registry npm_config_prefix

# instalação direta do GitHub (o que `npm install -g github:dono/repo#tag` faz): o repositório versiona dist/src, então não depende de build no cliente
G="$W/gitrepo"; mkdir -p "$G"; (cd "$ROOT" && tar --exclude=node_modules --exclude=dist/tests --exclude=.git -cf - .) | tar -xf - -C "$G"
HAVE_TS=0; [[ -d "$ROOT/node_modules/typescript" ]] && HAVE_TS=1
if [[ $HAVE_TS == 1 ]]; then for D in "$ROOT/node_modules/typescript" "$ROOT/node_modules/@types/node" "$ROOT/node_modules/undici-types"; do [[ -d "$D" ]] && (cd "$D" && npm pack --ignore-scripts --pack-destination "$W/reg" >/dev/null 2>&1); done; DEV='{"typescript":"*","@types/node":"*"}'; else DEV='{}'; fi
G_NODE=$(node_path "$G")
node -e 'const fs=require("node:fs"),f=require("node:path").join(process.argv[1],"package.json"),j=require(f);j.devDependencies=JSON.parse(process.argv[2]);fs.writeFileSync(f,JSON.stringify(j,null,2))' "$G_NODE" "$DEV"
(cd "$G" && git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm init && git tag v0.9.0)
check "repositório git contém dist/src versionado" '[[ -n "$(cd $G && git ls-files dist/src/main.js)" ]]'
kill $RP 2>/dev/null; node "$ROOT/tests/integration/fake-registry.mjs" $PORT "$W/reg" & RP=$!; sleep 1
P="$W/prefix-git"
if [[ $WIN == 1 ]]; then G_SPEC="git+file:///$(cygpath -m "$G")#v0.9.0"; else G_SPEC="git+file://$G#v0.9.0"; fi
npm install -g "$G_SPEC" $REG --allow-git=all --prefix "$P" >"$W/git.log" 2>&1; rc=$?; out=$(tail -5 "$W/git.log")
check "npm install -g git+<repo>#v0.9.0 (= github:dono/repo#v0.9.0) instala" '[[ $rc -eq 0 ]] && has_bins "$P"'
out=$(run_main "$P" version 2>&1); check "binário instalado do git funciona" '[[ "$out" == "$(node -p "require(\"$ROOT/package.json\").version")" ]]'
out=$(run_main "$P" models catalog --lite 2>&1 | head -1); check "arquivos do pacote (catálogo leve) vieram na instalação do git" '[[ "$out" == qwen3-0.6b* ]]'
if [[ $HAVE_TS == 1 ]]; then
# clone do repositório SEM dist: `npm install` + `npm run compile` compilam com o tsc das devDependencies
C="$W/clone"; mkdir -p "$C"; (cd "$G" && git ls-files -z | grep -zv '^dist/' | xargs -0 -I{} cp --parents {} "$C" 2>/dev/null)
(cd "$C" && npm install $REG --no-package-lock >"$W/clone.log" 2>&1 && npm run compile >>"$W/clone.log" 2>&1); rc=$?; out=$(tail -4 "$W/clone.log")
check "clone sem dist: npm install + npm run compile compilam (tsc)" '[[ $rc -eq 0 && -f $C/dist/src/main.js && "$(node $C/dist/src/main.js version)" == "$(node -p "require(\"$ROOT/package.json\").version")" ]]'
fi
echo; [[ $FAIL -eq 0 ]] && echo "NPM OK" || echo "NPM: $FAIL falha(s)"; exit $FAIL
