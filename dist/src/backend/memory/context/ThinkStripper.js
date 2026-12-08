const partial = (buf, tag) => {
    for (let n = Math.min(tag.length - 1, buf.length); n > 0; n--)
        if (tag.startsWith(buf.slice(buf.length - n)))
            return n;
    return 0;
};
/** Remove blocos delimitados (open…close) de um stream, inclusive com marcadores partidos entre chunks. */
export class TagStripper {
    open;
    close;
    constructor(open, close) {
        this.open = open;
        this.close = close;
    }
    inThink = false;
    buf = "";
    push(chunk) {
        this.buf += chunk;
        let out = "";
        for (;;) {
            if (!this.inThink) {
                const i = this.buf.indexOf(this.open);
                if (i >= 0) {
                    out += this.buf.slice(0, i);
                    this.buf = this.buf.slice(i + this.open.length);
                    this.inThink = true;
                    continue;
                }
                const keep = partial(this.buf, this.open);
                out += this.buf.slice(0, this.buf.length - keep);
                this.buf = this.buf.slice(this.buf.length - keep);
                return out;
            }
            const i = this.buf.indexOf(this.close);
            if (i >= 0) {
                this.buf = this.buf.slice(i + this.close.length);
                this.inThink = false;
                continue;
            }
            this.buf = this.buf.slice(this.buf.length - partial(this.buf, this.close));
            return out;
        }
    }
    flush() {
        const r = this.inThink ? "" : this.buf;
        this.buf = "";
        this.inThink = false;
        return r;
    }
}
/** Remove blocos <think>…</think> (modelos de raciocínio). */
export class ThinkStripper extends TagStripper {
    constructor() { super("<think>", "</think>"); }
}
//# sourceMappingURL=ThinkStripper.js.map