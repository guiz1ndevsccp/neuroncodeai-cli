import test from "node:test";
import assert from "node:assert/strict";
import { CODE_ROWS, CREATOR, GLYPHS, NEURON_ROWS, THEMES, colorAt, detectColor, fg, gradientLines, promptPrefix, renderBanner, renderLogo, renderNewYear, statusLine, stripAnsi, toAscii } from "../../src/frontend/terminal/Branding.js";

const info = { version: "1.0.0", model: "qwen3:1.7b", agent: "build", profile: "lite", context: 4096, workspace: "/home/ana/NeuronCode/Projetos/P1", theme: "neon", approval: "suggest", remote: false };
const vis = (s: string): number => [...stripAnsi(s)].length;

test("glifos: toda letra tem 6 linhas de largura constante e as palavras alinham", () => {
  for (const [k, rows] of Object.entries(GLYPHS)) { assert.equal(rows.length, 6, k); assert.equal(new Set(rows.map((r) => [...r].length)).size, 1, `largura inconsistente em ${k}`); }
  assert.equal(new Set(NEURON_ROWS.map((r) => [...r].length)).size, 1); assert.equal(new Set(CODE_ROWS.map((r) => [...r].length)).size, 1);
  assert.equal([...NEURON_ROWS[0]!].length, 54); assert.equal([...CODE_ROWS[0]!].length, 33);
  assert.match(NEURON_ROWS[0]!, /^███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███╗   ██╗$/); // idêntico ao "ANSI Shadow" de referência
});

test("logo responsivo: larga (6 linhas), média (12), estreita (1) — sem estourar a largura do terminal", () => {
  for (const [cols, rows] of [[120, 6], [92, 6], [80, 12], [58, 12], [40, 1]] as const) {
    const l = renderLogo({ columns: cols, theme: "neon", level: 0 });
    assert.equal(l.length, rows, `columns=${cols}`);
    assert.ok(Math.max(...l.map(vis)) <= cols, `largura ${Math.max(...l.map(vis))} > ${cols}`);
  }
});

test("tema Ano Novo: ano 2027 usa a fonte pixelada amarela e não tem elementos abaixo", () => {
  assert.equal(THEMES["newyear"], undefined);
  assert.ok(!Object.keys(THEMES).includes("newyear"));
  const festive = stripAnsi(renderNewYear({ columns: 100, theme: "newyear", level: 3 }).join("\n"));
  assert.match(festive, /████/);
  assert.ok(!/[░▒▓]/.test(festive));
  const banner = stripAnsi(renderBanner(info, { columns: 100, theme: "newyear", level: 0 }));
  assert.ok(banner.indexOf("NEURON") < banner.indexOf("████"));
});

test("detecção de cor por ambiente (truecolor, 256, 16, nenhuma, NO_COLOR, FORCE_COLOR, pipe)", () => {
  assert.equal(detectColor({ COLORTERM: "truecolor", TERM: "xterm" }, true, "linux"), 3);
  assert.equal(detectColor({ WT_SESSION: "x" }, true, "win32"), 3);
  assert.equal(detectColor({ TERM: "xterm-256color" }, true, "linux"), 2);
  assert.equal(detectColor({ TERM: "xterm" }, true, "linux"), 1);
  assert.equal(detectColor({}, true, "win32"), 2);
  assert.equal(detectColor({ COLORTERM: "truecolor", NO_COLOR: "1" }, true, "linux"), 0);
  assert.equal(detectColor({ COLORTERM: "truecolor" }, false, "linux"), 0); // saída redirecionada: sem ANSI
  assert.equal(detectColor({ TERM: "dumb" }, true, "linux"), 0);
  assert.equal(detectColor({ FORCE_COLOR: "2" }, false, "linux"), 2); assert.equal(detectColor({ FORCE_COLOR: "0", COLORTERM: "truecolor" }, true, "linux"), 0);
});

test("degradê: extremos nas cores do tema e níveis de cor geram sequências válidas", () => {
  const s = THEMES["neon"]!.stops;
  assert.deepEqual(colorAt(s, 0), [0, 229, 255]); assert.deepEqual(colorAt(s, 1), [156, 99, 255]); assert.deepEqual(colorAt(s, 0.5), [41, 121, 255]);
  assert.match(fg(3, [1, 2, 3]), /^\x1b\[38;2;1;2;3m$/); assert.match(fg(2, [0, 229, 255]), /^\x1b\[38;5;\d+m$/); assert.match(fg(1, [0, 229, 255]), /^\x1b\[(3|9)[0-7]m$/); assert.equal(fg(0, [1, 2, 3]), "");
  const g = gradientLines(["███ ███"], s, 3)[0]!;
  assert.ok(g.includes("\x1b[38;2;")); assert.equal(stripAnsi(g), "███ ███");
  assert.deepEqual(gradientLines(["abc"], s, 0), ["abc"]); // sem cor = texto intacto
  assert.notEqual(gradientLines(["█████████████"], s, 3)[0]!.match(/\x1b\[38;2;[\d;]+m/g)!.length, 1); // realmente varia ao longo da linha
});

test("banner: versão 1.0.0, criador guiz1ndevsccp, perfil, aprovação e dicas; ASCII puro quando pedido", () => {
  const b = stripAnsi(renderBanner(info, { columns: 100, theme: "neon", level: 3 }));
  assert.ok(b.includes("v1.0.0") && b.includes("Desenvolvido por @guiz1ndevsccp") && b.includes("perfil lite") && b.includes("aprovação suggest") && b.includes("/help"));
  assert.equal(CREATOR, "guiz1ndevsccp");
  const a = renderBanner(info, { columns: 100, theme: "neon", level: 0, ascii: true });
  assert.ok(!/[█╗╔╝╚║═┃❯·]/.test(a), "modo ASCII não pode ter caracteres Unicode de desenho");
  assert.ok(!a.includes("\x1b[")); assert.ok(a.includes("guiz1ndevsccp"));
  assert.equal(toAscii("█╗║═┃❯"), "#+|=|>");
  for (const t of Object.keys(THEMES)) assert.ok(renderBanner(info, { columns: 100, theme: t, level: 2 }).includes("\x1b[38;5;") || t === "mono");
});

test("linha de status e prefixo do prompt (barra lateral estilo OpenCode)", () => {
  const s = stripAnsi(statusLine(info, 3, "/home/ana"));
  assert.equal(s, "build  ·  qwen3:1.7b  ·  ctx 4096  ·  lite  ·  ~/NeuronCode/Projetos/P1");
  assert.equal(statusLine({ ...info, model: null, context: null }, 0), "build  ·  sem modelo  ·  lite  ·  /home/ana/NeuronCode/Projetos/P1");
  assert.equal(stripAnsi(promptPrefix(3, "neon").input), "┃ ❯ "); assert.equal(promptPrefix(0, "neon", true).input, "| > ");
});
