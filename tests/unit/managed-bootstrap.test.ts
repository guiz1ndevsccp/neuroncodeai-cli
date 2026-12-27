import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareBackend, BackendUnavailableError } from "../../src/backend/inference/Bootstrap.js";
import { llamaAssetName, pickManagedModel, parseManagedId, extractArchive, MANAGED_MODELS } from "../../src/backend/inference/managed/ManagedRuntime.js";
import { ModelRegistry } from "../../src/backend/inference/runtime-manager/ModelRegistry.js";
import { DEFAULTS, type NeuronConfig } from "../../src/backend/core/config.js";
import { makeZip as buildZip } from "../zipWriter.js";

const GiB = 1024 ** 3;
const base = (): NeuronConfig => ({ ...DEFAULTS });
const reg = (): ModelRegistry => { process.env["NEURON_HOME"] = mkdtempSync(join(tmpdir(), "nc-")); return new ModelRegistry(); };
const fakeServer = { modelId: "local:qwen3-0.6b", spec: MANAGED_MODELS[0]!, base: "http://127.0.0.1:1", owned: true, stop() {} };

test("nomes de pacote do llama.cpp por sistema", () => {
  assert.equal(llamaAssetName("b1", "win32", "x64"), "llama-b1-bin-win-cpu-x64.zip");
  assert.equal(llamaAssetName("b1", "linux", "x64"), "llama-b1-bin-ubuntu-x64.tar.gz");
  assert.equal(llamaAssetName("b1", "darwin", "arm64"), "llama-b1-bin-macos-arm64.tar.gz");
  assert.equal(llamaAssetName("b1", "freebsd", "x64"), null);
});

test("motor embutido escolhe modelo pela RAM (Q4 leve em 4 GB e 8 GB)", () => {
  assert.equal(pickManagedModel(3.7 * GiB).id, "qwen3-0.6b");
  assert.equal(pickManagedModel(7.7 * GiB).id, "qwen3-1.7b");
  assert.equal(pickManagedModel(16 * GiB).id, "qwen3-4b");
  assert.equal(pickManagedModel(3.7 * GiB, "local:qwen3-8b").id, "qwen3-8b");
  assert.equal(parseManagedId("local:qwen3-1.7b")?.id, "qwen3-1.7b");
  assert.equal(parseManagedId("qwen3:1.7b"), null);
  for (const m of MANAGED_MODELS.filter((x) => x.minRamGB <= 8)) assert.ok(m.approxBytes < 1.2e9 && /Q4/.test(m.file), `${m.id} deve ser Q4 e leve`);
});

test("extrai .zip sem unzip e bloqueia zip-slip", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nc-z-"));
  const zip = join(dir, "a.zip");
  writeFileSync(zip, buildZip([{ name: "pkg/llama-server.exe", data: Buffer.from("MZ") }, { name: "../fora.txt", data: Buffer.from("x") }]));
  await extractArchive(zip, join(dir, "out"));
  const { existsSync } = await import("node:fs");
  assert.ok(existsSync(join(dir, "out", "pkg", "llama-server.exe")));
  assert.ok(!existsSync(join(dir, "fora.txt")));
  void mkdirSync;
});

test("sem Ollama e sem API key: usa o motor embutido, sem erro", async () => {
  const logs: string[] = [];
  const r = await prepareBackend({ cfg: base(), requested: undefined, log: (s) => logs.push(s), ctx: 3072, registry: reg(), deps: { ensureOllama: async () => false, cloud: () => null, startManaged: async () => fakeServer, ram: () => 3.7 * GiB } });
  assert.equal(r.modelId, "local:qwen3-0.6b");
  assert.ok(logs.join("\n").includes("Ollama não encontrado"));
  assert.ok(!logs.join("\n").includes("ENOENT"));
});

test("com API key cadastrada ela vence o download do motor embutido", async () => {
  let started = false;
  const r = await prepareBackend({ cfg: base(), requested: undefined, log: () => {}, ctx: 3072, registry: reg(), deps: { ensureOllama: async () => false, cloud: () => ({ id: "openai:gpt-4o-mini", providerId: "openai" }), startManaged: async () => { started = true; return fakeServer; } } });
  assert.equal(r.modelId, "openai:gpt-4o-mini");
  assert.equal(started, false);
});

test("com Ollama ativo e modelo pedido instalado, não baixa nada", async () => {
  let started = false;
  const r = await prepareBackend({ cfg: base(), requested: "qwen3:1.7b", log: () => {}, ctx: 3072, registry: reg(), deps: { ensureOllama: async () => true, listOllama: async () => [{ name: "qwen3:1.7b" }], startManaged: async () => { started = true; return fakeServer; } } });
  assert.equal(r.modelId, undefined);
  assert.equal(started, false);
});

test("autoRuntime desligado e nada disponível: erro com instruções, não stack trace", async () => {
  await assert.rejects(
    prepareBackend({ cfg: { ...base(), autoRuntime: false }, requested: undefined, log: () => {}, ctx: 3072, registry: reg(), deps: { ensureOllama: async () => false, cloud: () => null } }),
    (e: Error) => e instanceof BackendUnavailableError && /neuroncode apikeys/.test(e.message) && /runtime install/.test(e.message),
  );
});
