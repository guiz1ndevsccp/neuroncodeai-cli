import type { DatabaseSync } from "node:sqlite";

export interface ConversationRow {
  id: number; title: string; model: string; pinned: number; archived: number; created_at: string; updated_at: string;
}
export interface MessageRow { id: number; conversation_id: number; role: string; content: string; created_at: string }

const now = (): string => new Date().toISOString();

export class HistoryStore {
  constructor(private readonly db: DatabaseSync) {}

  createConversation(title: string, model: string): number {
    const t = now();
    const r = this.db.prepare("INSERT INTO conversations(title, model, created_at, updated_at) VALUES (?,?,?,?)")
      .run(title.slice(0, 80), model, t, t);
    return Number(r.lastInsertRowid);
  }

  addMessages(conversationId: number, msgs: { role: string; content: string }[]): void {
    const ins = this.db.prepare("INSERT INTO messages(conversation_id, role, content, created_at) VALUES (?,?,?,?)");
    const t = now();
    this.db.exec("BEGIN");
    try {
      for (const m of msgs) ins.run(conversationId, m.role, m.content, t);
      this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(t, conversationId);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  list(includeArchived = false): ConversationRow[] {
    const where = includeArchived ? "" : "WHERE archived = 0";
    return this.db.prepare(`SELECT * FROM conversations ${where} ORDER BY pinned DESC, updated_at DESC`).all() as unknown as ConversationRow[];
  }

  search(query: string): { conversation: ConversationRow; snippet: string }[] {
    const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = this.db.prepare(
      `SELECT c.id AS cid, m.content AS content FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE m.content LIKE ? ESCAPE '\\' OR c.title LIKE ? ESCAPE '\\' ORDER BY c.updated_at DESC LIMIT 50`,
    ).all(like, like) as unknown as { cid: number; content: string }[];
    const seen = new Set<number>();
    const out: { conversation: ConversationRow; snippet: string }[] = [];
    for (const r of rows) {
      if (seen.has(r.cid)) continue;
      seen.add(r.cid);
      const conv = this.get(r.cid);
      if (!conv) continue;
      const i = r.content.toLowerCase().indexOf(query.toLowerCase());
      const start = Math.max(0, i - 30);
      out.push({ conversation: conv, snippet: r.content.slice(start, start + 100).replace(/\s+/g, " ") });
    }
    return out;
  }

  get(id: number): ConversationRow | undefined {
    return this.db.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as unknown as ConversationRow | undefined;
  }

  messages(id: number): MessageRow[] {
    return this.db.prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY id").all(id) as unknown as MessageRow[];
  }

  rename(id: number, title: string): boolean {
    return Number(this.db.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(title.slice(0, 80), id).changes) > 0;
  }
  setPinned(id: number, v: boolean): boolean {
    return Number(this.db.prepare("UPDATE conversations SET pinned = ? WHERE id = ?").run(v ? 1 : 0, id).changes) > 0;
  }
  setArchived(id: number, v: boolean): boolean {
    return Number(this.db.prepare("UPDATE conversations SET archived = ? WHERE id = ?").run(v ? 1 : 0, id).changes) > 0;
  }
  delete(id: number): boolean {
    return Number(this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id).changes) > 0;
  }

  exportConversation(id: number, format: "json" | "md"): string | null {
    const c = this.get(id);
    if (!c) return null;
    const msgs = this.messages(id);
    if (format === "json") return JSON.stringify({ conversation: c, messages: msgs }, null, 2);
    return [`# ${c.title}`, `Modelo: ${c.model} | Criada: ${c.created_at}`, "",
      ...msgs.map((m) => `**${m.role}**:\n\n${m.content}\n`)].join("\n");
  }
}
