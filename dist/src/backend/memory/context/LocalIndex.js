const tok = (s) => (s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9_]{2,}/g) ?? []);
/** RAG local LEXICAL (BM25). Sem embeddings: acha termos, não sinônimos. */
export class LocalIndex {
    chunks = [];
    tf = [];
    df = new Map();
    len = [];
    get size() { return this.chunks.length; }
    get sources() { return [...new Set(this.chunks.map((c) => c.source))]; }
    add(source, text, chunkLines = 40, overlap = 5) {
        const lines = text.split("\n");
        for (let s = 0; s < lines.length; s += chunkLines - overlap) {
            const part = lines.slice(s, s + chunkLines);
            const body = part.join("\n");
            if (!body.trim()) {
                if (s + chunkLines >= lines.length)
                    break;
                continue;
            }
            const terms = tok(body);
            const tf = new Map();
            for (const t of terms)
                tf.set(t, (tf.get(t) ?? 0) + 1);
            for (const t of tf.keys())
                this.df.set(t, (this.df.get(t) ?? 0) + 1);
            this.chunks.push({ source, startLine: s + 1, endLine: s + part.length, text: body });
            this.tf.push(tf);
            this.len.push(terms.length);
            if (s + chunkLines >= lines.length)
                break;
        }
    }
    search(query, k = 5) {
        const q = [...new Set(tok(query))];
        const N = this.chunks.length;
        if (!N || !q.length)
            return [];
        const avg = this.len.reduce((a, b) => a + b, 0) / N || 1;
        const hits = [];
        for (let i = 0; i < N; i++) {
            let score = 0;
            for (const t of q) {
                const f = this.tf[i].get(t);
                if (!f)
                    continue;
                const n = this.df.get(t);
                const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
                score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (this.len[i] / avg))));
            }
            if (score > 0)
                hits.push({ chunk: this.chunks[i], score });
        }
        return hits.sort((a, b) => b.score - a.score).slice(0, k);
    }
}
//# sourceMappingURL=LocalIndex.js.map