
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { resetSettingsCache } from "../tgcloud/lib/config.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { listDue, upsertVocab } from "../tgcloud/lib/repo/vocab.js";
import { selectAll, sql } from "../tgcloud/lib/db.js";
import messageHandler from "../tgcloud/handlers/message.js";
import callbackHandler from "../tgcloud/handlers/callback_query.js";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  resetApiMock();
  return database;
}

async function seedStudent() {
  const student = await getOrCreateUser(200, "student");
  await upsertVocab(
    student.id,
    "学校（がっこう）",
    "مدرسه",
    "学校へ行きます。",
    "به مدرسه می‌روم.",
  );
  return student;
}

test("the review command shows the word with the grade buttons", async () => {
  freshDatabase();
  const student = await seedStudent();

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, username: "student" },
      text: "/vocab_review",
    },
    {},
  );

  const card = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  assert.ok(card, "the review card was not sent");
  assert.ok(card.params.text.includes("学校（がっこう）"), "the word is missing");
  assert.ok(card.params.text.includes("مدرسه"), "the meaning is missing");
  const buttons = card.params.reply_markup.inline_keyboard.flat();
  assert.equal(buttons.length, 4, "the four grades are missing");
  assert.ok(buttons.every((button) => button.callback_data.startsWith("vocab_g:")));
});

test("a grade stores the review and the card leaves the review queue", async () => {
  freshDatabase();
  const student = await seedStudent();

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, username: "student" },
      text: "/vocab_review",
    },
    {},
  );

  const card = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  const good = card.params.reply_markup.inline_keyboard
    .flat()
    .find((button) => button.callback_data.endsWith(":2"));

  await callbackHandler(
    {
      id: "cb-vocab-grade",
      from: { id: student.telegram_id, username: "student" },
      message: { chat: { id: student.telegram_id }, message_id: 5 },
      data: good.callback_data,
    },
    {},
  );

  const reviews = await selectAll(sql`SELECT * FROM vocab_reviews`);
  assert.equal(reviews.length, 1, "the review was not stored");
  assert.equal(reviews[0].grade, 2, "the grade is wrong");
  assert.equal((await listDue(student.id, 5)).length, 0, "the card is still due");
  const edit = apiCallsFor("editMessageText").at(-1);
  assert.ok(edit.params.text.includes("مرور امروز کامل شد"), "the student was not told it is over");
});
