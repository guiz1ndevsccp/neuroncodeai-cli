import { ToolError } from "./PathGuard.js";
const ALLOWED = new Set(["npm", "npx", "node", "python", "python3", "pip", "pip3", "git", "pytest", "tsc", "javac"]);
// Also block cmd.exe expansion/escape syntax on Windows (.cmd wrappers).
const FORBIDDEN_CHARS = /[;&|<>`$()%!^\n\r]/;
export function tokenize(cmd) {
    if (FORBIDDEN_CHARS.test(cmd)) {
        throw new ToolError("metacaracteres de shell (; & | < > ` $ % ! ^ ( )) e quebras de linha não são permitidos; envie um comando simples");
    }
    const out = [];
    let cur = "";
    let quote = null;
    let has = false;
    for (const ch of cmd) {
        if (quote) {
            if (ch === quote)
                quote = null;
            else
                cur += ch;
        }
        else if (ch === '"' || ch === "'") {
            quote = ch;
            has = true;
        }
        else if (ch === " " || ch === "\t") {
            if (has || cur) {
                out.push(cur);
                cur = "";
                has = false;
            }
        }
        else
            cur += ch;
    }
    if (quote)
        throw new ToolError("aspas não fechadas");
    if (has || cur)
        out.push(cur);
    return out;
}
const GIT_READ = new Set(["status", "diff", "log", "show", "rev-parse", "ls-files"]);
const NPM_OK = new Set(["install", "i", "ci", "test", "t", "run", "run-script", "ls", "list", "outdated", "audit", "init", "version"]);
function classifyGit(a) {
    const sub = a[1];
    if (!sub || sub.startsWith("-"))
        throw new ToolError("opções globais do git antes do subcomando não são permitidas");
    const rest = a.slice(2);
    if (GIT_READ.has(sub))
        return "read";
    switch (sub) {
        case "branch": {
            if (rest.some((x) => /^(-d|-D|-m|-M|--delete|--move|-f|--force)$/.test(x)))
                return "destructive";
            return rest.every((x) => x.startsWith("-")) ? "read" : "normal";
        }
        case "add": return rest.includes("-f") || rest.includes("--force") ? "destructive" : "normal";
        case "commit": return "normal";
        case "checkout":
            return rest.some((x) => x === "--" || x === "." || x === "-f" || x === "--force" || x === "-B") ? "destructive" : "normal";
        default: throw new ToolError(`git ${sub} não é permitido (permitidos: status diff log show rev-parse ls-files branch add commit checkout)`);
    }
}
export function planCommand(command) { return planArgv(tokenize(command)); }
export const FORBIDDEN = FORBIDDEN_CHARS;
/** Mesma política, a partir de argv já separado (usado por ferramentas personalizadas). */
export function planArgv(a) {
    const file = a[0];
    if (!file)
        throw new ToolError("comando vazio");
    if (!ALLOWED.has(file))
        throw new ToolError(`executável não permitido: ${file} (permitidos: ${[...ALLOWED].join(", ")})`);
    let risk = "normal";
    if (file === "git")
        risk = classifyGit(a);
    if (file === "npm") {
        const sub = a[1];
        if (!sub || !NPM_OK.has(sub))
            throw new ToolError(`npm ${sub ?? ""} não é permitido (permitidos: ${[...NPM_OK].join(", ")})`);
        if (["ls", "list", "outdated"].includes(sub))
            risk = "read";
    }
    return { file, args: a.slice(1), risk };
}
//# sourceMappingURL=CommandPolicy.js.map