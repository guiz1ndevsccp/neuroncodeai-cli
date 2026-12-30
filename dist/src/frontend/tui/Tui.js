/** Interface interativa em tela cheia (estilo OpenCode): fundo preto, chat em blocos, caixa de entrada e prévia dos comandos ao digitar "/". */
import { homedir } from "node:os";
import { estimateTokens } from "../../backend/memory/tokens/TokenLedger.js";
import { findCommand, parseSlash } from "../session/SlashCommands.js";
import { CREATOR } from "../terminal/Branding.js";
import { stripAnsi } from "./Ansi.js";
import { KeyParser } from "./Keys.js";
import { exactSlashTakesNoArgs, fileMenu, slashMenu } from "./Menus.js";
import { renderFrame } from "./Render.js";
const TIPS = [
    "Digite / para ver a prévia de todos os comandos",
    "Use @arquivo para anexar um arquivo ao pedido (Tab completa)",
    "!npm test executa um comando permitido sem passar pelo modelo",
    "#nota salva uma memória do projeto",
    "/plan deixa o agente em modo somente leitura; /build volta a implementar",
    "/undo desfaz as alterações de arquivo do último turno",
    "/compact resume o histórico para liberar contexto",
    "Termine a linha com \\ (ou use alt+enter) para escrever em várias linhas",
];
const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?2004h\x1b[?1000h\x1b[?1006h\x1b[5 q\x1b]0;Neuron Code\x07\x1b[2J";
const LEAVE = "\x1b[?1006l\x1b[?1000l\x1b[?2004l\x1b[?7h\x1b[0 q\x1b[?25h\x1b[0m\x1b[?1049l";
export class TuiHost {
    opts;
    blocks = [];
    input = "";
    cursor = 0;
    menu = [];
    menuSel = 0;
    menuTitle = "";
    menuKind = null;
    menuFrag = "";
    dismissedFor = null;
    history = [];
    histIdx = -1;
    draft = "";
    scroll = 0;
    maxScroll = 0;
    pageRows = 10;
    lastTotal = 0;
    busy = null;
    timer = null;
    askLabel = null;
    askResolve = null;
    hint = null;
    hintTimer = null;
    exitArmed = false;
    session = null;
    status = { agent: "build", model: null, ctxEffective: null, ctxMax: null, ctxUsed: 0, workspace: process.cwd(), tokensToday: 0, remote: false };
    active = false;
    working = false;
    done = null;
    prev = [];
    prevSize = "";
    scheduled = false;
    parser = new KeyParser();
    escTimer = null;
    fatal = null;
    tip = TIPS[Math.floor(Date.now() / 86_400_000) % TIPS.length];
    assistantOpen = false;
    turnStart = 0;
    constructor(opts) {
        this.opts = opts;
    }
    // ---------- integração com a Session ----------
    ui = {
        text: (s) => {
            if (this.busy)
                this.busy.label = "respondendo…";
            const last = this.blocks[this.blocks.length - 1];
            if (this.assistantOpen && last?.kind === "assistant")
                last.text += s;
            else {
                this.blocks.push({ kind: "assistant", text: s });
                this.assistantOpen = true;
            }
            this.schedule();
        },
        info: (s) => { if (s.startsWith("Neuron Agent ["))
            return; this.note(s, "dim"); },
        warn: (s) => this.note(s, s === "cancelado" ? "dim" : "warn"),
        tool: (name, summary) => { this.assistantOpen = false; if (this.busy)
            this.busy.label = `executando ${name}…`; this.blocks.push({ kind: "tool", name, summary, status: "run" }); this.schedule(); },
        toolEnd: (name, ok) => {
            for (let i = this.blocks.length - 1; i >= 0; i--) {
                const b = this.blocks[i];
                if (b.kind === "tool" && b.name === name && b.status === "run") {
                    b.status = ok ? "ok" : "fail";
                    break;
                }
            }
            if (this.busy)
                this.busy.label = "pensando…";
            this.schedule();
        },
        phase: (p) => { this.assistantOpen = false; this.blocks.push({ kind: "phase", text: p }); this.schedule(); },
        busy: () => { },
    };
    ask = (q) => {
        const lines = stripAnsi(q).trim().split("\n");
        const label = (lines.pop() ?? "Aprovar? [s/N]").trim();
        if (lines.length)
            this.blocks.push({ kind: "note", tone: "warn", text: lines.join("\n") });
        this.assistantOpen = false;
        this.askLabel = label;
        this.input = "";
        this.cursor = 0;
        this.updateMenu();
        this.schedule();
        return new Promise((res) => { this.askResolve = res; });
    };
    attach(s) { this.session = s; this.refreshStatus(); }
    note(text, tone = "dim") { this.assistantOpen = false; this.blocks.push({ kind: "note", text, tone }); this.schedule(); }
    refreshStatus() {
        const s = this.session;
        if (!s)
            return;
        let used = 0;
        try {
            used = s.engine.messages.reduce((a, m) => a + estimateTokens(m.content) + 4, 0);
        }
        catch { /* ignora */ }
        this.status = { agent: s.fullPower ? "full-power" : s.agentMode === "auto" ? "build" : s.agentMode, model: s.modelId, ctxEffective: s.ctx.effectiveTokens, ctxMax: s.ctxMax ?? s.ctx.nativeTokens, ctxUsed: used, workspace: s.root, tokensToday: s.tokensToday().used, remote: s.remote };
    }
    // ---------- ciclo de vida ----------
    run() {
        const out = process.stdout, inp = process.stdin;
        return new Promise((resolve) => {
            this.done = resolve;
            const leave = () => { if (!this.active)
                return; this.active = false; try {
                inp.setRawMode(false);
            }
            catch { /* ignora */ } out.write(LEAVE); };
            process.once("exit", leave);
            this.active = true;
            out.write(ENTER);
            inp.setRawMode(true);
            inp.setEncoding("utf8");
            inp.resume();
            inp.on("data", (d) => this.onData(d));
            out.on("resize", () => { this.prev = []; this.schedule(); });
            this.draw();
            if (this.opts.initialPrompt)
                void this.submitText(this.opts.initialPrompt);
        }).finally(() => {
            if (this.timer)
                clearInterval(this.timer);
            try {
                process.stdin.setRawMode(false);
            }
            catch { /* ignora */ }
            process.stdin.pause();
            process.stdin.removeAllListeners("data");
            process.stdout.removeAllListeners("resize");
            if (this.active) {
                this.active = false;
                process.stdout.write(LEAVE);
            }
            if (this.fatal)
                console.error(`erro na interface: ${this.fatal.stack ?? this.fatal.message}`);
        });
    }
    finish(code = 0) { this.done?.(code); this.done = null; }
    // ---------- desenho ----------
    schedule() { if (this.scheduled || !this.active)
        return; this.scheduled = true; setTimeout(() => { this.scheduled = false; this.draw(); }, 12); }
    view() {
        return { blocks: this.blocks, input: this.input, cursor: this.cursor, menu: this.menu, menuSel: this.menuSel, menuTitle: this.menuTitle, busy: this.busy, askLabel: this.askLabel, scroll: this.scroll, status: this.status, theme: this.session?.cfg.theme ?? "newyear", version: `v${this.opts.version}`, hint: this.hint, tip: this.tip, now: Date.now(), home: homedir() };
    }
    draw() {
        if (!this.active)
            return;
        const cols = process.stdout.columns || 100, rows = process.stdout.rows || 30;
        let f;
        try {
            f = renderFrame(this.view(), cols, rows, this.opts.level);
        }
        catch (e) {
            this.fatal = e;
            this.finish(1);
            return;
        }
        if (this.scroll > 0 && f.total > this.lastTotal) {
            this.scroll += f.total - this.lastTotal;
        }
        this.lastTotal = f.total;
        this.maxScroll = f.maxScroll;
        this.pageRows = f.pageRows;
        const size = `${cols}x${rows}`;
        let buf = "\x1b[?25l";
        if (size !== this.prevSize) {
            buf += "\x1b[2J";
            this.prev = [];
            this.prevSize = size;
        }
        for (let i = 0; i < f.lines.length; i++)
            if (f.lines[i] !== this.prev[i])
                buf += `\x1b[${i + 1};1H${f.lines[i]}`;
        this.prev = f.lines;
        const showCursor = f.cursor && (!this.busy || this.askLabel);
        if (showCursor)
            buf += `\x1b[${f.cursor.row};${f.cursor.col}H\x1b[?25h`;
        process.stdout.write(buf);
    }
    flash(msg, ms = 2200) { this.hint = msg; if (this.hintTimer)
        clearTimeout(this.hintTimer); this.hintTimer = setTimeout(() => { this.hint = null; this.schedule(); }, ms); this.schedule(); }
    // ---------- teclado ----------
    onData(d) {
        if (this.escTimer) {
            clearTimeout(this.escTimer);
            this.escTimer = null;
        }
        for (const k of this.parser.feed(d))
            this.onKey(k);
        if (this.parser.pendingEscape)
            this.escTimer = setTimeout(() => { for (const k of this.parser.flushEscape())
                this.onKey(k); this.schedule(); }, 45);
        this.schedule();
    }
    onKey(k) {
        // aprovação pendente
        if (this.askResolve) {
            const answer = (a) => { const r = this.askResolve; this.askResolve = null; this.askLabel = null; this.input = ""; this.cursor = 0; this.note(/^(s|y|sim|yes)$/i.test(a.trim()) ? "aprovado" : "negado", /^(s|y|sim|yes)$/i.test(a.trim()) ? "ok" : "warn"); r(a); };
            if (k.name === "escape" || (k.ctrl && k.name === "c")) {
                if (k.name === "c")
                    this.session?.cancel();
                answer("n");
                return;
            }
            if (k.name === "text" && !this.input && k.text && /^[sSyYnN]$/.test(k.text)) {
                answer(k.text);
                return;
            }
            if (k.name === "enter" && !k.alt) {
                answer(this.input || "n");
                return;
            }
        }
        else if (this.working) {
            if (k.name === "escape" || (k.ctrl && k.name === "c")) {
                this.session?.cancel();
                this.flash("cancelando…");
                return;
            }
            if (this.scrollKey(k))
                return;
            return;
        }
        if (this.scrollKey(k))
            return;
        const menuOpen = this.menu.length > 0 && !this.askResolve;
        if (menuOpen) {
            if (k.name === "up") {
                this.menuSel = (this.menuSel - 1 + this.menu.length) % this.menu.length;
                return;
            }
            if (k.name === "down") {
                this.menuSel = (this.menuSel + 1) % this.menu.length;
                return;
            }
            if (k.name === "tab" || (k.name === "enter" && !k.alt)) {
                this.applyMenu(k.name === "enter");
                return;
            }
            if (k.name === "escape") {
                this.dismissedFor = this.input;
                this.updateMenu();
                return;
            }
        }
        if (k.ctrl) {
            switch (k.name) {
                case "c":
                    if (this.input) {
                        this.setInput("", 0);
                        this.exitArmed = false;
                        return;
                    }
                    if (this.exitArmed) {
                        this.finish(0);
                        return;
                    }
                    this.exitArmed = true;
                    this.flash("pressione ctrl+c de novo para sair", 2000);
                    setTimeout(() => { this.exitArmed = false; }, 2000);
                    return;
                case "d":
                    if (!this.input)
                        this.finish(0);
                    else
                        this.del();
                    return;
                case "a":
                    this.cursor = this.lineStart();
                    return;
                case "e":
                    this.cursor = this.lineEnd();
                    return;
                case "u":
                    this.setInput(this.input.slice(this.lineStart2()), 0, this.cursor, true);
                    return;
                case "k":
                    this.setInput(this.input.slice(0, this.cursor) + this.input.slice(this.lineEnd()), this.cursor);
                    return;
                case "w": {
                    const m = /\S*\s*$/.exec(this.input.slice(0, this.cursor));
                    const n = m ? m[0].length : 0;
                    this.setInput(this.input.slice(0, this.cursor - n) + this.input.slice(this.cursor), this.cursor - n);
                    return;
                }
                case "l":
                    this.prev = [];
                    return;
                case "j":
                    this.insert("\n");
                    return;
                case "left":
                    this.cursor = this.wordLeft();
                    return;
                case "right":
                    this.cursor = this.wordRight();
                    return;
                default: return;
            }
        }
        switch (k.name) {
            case "enter":
                if (k.alt) {
                    this.insert("\n");
                    return;
                }
                void this.submit();
                return;
            case "backspace":
                if (this.cursor > 0) {
                    const n = k.alt ? this.cursor - this.wordLeft() : 1;
                    this.setInput(this.input.slice(0, this.cursor - n) + this.input.slice(this.cursor), this.cursor - n);
                }
                return;
            case "delete":
                this.del();
                return;
            case "left":
                this.cursor = Math.max(0, this.cursor - 1);
                return;
            case "right":
                this.cursor = Math.min(this.input.length, this.cursor + 1);
                return;
            case "home":
                this.cursor = this.lineStart();
                return;
            case "end":
                if (this.scroll > 0)
                    this.scroll = 0;
                else
                    this.cursor = this.lineEnd();
                return;
            case "up":
                this.historyMove(-1);
                return;
            case "down":
                this.historyMove(1);
                return;
            case "tab": return;
            case "escape":
                if (this.input)
                    this.setInput("", 0);
                return;
            case "paste":
                if (k.text)
                    this.insert(k.text);
                return;
            case "text":
                if (k.text)
                    this.insert(k.text);
                return;
            default: if (k.alt && k.text && k.name !== "enter")
                return;
        }
    }
    scrollKey(k) {
        const clamp = (n) => Math.max(0, Math.min(this.maxScroll, n));
        if (k.name === "pgup") {
            this.scroll = clamp(this.scroll + this.pageRows);
            return true;
        }
        if (k.name === "pgdn") {
            this.scroll = clamp(this.scroll - this.pageRows);
            return true;
        }
        if (k.name === "wheel-up") {
            this.scroll = clamp(this.scroll + 3);
            return true;
        }
        if (k.name === "wheel-down") {
            this.scroll = clamp(this.scroll - 3);
            return true;
        }
        return false;
    }
    // ---------- edição ----------
    setInput(s, cur, _from, _kill) { this.input = s; this.cursor = Math.max(0, Math.min(s.length, cur)); this.histIdx = -1; this.dismissedFor = null; this.menuSel = 0; this.updateMenu(); }
    insert(t) { this.setInput(this.input.slice(0, this.cursor) + t + this.input.slice(this.cursor), this.cursor + t.length); }
    del() { if (this.cursor < this.input.length)
        this.setInput(this.input.slice(0, this.cursor) + this.input.slice(this.cursor + 1), this.cursor); }
    lineStart() { return this.input.lastIndexOf("\n", this.cursor - 1) + 1; }
    lineStart2() { return this.cursor; }
    lineEnd() { const i = this.input.indexOf("\n", this.cursor); return i < 0 ? this.input.length : i; }
    wordLeft() { const m = /\S*\s*$/.exec(this.input.slice(0, this.cursor)); return this.cursor - (m ? m[0].length : 0); }
    wordRight() { const m = /^\s*\S*/.exec(this.input.slice(this.cursor)); return this.cursor + (m ? m[0].length : 0); }
    historyMove(dir) {
        if (this.input.includes("\n") && this.histIdx === -1)
            return;
        if (!this.history.length)
            return;
        if (this.histIdx === -1) {
            if (dir === 1)
                return;
            this.draft = this.input;
            this.histIdx = this.history.length;
        }
        const n = this.histIdx + dir;
        if (n < 0)
            return;
        if (n >= this.history.length) {
            this.histIdx = -1;
            this.input = this.draft;
            this.cursor = this.input.length;
            this.updateMenu();
            return;
        }
        this.histIdx = n;
        this.input = this.history[n];
        this.cursor = this.input.length;
        this.updateMenu();
    }
    // ---------- menus ----------
    updateMenu() {
        this.menu = [];
        this.menuKind = null;
        if (this.askResolve)
            return;
        const m = /^\/([\w-]*)$/.exec(this.input);
        if (m && this.dismissedFor !== this.input) {
            this.menu = slashMenu(m[1]);
            this.menuKind = "slash";
            this.menuTitle = `Comandos${m[1] ? ` · "/${m[1]}"` : ""}`;
        }
        else if (!m && this.session && this.dismissedFor !== this.input) {
            const f = fileMenu(this.input.slice(0, this.cursor), this.session.root);
            if (f?.items.length) {
                this.menu = f.items;
                this.menuKind = "file";
                this.menuFrag = f.fragment;
                this.menuTitle = "Arquivos";
            }
        }
        if (this.menuSel >= this.menu.length)
            this.menuSel = 0;
    }
    applyMenu(run) {
        const it = this.menu[this.menuSel];
        if (!it)
            return;
        if (this.menuKind === "slash") {
            this.setInput(it.insert, it.insert.length);
            if (run && exactSlashTakesNoArgs(it.insert))
                void this.submit();
            else
                this.dismissedFor = it.insert; // o menu só volta se o texto mudar
            this.updateMenu();
        }
        else if (this.menuKind === "file") {
            const before = this.input.slice(0, this.cursor - this.menuFrag.length), after = this.input.slice(this.cursor);
            const ins = it.insert + (it.insert.endsWith("/") ? "" : " ");
            this.setInput(before + ins + after, before.length + ins.length);
        }
    }
    // ---------- envio ----------
    async submit() {
        let line = this.input.trim();
        if (!line)
            return;
        if (line.endsWith("\\")) {
            this.setInput(this.input.replace(/\\\s*$/, "") + "\n", this.input.replace(/\\\s*$/, "").length + 1);
            return;
        }
        this.history.push(this.input);
        this.histIdx = -1;
        this.setInput("", 0);
        await this.submitText(line);
        line = "";
    }
    async submitText(line) {
        const s = this.session;
        if (!s || this.working)
            return;
        this.working = true;
        this.scroll = 0;
        this.exitArmed = false;
        this.busy = { since: Date.now(), frame: 0, label: "pensando…" };
        this.timer = setInterval(() => { if (this.busy) {
            this.busy.frame++;
            this.schedule();
        } }, 90);
        this.timer.unref();
        try {
            if (line.startsWith("!")) {
                this.busy.label = "executando…";
                const r = await s.executor.runUserCommand(line.slice(1).trim());
                this.blocks.push({ kind: "system", text: `$ ${line.slice(1).trim()}\n${r.output}` });
                return;
            }
            if (line.startsWith("#")) {
                this.note(s.memory.addNote(line.slice(1)), "ok");
                return;
            }
            const sl = parseSlash(line);
            if (sl) {
                const cmd = findCommand(sl.name);
                if (!cmd) {
                    this.note(`comando desconhecido: /${sl.name} — digite / para ver a lista`, "warn");
                    return;
                }
                this.busy.label = `/${cmd.name}…`;
                const io = { print: (t) => { this.assistantOpen = false; this.blocks.push({ kind: "system", text: t }); this.schedule(); }, setTheme: (_n) => { }, about: () => `Neuron Code v${this.opts.version}\nagente de IA local multimodelo · criado por ${CREATOR}\nfundo preto, chat interativo e comandos com prévia (digite /)` };
                const r = await cmd.run(s, sl.arg, io);
                if (cmd.name === "clear") {
                    this.blocks = [];
                    this.scroll = 0;
                }
                if (r === "exit") {
                    this.finish(0);
                    return;
                }
                return;
            }
            this.blocks.push({ kind: "user", text: line });
            this.assistantOpen = false;
            this.turnStart = Date.now();
            this.schedule();
            const r = await s.turn(line);
            this.assistantOpen = false;
            if (r.changed.length)
                this.note(`Arquivos modificados (${r.changed.length}): ${r.changed.join(", ")}`, "ok");
            const label = this.status.agent.charAt(0).toUpperCase() + this.status.agent.slice(1);
            const secs = ((Date.now() - this.turnStart) / 1000).toFixed(1);
            this.blocks.push({ kind: "meta", text: `${label} · ${s.modelId} · ${secs}s${r.usage.output ? ` · ${r.usage.output} tokens` : ""}` });
        }
        catch (e) {
            this.note(`erro: ${e.message}`, "err");
        }
        finally {
            this.working = false;
            this.busy = null;
            this.assistantOpen = false;
            if (this.timer) {
                clearInterval(this.timer);
                this.timer = null;
            }
            this.refreshStatus();
            this.updateMenu();
            this.schedule();
        }
    }
}
//# sourceMappingURL=Tui.js.map