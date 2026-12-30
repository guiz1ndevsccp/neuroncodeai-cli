import test from "node:test";
import assert from "node:assert/strict";
import { cellWidth, hardWrap, stripAnsi, textWidth, truncate, wrapText } from "../../src/frontend/tui/Ansi.js";
import { KeyParser } from "../../src/frontend/tui/Keys.js";
import { exactSlashTakesNoArgs, slashMenu } from "../../src/frontend/tui/Menus.js";
import { renderMarkdown } from "../../src/frontend/tui/Markdown.js";
import { LOGO_ROWS, LOGO_WIDTH, fmtCtx, renderFrame, type Block, type StatusInfo, type View } from "../../src/frontend/tui/Render.js";
import { Paint, paletteFor } from "../../src/frontend/tui/Style.js";
import { COMMANDS } from "../../src/frontend/session/SlashCommands.js";
import { loadCatalog, selectStartupModel, isQwen1M, maxContext } from "../../src/backend/inference/runtime-manager/Catalog.js";

const GiB = 1024 ** 3;
const status: StatusInfo = { agent: "build", model: "qwen2.5-14b-instruct-1m", ctxEffective: 16384, ctxMax: 1_010_000, ctxUsed: 800, workspace: "/home/ana/NeuronCode/Projetos/P1", tokensToday: 1234, remote: false };
const view = (over: Partial<View> = {}): View => ({ blocks: [], input: "", cursor: 0, menu: [], menuSel: 0, menuTitle: "Comandos", busy: null, askLabel: null, scroll: 0, status, theme: "neon", version: "v1.0.0", hint: null, tip: "Digite / para ver a prévia", now: 0, home: "/home/ana", ...over });
const BASE_BG = "\x1b[48;2;0;0;0m";

test("TUI: largura de células, quebra por palavras e quebra rígida com mapa do cursor", () => {
  assert.equal(cellWidth("a"), 1); assert.equal(cellWidth("ç"), 1); assert.equal(cellWidth("漢"), 2); assert.equal(cellWidth("\u0301"), 0);
  assert.equal(textWidth("\x1b[31mabc\x1b[0m"), 3); assert.equal(truncate("abcdefghij", 5), "abcd…"); assert.equal(truncate("abc", 5), "abc");
  const w = wrapText("uma frase bem longa para quebrar em linhas curtas", 12);
  assert.ok(w.every((l) => textWidth(l) <= 12), JSON.stringify(w)); assert.equal(w.join("").replace(/ /g, ""), "umafrasebemlongaparaquebrarem" + "linhascurtas");
  assert.ok(wrapText("x".repeat(30), 10).every((l) => l.length <= 10));
  const h = hardWrap("abcdef\nxy", 4);
  assert.deepEqual(h.lines, ["abcd", "ef", "xy"]); assert.deepEqual(h.pos(0), { row: 0, col: 0 }); assert.deepEqual(h.pos(5), { row: 1, col: 1 }); assert.deepEqual(h.pos(9), { row: 2, col: 2 });
});

test("TUI: teclas — setas, ctrl, Del, PgUp, roda do mouse, colagem e Esc isolado", () => {
  const p = new KeyParser();
  assert.deepEqual(p.feed("\x1b[A\x1b[B\x1b[C\x1b[D").map((k) => k.name), ["up", "down", "right", "left"]);
  assert.deepEqual(p.feed("\x1b[3~\x1b[5~\x1b[6~\x1b[H\x1b[F").map((k) => k.name), ["delete", "pgup", "pgdn", "home", "end"]);
  const c = p.feed("\x03\x15\r\t\x7f"); assert.deepEqual(c.map((k) => k.name + (k.ctrl ? "^" : "")), ["c^", "u^", "enter", "tab", "backspace"]);
  assert.deepEqual(p.feed("\x1b[<64;10;5M\x1b[<65;10;5M").map((k) => k.name), ["wheel-up", "wheel-down"]);
  assert.deepEqual(p.feed("olá"), [{ name: "text", text: "olá" }]);
  assert.deepEqual(p.feed("\x1b[200~linha1\r\nlinha2\x1b[201~"), [{ name: "paste", text: "linha1\nlinha2" }]);
  assert.deepEqual(p.feed("\x1b[200~par"), []); assert.deepEqual(p.feed("te\x1b[201~"), [{ name: "paste", text: "parte" }]); // colagem partida entre chunks
  assert.deepEqual(p.feed("\x1b"), []); assert.equal(p.pendingEscape, true); assert.deepEqual(p.flushEscape(), [{ name: "escape" }]);
  const ctrlLeft = p.feed("\x1b[1;5D")[0]!; assert.equal(ctrlLeft.name, "left"); assert.equal(ctrlLeft.ctrl, true);
  assert.deepEqual(p.feed("\x1b[1;"), []); assert.deepEqual(p.feed("5C").map((k) => k.name), ["right"]); // sequência partida
  const alt = p.feed("\x1b\r")[0]!; assert.equal(alt.name, "enter"); assert.equal(alt.alt, true);
});

test("prévia de comandos: '/' lista todos; filtra por nome, alias e só cai na descrição se nada casar", () => {
  assert.equal(slashMenu("").length, COMMANDS.length);
  assert.equal(slashMenu("")[0]!.label, "/help");
  const mo = slashMenu("mo"); assert.equal(mo[0]!.label, "/model <model-name>"); assert.ok(!mo.some((m) => m.label.startsWith("/plan")), "descrição não pode poluir quando há casamento por nome");
  assert.equal(slashMenu("model")[0]!.insert, "/model "); assert.equal(slashMenu("help")[0]!.insert, "/help");
  const n = slashMenu("new"); assert.equal(n[0]!.label, "/clear"); assert.match(n[0]!.hint, /alias \/new/);
  assert.ok(slashMenu("somente leitura").length === 0 || slashMenu("somente").length > 0);
  assert.ok(slashMenu("somente").some((m) => m.label === "/plan"), "sem casamento por nome, usa a descrição");
  assert.equal(slashMenu("zzzz").length, 0);
  assert.equal(exactSlashTakesNoArgs("/help"), true); assert.equal(exactSlashTakesNoArgs("/model "), false); assert.equal(exactSlashTakesNoArgs("/nada"), false);
});

test("Markdown leve: títulos, listas, **negrito**, `código` e blocos cercados cabem na largura", () => {
  const paint = new Paint(3, paletteFor("neon"));
  const md = "# Título\nTexto com **negrito** e `código inline` numa frase bem longa que precisa quebrar em várias linhas.\n\n- item um\n- item dois com texto comprido o bastante para quebrar também\n1. primeiro\n\n```ts\nconst x = 1;\n```\n> citação";
  const out = renderMarkdown(md, 40, paint);
  assert.ok(out.length > 8);
  assert.ok(out.every((l) => textWidth(l) <= 40), out.map((l) => textWidth(l)).join(","));
  const plain = out.map(stripAnsi).join("\n");
  assert.match(plain, /Título/); assert.match(plain, /• item um/); assert.match(plain, /negrito/); assert.ok(!plain.includes("**") && !plain.includes("```")); assert.match(plain, /const x = 1;/); assert.match(plain, /▎ citação/);
  assert.ok(out.some((l) => l.includes("\x1b[48;2;22;22;24m")), "bloco de código tem fundo de painel");
  assert.ok(out.every((l) => !l.includes("\x1b[0m")), "nunca reseta o fundo no meio da linha");
});

test("fmtCtx: 1M, 256K, 16K", () => { assert.equal(fmtCtx(1_010_000), "1M"); assert.equal(fmtCtx(1_048_576), "1M"); assert.equal(fmtCtx(262_144), "256K"); assert.equal(fmtCtx(16_384), "16K"); assert.equal(fmtCtx(null), "?"); });

test("wordmark em pixels: 3 linhas, só blocos, largura constante", () => {
  assert.equal(LOGO_ROWS.length, 3);
  assert.equal(new Set(LOGO_ROWS.map((r) => [...r].length)).size, 1);
  assert.ok(LOGO_ROWS.every((r) => /^[█▀▄ ]+$/.test(r)), "sem caracteres de moldura (╗╔║), que quebram em várias fontes");
  assert.ok(LOGO_WIDTH <= 70);
});

for (const [cols, rows] of [[120, 40], [100, 30], [80, 24], [60, 18], [40, 12]] as const) {
  test(`TUI ${cols}×${rows}: fundo preto em todas as linhas, largura exata e cursor dentro da tela (início, menu, chat)`, () => {
    const blocks: Block[] = [
      { kind: "user", text: "crie um servidor http em node com rotas /ping e /health, e testes" },
      { kind: "assistant", text: "## Plano\nVou criar **server.js** com `http`:\n\n- rota /ping\n- rota /health\n\n```js\nconst http = require('http');\nhttp.createServer((req, res) => res.end('ok')).listen(3000);\n```\n" + "texto longo ".repeat(20) },
      { kind: "tool", name: "write_file", summary: "server.js (120 caracteres)", status: "ok" },
      { kind: "note", text: "aprovado", tone: "ok" }, { kind: "system", text: "linha de comando\noutra" }, { kind: "meta", text: "Build · modelo · 1.2s" },
    ];
    const menu = slashMenu("");
    const cases: View[] = [view(), view({ input: "/", cursor: 1, menu }), view({ blocks, input: "olá mundo", cursor: 4 }), view({ blocks, input: "/", cursor: 1, menu, menuSel: 3 }), view({ blocks, busy: { since: 0, frame: 2, label: "pensando…" }, now: 3000 }), view({ blocks, askLabel: "Aprovar? [s/N]" }), view({ blocks, scroll: 5 })];
    for (const v of cases) {
      const f = renderFrame(v, cols, rows, 3);
      assert.equal(f.lines.length, rows);
      for (const [i, l] of f.lines.entries()) { assert.equal(textWidth(l), cols, `linha ${i} com ${textWidth(l)} colunas em ${cols}`); assert.ok(l.startsWith(BASE_BG), `linha ${i} sem fundo preto`); assert.ok(l.endsWith("\x1b[0m")); }
      if (f.cursor) { assert.ok(f.cursor.row >= 1 && f.cursor.row <= rows && f.cursor.col >= 1 && f.cursor.col <= cols, JSON.stringify(f.cursor)); }
    }
  });
}

test("TUI: tela inicial (logo, caixa, modelo Qwen 1M e dica) e prévia dos comandos ao digitar /", () => {
  const home = renderFrame(view(), 110, 34, 3).lines.map(stripAnsi).join("\n");
  assert.match(home, /█/); assert.match(home, /Pergunte qualquer coisa/); assert.match(home, /Build · qwen2\.5-14b-instruct-1m · ctx 16K\/1M/); assert.match(home, /Dica/); assert.match(home, /~\/NeuronCode\/Projetos\/P1/); assert.match(home, /v1\.0\.0/);
  assert.match(home, /█{5}/);
  assert.match(home, /[0-9]/);
  assert.match(home, /[░▒▓█]/);
  assert.ok(!home.includes("Neuron Code"), "sem o título de texto duplicado");
  assert.match(home, /Desenvolvido por @guiz1ndevsccp/);
  const coloredHome = renderFrame(view(), 110, 34, 3).lines.join("\n");
  assert.ok(coloredHome.includes("\x1b[38;2;67;143;255m"), "título azul");
  assert.ok(coloredHome.includes("\x1b[38;2;255;215;90m"), "estrelas cadentes amarelas");
  assert.ok(coloredHome.includes("\x1b[38;2;180;110;255m"), "pontos roxos de neurônios");
  assert.ok(coloredHome.includes("\x1b[38;2;85;96;120m"), "linhas sutis das constelações");
  assert.ok(coloredHome.includes("\x1b[38;2;142;148;162m"), "rastros cinza dos cometas");
  assert.match(home, /╱|╲/);
  assert.deepEqual(paletteFor("neon").base, [0, 0, 0]);
  assert.ok(!home.includes("[contexto:") && !home.includes("[tokens:") && !home.includes("conversa salva"), "sem as linhas de ruído do layout antigo");
  const slash = renderFrame(view({ input: "/", cursor: 1, menu: slashMenu("") }), 110, 34, 3).lines.map(stripAnsi).join("\n");
  assert.match(slash, /Comandos/); assert.match(slash, /\/help\s+mostra esta ajuda/); assert.match(slash, /\/model <model-name>/); assert.match(slash, /enter seleciona/);
  assert.equal(slashMenu("language")[0]?.label, "/language [pt-BR|en|es|fr|de|it|ja|zh-CN]");
  const a = renderFrame(view(), 110, 34, 3).lines.map((l) => stripAnsi(l).indexOf("▌")).findIndex((x) => x >= 0), b = renderFrame(view({ input: "/", cursor: 1, menu: slashMenu("") }), 110, 34, 3).lines.map((l) => stripAnsi(l).indexOf("▌")).findIndex((x) => x >= 0);
  assert.equal(a, b, "a caixa não pula de lugar quando o menu abre");
});

test("TUI: conversa mostra bloco do usuário, resposta, ferramenta e rodapé; sem 256/16 cores o fundo continua preto", () => {
  const blocks: Block[] = [{ kind: "user", text: "ola" }, { kind: "assistant", text: "pong" }, { kind: "tool", name: "read_file", summary: "a.txt", status: "ok" }];
  const t = renderFrame(view({ blocks }), 100, 30, 3).lines.map(stripAnsi).join("\n");
  assert.match(t, /▌\s+ola/); assert.match(t, /pong/); assert.match(t, /✓ read_file a\.txt/); assert.match(t, /6% ctx|5% ctx|4% ctx/); assert.match(t, /1234 tokens hoje/);
  for (const level of [2, 1] as const) { const f = renderFrame(view({ blocks }), 100, 30, level); assert.ok(f.lines.every((l) => l.startsWith(level === 2 ? "\x1b[48;5;16m" : "\x1b[40m"))); }
  assert.match(renderFrame(view({ blocks }), 20, 6, 3).lines.map(stripAnsi).join("\n"), /muito pequeno/);
});

test("modelo padrão: Qwen de 1M já instalado e que cabe na RAM tem prioridade; senão, comportamento anterior", () => {
  const all = loadCatalog(undefined, undefined, "all");
  const q = all.find((m) => m.ollamaTag === "qwen3-coder:30b")!;
  assert.ok(isQwen1M(q) && maxContext(q) >= 1_000_000, "qwen3-coder:30b é Qwen com 1M (estendido, rotulado no catálogo)");
  assert.equal(selectStartupModel(all, ["qwen3:1.7b", "qwen3-coder:30b"], 64 * GiB, 60, true), "qwen3-coder:30b");
  assert.equal(selectStartupModel(all, ["qwen3:1.7b", "qwen3-coder:30b"], 8 * GiB, 60, true), "qwen3:1.7b", "não cabe em 8 GB: cai no leve");
  assert.equal(selectStartupModel(all, ["qwen3:1.7b", "qwen3-coder:30b"], 64 * GiB), "qwen3:1.7b", "sem a preferência o comportamento é o antigo (menor que cabe)");
  assert.equal(selectStartupModel(all, ["qwen3:1.7b"], 64 * GiB, 60, true), "qwen3:1.7b");
  assert.equal(selectStartupModel(all, [], 64 * GiB, 60, true), null);
});
