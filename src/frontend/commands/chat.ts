import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";
import { loadConfig, saveConfig } from "../../backend/core/config.js";
import { checkForUpdate, loadState, shouldNotify } from "../../backend/updates/Updater.js";
import { currentProfile } from "../../backend/core/HardwareProfile.js";
import { applyChoice, printUpdateBox } from "./update.js";
import { Session, SessionUsageError, type TurnResult, type UI } from "../session/Session.js";
import { findCommand, makeCompleter, parseSlash } from "../session/SlashCommands.js";
import { LineReader } from "../terminal/LineReader.js";
import { TuiHost } from "../tui/Tui.js";
import { CREATOR, detectColor, promptPrefix, renderBanner, statusLine, type ColorLevel } from "../terminal/Branding.js";
import { theme as paint } from "../terminal/TerminalTheme.js";
import { flagString, type ParsedArgs } from "../args.js";
import { VERSION } from "../../version.js";
import { ensureOllamaRunning } from "../../backend/inference/ollama/OllamaRuntime.js";
import { listOllamaModels } from "../../backend/inference/ollama/OllamaAdapter.js";
import { autoConfigureCloudModel } from "../../backend/inference/cloud/AutoCloud.js";
import { ModelRegistry } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { loadCatalog, selectStartupModel } from "../../backend/inference/runtime-manager/Catalog.js";
import { detectRam } from "../../backend/core/HardwareProfile.js";

export interface ChatMode {
  /** print = não interativo, só a resposta final em stdout (como `claude -p`, `codex exec`, `opencode run`). */
  print: boolean;
  prompt?: string;
}

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

class TerminalUI implements UI {
  private timer: NodeJS.Timeout | null = null;
  private i = 0;
  constructor(private readonly level: () => ColorLevel, private readonly ascii: boolean) {}
  text(s: string): void { process.stdout.write(s); }
  info(s: string): void { console.log(paint.dim(s)); }
  warn(s: string): void { console.log(paint.yellow(s)); }
  tool(name: string, summary: string): void { process.stdout.write(paint.dim(`\n${this.ascii ? "*" : "⏺"} ${name} ${summary}\n`)); }
  toolEnd(name: string, ok: boolean): void { process.stdout.write(paint.dim(`  ${ok ? (this.ascii ? "ok" : "✓") : (this.ascii ? "falhou" : "✗")} ${name}\n`)); }
  phase(p: string): void { console.log(paint.cyan(`\n[${p}]`)); }
  busy(on: boolean): void {
    if (!process.stdout.isTTY || this.level() === 0 || this.ascii) return;
    if (on && !this.timer) {
      this.timer = setInterval(() => process.stdout.write(`\r${paint.dim(FRAMES[this.i++ % FRAMES.length]! + " pensando…")}`), 90);
      this.timer.unref();
    } else if (!on && this.timer) { clearInterval(this.timer); this.timer = null; process.stdout.write("\r\x1b[K"); }
  }
}

/** Modo -p: nada vai para stdout além da resposta final; detalhes só em stderr com --verbose. */
class QuietUI implements UI {
  constructor(private readonly verbose: boolean) {}
  text(): void {}
  info(s: string): void { if (this.verbose) console.error(s); }
  warn(s: string): void { console.error(s); }
  tool(n: string, s: string): void { if (this.verbose) console.error(`* ${n} ${s}`); }
  toolEnd(): void {}
  phase(p: string): void { if (this.verbose) console.error(`[${p}]`); }
  busy(): void {}
}

async function readStdin(limit: number): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined;
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of process.stdin as AsyncIterable<Buffer>) { n += c.length; if (n > limit) { chunks.push(c.subarray(0, c.length - (n - limit))); break; } chunks.push(c); }
  const s = Buffer.concat(chunks).toString("utf8");
  return s.trim() ? s : undefined;
}

export async function chatCommand(args: ParsedArgs, mode: ChatMode = { print: false }): Promise<number> {
  const print = mode.print;
  const verbose = args.flags.has("verbose");
  const ascii = process.env["NEURON_ASCII"] === "1" || process.env["TERM"] === "dumb";
  const level = (): ColorLevel => detectColor(process.env, Boolean(process.stdout.isTTY));
  // REPL quando não é -p e (não há pedido OU há terminal interativo). Pedido + sem TTY = executa e sai.
  const wantsRepl = !print && (mode.prompt === undefined || Boolean(process.stdin.isTTY));

  // TUI em tela cheia (fundo preto, chat em blocos, prévia dos comandos) quando há terminal interativo com cor.
  // NEURON_UI=classic, NO_COLOR, TERM=dumb, NEURON_ASCII=1 ou saída redirecionada usam o modo clássico (linha a linha).
  const useTui = wantsRepl && Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY) && level() > 0 && !ascii && process.env["NEURON_UI"] !== "classic";
  const tui = useTui ? new TuiHost({ level: level(), version: VERSION, ...(mode.prompt !== undefined && { initialPrompt: mode.prompt }) }) : null;
  const ui: UI = tui ? tui.ui : print ? new QuietUI(verbose) : new TerminalUI(level, ascii);
  const rl = wantsRepl && !tui ? createInterface({ input: process.stdin, output: process.stdout, completer: (l: string) => completer(l), history: [] }) : null;
  const reader = rl ? new LineReader(rl, process.stdin.isTTY ? undefined : (t) => process.stdout.write(t)) : null;
  const ask = tui ? tui.ask : reader ? async (q: string): Promise<string> => (await reader.read(q)) ?? "" : null;
  let session: Session | null = null;
  const completer = (l: string): [string[], string] => makeCompleter(() => session?.root ?? process.cwd())(l);

  // retomar: --continue / --resume <id>
  let resumeId: number | undefined;
  try {
    const rid = flagString(args, "resume");
    if (rid !== undefined) { resumeId = Number(rid); if (!Number.isInteger(resumeId)) { console.error("--resume exige o id da conversa (veja: neuroncode sessions)"); rl?.close(); return 2; } }

    // On normal startup, bring up an already installed local runtime invisibly.
    // Never download a runtime/model or silently consume network/disk space.
    // Sem Ollama instalado o CLI segue com provedores de nuvem configurados (neuroncode apikeys).
    const cfg = loadConfig();
    const requested = flagString(args, "model") ?? cfg.defaultModel;
    const entry = requested ? new ModelRegistry().get(requested) : undefined;
    const usesLocalRuntime = !entry || entry.runtime === "ollama";
    if (usesLocalRuntime) {
      await ensureOllamaRunning(cfg.ollamaHost);
      const installed = await listOllamaModels(cfg.ollamaHost).catch(() => null);
      if (!requested) {
        if (installed && installed.length > 0) {
          const selected = selectStartupModel(loadCatalog(undefined, undefined, "all"), installed.map((x) => x.name), detectRam(), cfg.maxModelRamPercent, true);
          if (selected) {
            cfg.defaultModel = selected;
            saveConfig(cfg);
          }
        } else {
          const cloud = autoConfigureCloudModel();
          if (cloud) {
            cfg.defaultModel = cloud.id;
            saveConfig(cfg);
          }
        }
      } else if (!installed && entry?.runtime === "ollama") {
        const cloud = autoConfigureCloudModel();
        if (cloud) {
          cfg.defaultModel = cloud.id;
          saveConfig(cfg);
          ui.warn(`Ollama indisponível em ${cfg.ollamaHost}; usando modelo de nuvem ${cloud.id} (${cloud.providerId}).`);
        }
      }
    }
    session = await Session.create({ args, ui, ask, ...(resumeId !== undefined && { resumeId }) });
    if (args.flags.has("continue") && resumeId === undefined) {
      const last = session.store.list()[0];
      if (!last) { console.error("Nenhuma conversa anterior para continuar."); await session.close(); rl?.close(); return 1; }
      session.resume(last.id);
    }
  } catch (e) {
    console.error((e as Error).message);
    rl?.close();
    return e instanceof SessionUsageError ? 2 : 1;
  }
  const s = session;
  const home = homedir();
  const addInitialFiles = (): boolean => (args.multi.get("file") ?? []).length === 0 || s.addFiles(args.multi.get("file")!);

  // ---------- modo -p / run / exec ----------
  if (print) {
    let code = 0;
    try {
      const stdin = await readStdin(s.profile.stdinMaxBytes);
      const prompt = mode.prompt ?? stdin;
      if (!prompt) { console.error('uso: neuroncode -p "pedido"   (ou envie o pedido por stdin)'); return 2; }
      if (!addInitialFiles()) return 1;
      const r = await s.turn(prompt, mode.prompt !== undefined && stdin ? { stdin } : {});
      const fmt = flagString(args, "output-format") ?? "text";
      if (fmt === "json") {
        process.stdout.write(JSON.stringify({ result: r.answer, stopped: r.stopped, steps: r.steps, toolCalls: r.toolCalls, usage: r.usage, changed: r.changed, agent: r.agent, model: s.modelId, session: r.conversationId, transcript: r.transcript, workspace: s.root, ...(r.error && { error: r.error }) }) + "\n");
      } else {
        process.stdout.write(r.answer.endsWith("\n") ? r.answer : r.answer + "\n");
        if (r.stopped === "error") console.error(`erro: ${r.error ?? "falha na geração"}`);
      }
      code = r.stopped === "done" ? 0 : 1;
    } finally { await s.close(); }
    return code;
  }

  // ---------- TUI em tela cheia ----------
  if (tui) {
    tui.attach(s);
    if (!args.flags.has("no-update-check")) {
      void checkForUpdate({ repo: s.cfg.updateRepo, installed: VERSION, useCache: true }).then((u) => {
        if (u && shouldNotify(u, loadState())) tui.note(`Atualização disponível: v${u.latest!.version} (instalada v${VERSION}). Rode: neuroncode update`, "warn");
      }).catch(() => undefined);
    }
    if (!addInitialFiles()) tui.note("Alguns anexos de --file não puderam ser carregados.", "warn");
    try { return await tui.run(); } finally { await s.close(); }
  }

  // ---------- modo interativo / pedido único com TTY ----------
  const th = (): string => s.cfg.theme;
  let busy = false;
  rl?.on("SIGINT", () => { if (busy) s.cancel(); else rl.close(); });
  if (!rl) process.on("SIGINT", () => s.cancel());

  const run = async (text: string): Promise<TurnResult> => {
    busy = true;
    try { return await s.turn(text); } finally { busy = false; }
  };
  const footer = (r: TurnResult): void => {
    process.stdout.write("\n"); // fecha a linha da resposta transmitida
    if (r.changed.length) console.log("\n" + paint.bold("Arquivos modificados:\n") + r.changed.map((f) => `  - ${f}`).join("\n"));
    if (r.transcript) console.log(paint.dim(`[conversa salva em ${r.transcript}]`));
    const t = s.tokensToday();
    console.log(paint.dim(`[tokens: ${r.usage.input} in / ${r.usage.output} out (${r.usage.estimated ? "estimado" : "runtime"}) | hoje: ${t.used}${t.limit ? "/" + t.limit : ""}]`));
  };

  const ctxLine = (): string => paint.dim(`[contexto: configurado ${s.ctx.configuredTokens} | nativo ${s.ctx.nativeTokens ?? "desconhecido"} | efetivo ${s.ctx.effectiveTokens}${s.ctx.clamped ? " (reduzido ao nativo)" : ""}] [workspace: ${s.root}${s.projectName ? ` (projeto ${s.projectName})` : ""} | pasta Neuron: ${s.layout.root}]`);
  let code = 0;
  try {
    if (!addInitialFiles() && mode.prompt !== undefined && !rl) return 1;
    // pedido único sem terminal interativo (scripts/CI): roda e sai
    if (mode.prompt !== undefined && !rl) {
      console.log(ctxLine());
      const r = await run(mode.prompt); footer(r);
      return r.stopped === "done" ? 0 : r.stopped === "quota" ? 0 : 1;
    }
    // aviso de atualização ANTES de qualquer tarefa; offline/erros são ignorados
    if (process.stdin.isTTY && !args.flags.has("no-update-check")) {
      const u = await checkForUpdate({ repo: s.cfg.updateRepo, installed: VERSION, useCache: true }).catch(() => null);
      if (u && shouldNotify(u, loadState())) {
        printUpdateBox(u);
        const a = ((await reader!.read("[1] Atualizar agora  [2] Lembrar depois  [3] Ignorar esta versão  (Enter = continuar)\n> ")) ?? "").trim();
        if (a) { const r = await applyChoice(a, u.latest!.version); if (r.installed) { console.log("Reinicie o comando para usar a nova versão."); return 0; } }
      }
    }
    const cols = process.stdout.columns ?? 100;
    const banner = (): string => renderBanner({ version: VERSION, model: s.modelId, agent: s.fullPower ? "full-power" : s.agentMode === "auto" ? "build" : s.agentMode, profile: s.profile.name, context: s.ctx.effectiveTokens, workspace: s.root, theme: th(), approval: s.approval, remote: s.remote }, { columns: cols, theme: th(), level: level(), ascii });
    console.log(banner());
    console.log(ctxLine());
    const io = { print: (t: string): void => console.log(t), setTheme: (_n: string): void => {}, about: (): string => banner() };

    if (mode.prompt !== undefined) { const r = await run(mode.prompt); footer(r); }
    const status = (): string => statusLine({ agent: s.fullPower ? "full-power" : s.agentMode === "auto" ? "build" : s.agentMode, model: s.modelId, context: s.ctx.effectiveTokens, workspace: s.root, profile: s.profile.name, theme: th() }, level(), home);
    for (;;) {
      const pf = promptPrefix(level(), th(), ascii);
      console.log(pf.top);
      const first = await reader!.read(pf.input);
      if (first === null) break; // fim da entrada
      let line = first.trim();
      while (line.endsWith("\\")) { const more = await reader!.read(`${pf.top.replace(/\x1b\[[0-9;]*m/g, "")} … `); line = line.slice(0, -1) + "\n" + (more ?? "").trim(); }
      console.log(paint.dim(status()));
      if (!line) continue;
      try {
        if (line.startsWith("!")) { const r = await s.executor.runUserCommand(line.slice(1).trim()); console.log(r.output); continue; }
        if (line.startsWith("#")) { console.log(s.memory.addNote(line.slice(1))); continue; }
        const sl = parseSlash(line);
        if (sl) {
          const cmd = findCommand(sl.name);
          if (!cmd) { console.log(`comando desconhecido: /${sl.name} (digite /help)`); continue; }
          if ((await cmd.run(s, sl.arg, io)) === "exit") break;
          continue;
        }
        footer(await run(line));
      } catch (e) { console.log(paint.red(`erro: ${(e as Error).message}`)); }
    }
  } catch { /* readline fechado (Ctrl+C/Ctrl+D) */ } finally {
    rl?.close();
    await s.close();
  }
  void CREATOR;
  return code;
}
