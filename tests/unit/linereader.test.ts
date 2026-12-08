import test from "node:test";
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { LineReader } from "../../src/frontend/terminal/LineReader.js";

const mk = (): { input: PassThrough; r: LineReader; out: string[] } => {
  const input = new PassThrough(), output = new PassThrough(), out: string[] = [];
  output.on("data", (d: Buffer) => out.push(d.toString()));
  return { input, r: new LineReader(createInterface({ input, output, terminal: false })), out };
};

test("LineReader: nenhuma linha se perde quando o stdin chega em bloco e o processamento é lento", async () => {
  const { input, r } = mk();
  input.write("um\ndois\ntres\n"); input.end();
  const got: (string | null)[] = [];
  for (let i = 0; i < 4; i++) { got.push(await r.read("> ")); await new Promise((res) => setTimeout(res, 20)); } // "trabalho" entre as leituras
  assert.deepEqual(got, ["um", "dois", "tres", null]);
});

test("LineReader: prompt exibido, espera por linha futura e fim de entrada devolve null", async () => {
  const { input, r, out } = mk();
  const p = r.read("pergunta? ");
  setTimeout(() => { input.write("resposta\n"); input.end(); }, 20);
  assert.equal(await p, "resposta");
  assert.ok(out.join("").includes("pergunta? "));
  assert.equal(await r.read("> "), null);
});
