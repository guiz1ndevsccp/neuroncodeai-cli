import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "../../core/config.js";
const MIGRATIONS = [
    `CREATE TABLE conversations (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     model TEXT NOT NULL,
     pinned INTEGER NOT NULL DEFAULT 0,
     archived INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     role TEXT NOT NULL,
     content TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX idx_messages_conv ON messages(conversation_id);
   CREATE TABLE token_usage (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     day TEXT NOT NULL,
     conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
     model TEXT NOT NULL,
     input_tokens INTEGER NOT NULL,
     output_tokens INTEGER NOT NULL,
     estimated INTEGER NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX idx_usage_day ON token_usage(day);`,
    `CREATE TABLE tool_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
     tool TEXT NOT NULL,
     summary TEXT NOT NULL,
     ok INTEGER NOT NULL,
     duration_ms INTEGER NOT NULL,
     created_at TEXT NOT NULL
   );`,
];
/** Abre (e migra) o banco. Migrações são aditivas: atualizar o CLI nunca apaga dados. */
export function openDb(path, opts = {}) {
    let file = path;
    if (!file) {
        mkdirSync(configDir(), { recursive: true });
        file = join(configDir(), "neuron.db");
    }
    const db = new DatabaseSync(file);
    db.exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE; PRAGMA cache_size = -${opts.cacheKb ?? 8192};`);
    const row = db.prepare("PRAGMA user_version").get();
    for (let v = row.user_version; v < MIGRATIONS.length; v++) {
        db.exec("BEGIN");
        try {
            db.exec(MIGRATIONS[v]);
            db.exec(`PRAGMA user_version = ${v + 1}`);
            db.exec("COMMIT");
        }
        catch (e) {
            db.exec("ROLLBACK");
            throw new Error(`migração ${v + 1} falhou: ${e.message}`);
        }
    }
    return db;
}
//# sourceMappingURL=Database.js.map