import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../storage/Paths.js";

export interface NeuronConfig {
  defaultModel: string | null;
  ollamaHost: string;
  temperature: number;
  systemPrompt: string;
  /** 0 = sem limite. Política local do CLI, não cobrança de provedor. */
  dailyTokenLimit: number;
  instructions: string;
  /** Contexto CONFIGURADO pedido ao runtime. O efetivo é min(configurado, nativo). */
  contextTokens: number;
  /** RAM percentual máximo que pesos + runtime podem consumir, estimado. */
  maxModelRamPercent: number;
  /** 0 = Ollama escolhe; valores >0 fixam num_thread na chamada. */
  ollamaThreads: number;
  /** auto | lite | standard | pro (auto = pela RAM da máquina). */
  profile: string;
  theme: string;
  /** suggest | auto-edit | full-auto */
  approvalMode: string;
  /** owner/repo no GitHub para atualizações. */
  updateRepo: string;
  /** Projeto ativo em NeuronCode/Projetos (workspace padrão do agente). */
  activeProject: string | null;
  personality: string;
  tone: string;
}

export const DEFAULTS: NeuronConfig = {
  defaultModel: null,
  ollamaHost: "http://127.0.0.1:11434",
  temperature: 0.7,
  dailyTokenLimit: 0,
  instructions: "",
  contextTokens: 0, // 0 = automático pelo perfil de hardware
  maxModelRamPercent: 60,
  ollamaThreads: 0,
  profile: "auto",
  theme: "neon",
  approvalMode: "suggest",
  updateRepo: "guiz1ndevsccp/neuroncodeai-cli",
  activeProject: null,
  personality: "tecnico",
  tone: "direto",
  systemPrompt: "You are Neuron Code, a local coding agent. Be precise and honest about what you did and did not verify.",
};

export const PERSONALITIES = ["profissional", "tecnico", "criativo", "analitico", "objetivo", "didatico", "academico"];
export const TONES = ["formal", "informal", "direto", "detalhado", "simplificado", "tecnico"];

export { configDir };
export const configPath = (): string => join(configDir(), "config.json");

export function loadConfig(): NeuronConfig {
  const p = configPath();
  if (!existsSync(p)) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<NeuronConfig>;
    return { ...DEFAULTS, ...raw };
  } catch (e) {
    throw new Error(`config inválida em ${p}: ${(e as Error).message}`);
  }
}

export function saveConfig(cfg: NeuronConfig): void {
  mkdirSync(configDir(), { recursive: true });
  const tmp = configPath() + ".tmp";
  writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  renameSync(tmp, configPath());
}

export function setConfigValue(cfg: NeuronConfig, key: string, value: string): NeuronConfig {
  switch (key) {
    case "defaultModel":
      return { ...cfg, defaultModel: value === "null" ? null : value };
    case "ollamaHost":
      new URL(value);
      return { ...cfg, ollamaHost: value.replace(/\/+$/, "") };
    case "temperature": {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 2) throw new Error("temperature deve estar entre 0 e 2");
      return { ...cfg, temperature: n };
    }
    case "dailyTokenLimit": {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) throw new Error("dailyTokenLimit deve ser inteiro >= 0 (0 = sem limite)");
      return { ...cfg, dailyTokenLimit: n };
    }
    case "contextTokens": {
      const n = Number(value);
      if (!Number.isInteger(n) || (n !== 0 && n < 512)) throw new Error("contextTokens deve ser 0 (automático) ou inteiro >= 512");
      return { ...cfg, contextTokens: n };
    }
    case "maxModelRamPercent": {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 30 || n > 80) throw new Error("maxModelRamPercent deve ser um inteiro entre 30 e 80");
      return { ...cfg, maxModelRamPercent: n };
    }
    case "ollamaThreads": {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 256) throw new Error("ollamaThreads deve ser 0 (automático) ou inteiro entre 1 e 256");
      return { ...cfg, ollamaThreads: n };
    }
    case "activeProject":
      return { ...cfg, activeProject: value === "null" ? null : value };
    case "updateRepo":
      if (!/^[\w.-]+\/[\w.-]+$/.test(value)) throw new Error("updateRepo deve ser owner/repo");
      return { ...cfg, updateRepo: value };
    case "profile":
      if (!["auto", "lite", "standard", "pro"].includes(value)) throw new Error("profile deve ser auto, lite, standard ou pro");
      return { ...cfg, profile: value };
    case "theme":
      if (!["neon", "aurora", "sunset", "mono"].includes(value)) throw new Error("theme deve ser neon, aurora, sunset ou mono");
      return { ...cfg, theme: value };
    case "approvalMode":
      if (!["suggest", "auto-edit", "full-auto"].includes(value)) throw new Error("approvalMode deve ser suggest, auto-edit ou full-auto");
      return { ...cfg, approvalMode: value };
    case "instructions":
      return { ...cfg, instructions: value };
    case "personality": {
      if (!PERSONALITIES.includes(value)) throw new Error(`personality deve ser: ${PERSONALITIES.join(", ")}`);
      return { ...cfg, personality: value };
    }
    case "tone": {
      if (!TONES.includes(value)) throw new Error(`tone deve ser: ${TONES.join(", ")}`);
      return { ...cfg, tone: value };
    }
    case "systemPrompt":
      return { ...cfg, systemPrompt: value };
    default:
      throw new Error(`chave desconhecida: ${key} (válidas: ${Object.keys(DEFAULTS).join(", ")})`);
  }
}
