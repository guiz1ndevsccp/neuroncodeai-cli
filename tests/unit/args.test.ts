import test from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../../src/frontend/args.js";
import { setConfigValue, DEFAULTS } from "../../src/backend/core/config.js";

test("parseArgs separa posicionais e flags", () => {
  const a = parseArgs(["chat", "oi mundo", "--model", "qwen", "--full-power"]);
  assert.deepEqual(a.positionals, ["chat", "oi mundo"]);
  assert.equal(a.flags.get("model"), "qwen");
  assert.equal(a.flags.get("full-power"), true);
});

test("setConfigValue valida temperature", () => {
  assert.throws(() => setConfigValue(DEFAULTS, "temperature", "9"));
  assert.equal(setConfigValue(DEFAULTS, "temperature", "0.2").temperature, 0.2);
  assert.throws(() => setConfigValue(DEFAULTS, "nope", "x"));
});

test("idioma: padrão brasileiro, aceita idiomas suportados sem diferenciar maiúsculas", () => {
  assert.equal(DEFAULTS.language, "pt-BR");
  assert.equal(setConfigValue(DEFAULTS, "language", "EN").language, "en");
  assert.equal(setConfigValue(DEFAULTS, "language", "zh-CN").language, "zh-CN");
  assert.throws(() => setConfigValue(DEFAULTS, "language", "xx"));
});
