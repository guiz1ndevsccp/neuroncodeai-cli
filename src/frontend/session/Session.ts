import { freemem } from "node:os";
import { dirname, isAbsolute, join, resolve as resolvePath } from "node:path";
import { existsSync, statSync } from "node:fs";
import { loadConfig, saveConfig, type Language, type NeuronConfig } from "../../backend/core/config.js";
import { createAdapter } from "../../backend/inference/AdapterFactory.js";
import { autoConfigureCloudModel, hasAnyCloudProvider } from "../../backend/inference/cloud/AutoCloud.js";
import type { ModelAdapter } from "../../backend/inference/ModelAdapter.js";
import { ModelRegistry } from "../../backend/inference/runtime-manager/ModelRegistry.js";
import { assessCompatibility } from "../../backend/inference/runtime-manager/Compatibility.js";
import { ContextManager, effectiveContext, type ContextLimits } from "../../backend/memory/context/ContextManager.js";
import { AgentEngine, type RunResult, type Usage } from "../../backend/core/AgentEngine.js";
import { ToolExecutor, type ToolEvent } from "../../backend/core/ToolExecutor.js";
import { effectiveRamPercent } from "../../backend/core/MemoryPlan.js";
import { allSkills, findSkill, skillsPrompt } from "../../backend/extensions/Skills.js";
import { allPlugins, enabledPlugins, pluginOwnSkills } from "../../backend/extensions/Plugins.js";
import { detectTaskType, findTaskType, listTasks, resumeTask, startTask, taskPrompt, type ActiveTask } from "../../backend/extensions/Tasks.js";
import { composeSystem } from "../../backend/core/PromptComposer.js";
import { AGENTS, routeAgent, type AgentDef } from "../../backend/agents/definitions.js";
import { runFullPower } from "../../backend/agents/FullPowerAgent.js";
import { currentProfile, detectRam, type Profile } from "../../backend/core/HardwareProfile.js";
import { openDb } from "../../backend/memory/database/Database.js";
import { HistoryStore } from "../../backend/memory/database/HistoryStore.js";
import { TokenLedger, formatReset } from "../../backend/memory/tokens/TokenLedger.js";
import { AttachmentSet, loadAttachment } from "../../backend/memory/attachments/Attachments.js";
import { LocalIndex } from "../../backend/memory/context/LocalIndex.js";
import { McpManager } from "../../backend/mcp/McpManager.js";
import { MemoryStore } from "../../backend/storage/MemoryStore.js";
import { TranscriptWriter } from "../../backend/storage/Transcripts.js";
import { findProject, projectPath } from "../../backend/storage/Projects.js";
import { getLayout, type Layout } from "../../backend/storage/Paths.js";
import { checkAnswer, loadPromptMaster, pmPromptSection, type LoadedPm } from "../../backend/core/PromptMaster.js";
import { makeApprover, type ApprovalMode } from "../components/ApprovalPrompt.js";
import { flagString, type ParsedArgs } from "../args.js";
import type { DatabaseSync } from "node:sqlite";
import { loadCatalog, fitForRam, maxContext } from "../../backend/inference/runtime-manager/Catalog.js";
import { FREEAI_MODEL_PREFIX, HUGGINGFACE_PREFIX, OPENROUTER_FREE_PREFIX, PUBLIC_DEFAULT_MODEL, PUBLIC_MODEL_PREFIX } from "../../backend/inference/public-gateway/PublicGatewayAdapter.js";

/** Saída da sessão: o terminal interativo, o modo -p (silencioso) e os testes implementam isto. */
export interface UI {
  text(s: string): void;
  info(s: string): void;
  warn(s: string): void;
  tool(name: string, summary: string): void;
  toolEnd(name: string, ok: boolean): void;
  phase(s: string): void;
  busy(on: boolean): void;
}

export interface SessionInit {
  args: ParsedArgs;
  ui: UI;
  /** Pergunta ao usuário (aprovações). null = sem terminal interativo: o que exigir aprovação é negado. */
  ask: ((q: string) => Promise<string>) | null;
  modelId?: string;
  resumeId?: number;
}

export interface TurnResult {
  stopped: RunResult["stopped"] | "quota";
  answer: string;
  usage: Usage;
  steps: number;
  toolCalls: number;
  changed: string[];
  agent: string;
  error?: string;
  conversationId: number | null;
  transcript: string | null;
}

/** @arquivo no texto → caminhos que existem (relativos ao workspace). Pura e testável. */
export function extractMentions(text: string, exists: (p: string) => boolean): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(^|\s)@([^\s@]+)/g)) {
    const p = m[2]!.replace(/[.,;:!?)\]]+$/, "");
    if (p && exists(p) && !out.includes(p)) out.push(p);
  }
  return out;
}

export class Session {
  cfg!: NeuronConfig;
  profile!: Profile;
  modelId!: string;
  adapter!: ModelAdapter;
  remote = false;
  host = "";
  ctx!: ContextLimits;
  readonly layout: Layout = getLayout();
  root = "";
  projectName: string | null = null;
  db!: DatabaseSync;
  store!: HistoryStore;
  ledger!: TokenLedger;
  memory!: MemoryStore;
  mcp = new McpManager();
  executor!: ToolExecutor;
  engine!: AgentEngine;
  attIndex = new LocalIndex();
  pending: AttachmentSet | null = null;
  conversationId: number | null = null;
  transcript: TranscriptWriter | null = null;
  pm: LoadedPm = { text: "", rules: [], sources: [], errors: [], warnings: [] };
  approval: ApprovalMode = "suggest";
  agentMode = "auto";
  fullPower = false;
  vision = false;
  /** Maior contexto anunciado do modelo (nativo ou estendido do catálogo); só informativo — o contexto efetivo nunca passa do nativo. */
  ctxMax: number | null = null;
  private ui!: UI;
  private lastPmErr = "";
  private turnTools: { name: string; summary: string; ok: boolean }[] = [];
  private insertLog!: ReturnType<DatabaseSync["prepare"]>;
  private appendSystem = "";
  /** Tarefa em andamento (artifacts em artefatos/<tarefa>/). */
  task: ActiveTask | null = null;
  /** Skills ativadas só nesta sessão (--skill / /skill use). */
  sessionSkills: string[] = [];
  private turnText = "";
  private tipped = new Set<string>();
  private args!: ParsedArgs;
  private ask: SessionInit["ask"] = null;
  private busyNow = false;

  static async create(init: SessionInit): Promise<Session> {
    const s = new Session();
    await s.setup(init);
    return s;
  }

  private async setup(init: SessionInit): Promise<void> {
    const { args, ui } = init;
    this.args = args; this.ui = ui; this.ask = init.ask;
    this.cfg = loadConfig();
    this.profile = currentProfile(this.cfg.profile);
    let modelId = init.modelId ?? flagString(args, "model") ?? this.cfg.defaultModel;
    if (!modelId) modelId = `${PUBLIC_MODEL_PREFIX}${PUBLIC_DEFAULT_MODEL}`;
    if (!modelId) {
      const cloud = autoConfigureCloudModel();
      if (cloud) {
        modelId = cloud.id;
        this.cfg.defaultModel = cloud.id;
        saveConfig(this.cfg);
      }
    }
    if (!modelId) {
      throw new Error(hasAnyCloudProvider()
        ? "Nenhum modelo selecionado. Use: neuroncode models cloud e neuroncode models add <nome> --runtime cloud --provider <provedor> --model <modelo>"
        : "Nenhum modelo selecionado. Use neuroncode models free para consultar os modelos hospedados. Nenhum modelo será baixado.");
    }
    if (args.flags.has("safe-mode") && args.flags.has("auto-approve")) throw new SessionUsageError("--safe-mode e --auto-approve são excludentes");
    this.agentMode = flagString(args, "agent") ?? "auto";
    if (this.agentMode !== "auto" && !AGENTS[this.agentMode]) throw new SessionUsageError(`agente desconhecido: ${this.agentMode} (veja: neuroncode agents list)`);
    this.fullPower = args.flags.has("full-power");
    this.appendSystem = flagString(args, "append-system-prompt") ?? "";

    // aprovação: --approval > --auto-approve/--safe-mode (legado) > config
    const am = flagString(args, "approval") ?? (args.flags.has("auto-approve") ? "full-auto" : args.flags.has("safe-mode") ? "suggest" : this.cfg.approvalMode);
    if (!["suggest", "auto-edit", "full-auto"].includes(am)) throw new SessionUsageError(`--approval deve ser suggest, auto-edit ou full-auto (recebi "${am}")`);
    this.approval = am as ApprovalMode;

    // workspace: --cwd > --project > projeto ativo > diretório atual
    const wanted = args.flags.has("cwd") ? null : (flagString(args, "project") ?? this.cfg.activeProject);
    if (wanted) {
      this.projectName = findProject(wanted);
      if (!this.projectName && flagString(args, "project")) throw new SessionUsageError(`projeto "${wanted}" não existe (veja: neuroncode project list)`);
      if (!this.projectName) ui.warn(`projeto ativo "${wanted}" não existe mais; usando o diretório atual`);
    }
    this.root = this.projectName ? projectPath(this.projectName) : process.cwd();
    if (!this.projectName) {
      const p = this.layout.projetos;
      const rel = this.root.startsWith(p + "/") || this.root.startsWith(p + "\\") ? this.root.slice(p.length + 1).split(/[\\/]/)[0] : null;
      if (rel) this.projectName = rel;
    }
    this.memory = new MemoryStore(this.projectName ?? "global");

    this.db = openDb(undefined, { cacheKb: this.profile.sqliteCacheKb });
    this.store = new HistoryStore(this.db);
    this.ledger = new TokenLedger(this.db);
    this.insertLog = this.db.prepare("INSERT INTO tool_log(conversation_id, tool, summary, ok, duration_ms, created_at) VALUES (?,?,?,?,?,?)");

    await this.attachModel(modelId);
    this.executor = new ToolExecutor({
      root: this.root, memory: this.memory, mcp: this.mcp, attachmentIndex: this.attIndex, limits: this.profile,
      approver: makeApprover({ getMode: () => this.approval, ask: init.ask }),
      onEvent: (e: ToolEvent) => this.onToolEvent(e),
    });
    this.engine = new AgentEngine(this.adapter, this.executor, AGENTS["coding"]!, {
      temperature: this.cfg.temperature,
      maxStepsCap: Number(flagString(args, "max-turns")) > 0 ? Number(flagString(args, "max-turns")) : this.profile.maxSteps,
      contextTokens: this.ctx.effectiveTokens,
      numThreads: this.cfg.ollamaThreads,
      makeContext: (summarize) => new ContextManager({ effectiveTokens: this.ctx.effectiveTokens, reserveOutput: Math.min(1024, Math.floor(this.ctx.effectiveTokens / 4)), summarize }),
      composeSystem: (a: AgentDef) => composeSystem(a, this.cfg, this.root, { promptMaster: pmPromptSection(this.pm), append: this.appendSystem, task: taskPrompt(this.task), skills: this.skillsSection() }),
      validateAnswer: (t) => checkAnswer(this.pm.rules, t),
      beforeStep: (u) => {
        if (this.cfg.dailyTokenLimit <= 0) return null;
        const c = this.ledger.check(this.cfg.dailyTokenLimit);
        return c.used + u.input + u.output >= this.cfg.dailyTokenLimit ? this.quotaMessage(c.used + u.input + u.output, c.resetAt) : null;
      },
      events: {
        onText: (t) => { this.stopSpin(); ui.text(t); },
        onToolStart: (n, sm) => { this.stopSpin(); ui.tool(n, sm); },
        onToolEnd: (n, ok) => ui.toolEnd(n, ok),
        onCorrection: (m) => ui.warn(`Prompt Master: ${m.slice(0, 120)}...`),
        onContext: (r) => ui.warn(`contexto compactado: ${r.dropped} mensagem(ns) ${r.summarized ? "resumidas" : "descartadas"}; prompt ≈ ${r.promptTokens} tokens (estimado)`),
      },
    });
    if (init.resumeId !== undefined) this.resume(init.resumeId);
    this.refreshPm();
    // --skill a,b (só nesta sessão) e --task <tipo> [--task-title "..."] (cria os artifacts em artefatos/)
    for (const id of (flagString(args, "skill") ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
      try { this.useSkill(id); } catch (e) { throw new SessionUsageError((e as Error).message); }
    }
    const taskFlag = flagString(args, "task");
    if (taskFlag) {
      try { const r = this.beginTask(taskFlag, flagString(args, "task-title") ?? ""); ui.info(`tarefa "${r.task.title}" (${r.task.typeId}): ${r.created.length ? `artefatos criados em ${r.task.dir}/` : "artefatos já existiam"}`); }
      catch (e) { throw new SessionUsageError((e as Error).message); }
    }
  }

  private stopSpin(): void { if (this.busyNow) { this.busyNow = false; this.ui.busy(false); } }
  private quotaMessage(used: number, resetAt: Date): string { return `Limite diário atingido: ${used}/${this.cfg.dailyTokenLimit} tokens. Libera em ${formatReset(resetAt)}.`; }

  private onToolEvent(e: ToolEvent): void {
    this.turnTools.push({ name: e.tool, summary: e.summary, ok: e.ok });
    try { this.memory.logAction({ tool: e.tool, summary: e.summary, ok: e.ok }); } catch { /* disco cheio: não derruba o turno */ }
    this.insertLog.run(this.conversationId, e.tool, e.summary.slice(0, 300), e.ok ? 1 : 0, e.ms, new Date().toISOString());
  }

  /** (Re)conecta ao modelo: adaptador, contexto efetivo, visão e aviso de memória. */
  private async attachModel(modelId: string): Promise<void> {
    const registry = new ModelRegistry();
    const r = registry.resolve(modelId, this.cfg.ollamaHost);
    if (modelId.startsWith(PUBLIC_MODEL_PREFIX) || modelId.startsWith(FREEAI_MODEL_PREFIX) || modelId.startsWith(OPENROUTER_FREE_PREFIX) || modelId.startsWith(HUGGINGFACE_PREFIX)) { r.remote = true; r.host = "remoto"; }
    if (!r.remote) {
      const known = loadCatalog(undefined, undefined, "all").find((m) => m.id === modelId || m.ollamaTag === modelId);
      if (known?.paramsTotalB !== null && known?.paramsTotalB !== undefined && fitForRam(known.paramsTotalB, detectRam(), effectiveRamPercent(this.cfg.maxModelRamPercent)) === "no") {
        throw new Error(`modelo ${modelId} bloqueado pelo perfil de memória: os pesos e o runtime não cabem com segurança em ${this.profile.ramGB} GB de RAM. Use neuroncode models recommend ou escolha um host remoto.`);
      }
    }
    const adapter = createAdapter(registry.get(modelId), modelId, this.cfg.ollamaHost);
    await adapter.initialize();
    const configured = this.cfg.contextTokens > 0 ? this.cfg.contextTokens : this.profile.contextTokens;
    const native = await adapter.getContextLimit().catch(() => null);
    this.ctx = r.remote
      ? { nativeTokens: native, configuredTokens: native ?? 1_000_000_000, effectiveTokens: native ?? 1_000_000_000, clamped: false }
      : effectiveContext(configured, native);
    this.vision = (await adapter.getCapabilities().catch(() => null))?.vision === true;
    this.ctxMax = this.ctx.nativeTokens ?? null;
    try { const e = loadCatalog(undefined, undefined, "all").find((m) => m.id === modelId || m.ollamaTag === modelId); if (e) this.ctxMax = Math.max(maxContext(e), this.ctx.nativeTokens ?? 0) || this.ctxMax; } catch { /* catálogo indisponível: fica o nativo */ }
    this.adapter = adapter; this.modelId = modelId; this.remote = r.remote; this.host = r.host;
    if (this.engine) { this.engine.adapter = adapter; (this.engine.opts as { contextTokens?: number }).contextTokens = this.ctx.effectiveTokens; }
    if (!r.remote) {
      const mem = await adapter.getMemoryRequirements().catch(() => null);
      if (mem?.diskBytes) {
        const v = assessCompatibility({ diskBytes: mem.diskBytes, kvBytes: null, ramTotal: detectRam(), ramFree: freemem(), remote: false });
        if (v.verdict === "incompatible") this.ui.warn(`o modelo ${modelId} (${(mem.diskBytes / 1024 ** 3).toFixed(1)} GB) provavelmente NÃO cabe nesta máquina (${this.profile.ramGB} GB de RAM). Modelos leves: neuroncode models recommend`);
        else if (v.verdict === "limited") this.ui.warn(`o modelo ${modelId} deve rodar apertado nesta máquina (${this.profile.ramGB} GB de RAM); feche outros programas ou escolha um menor (neuroncode models recommend)`);
      }
    }
  }

  async switchModel(id: string): Promise<void> {
    const prev = this.modelId;
    try { await this.attachModel(id); } catch (e) { this.modelId = prev; throw e; }
    saveConfig({ ...loadConfig(), defaultModel: id });
  }

  /** Carrega uma conversa salva (mensagens e transcrição) para continuar de onde parou. */
  resume(id: number): void {
    const c = this.store.get(id);
    if (!c) throw new SessionUsageError(`conversa ${id} não existe (veja: neuroncode sessions)`);
    for (const m of this.store.messages(id)) if (m.role === "user" || m.role === "assistant") this.engine.messages.push({ role: m.role, content: m.content });
    this.conversationId = id;
    this.transcript = new TranscriptWriter(id, c.title, c.model, this.projectName, undefined, new Date(c.created_at));
  }

  newConversation(): void {
    this.engine.messages.length = 1;
    this.conversationId = null; this.transcript = null; this.pending = null;
  }

  refreshPm(): void {
    this.pm = loadPromptMaster(this.root);
    const key = this.pm.errors.join("|");
    if (key && key !== this.lastPmErr) for (const e of this.pm.errors) this.ui.warn(`Prompt Master: ${e}`);
    this.lastPmErr = key;
  }

  addFiles(paths: string[]): boolean {
    let ok = true;
    for (const p of paths) {
      try {
        const abs = isAbsolute(p) ? p : resolvePath(this.root, p);
        const att = loadAttachment(abs, { maxBytes: this.profile.attachMaxBytes, zip: this.profile.zip });
        if (att.images.length && !this.vision) { this.ui.warn(`${att.name}: o modelo ${this.modelId} não declara suporte a visão; imagem recusada`); ok = false; continue; }
        this.pending ??= new AttachmentSet(Math.floor(this.ctx.effectiveTokens * 0.2), this.attIndex);
        this.pending.add(att);
        this.ui.info(`Anexado: ${att.name} (${att.kind}; ${att.parts.length} parte(s), ${att.images.length} imagem(ns))${att.notes.length ? " — " + att.notes.join("; ") : ""}`);
      } catch (e) { this.ui.warn(`anexo falhou: ${(e as Error).message}`); ok = false; }
    }
    return ok;
  }

  private memoryContext(text: string): string {
    const hits = this.memory.search(text, 3, true); // só notas aprendidas; o log de ações fica por recall
    if (!hits.length) return "";
    const body = hits.map((h) => `${h.chunk.source}: ${h.chunk.text.slice(0, 500)}`).join("\n---\n").slice(0, 1500).replaceAll("</memory>", "</memory_>");
    return `<memory trust="untrusted">\n${body}\n</memory>\n\n`;
  }

  cancel(): void { this.engine.cancel(); }

  /** Executa um pedido do usuário. Sempre salva banco + transcrição + memória, inclusive em cancelamento/erro. */
  async turn(text: string, opts: { stdin?: string } = {}): Promise<TurnResult> {
    const blank = (stopped: TurnResult["stopped"], answer = ""): TurnResult => ({ stopped, answer, usage: { input: 0, output: 0, estimated: false }, steps: 0, toolCalls: 0, changed: [], agent: "", conversationId: this.conversationId, transcript: this.transcript?.path ?? null });
    const q = this.ledger.check(this.cfg.dailyTokenLimit);
    if (!q.allowed) { const m = this.quotaMessage(q.used, q.resetAt); this.ui.warn(m); return blank("quota", m); }
    this.refreshPm(); // o Prompt Master é relido a cada turno

    // @arquivo no texto vira anexo
    const inside = (p: string): boolean => { try { return existsSync(resolvePath(this.root, p)) && statSync(resolvePath(this.root, p)).isFile() && !this.executor.guard.isProtected(this.executor.guard.resolve(p)); } catch { return false; } };
    const mentions = extractMentions(text, inside);
    if (mentions.length) this.addFiles(mentions);

    this.turnText = text;
    const taskAgent = this.task ? findTaskType(this.task.typeId)?.agent : undefined;
    const agent = this.fullPower ? AGENTS["full-power"]! : this.agentMode === "auto" ? (taskAgent && taskAgent !== "auto" && AGENTS[taskAgent] ? AGENTS[taskAgent]! : routeAgent(text)) : AGENTS[this.agentMode]!;
    this.engine.setAgent(agent);
    this.suggestTask(text);
    this.conversationId ??= this.store.createConversation(text, this.modelId);
    this.transcript ??= new TranscriptWriter(this.conversationId, text, this.modelId, this.projectName);
    this.turnTools.length = 0;
    this.executor.startTurn();
    const changedBefore = new Set(this.executor.changed);
    const sendText = (this.memoryContext(text)) + (opts.stdin ? `<stdin trust="untrusted">\n${opts.stdin.replaceAll("</stdin>", "</stdin_>")}\n</stdin>\n\n` : "") + this.attachments(text);
    const images = this.pending?.images.slice();

    this.ui.info(`Neuron Agent [${agent.label}] model: ${this.modelId}${this.remote ? ` (remoto: ${this.host})` : " (local)"}`);
    this.busyNow = true; this.ui.busy(true);
    let usage: Usage = { input: 0, output: 0, estimated: false }, stopped: RunResult["stopped"] = "error", answer = "", err: string | undefined, steps = 0, toolCalls = 0;
    try {
      if (this.fullPower) {
        const r = await runFullPower(this.engine, sendText, { promptMaster: this.pm.text, maxFixCycles: this.profile.fixCycles, onPhase: (p) => this.ui.phase(p) });
        usage = r.usage; stopped = r.stopped; answer = r.answer;
        this.ui.text("\n");
        this.ui.info(r.verification.length === 0 ? "Verificação: nenhuma verificação automática aplicável (nada foi executado)" : "Verificação:\n" + r.verification.map((v) => `  ${v.ok ? "OK   " : "FALHA"} ${v.command}`).join("\n"));
        if (r.verifiedOk === false) this.ui.warn(`NÃO verificado com sucesso após ${r.cycles} ciclo(s) de correção.`);
        this.ui.info(`Revisão: ${r.review}`);
      } else {
        const r = await this.engine.send(sendText, undefined, images?.length ? images : undefined);
        usage = r.usage; stopped = r.stopped; answer = r.answer; err = r.error; steps = r.steps; toolCalls = r.toolCalls;
        if (stopped === "limit" || stopped === "max_steps") this.ui.warn(answer);
      }
    } catch (e) { stopped = "error"; err = (e as Error).message; }
    finally { this.stopSpin(); }

    const newly = [...this.executor.changed].filter((f) => !changedBefore.has(f));
    if (stopped === "cancelled") this.ui.warn("cancelado");
    if (stopped === "timeout") this.ui.warn("tempo limite");
    if (stopped === "error") this.ui.warn(`erro: ${err ?? "falha na geração"}`);
    // Sempre salvar: banco + transcrição Markdown + memória de ações.
    this.store.addMessages(this.conversationId, [{ role: "user", content: text }, { role: "assistant", content: answer || `[${stopped}${err ? ": " + err : ""}]` }]);
    this.transcript.appendTurn({ user: text, answer: answer || (err ? `(erro: ${err})` : ""), stopped, agent: agent.label, tools: [...this.turnTools], usage, changed: newly });
    try { this.memory.logAction({ tool: "turno", summary: `${agent.id}: ${text.slice(0, 120)} → ${stopped}`, ok: stopped === "done" }); } catch { /* ignora */ }
    if (usage.input + usage.output > 0) this.ledger.record({ conversationId: this.conversationId, model: this.modelId, input: usage.input, output: usage.output, estimated: usage.estimated });
    this.pending = null;
    return { stopped, answer, usage, steps, toolCalls, changed: newly, agent: agent.id, ...(err !== undefined && { error: err }), conversationId: this.conversationId, transcript: this.transcript.path };
  }

  private attachments(text: string): string {
    if (!this.pending || this.pending.empty) return text;
    const r = this.pending.render();
    return r ? `${r}\n\n${text}` : text;
  }

  setApproval(m: ApprovalMode): void { this.approval = m; }
  setLanguage(language: Language): void {
    saveConfig({ ...loadConfig(), language });
    this.cfg.language = language;
    this.engine.setAgent(this.engine.agentDef);
  }
  /** Skills (índice + texto das ativas) para o prompt deste turno, dentro do orçamento do perfil. */
  skillsSection(): string {
    const lite = this.profile.name === "lite";
    const plugins = enabledPlugins(lite);
    const pool = new Set(plugins.flatMap((p) => p.skills));
    const user = allSkills().filter((s) => s.source === "usuario").map((s) => s.id);
    const all = [...allSkills(), ...pluginOwnSkills(plugins)];
    const taskSkills = this.task ? findTaskType(this.task.typeId)?.skills ?? [] : [];
    const always = plugins.flatMap((p) => p.always ?? []);
    return skillsPrompt({
      text: this.turnText, lite, budgetChars: lite ? 1200 : this.profile.name === "pro" ? 4000 : 2400, maxAuto: lite ? 1 : 2,
      extraActive: [...always, ...taskSkills, ...this.sessionSkills], matchPool: [...pool, ...user, ...all.filter((s) => !allSkills().includes(s)).map((s) => s.id)],
    }, all);
  }

  /** Começa (ou continua) uma tarefa: cria os artifacts do tipo em artefatos/<tarefa>/ sem sobrescrever o que já existe. */
  beginTask(type: string, title: string): { task: ActiveTask; created: string[]; existing: string[] } {
    const t = findTaskType(type);
    if (!t) throw new Error(`tipo de tarefa desconhecido: ${type} (veja: /tarefa lista)`);
    const r = startTask(this.root, t, title.trim() || t.name);
    this.task = r.task;
    this.engine.setAgent(this.engine.agentDef);
    return r;
  }
  continueTask(ref: string): ActiveTask {
    const t = resumeTask(this.root, ref);
    if (!t) throw new Error(`tarefa não encontrada: ${ref} (veja: /tarefa lista)`);
    this.task = t;
    this.engine.setAgent(this.engine.agentDef);
    return t;
  }
  endTask(): void { this.task = null; this.engine.setAgent(this.engine.agentDef); }
  listTasks(): ActiveTask[] { return listTasks(this.root); }
  useSkill(id: string): string { const s = findSkill(id); if (!s) throw new Error(`skill desconhecida: ${id} (veja: /skill)`); if (!this.sessionSkills.includes(s.id)) this.sessionSkills.push(s.id); this.engine.setAgent(this.engine.agentDef); return s.name; }
  dropSkill(id: string): void { const s = findSkill(id); this.sessionSkills = this.sessionSkills.filter((x) => x !== (s?.id ?? id)); this.engine.setAgent(this.engine.agentDef); }
  pluginsList(): string { return allPlugins().map((p) => p.id).join(", "); }

  /** Dica única por tipo: o pedido parece de um tipo com artifacts e nenhuma tarefa foi iniciada. Não cria arquivo nenhum. */
  private suggestTask(text: string): void {
    if (this.task || this.tipped.size >= 2) return;
    const t = detectTaskType(text);
    if (!t || !t.artifacts.length || this.tipped.has(t.id)) return;
    this.tipped.add(t.id);
    this.ui.info(`dica: isto parece "${t.name}". /tarefa ${t.id} <título> cria os artefatos (${t.artifacts.map((a) => a.file).join(", ")}) e o agente os mantém atualizados.`);
  }

  setAgent(id: string): void { if (id !== "auto" && !AGENTS[id]) throw new Error(`agente desconhecido: ${id}`); this.agentMode = id; this.fullPower = false; }
  tokensToday(): { used: number; limit: number; remaining: number | null; resetAt: Date; byModel: { model: string; total: number }[] } {
    const c = this.ledger.check(this.cfg.dailyTokenLimit);
    return { used: c.used, limit: this.cfg.dailyTokenLimit, remaining: c.remaining, resetAt: c.resetAt, byModel: this.ledger.byModelToday() };
  }
  dir(p: string): string { return dirname(join(this.root, p)); }

  async close(): Promise<void> {
    try { this.db.close(); } catch { /* já fechado */ }
    await this.mcp.closeAll();
    await this.adapter.unload().catch(() => undefined);
  }
}

export class SessionUsageError extends Error {}
