import { totalmem } from "node:os";
import type { ZipLimits } from "../memory/attachments/Zip.js";

export type ProfileName = "lite" | "standard" | "pro";
export interface Profile {
  name: ProfileName;
  ramGB: number;
  /** Contexto padrão quando o usuário não fixou contextTokens (0 = auto). */
  contextTokens: number;
  maxResultChars: number;
  maxReadBytes: number;
  wsIndexFiles: number;
  wsIndexFileBytes: number;
  maxSteps: number;
  fixCycles: number;
  sqliteCacheKb: number;
  zip: ZipLimits;
  attachMaxBytes: number;
  stdinMaxBytes: number;
}

const GiB = 1024 ** 3, MiB = 1024 ** 2;
const PROFILES: Record<ProfileName, Omit<Profile, "ramGB">> = {
  // < 6 GiB (inclui máquinas de 4 GB): tudo limitado para o CLI usar poucas dezenas de MB.
  lite: { name: "lite", contextTokens: 4096, maxResultChars: 8_000, maxReadBytes: 64 * 1024, wsIndexFiles: 800, wsIndexFileBytes: 100 * 1024, maxSteps: 8, fixCycles: 1, sqliteCacheKb: 2048, zip: { maxEntries: 200, maxEntryBytes: 5 * MiB, maxTotalBytes: 20 * MiB, maxRatio: 100 }, attachMaxBytes: 20 * MiB, stdinMaxBytes: 256 * 1024 },
  standard: { name: "standard", contextTokens: 8192, maxResultChars: 16_000, maxReadBytes: 256 * 1024, wsIndexFiles: 3000, wsIndexFileBytes: 200 * 1024, maxSteps: 12, fixCycles: 2, sqliteCacheKb: 8192, zip: { maxEntries: 500, maxEntryBytes: 10 * MiB, maxTotalBytes: 50 * MiB, maxRatio: 100 }, attachMaxBytes: 50 * MiB, stdinMaxBytes: 1024 * 1024 },
  pro: { name: "pro", contextTokens: 16384, maxResultChars: 32_000, maxReadBytes: 512 * 1024, wsIndexFiles: 5000, wsIndexFileBytes: 400 * 1024, maxSteps: 20, fixCycles: 3, sqliteCacheKb: 16384, zip: { maxEntries: 1000, maxEntryBytes: 20 * MiB, maxTotalBytes: 100 * MiB, maxRatio: 100 }, attachMaxBytes: 100 * MiB, stdinMaxBytes: 2 * 1024 * 1024 },
};

export function profileNameFor(ramBytes: number): ProfileName {
  const g = ramBytes / GiB;
  return g < 6 ? "lite" : g < 12 ? "standard" : "pro";
}

/** override: "lite" | "standard" | "pro" | "auto". NEURON_FAKE_RAM_GB simula outra quantidade de RAM (testes e demonstrações). */
export function profileFor(ramBytes: number, override: string = "auto"): Profile {
  const name = override === "lite" || override === "standard" || override === "pro" ? override : profileNameFor(ramBytes);
  return { ...PROFILES[name], ramGB: Math.round((ramBytes / GiB) * 10) / 10 };
}

export function detectRam(env: Record<string, string | undefined> = process.env): number {
  const fake = Number(env["NEURON_FAKE_RAM_GB"]);
  return Number.isFinite(fake) && fake > 0 ? fake * GiB : totalmem();
}

export function currentProfile(configOverride: string = "auto", env: Record<string, string | undefined> = process.env): Profile {
  return profileFor(detectRam(env), env["NEURON_PROFILE"] ?? configOverride);
}
