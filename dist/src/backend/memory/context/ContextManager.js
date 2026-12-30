import { estimateTokens } from "../tokens/TokenLedger.js";
export class ContextOverflowError extends Error {
}
/** Nunca amplia a janela além do nativo; informa quando reduziu. */
export function effectiveContext(configured, native) {
    const eff = native !== null ? Math.min(configured, native) : configured;
    return { nativeTokens: native, configuredTokens: configured, effectiveTokens: eff, clamped: eff < configured };
}
/** Sem tokenizer do modelo disponível: estimativa por caracteres, sempre rotulada como inexata. */
export const estimateCounter = { count: estimateTokens, exact: false };
const PER_MESSAGE_OVERHEAD = 4;
export class ContextManager {
    opts;
    constructor(opts) {
        this.opts = opts;
    }
    cost(m) {
        return (this.opts.counter ?? estimateCounter).count(m.content) + PER_MESSAGE_OVERHEAD + (m.images?.length ?? 0) * 800;
    }
    /**
     * Janela deslizante: mantém o system e as mensagens mais recentes que cabem no orçamento.
     * Com summarize, as removidas viram um resumo (que também precisa caber). A última mensagem nunca é cortada:
     * se ela sozinha estoura o orçamento, falha de forma explícita.
     */
    async prepare(messages) {
        const counter = this.opts.counter ?? estimateCounter;
        const budget = this.opts.effectiveTokens - this.opts.reserveOutput;
        const total = (ms) => ms.reduce((a, m) => a + this.cost(m), 0);
        if (total(messages) <= budget)
            return { messages, dropped: 0, summarized: false, promptTokens: total(messages), exact: counter.exact };
        const system = messages[0]?.role === "system" ? [messages[0]] : [];
        const rest = messages.slice(system.length);
        const last = rest[rest.length - 1];
        if (!last)
            throw new ContextOverflowError("o prompt de sistema sozinho excede o contexto efetivo");
        const fixed = total(system) + this.cost(last);
        if (fixed > budget)
            throw new ContextOverflowError(`a mensagem mais recente (${fixed} tokens estimados com o system) excede o orçamento de ${budget}; aumente contextTokens ou reduza o pedido`);
        const summaryReserve = this.opts.summarize ? Math.min(600, Math.floor(budget / 4)) : 0;
        let room = budget - fixed - summaryReserve;
        const keep = [];
        for (let i = rest.length - 2; i >= 0; i--) {
            const c = this.cost(rest[i]);
            if (c > room)
                break;
            room -= c;
            keep.unshift(rest[i]);
        }
        const droppedMsgs = rest.slice(0, rest.length - 1 - keep.length);
        let out = [...system, ...keep, last];
        let summarized = false;
        if (this.opts.summarize && droppedMsgs.length) {
            let text = await this.opts.summarize(droppedMsgs);
            if (summaryReserve > 0) {
                const words = text.trim().match(/\S+/g) ?? [];
                text = words.slice(0, summaryReserve).join(" ");
            }
            out = [...system, { role: "user", content: `[resumo automático da conversa anterior, gerado pelo modelo; pode conter imprecisões]\n${text}` }, ...keep, last];
            summarized = true;
        }
        if (total(out) > budget)
            throw new ContextOverflowError("não foi possível ajustar o prompt ao contexto efetivo");
        return { messages: out, dropped: droppedMsgs.length, summarized, promptTokens: total(out), exact: counter.exact };
    }
}
//# sourceMappingURL=ContextManager.js.map