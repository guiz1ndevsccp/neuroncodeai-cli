import { spawnSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { DEFAULT_ZIP_LIMITS, listZip, readEntry } from "./Zip.js";
const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
export const decodeEntities = (s) => s.replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-fA-F]+);/g, (m, n, d, h) => (n ? ENT[`&${n};`] : String.fromCodePoint(d ? Number(d) : parseInt(h, 16))));
export function docxText(buf, zip = DEFAULT_ZIP_LIMITS) {
    const z = listZip(buf, zip);
    const e = z.find((x) => x.name === "word/document.xml");
    if (!e)
        throw new Error("DOCX sem word/document.xml");
    const xml = readEntry(buf, e).toString("utf8");
    return decodeEntities(xml.replace(/<w:tab\s*\/>/g, "\t").replace(/<w:br\s*\/>|<\/w:p>/g, "\n").replace(/<[^>]+>/g, "")).replace(/\n{3,}/g, "\n\n").trim();
}
const colIndex = (ref) => {
    let n = 0;
    for (const ch of ref.replace(/[0-9]/g, ""))
        n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
};
export function xlsxText(buf, zip = DEFAULT_ZIP_LIMITS) {
    const z = listZip(buf, zip);
    const get = (n) => { const e = z.find((x) => x.name === n); return e ? readEntry(buf, e).toString("utf8") : null; };
    const shared = [];
    const ss = get("xl/sharedStrings.xml");
    if (ss)
        for (const si of ss.matchAll(/<si>([\s\S]*?)<\/si>/g))
            shared.push(decodeEntities([...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join("")));
    const sheets = z.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => parseInt(a.name.replace(/\D/g, "")) - parseInt(b.name.replace(/\D/g, "")));
    if (!sheets.length)
        throw new Error("XLSX sem planilhas");
    const out = [];
    for (const sh of sheets) {
        out.push(`## ${sh.name.split("/").pop()}`);
        const xml = readEntry(buf, sh).toString("utf8");
        for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
            const cells = [];
            for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
                const attrs = c[1], inner = c[2] ?? "";
                const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
                const t = /t="(\w+)"/.exec(attrs)?.[1];
                let val = "";
                if (t === "inlineStr")
                    val = decodeEntities([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
                else {
                    const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
                    val = t === "s" ? (shared[Number(v)] ?? "") : decodeEntities(v);
                }
                cells[ref ? colIndex(ref) : cells.length] = val;
            }
            out.push(Array.from(cells, (x) => x ?? "").join("\t"));
        }
    }
    return out.join("\n");
}
export function htmlText(html) {
    return decodeEntities(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<\/(p|div|li|tr|h\d|br)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** Extrator PDF BÁSICO: streams Flate/planos com operadores Tj/TJ. Falha em fontes codificadas e PDFs escaneados. */
export function basicPdfText(buf) {
    const s = buf.toString("latin1");
    const parts = [];
    for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
        let body = Buffer.from(m[1], "latin1");
        try {
            body = inflateSync(body);
        }
        catch { /* stream sem compressão */ }
        const txt = body.toString("latin1");
        if (!/\b(Tj|TJ)\b/.test(txt))
            continue;
        for (const t of txt.matchAll(/\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*Tj/g)) {
            const frag = t[1] !== undefined ? [...t[1].matchAll(/\(((?:[^()\\]|\\.)*)\)/g)].map((x) => x[1]).join("") : t[2];
            parts.push(frag.replace(/\\([()\\])/g, "$1").replace(/\\n/g, "\n"));
        }
    }
    return parts.join("\n").trim();
}
export function pdfText(path, buf) {
    const r = spawnSync("pdftotext", ["-layout", "-q", path, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
    if (r.status === 0 && r.stdout.trim())
        return { text: r.stdout.trim(), method: "pdftotext" };
    const text = basicPdfText(buf);
    if (!text)
        throw new Error("não consegui extrair texto do PDF (pode ser escaneado ou usar fontes codificadas; instale poppler/pdftotext para melhor suporte)");
    return { text, method: "basic" };
}
//# sourceMappingURL=Extractors.js.map