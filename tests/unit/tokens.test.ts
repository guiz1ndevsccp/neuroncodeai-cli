import test from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../../src/backend/memory/database/Database.js";
import { HistoryStore } from "../../src/backend/memory/database/HistoryStore.js";
import { TokenLedger, quotaDay, nextReset } from "../../src/backend/memory/tokens/TokenLedger.js";

test("dia de cota vira às 00:01 de São Paulo (UTC-3)", () => {
  assert.equal(quotaDay(new Date("2026-12-05T02:59:59Z")), "2026-12-04"); // 23:59:59 SP
  assert.equal(quotaDay(new Date("2026-12-05T03:00:30Z")), "2026-12-04"); // 00:00:30 SP ainda é o dia anterior
  assert.equal(quotaDay(new Date("2026-12-05T03:01:00Z")), "2026-12-05"); // 00:01:00 SP
});

test("nextReset aponta para 00:01 local", () => {
  assert.equal(nextReset(new Date("2026-12-04T15:00:00Z")).toISOString(), "2026-12-05T03:01:00.000Z");
  assert.equal(nextReset(new Date("2026-12-05T03:00:30Z")).toISOString(), "2026-12-05T03:01:00.000Z");
});

test("ledger soma, bloqueia no limite e libera após o reset (terminal 'fechado' na virada)", () => {
  const ledger = new TokenLedger(openDb(":memory:"));
  const before = new Date("2026-12-05T02:50:00Z");
  ledger.record({ conversationId: null, model: "m", input: 60, output: 40, estimated: false }, before);
  assert.equal(ledger.check(100, before).allowed, false);
  assert.equal(ledger.check(100, before).remaining, 0);
  const after = new Date("2026-12-05T03:02:00Z");
  assert.equal(ledger.check(100, after).allowed, true);
  assert.equal(ledger.usageToday(after).total, 0);
  assert.equal(ledger.check(0, before).allowed, true); // 0 = sem limite
});

test("marca registros estimados", () => {
  const ledger = new TokenLedger(openDb(":memory:"));
  ledger.record({ conversationId: null, model: "m", input: 4, output: 4, estimated: true });
  assert.equal(ledger.usageToday().estimatedRows, 1);
});

test("histórico: criar, buscar, exportar, excluir em cascata", () => {
  const db = openDb(":memory:");
  const h = new HistoryStore(db);
  const id = h.createConversation("primeira", "m");
  h.addMessages(id, [{ role: "user", content: "como usar 100% de CPU?" }, { role: "assistant", content: "resposta" }]);
  assert.equal(h.search("100%").length, 1);
  assert.equal(h.search("zzz").length, 0);
  assert.match(h.exportConversation(id, "md")!, /como usar/);
  assert.equal(JSON.parse(h.exportConversation(id, "json")!).messages.length, 2);
  assert.ok(h.delete(id));
  assert.equal(h.messages(id).length, 0);
});
