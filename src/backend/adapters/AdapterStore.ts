import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { configDir } from "../core/config.js";

export interface AdapterInfo { name: string; baseModel: string; rank: number | null; weights: string; dir: string; verified: boolean }
const WEIGHTS = ["adapter_model.safetensors", "adapter_model.bin"];
export const adaptersDir = (): string => join(configDir(), "adapters");

export function sha256File(path: string): Promise<string> {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(path).on("data", (d) => h.update(d)).on("error", rej).on("end", () => res(h.digest("hex")));
  });
}

/** Importa um adaptador LoRA: valida, confere hashes do manifesto (se houver) e COPIA — nunca toca no modelo base. */
export async function importAdapter(srcDir: string, nameOpt?: string): Promise<AdapterInfo> {
  const src = resolve(srcDir);
  const cfgPath = join(src, "adapter_config.json");
  if (!existsSync(cfgPath)) throw new Error("adapter_config.json ausente (não é um adaptador PEFT)");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as { peft_type?: string; base_model_name_or_path?: string; r?: number };
  if (String(cfg.peft_type ?? "").toUpperCase() !== "LORA") throw new Error(`peft_type=${cfg.peft_type}: só LoRA é suportado`);
  if (!cfg.base_model_name_or_path) throw new Error("adapter_config.json sem base_model_name_or_path");
  const weights = WEIGHTS.find((w) => existsSync(join(src, w)));
  if (!weights) throw new Error("pesos do adaptador ausentes (adapter_model.safetensors ou .bin)");

  let verified = false;
  const manPath = join(src, "neuron_manifest.json");
  if (existsSync(manPath)) {
    const man = JSON.parse(readFileSync(manPath, "utf8")) as { sha256?: Record<string, string> };
    for (const [file, expected] of Object.entries(man.sha256 ?? {})) {
      if (file.includes("/") || file.includes("\\") || file.includes("..")) throw new Error(`manifesto com nome de arquivo inseguro: ${file}`);
      const actual = await sha256File(join(src, file)).catch(() => null);
      if (actual !== expected) throw new Error(`SHA-256 de ${file} não confere com o manifesto (arquivo alterado ou corrompido)`);
    }
    verified = Object.keys(man.sha256 ?? {}).length > 0;
  }
  const name = nameOpt ?? src.split(/[\\/]/).filter(Boolean).pop()!;
  if (!/^[\w.-]+$/.test(name)) throw new Error("nome do adaptador inválido (use letras, números, _ . -)");
  const dest = join(adaptersDir(), name);
  if (existsSync(dest)) throw new Error(`adaptador "${name}" já existe`);
  mkdirSync(dest, { recursive: true });
  for (const f of ["adapter_config.json", weights, ...(existsSync(manPath) ? ["neuron_manifest.json"] : [])]) copyFileSync(join(src, f), join(dest, f));
  if (!existsSync(manPath)) writeFileSync(join(dest, "neuron_manifest.json"), JSON.stringify({ name, base_model: cfg.base_model_name_or_path, sha256: { [weights]: await sha256File(join(dest, weights)) }, imported_without_manifest: true }, null, 2));
  return { name, baseModel: cfg.base_model_name_or_path, rank: cfg.r ?? null, weights, dir: dest, verified };
}

export function listAdapters(): AdapterInfo[] {
  if (!existsSync(adaptersDir())) return [];
  return readdirSync(adaptersDir()).flatMap((name) => {
    const dir = join(adaptersDir(), name);
    try {
      const cfg = JSON.parse(readFileSync(join(dir, "adapter_config.json"), "utf8")) as { base_model_name_or_path?: string; r?: number };
      const man = existsSync(join(dir, "neuron_manifest.json")) ? (JSON.parse(readFileSync(join(dir, "neuron_manifest.json"), "utf8")) as { imported_without_manifest?: boolean }) : {};
      return [{ name, baseModel: cfg.base_model_name_or_path ?? "?", rank: cfg.r ?? null, weights: WEIGHTS.find((w) => existsSync(join(dir, w))) ?? "?", dir, verified: !man.imported_without_manifest }];
    } catch { return []; }
  });
}

/** Modelfile do Ollama (FROM + ADAPTER). O base precisa ser a MESMA arquitetura/modelo em que o adaptador foi treinado. */
export function modelfileFor(a: AdapterInfo, ollamaBase: string): string {
  return `FROM ${ollamaBase}\nADAPTER ${a.dir.replaceAll("\\", "/")}\n`;
}
