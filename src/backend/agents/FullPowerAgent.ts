import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { AGENTS } from "./definitions.js";
import type { AgentEngine, StopReason, Usage } from "../core/AgentEngine.js";

export interface VerifyRecord { command: string; ok: boolean; tail: string }
export interface FullPowerResult {
  plan: string;
  answer: string;
  review: string;
  changed: string[];
  verification: VerifyRecord[];
  verifiedOk: boolean | null; // null = nada a verificar / sem comando aplicável
  cycles: number;
  stopped: StopReason;
  usage: Usage;
}
export interface FullPowerOptions {
  maxFixCycles?: number;
  /** Texto do Prompt Master (plano e revisão também o seguem). */
  promptMaster?: string;
  signal?: AbortSignal;
  onPhase?: (phase: "plan" | "execute" | "verify" | "fix" | "review") => void;
}

/** Comandos de verificação aplicáveis ao que foi alterado. Só devolve o que existe no projeto; nunca inventa. */
export function detectVerification(root: string, changed: ReadonlySet<string>): string[] {
  const cmds: string[] = [];
  const pkg = join(root, "package.json");
  if (existsSync(pkg)) {
    try {
      const test = (JSON.parse(readFileSync(pkg, "utf8")) as { scripts?: Record<string, string> }).scripts?.["test"];
      if (test && !/no test specified/i.test(test)) cmds.push("npm test");
    } catch { /* package.json ilegível: sem npm test */ }
  }
  const py = [...changed].filter((f) => extname(f) === ".py");
  if (py.length) {
    const hasPytest = existsSync(join(root, "pytest.ini")) || existsSync(join(root, "tests")) || existsSync(join(root, "conftest.py"));
    if (hasPytest) cmds.push("pytest");
    else for (const f of py.slice(0, 10)) cmds.push(`${process.platform === "win32" ? "python" : "python3"} -m py_compile ${f}`);
  }
  if (!cmds.includes("npm test")) for (const f of [...changed].filter((x) => [".js", ".mjs", ".cjs"].includes(extname(x))).slice(0, 10)) cmds.push(`node --check ${f}`);
  return cmds;
}

const sum = (a: Usage, b: Usage): void => { a.input += b.input; a.output += b.output; a.estimated ||= b.estimated; };

export async function runFullPower(engine: AgentEngine, task: string, opts: FullPowerOptions = {}): Promise<FullPowerResult> {
  const maxFix = opts.maxFixCycles ?? 2;
  const usage: Usage = { input: 0, output: 0, estimated: false };
  const base = { plan: "", answer: "", review: "", changed: [] as string[], verification: [] as VerifyRecord[], verifiedOk: null as boolean | null, cycles: 0 };
  const ctl = new AbortController();
  opts.signal?.addEventListener("abort", () => ctl.abort(), { once: true });
  engine.setAgent(AGENTS["full-power"]!);
  const before = new Set(engine.executor.changed);

  // 1-2. análise e planejamento (sem ferramentas)
  opts.onPhase?.("plan");
  let plan: string;
  try {
    const r = await engine.callModel([
      { role: "system", content: "Você planeja tarefas de software. Responda curto, em seções: Objetivo; Requisitos; Restrições; Critérios de conclusão; Plano (passos numerados)." + (opts.promptMaster ? `\n\nSiga fielmente o Prompt Master do usuário:\n${opts.promptMaster}` : "") },
      { role: "user", content: task },
    ], ctl.signal);
    plan = r.text.trim(); sum(usage, r.usage);
  } catch {
    return { ...base, stopped: ctl.signal.aborted ? "cancelled" : "error", usage };
  }

  // 3. execução com ferramentas
  opts.onPhase?.("execute");
  let run = await engine.send(`TAREFA:\n${task}\n\nPLANO:\n${plan}\n\nExecute o plano com as ferramentas e entregue o resultado.`, ctl.signal);
  sum(usage, run.usage);
  if (run.stopped !== "done" && run.stopped !== "max_steps") return { ...base, plan, answer: run.answer, stopped: run.stopped, usage };

  // 5. testes reais + correção com limite de ciclos
  const verification: VerifyRecord[] = [];
  let verifiedOk: boolean | null = null;
  let cycles = 0;
  const changedNow = (): Set<string> => new Set([...engine.executor.changed].filter((f) => !before.has(f) || true));
  for (;;) {
    const cmds = detectVerification(engine.executor.guard.root, changedNow());
    if (cmds.length === 0 || engine.executor.changed.size === 0) break;
    opts.onPhase?.("verify");
    let allOk = true;
    let failure = "";
    for (const command of cmds) {
      const r = await engine.executor.run("run_command", { command, timeout_s: 300 }, ctl.signal);
      verification.push({ command, ok: r.ok, tail: r.output.slice(-600) });
      if (!r.ok) { allOk = false; failure += `$ ${command}\n${r.output.slice(-2000)}\n`; }
    }
    verifiedOk = allOk;
    if (allOk || cycles >= maxFix || ctl.signal.aborted) break;
    cycles++;
    opts.onPhase?.("fix");
    run = await engine.send(`A verificação automática FALHOU (ciclo ${cycles}/${maxFix}). Saída:\n${failure}\nCorrija a causa e responda quando terminar.`, ctl.signal);
    sum(usage, run.usage);
    if (run.stopped !== "done" && run.stopped !== "max_steps") break;
  }

  // 4. revisão final (sem ferramentas)
  opts.onPhase?.("review");
  const changed = [...engine.executor.changed];
  let review = "";
  try {
    const summary = verification.length ? verification.map((v) => `${v.ok ? "OK  " : "FALHA"} ${v.command}`).join("\n") : "nenhuma verificação automática aplicável";
    const r = await engine.callModel([
      { role: "system", content: "Você revisa entregas. Compare o resultado com o pedido original. Liste omissões, itens irrelevantes e inconsistências; se não houver, responda apenas OK. Seja curto." + (opts.promptMaster ? `\n\nVerifique também o cumprimento do Prompt Master do usuário e liste qualquer violação:\n${opts.promptMaster}` : "") },
      { role: "user", content: `PEDIDO:\n${task}\n\nRESPOSTA FINAL DO AGENTE:\n${run.answer}\n\nARQUIVOS ALTERADOS:\n${changed.join("\n") || "(nenhum)"}\n\nVERIFICAÇÕES:\n${summary}` },
    ], ctl.signal);
    review = r.text.trim(); sum(usage, r.usage);
  } catch { review = "(revisão não executada: interrompida)"; }

  return { plan, answer: run.answer, review, changed, verification, verifiedOk, cycles, stopped: run.stopped, usage };
}
