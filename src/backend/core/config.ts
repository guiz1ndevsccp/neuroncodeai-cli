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
  /** RAM percentual máximo que pesos + runtime podem consumir, estimado. 0 = automático pela faixa de RAM (MemoryPlan). */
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
  language: Language;
  /** Sem modelo remoto ou local configurado, usa o modelo remoto leve padrão sem baixar pesos. */
  autoRuntime: boolean;
  /** Modelo do motor embutido: qwen3-0.6b | qwen3-1.7b | qwen3-4b | qwen3-8b. Vazio = escolhe pela RAM. */
  localModel: string;
}

export const LANGUAGES = {
  "pt-BR": { label: "Português brasileiro", instruction: "Responda sempre em português brasileiro, a menos que o usuário peça explicitamente outro idioma." },
  en: { label: "English", instruction: "Always respond in English unless the user explicitly asks for another language." },
  es: { label: "Español", instruction: "Responde siempre en español, a menos que el usuario pida explícitamente otro idioma." },
  fr: { label: "Français", instruction: "Répondez toujours en français, sauf si l’utilisateur demande explicitement une autre langue." },
  de: { label: "Deutsch", instruction: "Antworte immer auf Deutsch, sofern der Benutzer nicht ausdrücklich eine andere Sprache wünscht." },
  it: { label: "Italiano", instruction: "Rispondi sempre in italiano, a meno che l'utente non chieda esplicitamente un'altra lingua." },
  ja: { label: "日本語", instruction: "ユーザーが別の言語を明示的に指定しない限り、常に日本語で回答してください。" },
  "zh-CN": { label: "简体中文", instruction: "除非用户明确要求使用其他语言，否则请始终使用简体中文回答。" },
} as const;
export type Language = keyof typeof LANGUAGES;

export function resolveLanguage(value: string): Language | undefined {
  return (Object.keys(LANGUAGES) as Language[]).find((language) => language.toLowerCase() === value.toLowerCase());
}

export const DEFAULTS: NeuronConfig = {
  defaultModel: "pollinations:openai-fast",
  ollamaHost: "http://127.0.0.1:11434",
  temperature: 0.7,
  dailyTokenLimit: 0,
  instructions: "",
  contextTokens: 0, // 0 = automático pelo perfil de hardware
  maxModelRamPercent: 0, // 0 = automático: o plano de memória da faixa de RAM decide (35% em 4 GB, 45% em 8 GB...)
  ollamaThreads: 0,
  profile: "auto",
  theme: "newyear",
  approvalMode: "suggest",
  updateRepo: "guiz1ndevsccp/neuroncodeai-cli",
  activeProject: null,
  personality: "tecnico",
  tone: "direto",
  language: "pt-BR",
  autoRuntime: true,
  localModel: "",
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
    const cfg = { ...DEFAULTS, ...raw };
    if (raw.language !== undefined) {
      const language = typeof raw.language === "string" ? resolveLanguage(raw.language) : undefined;
      if (!language) throw new Error(`idioma inválido: ${String(raw.language)} (use ${Object.keys(LANGUAGES).join(", ")})`);
      cfg.language = language;
    }
    return cfg;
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
      const n = value === "auto" ? 0 : Number(value);
      if (!Number.isInteger(n) || (n !== 0 && (n < 30 || n > 80))) throw new Error("maxModelRamPercent deve ser auto (0) ou um inteiro entre 30 e 80");
      return { ...cfg, maxModelRamPercent: n };
    }
    case "autoRuntime": {
      const v = value.toLowerCase();
      if (!["true", "false", "on", "off", "1", "0", "sim", "nao", "não"].includes(v)) throw new Error("autoRuntime deve ser true ou false");
      return { ...cfg, autoRuntime: ["true", "on", "1", "sim"].includes(v) };
    }
    case "localModel": {
      if (value !== "" && value !== "auto" && !["qwen3-0.6b", "qwen3-1.7b", "qwen3-4b", "qwen3-8b"].includes(value)) throw new Error("localModel deve ser auto, qwen3-0.6b, qwen3-1.7b, qwen3-4b ou qwen3-8b");
      return { ...cfg, localModel: value === "auto" ? "" : value };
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
    case "language": {
      const language = resolveLanguage(value);
      if (!language) throw new Error(`language deve ser: ${Object.keys(LANGUAGES).join(", ")}`);
      return { ...cfg, language };
    }
    case "systemPrompt":
      return { ...cfg, systemPrompt: value };
    default:
      throw new Error(`chave desconhecida: ${key} (válidas: ${Object.keys(DEFAULTS).join(", ")})`);
  }
}
