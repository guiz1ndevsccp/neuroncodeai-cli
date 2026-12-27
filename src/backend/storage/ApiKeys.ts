import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./Paths.js";
import { AI_PROVIDERS, providerAuthHeaders } from "../inference/providers/providers.js";

export interface StoredApiKey {
  providerId: string;
  apiKey: string;
  baseUrl?: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
}

const API_KEYS_FILE = "apikeys.json";

function apiKeysPath(): string {
  return join(configDir(), API_KEYS_FILE);
}

export function loadApiKeys(): StoredApiKey[] {
  const p = apiKeysPath();
  if (!existsSync(p)) return [];
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as StoredApiKey[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveApiKeys(keys: StoredApiKey[]): void {
  mkdirSync(configDir(), { recursive: true });
  const tmp = apiKeysPath() + ".tmp";
  writeFileSync(tmp, JSON.stringify(keys, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, apiKeysPath());
}

export function getApiKey(providerId: string): string | null {
  const keys = loadApiKeys();
  const key = keys.find(k => k.providerId === providerId && k.isActive);
  return key?.apiKey ?? null;
}

export function setApiKey(providerId: string, apiKey: string, baseUrl?: string): void {
  const keys = loadApiKeys();
  const now = new Date().toISOString();
  const existing = keys.findIndex(k => k.providerId === providerId);
  const entry: StoredApiKey = {
    providerId,
    apiKey,
    baseUrl,
    createdAt: existing >= 0 ? keys[existing]?.createdAt ?? now : now,
    updatedAt: now,
    isActive: true
  };
  if (existing >= 0) {
    keys[existing] = entry;
  } else {
    keys.push(entry);
  }
  saveApiKeys(keys);
}

export function removeApiKey(providerId: string): boolean {
  const keys = loadApiKeys();
  const filtered = keys.filter(k => k.providerId !== providerId);
  if (filtered.length === keys.length) return false;
  saveApiKeys(filtered);
  return true;
}

export function listApiKeys(): StoredApiKey[] {
  return loadApiKeys();
}

export function testApiKey(providerId: string, apiKey: string, baseUrl?: string): Promise<{ ok: boolean; detail: string }> {
  return testApiKeyDirect(providerId, apiKey, baseUrl);
}

async function testApiKeyDirect(providerId: string, apiKey: string, baseUrl?: string): Promise<{ ok: boolean; detail: string }> {
  const provider = AI_PROVIDERS.find((p: any) => p.id === providerId);
  if (!provider) {
    return { ok: false, detail: `Provedor "${providerId}" não encontrado` };
  }
  
  const url = (baseUrl ?? provider.baseUrl).replace(/\/+$/, "");
  const testUrl = `${url}${provider.modelsEndpoint}`;
  
  try {
    const res = await fetch(testUrl, { 
      headers: providerAuthHeaders(provider, apiKey), 
      signal: AbortSignal.timeout(5000) 
    });
    
    if (res.ok) {
      return { ok: true, detail: `Conexão com ${provider.name} OK` };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, detail: `API Key inválida para ${provider.name}` };
    }
    if (res.status === 404) {
      return { ok: true, detail: `${provider.name} respondeu (HTTP 404 no endpoint de modelos; a chave foi aceita)` };
    }
    return { ok: false, detail: `${provider.name} respondeu HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, detail: `Erro de conexão: ${(e as Error).message}` };
  }
}

export function getActiveProviders(): string[] {
  const keys = loadApiKeys();
  return keys.filter(k => k.isActive).map(k => k.providerId);
}

export function getProviderConfig(providerId: string): { apiKey: string; baseUrl: string } | null {
  const keys = loadApiKeys();
  const key = keys.find(k => k.providerId === providerId && k.isActive);
  if (!key) return null;
  const provider = AI_PROVIDERS.find((p: any) => p.id === providerId);
  return {
    apiKey: key.apiKey,
    baseUrl: key.baseUrl ?? provider?.baseUrl ?? ""
  };
}