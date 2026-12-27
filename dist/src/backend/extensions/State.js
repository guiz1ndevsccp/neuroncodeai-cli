import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../storage/Paths.js";
const DEFAULT = { disabledSkills: [], activeSkills: [], plugins: ["dev", "reversa", "ml", "produtividade"] };
const file = () => join(configDir(), "extensions.json");
export function loadExt() {
    try {
        if (!existsSync(file()))
            return { ...DEFAULT, plugins: [...DEFAULT.plugins] };
        const j = JSON.parse(readFileSync(file(), "utf8"));
        const arr = (v, d) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : d);
        return { disabledSkills: arr(j.disabledSkills, []), activeSkills: arr(j.activeSkills, []), plugins: arr(j.plugins, DEFAULT.plugins) };
    }
    catch {
        return { ...DEFAULT, plugins: [...DEFAULT.plugins] };
    }
}
export function saveExt(s) {
    mkdirSync(configDir(), { recursive: true });
    const tmp = file() + ".tmp";
    writeFileSync(tmp, JSON.stringify(s, null, 2));
    renameSync(tmp, file());
}
export const uniq = (a) => [...new Set(a)];
//# sourceMappingURL=State.js.map