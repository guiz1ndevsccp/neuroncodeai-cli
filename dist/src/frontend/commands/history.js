import { openDb } from "../../backend/memory/database/Database.js";
import { HistoryStore } from "../../backend/memory/database/HistoryStore.js";
import { flagString } from "../args.js";
export function historyCommand(args) {
    const [, sub = "list", arg] = args.positionals;
    const store = new HistoryStore(openDb());
    const id = arg !== undefined ? Number(arg) : NaN;
    switch (sub) {
        case "list": {
            const rows = store.list(args.flags.has("all"));
            if (rows.length === 0) {
                console.log("Sem conversas.");
                return 0;
            }
            for (const c of rows)
                console.log(`${String(c.id).padStart(4)} ${c.pinned ? "*" : " "}${c.archived ? "a" : " "} ${c.updated_at.slice(0, 16).replace("T", " ")} ${c.model.padEnd(20)} ${c.title}`);
            return 0;
        }
        case "search": {
            if (!arg) {
                console.error("uso: neuroncode history search <texto>");
                return 2;
            }
            const hits = store.search(args.positionals.slice(2).join(" "));
            if (hits.length === 0) {
                console.log("Nada encontrado.");
                return 0;
            }
            for (const h of hits)
                console.log(`${String(h.conversation.id).padStart(4)} ${h.conversation.title}\n       ...${h.snippet}...`);
            return 0;
        }
        case "export": {
            if (!Number.isInteger(id)) {
                console.error("uso: neuroncode history export <id> [--format json|md]");
                return 2;
            }
            const f = flagString(args, "format") ?? "md";
            if (f !== "json" && f !== "md") {
                console.error("formato deve ser json ou md");
                return 2;
            }
            const out = store.exportConversation(id, f);
            if (out === null) {
                console.error(`conversa ${id} não existe`);
                return 1;
            }
            console.log(out);
            return 0;
        }
        case "delete": {
            if (!Number.isInteger(id)) {
                console.error("uso: neuroncode history delete <id> --yes");
                return 2;
            }
            if (!args.flags.has("yes")) {
                console.error("Exclusão é permanente. Repita com --yes para confirmar.");
                return 1;
            }
            if (!store.delete(id)) {
                console.error(`conversa ${id} não existe`);
                return 1;
            }
            console.log(`Conversa ${id} excluída.`);
            return 0;
        }
        case "rename":
        case "pin":
        case "unpin":
        case "archive":
        case "unarchive": {
            if (!Number.isInteger(id)) {
                console.error(`uso: neuroncode history ${sub} <id>${sub === "rename" ? " <título>" : ""}`);
                return 2;
            }
            const ok = sub === "rename" ? store.rename(id, args.positionals.slice(3).join(" ") || "sem título")
                : sub === "pin" || sub === "unpin" ? store.setPinned(id, sub === "pin")
                    : store.setArchived(id, sub === "archive");
            if (!ok) {
                console.error(`conversa ${id} não existe`);
                return 1;
            }
            console.log("OK");
            return 0;
        }
        default:
            console.error(`subcomando desconhecido: history ${sub}`);
            return 2;
    }
}
//# sourceMappingURL=history.js.map