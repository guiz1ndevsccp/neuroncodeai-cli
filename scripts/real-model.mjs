import { ensureOllamaRunning } from "../dist/src/backend/inference/ollama/OllamaRuntime.js";

export const DEFAULT_REAL_MODEL = "qwen3:0.6b";
export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";

export async function ensureRealModel(model = DEFAULT_REAL_MODEL, host = DEFAULT_OLLAMA_HOST) {
  await ensureOllamaRunning(host, 15_000);
  const tagsUrl = `${host.replace(/\/+$/, "")}/api/tags`;
  const tagsRes = await fetch(tagsUrl, { signal: AbortSignal.timeout(8_000) });
  if (!tagsRes.ok) throw new Error(`Ollama respondeu HTTP ${tagsRes.status} ao listar os modelos.`);
  const tags = await tagsRes.json();
  if (tags.models?.some((x) => x.name === model || x.model === model)) return { model, host, downloaded: false };

  console.log(`Baixando o modelo real ${model} pelo Ollama (Qwen3 0.6B: cerca de 523 MB).`);
  const pull = await fetch(`${host.replace(/\/+$/, "")}/api/pull`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: model, stream: true }),
  });
  if (!pull.ok || !pull.body) throw new Error(`Ollama não conseguiu iniciar o download de ${model} (HTTP ${pull.status}).`);
  const reader = pull.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  while (true) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      if (item.error) throw new Error(`Falha ao baixar ${model}: ${item.error}`);
      if (item.status) {
        const progress = item.total ? ` ${Math.floor((item.completed ?? 0) * 100 / item.total)}%` : "";
        process.stdout.write(`\r${item.status}${progress}                         `);
        if (item.status === "success") process.stdout.write("\n");
      }
    }
    if (done) break;
  }
  const verify = await fetch(tagsUrl, { signal: AbortSignal.timeout(8_000) });
  const after = await verify.json();
  if (!after.models?.some((x) => x.name === model || x.model === model)) throw new Error(`Ollama terminou sem cadastrar ${model}.`);
  return { model, host, downloaded: true };
}
