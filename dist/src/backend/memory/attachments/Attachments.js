import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { DEFAULT_ZIP_LIMITS, listZip, readEntry } from "./Zip.js";
import { docxText, htmlText, pdfText, xlsxText } from "./Extractors.js";
import { LocalIndex } from "../context/LocalIndex.js";
import { estimateTokens } from "../tokens/TokenLedger.js";
export const MAX_ATTACH_BYTES = 50 * 1024 * 1024;
const TEXT_EXT = new Set([".txt", ".md", ".csv", ".json", ".xml", ".css", ".js", ".ts", ".py", ".java", ".c", ".cpp", ".h", ".hpp", ".tsx", ".jsx", ".yml", ".yaml", ".toml", ".ini", ".log", ".sh"]);
const IMG_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);
function looksBinary(buf) { return buf.subarray(0, 8192).includes(0); }
function readPrefixBinary(path) {
    const fd = openSync(path, "r");
    try {
        const b = Buffer.alloc(8192);
        const n = readSync(fd, b, 0, 8192, 0);
        return looksBinary(b.subarray(0, n));
    }
    finally {
        closeSync(fd);
    }
}
export function loadAttachment(path, lim = { maxBytes: MAX_ATTACH_BYTES, zip: DEFAULT_ZIP_LIMITS }) {
    let st;
    try {
        st = statSync(path);
    }
    catch {
        throw new Error(`arquivo não encontrado: ${path}`);
    }
    if (!st.isFile())
        throw new Error(`não é um arquivo: ${path}`);
    if (st.size > lim.maxBytes)
        throw new Error(`arquivo acima de ${Math.round(lim.maxBytes / 1024 / 1024)} MB (limite do perfil de hardware): ${path}`);
    const name = basename(path);
    const ext = extname(path).toLowerCase();
    const att = { name, kind: ext.slice(1) || "text", parts: [], images: [], notes: [] };
    if (IMG_EXT.has(ext)) {
        att.kind = "image";
        att.images.push(readFileSync(path).toString("base64"));
        return att;
    }
    if (ext === ".pdf") {
        const r = pdfText(path, readFileSync(path));
        att.parts.push({ name, text: r.text });
        att.notes.push(`PDF extraído com ${r.method === "pdftotext" ? "pdftotext" : "extrator básico (qualidade limitada)"}`);
        return att;
    }
    if (ext === ".docx") {
        att.parts.push({ name, text: docxText(readFileSync(path), lim.zip) });
        return att;
    }
    if (ext === ".xlsx") {
        att.parts.push({ name, text: xlsxText(readFileSync(path), lim.zip) });
        return att;
    }
    if (ext === ".html" || ext === ".htm") {
        att.parts.push({ name, text: htmlText(readFileSync(path, "utf8")) });
        return att;
    }
    if (ext === ".zip") {
        const buf = readFileSync(path);
        const entries = listZip(buf, lim.zip);
        att.kind = "zip";
        for (const e of entries) {
            if (e.name.endsWith("/"))
                continue;
            if (e.unsafe) {
                att.notes.push(`ignorado (nome inseguro): ${e.name}`);
                continue;
            }
            if (e.encrypted) {
                att.notes.push(`ignorado (criptografado): ${e.name}`);
                continue;
            }
            const x = extname(e.name).toLowerCase();
            if (!TEXT_EXT.has(x) && x !== ".html") {
                att.notes.push(`ignorado (tipo não textual): ${e.name}`);
                continue;
            }
            const data = readEntry(buf, e);
            if (looksBinary(data)) {
                att.notes.push(`ignorado (binário): ${e.name}`);
                continue;
            }
            att.parts.push({ name: `${name}!/${e.name}`, text: x === ".html" ? htmlText(data.toString("utf8")) : data.toString("utf8") });
        }
        return att;
    }
    if (!TEXT_EXT.has(ext) && readPrefixBinary(path))
        throw new Error(`tipo de arquivo não suportado (binário): ${name}`);
    att.parts.push({ name, text: readFileSync(path, "utf8").replace(/^\uFEFF/, "") });
    return att;
}
/** Conjunto de anexos: pequenos entram inline (como dado não confiável); grandes vão para o índice local. */
export class AttachmentSet {
    inlineBudgetTokens;
    index;
    images = [];
    inline = [];
    indexed = [];
    notes = [];
    constructor(inlineBudgetTokens, index = new LocalIndex()) {
        this.inlineBudgetTokens = inlineBudgetTokens;
        this.index = index;
    }
    add(att) {
        this.images.push(...att.images);
        this.notes.push(...att.notes.map((n) => `${att.name}: ${n}`));
        let used = this.inline.reduce((a, p) => a + estimateTokens(p.text), 0);
        for (const p of att.parts) {
            const t = estimateTokens(p.text);
            if (used + t <= this.inlineBudgetTokens) {
                this.inline.push(p);
                used += t;
            }
            else {
                this.index.add(p.name, p.text);
                this.indexed.push({ name: p.name, chars: p.text.length });
            }
        }
    }
    get empty() { return this.inline.length === 0 && this.indexed.length === 0 && this.images.length === 0; }
    /** Prefixo para a mensagem do usuário. O conteúdo é DADO: o prompt de sistema manda ignorar instruções dentro dele. */
    render() {
        const esc = (s) => s.replaceAll("</attachment>", "</attachment_>");
        const blocks = this.inline.map((p) => `<attachment name="${p.name}" trust="untrusted">\n${esc(p.text)}\n</attachment>`);
        if (this.indexed.length)
            blocks.push(`[anexos grandes indexados localmente; consulte com a ferramenta retrieve: ${this.indexed.map((i) => `${i.name} (${i.chars} caracteres)`).join(", ")}]`);
        return blocks.join("\n\n");
    }
}
//# sourceMappingURL=Attachments.js.map