import { parseResponse, wrapUntrusted } from "./ResponseValidator.js";
import { estimateTokens } from "../memory/tokens/TokenLedger.js";
import { TagStripper, ThinkStripper } from "../memory/context/ThinkStripper.js";
/** Resumo curto dos argumentos para a tela (caminho, comando, consulta...). */
export function briefArgs(a) {
    for (const k of ["path", "command", "query", "name", "tool", "note"])
        if (typeof a[k] === "string")
            return String(a[k]).replace(/\s+/g, " ").slice(0, 100);
    return JSON.stringify(a).slice(0, 100);
}
export class AgentEngine {
    adapter;
    executor;
    opts;
    messages = [];
    agent;
    current = null;
    constructor(adapter, executor, agent, opts) {
        this.adapter = adapter;
        this.executor = executor;
        this.opts = opts;
        this.agent = agent;
        this.messages = [{ role: "system", content: opts.composeSystem(agent) }];
    }
    get agentDef() { return this.agent; }
    setAgent(agent) {
        this.agent = agent;
        this.messages[0] = { role: "system", content: this.opts.composeSystem(agent) };
    }
    /**
     * /compact: resume agora tudo menos as últimas `keepLast` mensagens e substitui o histórico pelo resumo.
     * Devolve null se não há o que compactar.
     */
    async compactNow(keepLast = 2, focus = "", signal) {
        const body = this.messages.slice(1, Math.max(1, this.messages.length - keepLast));
        if (body.length === 0)
            return null;
        const text = body.map((m) => `${m.role}: ${m.content.slice(0, 1500)}`).join("\n").slice(0, 12000);
        const r = await this.callModel([
            { role: "system", content: "Resuma a conversa abaixo em tópicos curtos, preservando pedidos, decisões, arquivos alterados e erros. Não invente nada." + (focus ? ` Dê ênfase a: ${focus}.` : "") },
            { role: "user", content: text },
        ], signal ?? new AbortController().signal);
        this.messages = [this.messages[0], { role: "user", content: `[resumo automático da conversa anterior, gerado pelo modelo; pode conter imprecisões]\n${r.text}` }, ...this.messages.slice(this.messages.length - keepLast)];
        return { dropped: body.length, usage: r.usage };
    }
    cancel() { this.current?.abort(); this.adapter.cancel(); }
    /** Uma chamada ao modelo (com streaming). Contagens reais quando o runtime as reporta; senão estimadas e marcadas. */
    async callModel(messages, signal) {
        let text = "";
        let rep = null;
        const strip = new ThinkStripper();
        const hideTools = new TagStripper('<tool name="', "</tool>"); // a chamada de ferramenta não aparece na tela: ela vira a linha "⏺ ferramenta"
        const emit = (t) => { if (!t)
            return; text += t; const shown = hideTools.push(t); if (shown)
            this.opts.events?.onText?.(shown); };
        for await (const c of this.adapter.stream(messages, {
            signal,
            ...(this.opts.temperature !== undefined && { temperature: this.opts.temperature }),
            ...(this.opts.contextTokens !== undefined && { contextTokens: this.opts.contextTokens }),
            ...(this.opts.numThreads !== undefined && this.opts.numThreads > 0 && { numThreads: this.opts.numThreads }),
        })) {
            if (c.text)
                emit(strip.push(c.text));
            if (c.done)
                rep = c;
        }
        emit(strip.flush());
        {
            const rest = hideTools.flush();
            if (rest)
                this.opts.events?.onText?.(rest);
        }
        if (rep?.promptTokens !== undefined && rep.outputTokens !== undefined) {
            return { text, usage: { input: rep.promptTokens, output: rep.outputTokens, estimated: false } };
        }
        return { text, usage: { input: estimateTokens(messages.map((m) => m.content).join("\n")), output: estimateTokens(text), estimated: true } };
    }
    async send(userText, outerSignal, images) {
        const ev = this.opts.events;
        const marker = { role: "user", content: userText, ...(images?.length && { images }) };
        this.messages.push(marker);
        const ctl = new AbortController();
        this.current = ctl;
        outerSignal?.addEventListener("abort", () => ctl.abort(), { once: true });
        const deadline = Date.now() + (this.opts.maxSeconds ?? 600) * 1000;
        const usage = { input: 0, output: 0, estimated: false };
        let steps = 0, toolCalls = 0, corrections = 0;
        const finish = (stopped, answer, error) => {
            this.current = null;
            if (stopped === "cancelled" || stopped === "error") {
                const i = this.messages.indexOf(marker);
                if (i >= 0)
                    this.messages.length = i; // não deixa turno parcial no contexto
            }
            return { answer, steps, toolCalls, usage, stopped, ...(error !== undefined && { error }) };
        };
        const maxSteps = Math.min(this.agent.maxSteps, this.opts.maxStepsCap ?? Infinity);
        while (steps < maxSteps) {
            if (ctl.signal.aborted)
                return finish("cancelled", "");
            if (Date.now() > deadline)
                return finish("timeout", "");
            const why = this.opts.beforeStep?.(usage);
            if (why)
                return finish("limit", why);
            steps++;
            ev?.onStep?.(steps);
            let reply;
            try {
                if (this.opts.makeContext) {
                    const cm = this.opts.makeContext(async (dropped) => {
                        const body = dropped.map((m) => `${m.role}: ${m.content.slice(0, 1500)}`).join("\n").slice(0, 12000);
                        const r = await this.callModel([
                            { role: "system", content: "Resuma a conversa abaixo em tópicos curtos, preservando pedidos, decisões, arquivos alterados e erros. Não invente nada." },
                            { role: "user", content: body },
                        ], ctl.signal);
                        usage.input += r.usage.input;
                        usage.output += r.usage.output;
                        usage.estimated ||= r.usage.estimated;
                        return r.text;
                    });
                    const prep = await cm.prepare(this.messages);
                    if (prep.dropped > 0) {
                        this.messages = prep.messages;
                        ev?.onContext?.(prep);
                    }
                }
                reply = await this.callModel(this.messages, ctl.signal);
            }
            catch (e) {
                if (ctl.signal.aborted)
                    return finish("cancelled", "");
                return finish("error", "", e.message);
            }
            usage.input += reply.usage.input;
            usage.output += reply.usage.output;
            usage.estimated ||= reply.usage.estimated;
            this.messages.push({ role: "assistant", content: reply.text });
            const parsed = parseResponse(reply.text, this.agent.tools);
            if (parsed.calls.length === 0 && parsed.errors.length === 0) {
                const fix = this.opts.validateAnswer?.(parsed.visible) ?? null;
                if (fix && corrections < (this.opts.maxCorrections ?? 2)) {
                    corrections++;
                    ev?.onCorrection?.(fix);
                    this.messages.push({ role: "user", content: fix });
                    continue;
                }
                if (fix) {
                    const warn = `\n\n[aviso: a resposta ainda viola regras do Prompt Master após ${corrections} correção(ões)]`;
                    ev?.onText?.(warn);
                    return finish("done", parsed.visible + warn);
                }
                return finish("done", parsed.visible);
            }
            const results = parsed.errors.map((e) => `[erro de protocolo] ${e}`);
            for (const call of parsed.calls) {
                if (ctl.signal.aborted)
                    return finish("cancelled", "");
                ev?.onToolStart?.(call.name, briefArgs(call.args));
                const r = await this.executor.run(call.name, call.args, ctl.signal);
                ev?.onToolEnd?.(call.name, r.ok);
                toolCalls++;
                results.push(wrapUntrusted(call.name, r.ok, r.output));
            }
            this.messages.push({ role: "user", content: results.join("\n\n") });
        }
        return finish("max_steps", `Parei após ${maxSteps} passos sem uma resposta final. O trabalho feito até aqui permanece nos arquivos.`);
    }
}
//# sourceMappingURL=AgentEngine.js.map