
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, BotApiError, resetApiMock, setApiResponse, throwApiError } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { selectAll, sql } from "../tgcloud/lib/db.js";
import { resetSettingsCache } from "../tgcloud/lib/config.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import {
  getGroup,
  getGroupByChatId,
  getOrCreateGroup,
  listAdminGroupsForUser,
} from "../tgcloud/lib/repo/groups.js";
import {
  addMember,
  getGroupMembers,
  getMember,
  getUserGroups,
} from "../tgcloud/lib/repo/members.js";
import { listMemberships } from "../tgcloud/lib/repo/member_history.js";
import { listAudit, logAudit } from "../tgcloud/lib/repo/audit.js";
import { tick } from "../tgcloud/lib/bot/tick.js";
import { syncGroup, resetBotIdentity, sweepTeacherGroups } from "../tgcloud/lib/services/membership_sync.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { scheduleReminder } from "../tgcloud/lib/repo/reminders.js";
import { getActiveAssignmentsForUser } from "../tgcloud/lib/repo/assignments.js";
import { listForAssignment } from "../tgcloud/lib/repo/reminders.js";
import messageHandler from "../tgcloud/handlers/message.js";
import callbackHandler from "../tgcloud/handlers/callback_query.js";
import chatMemberHandler from "../tgcloud/handlers/chat_member.js";
import myChatMemberHandler from "../tgcloud/handlers/my_chat_member.js";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  resetApiMock();
  resetBotIdentity();
  return database;
}

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین",
    startsOn: "2026-06-07",
    endsOn: "2026-06-12",
    dueAt: "2026-06-12T20:29:00Z",
    createdBy: teacher.id,
  });
  await scheduleReminder(assignment.id, group.id, "2026-06-08T08:00:00Z", "morning");

  return { teacher, student, group, assignment };
}

function memberUpdate(chatId, telegramId, status) {
  return {
    chat: { id: chatId, type: "supergroup" },
    from: { id: 999, username: "moderator" },
    date: 1,
    old_chat_member: { status: "member", user: { id: telegramId } },
    new_chat_member: { status, user: { id: telegramId } },
  };
}

test("a member who leaves the group loses access to its assignments", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();

  const result = await chatMemberHandler(memberUpdate(group.chat_id, 200, "left"), {});

  assert.equal(result.changed, true);
  assert.equal(await getMember(group.id, student.id), null);
  assert.deepEqual(await getUserGroups(student.id), []);
  assert.deepEqual(await getActiveAssignmentsForUser(student.id, "2026-06-08T00:00:00Z"), []);

  const history = await listMemberships(group.id);
  const closed = history.find((row) => row.user_id === student.id);
  assert.equal(closed.left_reason, "left");
  assert.ok(closed.left_at);

  const audit = await listAudit({ groupId: group.id });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, "member_left");
  assert.equal(audit[0].target_telegram_id, 200);
  assert.equal(audit[0].source, "event");
});

test("the bot leaving the group deactivates it, cancels reminders and warns the admins", async () => {
  freshDatabase();
  const { teacher, student, group, assignment } = await seedClassroom();

  const result = await myChatMemberHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: 999, username: "moderator" },
      old_chat_member: { status: "administrator", user: { id: 1 } },
      new_chat_member: { status: "kicked", user: { id: 1 } },
    },
    {},
  );

  assert.equal(result.changed, true);
  const group2 = await getGroup(group.id);
  assert.equal(group2.is_active, false);
  assert.equal(group2.deactivate_reason, "bot_removed");
  assert.deepEqual(await getGroupMembers(group.id), []);
  assert.deepEqual(await getUserGroups(teacher.id), []);
  assert.deepEqual(await getUserGroups(student.id), []);
  assert.deepEqual((await listAdminGroupsForUser(teacher.id)).map((row) => row.id), []);

  const reminders = await listForAssignment(assignment.id);
  assert.equal(reminders[0].status, "cancelled");

  const notices = apiCallsFor("sendMessage").filter((call) => call.params.chat_id === teacher.telegram_id);
  assert.equal(notices.length, 1);
  assert.ok(String(notices[0].params.text).includes("بات"));
});

test("the bot coming back activates the group and restores its members", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();

  await myChatMemberHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: 999 },
      old_chat_member: { status: "administrator", user: { id: 1 } },
      new_chat_member: { status: "kicked", user: { id: 1 } },
    },
    {},
  );

  const result = await myChatMemberHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: 999 },
      old_chat_member: { status: "kicked", user: { id: 1 } },
      new_chat_member: { status: "administrator", user: { id: 1 } },
    },
    {},
  );

  assert.equal(result.changed, true);
  assert.equal((await getGroup(group.id)).is_active, true);
  const members = await getGroupMembers(group.id);
  assert.deepEqual(members.map((row) => row.user_id).sort(), [teacher.id, student.id].sort());
});

test("a member who left for good does not come back with the group", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();

  await chatMemberHandler(memberUpdate(group.chat_id, 200, "kicked"), {});
  await myChatMemberHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: 999 },
      old_chat_member: { status: "administrator", user: { id: 1 } },
      new_chat_member: { status: "administrator", user: { id: 1 } },
    },
    {},
  );

  const members = await getGroupMembers(group.id);
  assert.equal(members.some((row) => row.user_id === student.id), false);
});

test("the teacher can revoke a member's access with /remove_member", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/remove_member @student",
    },
    {},
  );

  assert.equal(await getMember(group.id, student.id), null);
  assert.deepEqual(await getUserGroups(student.id), []);
  const audit = await listAudit({ groupId: group.id });
  assert.equal(audit[0].action, "member_removed");
  assert.equal(audit[0].actor_telegram_id, teacher.telegram_id);
});

test("/forget_group removes the group from the lists and /setup brings it back", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/forget_group",
    },
    {},
  );

  assert.equal((await getGroup(group.id)).is_active, false);
  assert.deepEqual(await getUserGroups(teacher.id), []);
  assert.deepEqual((await listAdminGroupsForUser(teacher.id)).map((row) => row.id), []);

  resetApiMock();
  setApiResponse("getChatMember", { status: "administrator" });
  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup", title: "کلاس" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/setup",
    },
    {},
  );

  assert.equal((await getGroup(group.id)).is_active, true);
  const members = await getGroupMembers(group.id);
  assert.deepEqual(members.map((row) => row.user_id).sort(), [teacher.id, student.id].sort());
});

test("/delete_group erases the group and its records", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/delete_group",
    },
    {},
  );
  assert.notEqual(await getGroupByChatId(group.chat_id), null);

  resetApiMock();
  setApiResponse("getChatMember", { status: "administrator" });
  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/delete_group yes",
    },
    {},
  );

  assert.equal(await getGroupByChatId(group.chat_id), null);
  const assignments = await selectAll(sql`SELECT * FROM assignments WHERE id = ${assignment.id}`);
  assert.deepEqual(assignments, []);
});

test("the audit log only keeps the recent records", async () => {
  freshDatabase();
  const { group } = await seedClassroom();
  await logAudit({
    action: "member_added",
    groupId: group.id,
    at: "2026-01-01T00:00:00.000Z",
  });
  await logAudit({
    action: "member_added",
    groupId: group.id,
    at: "2026-06-01T00:00:00.000Z",
  });

  await tick("2026-06-08T00:00:00.000Z");

  const audit = await listAudit({ groupId: group.id });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].at, "2026-06-01T00:00:00.000Z");
});

test("the sync takes the access of the members who are no longer in the group", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", (params) => {
    if (params.user_id === 999) return { status: "administrator" };
    if (params.user_id === 200) return { status: "left" };
    return { status: "member" };
  });

  const result = await syncGroup(group.chat_id);

  assert.equal(result.ok, true);
  assert.equal(result.checked, 2);
  assert.equal(result.removed, 1);
  assert.equal(await getMember(group.id, student.id), null);
  assert.deepEqual(await getUserGroups(student.id), []);
  const audit = await listAudit({ groupId: group.id });
  assert.equal(audit[0].action, "member_left");
  assert.equal(audit[0].source, "sync");
});

test("the sync keeps the members who are still in the group", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", { status: "member" });

  const result = await syncGroup(group.chat_id);

  assert.equal(result.removed, 0);
  assert.equal(result.remaining, 0);
  assert.notEqual(await getMember(group.id, student.id), null);
});

test("the sync stops at the batch limit and picks up the rest later", async () => {
  freshDatabase();
  const { group } = await seedClassroom();
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", { status: "member" });

  const first = await syncGroup(group.chat_id, { batch: 1 });
  assert.equal(first.checked, 1);
  assert.equal(first.remaining, 1);

  const second = await syncGroup(group.chat_id, { batch: 1 });
  assert.equal(second.checked, 1);
  assert.equal(second.remaining, 0);
});

test("the sync deactivates a group that does not exist anymore", async () => {
  freshDatabase();
  const { group } = await seedClassroom();
  throwApiError("getChat", 400, "Bad Request: chat not found");

  const result = await syncGroup(group.chat_id);

  assert.equal(result.reason, "group_gone");
  assert.equal((await getGroup(group.id)).is_active, false);
  assert.deepEqual(await getGroupMembers(group.id), []);
});

test("an unclear telegram error never removes a member", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  throwApiError("getChatMember", 500, "Internal Server Error");

  const result = await syncGroup(group.chat_id);

  assert.equal(result.removed, 0);
  assert.notEqual(await getMember(group.id, student.id), null);
});

test("the sync trusts telegram only when the bot is an admin of the group", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", (params) => {
    if (params.user_id === 999) return { status: "member" };
    throw new BotApiError("getChatMember", 400, "Bad Request: user not found");
  });

  const result = await syncGroup(group.chat_id);

  assert.equal(result.botIsAdmin, false);
  assert.equal(result.removed, 0);
  assert.notEqual(await getMember(group.id, student.id), null);
});

test("the group admin can sync the members with /sync", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", (params) => {
    if (params.user_id === 100) return { status: "administrator" };
    if (params.user_id === 999) return { status: "administrator" };
    return { status: "left" };
  });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/sync",
    },
    {},
  );

  assert.equal(await getMember(group.id, student.id), null);
  const sent = apiCallsFor("sendMessage");
  assert.ok(sent.length >= 1);
});

test("the sweep from the private chat deactivates a group that was deleted", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");

  const result = await sweepTeacherGroups(teacher.id);

  assert.equal(result.gone, 1);
  assert.equal((await getGroup(group.id)).is_active, false);
  assert.deepEqual(await getUserGroups(student.id), []);
  assert.deepEqual(
    (await listAdminGroupsForUser(teacher.id)).map((row) => row.id),
    [],
    "the dead group is still in the group list",
  );
});

test("the sweep from the private chat keeps a group that still exists", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  setApiResponse("getChat", { id: group.chat_id, type: "supergroup" });
  setApiResponse("getChatMember", { status: "member" });

  const result = await sweepTeacherGroups(teacher.id);

  assert.equal(result.gone, 0);
  assert.equal((await getGroup(group.id)).is_active, true);
});

test("the private /sync cleans up the groups that no longer exist", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");

  await messageHandler(
    {
      chat: { id: teacher.telegram_id, type: "private" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/sync",
    },
    {},
  );

  assert.equal((await getGroup(group.id)).is_active, false);
  const sent = apiCallsFor("sendMessage").at(-1);
  assert.ok(sent.params.text.includes("پویش"));
});

test("the private sweep offers to erase the dead group", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");

  await messageHandler(
    {
      chat: { id: teacher.telegram_id, type: "private" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/sync",
    },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const button = sent.params.reply_markup.inline_keyboard.flat()[0];
  assert.equal(button.callback_data, `syncpurge:${group.id}`);
});

test("the erase button comes back on the next private /sync", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");

  await messageHandler(
    {
      chat: { id: teacher.telegram_id, type: "private" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/sync",
    },
    {},
  );
  resetApiMock();

  await messageHandler(
    {
      chat: { id: teacher.telegram_id, type: "private" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/sync",
    },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const button = sent.params.reply_markup.inline_keyboard.flat()[0];
  assert.equal(button.callback_data, `syncpurge:${group.id}`);
});

test("erasing a dead group asks first and then removes the records", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");
  await sweepTeacherGroups(teacher.id);
  resetApiMock();

  await callbackHandler(
    {
      id: "cb-purge",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 9 },
      data: `syncpurge:${group.id}`,
    },
    {},
  );

  const question = apiCallsFor("editMessageText").at(-1);
  assert.ok(question.params.text.includes("برگشت‌پذیر نیست"));
  assert.notEqual(await getGroup(group.id), null, "the group was erased without a confirmation");

  await callbackHandler(
    {
      id: "cb-purge-ok",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 9 },
      data: `syncpurgeok:${group.id}`,
    },
    {},
  );

  assert.equal(await getGroup(group.id), null);
  const assignments = await selectAll(sql`SELECT * FROM assignments WHERE id = ${assignment.id}`);
  assert.deepEqual(assignments, []);
});

test("the purge button cannot erase a group that is still alive", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();

  await callbackHandler(
    {
      id: "cb-purge-live",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 9 },
      data: `syncpurge:${group.id}`,
    },
    {},
  );

  assert.notEqual(await getGroup(group.id), null);
  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered.params.text.includes("پاک‌کردن این گروه برای شما مجاز نیست"));
});

test("somebody who was never a teacher cannot erase a dead group", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const stranger = await getOrCreateUser(500, "stranger");
  setApiResponse("getMe", { id: 999, username: "teacherbot" });
  throwApiError("getChat", 400, "Bad Request: chat not found");
  await sweepTeacherGroups(teacher.id);
  resetApiMock();

  await callbackHandler(
    {
      id: "cb-purge-stranger",
      from: { id: stranger.telegram_id, username: "stranger" },
      message: { chat: { id: stranger.telegram_id }, message_id: 9 },
      data: `syncpurgeok:${group.id}`,
    },
    {},
  );

  assert.notEqual(await getGroup(group.id), null);
});
