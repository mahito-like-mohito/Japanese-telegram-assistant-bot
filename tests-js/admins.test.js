// Owners manage roles while admins and members cannot
// Group role changes require Telegram admin status
// Private teacher management works without group membership

import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { resetSettingsCache, setSetting } from "../tgcloud/lib/config.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember, getMember } from "../tgcloud/lib/repo/members.js";
import { listAudit } from "../tgcloud/lib/repo/audit.js";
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

async function seedClassroom() {
  const owner = await getOrCreateUser(100, "owner");
  const colleague = await getOrCreateUser(300, "colleague");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, owner.id, "owner");
  await addMember(group.id, colleague.id, "admin");
  await addMember(group.id, student.id, "member");
  return { owner, colleague, student, group };
}

function pressButton(user, data, messageId = 55) {
  return callbackHandler(
    {
      id: "cb-admins",
      from: { id: user.telegram_id, username: user.username },
      message: { chat: { id: user.telegram_id }, message_id: messageId },
      data,
    },
    {},
  );
}

function buttonsOf(call) {
  return call.params.reply_markup.inline_keyboard.flat();
}

test("/admins shows the groups of the teacher", async () => {
  freshDatabase();
  const { owner, group } = await seedClassroom();

  await messageHandler(
    { chat: { id: owner.telegram_id, type: "private" }, from: { id: owner.telegram_id }, text: "/admins" },
    {},
  );

  const menu = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  assert.ok(menu, "the group menu was not sent");
  const buttons = buttonsOf(menu);
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].callback_data, `admgrp:${group.id}`);
  assert.ok(buttons[0].text.includes("کلاس"));
});

test("the main admin can demote a teacher", async () => {
  freshDatabase();
  const { owner, colleague, group } = await seedClassroom();

  await messageHandler(
    { chat: { id: owner.telegram_id, type: "private" }, from: { id: owner.telegram_id }, text: "/admins" },
    {},
  );
  const menu = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  resetApiMock();

  await pressButton(owner, menu.params.reply_markup.inline_keyboard[0][0].callback_data);
  const groupView = apiCallsFor("editMessageText").at(-1);
  assert.ok(groupView, "the teacher list was not shown");
  const demote = buttonsOf(groupView).find((button) =>
    button.callback_data.startsWith(`memdemote:${group.id}:${colleague.telegram_id}`),
  );
  assert.ok(demote, "there is no demote button for the other teacher");

  resetApiMock();
  await pressButton(owner, demote.callback_data);

  const member = await getMember(group.id, colleague.id);
  assert.equal(member.role, "member");
  const audit = await listAudit({ groupId: group.id });
  assert.equal(audit[0].action, "role_changed");
  assert.equal(audit[0].source, "admins");
});

test("the main admin can give full access to a teacher", async () => {
  freshDatabase();
  const { owner, colleague, group } = await seedClassroom();

  await pressButton(owner, `memowner:${group.id}:${colleague.telegram_id}`);

  const member = await getMember(group.id, colleague.id);
  assert.equal(member.role, "owner");
  const edited = apiCallsFor("editMessageText").at(-1);
  assert.ok(edited.params.text.includes("دسترسی کامل"));
});

test("a plain teacher cannot change any role", async () => {
  freshDatabase();
  const { colleague, student, group } = await seedClassroom();

  await pressButton(colleague, `memdemote:${group.id}:${student.telegram_id}`);
  await pressButton(colleague, `mempromote:${group.id}:${student.telegram_id}`);

  assert.equal((await getMember(group.id, student.id)).role, "member");
  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered, "the button press was not answered");
  assert.ok(answered.params.text.includes("مدیر اصلی"));
});

test("a plain teacher sees the teacher list without action buttons", async () => {
  freshDatabase();
  const { colleague, group } = await seedClassroom();

  await pressButton(colleague, `admgrp:${group.id}`);

  const view = apiCallsFor("editMessageText").at(-1);
  assert.ok(view, "the teacher list was not shown");
  assert.ok(view.params.text.includes("مدیر اصلی"));
  const buttons = buttonsOf(view);
  assert.equal(buttons.some((button) => button.callback_data.startsWith("memdemote:")), false);
  assert.equal(buttons.some((button) => button.callback_data.startsWith("memowner:")), false);
});

test("a plain teacher cannot demote the main admin", async () => {
  freshDatabase();
  const { colleague, owner, group } = await seedClassroom();

  await pressButton(colleague, `memdemote:${group.id}:${owner.telegram_id}`);

  assert.equal((await getMember(group.id, owner.id)).role, "owner");
  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered, "the button press was not answered");
  assert.ok(answered.params.text.includes("مدیر اصلی"));
});

test("another main admin can take the full access away while one stays", async () => {
  freshDatabase();
  const { owner, colleague, group } = await seedClassroom();
  await pressButton(owner, `memowner:${group.id}:${colleague.telegram_id}`);

  resetApiMock();
  await pressButton(colleague, `memdemote:${group.id}:${owner.telegram_id}`);

  // Full access can be revoked without removing the teacher role
  assert.equal((await getMember(group.id, owner.id)).role, "admin");
});

test("the last teacher of a group cannot be demoted", async () => {
  freshDatabase();
  const { owner, student } = await seedClassroom();
  const lonely = await getOrCreateGroup(-600, "کلاس تنها");
  await addMember(lonely.id, owner.id, "owner");
  await addMember(lonely.id, student.id, "member");

  await pressButton(owner, `memdemote:${lonely.id}:${owner.telegram_id}`);

  const member = await getMember(lonely.id, owner.id);
  assert.equal(member.role, "owner");
  const edited = apiCallsFor("editMessageText").at(-1);
  assert.ok(edited.params.text.includes("مدیر اصلی"));
});

test("a teacher can step down when another teacher stays", async () => {
  freshDatabase();
  const { colleague, group } = await seedClassroom();

  await pressButton(colleague, `memdemote:${group.id}:${colleague.telegram_id}`);

  const member = await getMember(group.id, colleague.id);
  assert.equal(member.role, "member");
  assert.equal((await getMember(group.id, (await getOrCreateUser(100, "owner")).id)).role, "owner");
});

test("someone who is not a teacher of the group cannot change roles", async () => {
  freshDatabase();
  const { student, colleague, group } = await seedClassroom();

  await pressButton(student, `memdemote:${group.id}:${colleague.telegram_id}`);

  assert.equal((await getMember(group.id, colleague.id)).role, "admin");
  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered, "the button press was not answered");
  assert.ok(answered.params.text.includes("برای مدیریت این گروه باید معلم آن باشید"));
});

test("a member can be made a teacher", async () => {
  freshDatabase();
  const { owner, student, group } = await seedClassroom();

  await pressButton(owner, `mempromote:${group.id}:${student.telegram_id}`);

  assert.equal((await getMember(group.id, student.id)).role, "admin");
  const edited = apiCallsFor("editMessageText").at(-1);
  assert.ok(edited.params.text.includes("معلم"));
});

test("a group without a main admin gets the first teacher as the main admin", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(100, "teacher");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");

  await pressButton(teacher, `admgrp:${group.id}`);

  assert.equal((await getMember(group.id, teacher.id)).role, "owner");
});

test("the global admin of the bot is the main admin of the group", async () => {
  freshDatabase();
  await setSetting("admin_ids", "100");
  const global = await getOrCreateUser(100, "global");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, global.id, "admin");

  await pressButton(global, `admgrp:${group.id}`);

  assert.equal((await getMember(group.id, global.id)).role, "owner");
});

test("a main admin of the group cannot demote the global admin of the bot", async () => {
  freshDatabase();
  await setSetting("admin_ids", "100");
  const { owner, colleague, group } = await seedClassroom();
  // Another teacher receives full access and becomes an owner
  await pressButton(owner, `memowner:${group.id}:${colleague.telegram_id}`);

  resetApiMock();
  await pressButton(colleague, `memdemote:${group.id}:${owner.telegram_id}`);

  assert.equal((await getMember(group.id, owner.id)).role, "owner");
  const edited = apiCallsFor("editMessageText").at(-1);
  assert.ok(edited.params.text.includes("مدیر کل"));
});

test("a main admin of one group cannot touch another group", async () => {
  freshDatabase();
  const { owner, colleague, group } = await seedClassroom();
  await pressButton(owner, `memowner:${group.id}:${colleague.telegram_id}`);

  const otherGroup = await getOrCreateGroup(-600, "کلاس دیگر");
  const otherTeacher = await getOrCreateUser(400, "other");
  await addMember(otherGroup.id, otherTeacher.id, "admin");

  resetApiMock();
  await pressButton(colleague, `memdemote:${otherGroup.id}:${otherTeacher.telegram_id}`);

  assert.equal((await getMember(otherGroup.id, otherTeacher.id)).role, "admin");
  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered.params.text.includes("برای مدیریت این گروه باید معلم آن باشید"));
});

test("a user who manages no group gets a clear answer", async () => {
  freshDatabase();
  const stranger = await getOrCreateUser(500, "stranger");

  await messageHandler(
    { chat: { id: stranger.telegram_id, type: "private" }, from: { id: stranger.telegram_id }, text: "/admins" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  assert.ok(sent.params.text.includes("برای مدیریت معلم‌ها باید در یک گروه معلم ثبت شده باشید"));
});
