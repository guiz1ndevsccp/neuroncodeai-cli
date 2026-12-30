import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, realpathSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { importAdapter, listAdapters, modelfileFor } from "../../src/backend/adapters/AdapterStore.js";

const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), "neuron-")));
function mk(cfg: object, withManifest = false, tamper = false): string {
  const d = tmp();
  writeFileSync(join(d, "adapter_config.json"), JSON.stringify(cfg));
  writeFileSync(join(d, "adapter_model.safetensors"), "pesos");
  if (withManifest) {
    const h = (s: string): string => createHash("sha256").update(s).digest("hex");
    writeFileSync(join(d, "neuron_manifest.json"), JSON.stringify({ sha256: { "adapter_config.json": h(JSON.stringify(cfg)), "adapter_model.safetensors": h(tamper ? "outros" : "pesos") } }));
  }
  return d;
}

test("importAdapter: valida, confere SHA-256 do manifesto, copia e lista", async () => {
  process.env["NEURON_HOME"] = tmp();
  const good = mk({ peft_type: "LORA", base_model_name_or_path: "org/base", r: 16 }, true);
  const a = await importAdapter(good, "meu");
  assert.equal(a.verified, true); assert.equal(a.baseModel, "org/base"); assert.equal(a.rank, 16);
  assert.ok(existsSync(join(a.dir, "adapter_model.safetensors")));
  await assert.rejects(importAdapter(good, "meu"), /já existe/);
  assert.deepEqual(listAdapters().map((x) => x.name), ["meu"]);
  assert.equal(modelfileFor(a, "qwen3:8b"), `FROM qwen3:8b\nADAPTER ${a.dir.replaceAll("\\", "/")}\n`);
});

test("importAdapter: recusa hash adulterado, não-LoRA, sem base, nome ruim; sem manifesto gera hash", async () => {
  process.env["NEURON_HOME"] = tmp();
  await assert.rejects(importAdapter(mk({ peft_type: "LORA", base_model_name_or_path: "b" }, true, true), "x"), /não confere/);
  await assert.rejects(importAdapter(mk({ peft_type: "IA3", base_model_name_or_path: "b" }), "y"), /só LoRA/);
  await assert.rejects(importAdapter(mk({ peft_type: "LORA" }), "z"), /base_model/);
  await assert.rejects(importAdapter(mk({ peft_type: "LORA", base_model_name_or_path: "b" }), "../fora"), /inválido/);
  await assert.rejects(importAdapter(tmp(), "w"), /ausente/);
  const a = await importAdapter(mk({ peft_type: "LORA", base_model_name_or_path: "b" }), "semman");
  assert.equal(a.verified, false);
  assert.ok(JSON.parse(readFileSync(join(a.dir, "neuron_manifest.json"), "utf8")).sha256["adapter_model.safetensors"]);
});
