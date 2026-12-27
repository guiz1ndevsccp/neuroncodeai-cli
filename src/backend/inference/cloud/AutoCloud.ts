import { AI_PROVIDERS } from "../providers/providers.js";
import { getActiveProviders } from "../../storage/ApiKeys.js";
import { ModelRegistry } from "../runtime-manager/ModelRegistry.js";

export interface AutoCloudModel { id: string; providerId: string; model: string }

/** Escolhe o primeiro modelo de nuvem de um provedor com API key configurada e o registra. */
export function autoConfigureCloudModel(): AutoCloudModel | null {
  const active = getActiveProviders();
  const reg = new ModelRegistry();
  for (const providerId of active) {
    if (providerId === "ollama") continue;
    const provider = AI_PROVIDERS.find((p) => p.id === providerId);
    if (!provider || !provider.defaultModels.length) continue;
    const model = provider.defaultModels[0]!;
    const id = model.startsWith(`${providerId}/`) ? model : `${providerId}/${model}`;
    try { reg.add(id, null, "cloud", model, providerId); } catch { /* já registrado ou limite atingido */ }
    return { id, providerId, model };
  }
  return null;
}

export function hasAnyCloudProvider(): boolean {
  return getActiveProviders().some((p) => p !== "ollama");
}
