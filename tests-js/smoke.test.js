
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import * as schema from "../tgcloud/schema.js";
import { selectAll, sql, eq, insertRow } from "../tgcloud/lib/db.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { isoUtc } from "../tgcloud/lib/time.js";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  return database;
}

test("schema creates every table the bot needs", () => {
  const database = freshDatabase();
  const names = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => row.name);
  for (const expected of [
    "users",
    "groups",
    "group_members",
    "group_member_history",
    "audit_log",
    "assignments",
    "assignment_hides",
    "submissions",
    "submission_uploads",
    "submission_upload_chunks",
    "reviews",
    "quizzes",
    "reminders",
    "vocab_cards",
    "vocab_reviews",
    "app_settings",
    "bot_states",
  ]) {
    assert.ok(names.includes(expected), `missing table ${expected}`);
  }
});

test("user is created once and reused afterwards", async () => {
  freshDatabase();
  const first = await getOrCreateUser(42, "ali");
  const second = await getOrCreateUser(42, "ali");
  assert.equal(first.id, second.id);
  assert.equal(second.username, "ali");
  assert.equal(Number(first.seen_guide), 0, "a new user must still see the first guide");

  const rows = await selectAll(sql`SELECT * FROM users WHERE ${eq("telegram_id", 42)}`);
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].seen_guide), 0, "the guide flag was not created");
});

test("timestamps are stored as UTC ISO text", async () => {
  freshDatabase();
  const stamp = isoUtc(new Date("2026-10-27T08:30:00Z"));
  assert.equal(stamp, "2026-10-27T08:30:00.000Z");
  await insertRow("app_settings", { key: "timezone", value: "Asia/Tehran" });
  const rows = await selectAll(sql`SELECT value FROM app_settings`);
  assert.equal(rows[0].value, "Asia/Tehran");
});
