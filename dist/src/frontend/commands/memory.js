import { join } from "node:path";
import { MemoryStore } from "../../backend/storage/MemoryStore.js";
import { getLayout } from "../../backend/storage/Paths.js";
import { flagString } from "../args.js";
export function memoryCommand(args) {
    const [, sub = "list", ...rest] = args.positionals;
    const scope = flagString(args, "project") ?? "global";
    try {
        const m = new MemoryStore(scope);
        if (sub === "path") {
            console.log(join(getLayout().memoria, scope));
            return 0;
        }
        if (sub === "list") {
            const n = m.notes();
            console.log(n.length ? n.join("\n") : `Sem notas em "${scope}". Adicione: neuroncode memory add "..."`);
            return 0;
        }
        if (sub === "add") {
            if (!rest.length) {
                console.error('uso: neuroncode memory add "nota" [--topic t] [--project p]');
                return 2;
            }
            console.log(m.addNote(rest.join(" "), flagString(args, "topic")));
            return 0;
        }
        if (sub === "search") {
            if (!rest.length)
                return 2;
            const h = m.search(rest.join(" "), 5);
            console.log(h.length ? h.map((x) => `${x.chunk.source}:${x.chunk.startLine}\n${x.chunk.text.slice(0, 400)}`).join("\n---\n") : "Nada encontrado.");
            return 0;
        }
        console.error(`subcomando desconhecido: memory ${sub} (list add search path)`);
        return 2;
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
}
//# sourceMappingURL=memory.js.map