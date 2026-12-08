/**
 * Leitor de linhas com fila: nenhuma linha se perde quando o stdin chega em bloco (scripts, `printf ... | neuron`)
 * enquanto um comando ainda está sendo processado. Perguntas de aprovação usam a mesma fila, na ordem.
 */
export class LineReader {
    rl;
    echo;
    queue = [];
    waiters = [];
    closed = false;
    /** echo: usado em modo não interativo para registrar na tela o prompt e a linha já enfileirada (como se tivesse sido digitada). */
    constructor(rl, echo) {
        this.rl = rl;
        this.echo = echo;
        rl.on("line", (l) => { const w = this.waiters.shift(); if (w)
            w(l);
        else
            this.queue.push(l); });
        rl.on("close", () => { this.closed = true; for (const w of this.waiters.splice(0))
            w(null); });
    }
    /** Mostra o prompt e devolve a próxima linha; null no fim da entrada (Ctrl+D / pipe esgotado). */
    read(prompt) {
        if (this.queue.length) {
            const l = this.queue.shift();
            this.echo?.(`${prompt}${l}\n`);
            return Promise.resolve(l);
        }
        if (this.closed)
            return Promise.resolve(null);
        this.rl.setPrompt(prompt);
        this.rl.prompt();
        return new Promise((res) => this.waiters.push(res));
    }
}
//# sourceMappingURL=LineReader.js.map