export const RESET_TZ = "America/Sao_Paulo";
/**
 * Dia de cota: vira às 00:01 no fuso. Deslocar 60 s para trás antes de pegar a data
 * faz 00:00:xx ainda pertencer ao dia anterior. Sem timer: o dia é sempre derivado
 * do relógio, então funciona mesmo com o terminal fechado na virada.
 */
export function quotaDay(at, tz = RESET_TZ) {
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    return fmt.format(new Date(at.getTime() - 60_000));
}
/** Próximo instante em que quotaDay muda (precisão de minuto). */
export function nextReset(at, tz = RESET_TZ) {
    const today = quotaDay(at, tz);
    const start = Math.floor(at.getTime() / 60_000) * 60_000;
    for (let i = 1; i <= 26 * 60; i++) {
        const t = new Date(start + i * 60_000);
        if (quotaDay(t, tz) !== today)
            return t;
    }
    throw new Error("não foi possível calcular o próximo reset");
}
/** Contagem simples solicitada pela interface: uma palavra = um token. */
export const estimateTokens = (text) => {
    const trimmed = text.trim();
    if (!trimmed)
        return 0;
    if (/\s/.test(trimmed)) {
        return trimmed.match(/\S+/g)?.length ?? 0;
    }
    return Math.ceil(trimmed.length / 4);
};
export class TokenLedger {
    db;
    tz;
    constructor(db, tz = RESET_TZ) {
        this.db = db;
        this.tz = tz;
    }
    usageToday(at = new Date()) {
        const r = this.db.prepare("SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(estimated),0) AS e FROM token_usage WHERE day = ?").get(quotaDay(at, this.tz));
        return { input: r.i, output: r.o, total: r.i + r.o, estimatedRows: r.e };
    }
    /** limit = 0 significa sem limite. */
    check(limit, at = new Date()) {
        const used = this.usageToday(at).total;
        const resetAt = nextReset(at, this.tz);
        if (limit <= 0)
            return { allowed: true, used, remaining: null, resetAt };
        return { allowed: used < limit, used, remaining: Math.max(0, limit - used), resetAt };
    }
    record(e, at = new Date()) {
        this.db.prepare("INSERT INTO token_usage(day, conversation_id, model, input_tokens, output_tokens, estimated, created_at) VALUES (?,?,?,?,?,?,?)").run(quotaDay(at, this.tz), e.conversationId, e.model, e.input, e.output, e.estimated ? 1 : 0, at.toISOString());
    }
    byModelToday(at = new Date()) {
        return this.db.prepare("SELECT model, SUM(input_tokens + output_tokens) AS total FROM token_usage WHERE day = ? GROUP BY model ORDER BY total DESC").all(quotaDay(at, this.tz));
    }
}
export function formatReset(d, tz = RESET_TZ) {
    return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(d) + ` (${tz})`;
}
//# sourceMappingURL=TokenLedger.js.map