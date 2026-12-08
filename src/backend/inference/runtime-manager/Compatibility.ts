export type Verdict = "compatible" | "limited" | "incompatible" | "unknown";
export interface Compat { verdict: Verdict; labels: string[]; notes: string[] }

/**
 * KV cache em bytes (fp16, atenção completa) a partir do model_info do Ollama.
 * Estimativa: ignora sliding window, quantização de KV e MoE. null se faltarem campos.
 */
export function kvCacheBytes(info: Record<string, unknown> | null, ctx: number): number | null {
  if (!info) return null;
  const arch = info["general.architecture"];
  if (typeof arch !== "string") return null;
  const n = (k: string): number | null => { const v = info[`${arch}.${k}`]; return typeof v === "number" && v > 0 ? v : null; };
  const layers = n("block_count"), emb = n("embedding_length"), heads = n("attention.head_count");
  if (layers === null || emb === null || heads === null) return null;
  const kvHeads = n("attention.head_count_kv") ?? heads;
  const headDim = n("attention.key_length") ?? emb / heads;
  return 2 * layers * ctx * kvHeads * headDim * 2;
}

export interface CompatInput {
  diskBytes: number | null;
  kvBytes: number | null;
  ramTotal: number;
  ramFree: number;
  remote: boolean;
}

export function assessCompatibility(i: CompatInput): Compat {
  if (i.remote) {
    return { verdict: "compatible", labels: ["Inferência em outra máquina"], notes: ["Hardware local não é usado; a capacidade do host remoto não foi verificada."] };
  }
  if (i.diskBytes === null) return { verdict: "unknown", labels: [], notes: ["Tamanho do modelo desconhecido; não há como avaliar."] };
  const notes: string[] = ["Sem detecção de GPU: com GPU compatível o modelo pode ser viável mesmo quando a RAM não basta."];
  const need = i.diskBytes * 1.1 + (i.kvBytes ?? 0);
  if (i.kvBytes === null) notes.push("KV cache não estimado (model_info incompleto); a necessidade real é maior que a exibida.");
  const gb = (b: number): string => (b / 1024 ** 3).toFixed(1) + " GB";
  notes.push(`Necessário estimado: ${gb(need)} | RAM livre: ${gb(i.ramFree)} | RAM total: ${gb(i.ramTotal)}`);
  if (need <= i.ramFree * 0.9) return { verdict: "compatible", labels: ["Compatível"], notes };
  if (need <= i.ramTotal * 0.9) return { verdict: "limited", labels: ["Compatível com limitações", "Requer memória adicional livre"], notes: [...notes, "Cabe na RAM total, mas não na livre agora: feche programas ou espere lentidão/swap."] };
  return { verdict: "incompatible", labels: ["Incompatível", "Requer memória adicional", "Requer GPU ou acelerador compatível"], notes };
}

/** Recusa contexto acima do nativo. Nunca "aumenta" a janela. */
export function checkContext(requested: number, native: number | null): { ok: boolean; message: string } {
  if (native === null) return { ok: true, message: "contexto nativo desconhecido; valor aceito sem garantia" };
  if (requested > native) return { ok: false, message: `contexto solicitado (${requested}) excede o nativo do modelo (${native}); recusado` };
  return { ok: true, message: `contexto ${requested} dentro do nativo (${native})` };
}
