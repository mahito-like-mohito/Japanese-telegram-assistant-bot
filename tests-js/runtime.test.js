// Every message and Mini App open runs due work because serverless has no timer

import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock, setApiResponse, throwApiError } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { base64Encode } from "../tgcloud/lib/ai/base64.js";
import { selectAll, sql, eq } from "../tgcloud/lib/db.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment, getActiveAssignmentsForUser } from "../tgcloud/lib/repo/assignments.js";
import { createSubmission } from "../tgcloud/lib/repo/submissions.js";
import { getByUniqueKey, scheduleReminder } from "../tgcloud/lib/repo/reminders.js";
import { scheduleForAssignment } from "../tgcloud/lib/services/reminders.js";
import { resetSettingsCache, loadSettings, setSetting } from "../tgcloud/lib/config.js";
import { runDueWork, TICK_LAST_RUN_KEY } from "../tgcloud/lib/bot/tick.js";
import { ensureBotSetup, BOT_SETUP_KEY, GROUP_COMMANDS } from "../tgcloud/lib/bot/commands.js";
import { reminderType } from "../tgcloud/lib/services/reminder_slots.js";
import messageHandler from "../tgcloud/handlers/message.js";
import meEndpoint from "../tgcloud/endpoints/me.js";
import reviewQueueEndpoint from "../tgcloud/endpoints/reviewQueue.js";
import createAssignmentEndpoint from "../tgcloud/endpoints/createAssignment.js";
import settingsEndpoint from "../tgcloud/endpoints/settings.js";

const NOW = "2026-10-30T08:00:00.000Z";

function minutesAgo(minutes = 1) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  resetApiMock();
  return database;
}

function activeWindow(daysAhead = 3) {
  const now = Date.now();
  const start = new Date(now - 86400000);
  const due = new Date(now + daysAhead * 86400000);
  return {
    startsOn: start.toISOString().slice(0, 10),
    endsOn: due.toISOString().slice(0, 10),
    dueAt: due.toISOString(),
  };
}

function futureWindow(days = 1) {
  const start = new Date(Date.now() + 86400000);
  const end = new Date(Date.now() + days * 86400000);
  return {
    starts_on: start.toISOString().slice(0, 10),
    ends_on: end.toISOString().slice(0, 10),
  };
}

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین صفحه ۳",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  return { teacher, student, group, assignment };
}

test("a due reminder is sent to the group and to the student", async () => {
  freshDatabase();
  const { student, group, assignment } = await seedClassroom();
  await scheduleReminder(assignment.id, group.id, "2026-10-30T07:50:00.000Z", reminderType("morning"));

  const result = await runDueWork(NOW);
  assert.equal(result.skipped, false);
  assert.equal(result.reminders.sent, 1);

  const sent = apiCallsFor("sendMessage").map((call) => call.params.chat_id);
  assert.ok(sent.includes(group.chat_id), "the group did not get the reminder");
  assert.ok(sent.includes(student.telegram_id), "the student did not get the reminder");

  const reminderCalls = apiCallsFor("sendMessage");
  assert.ok(
    reminderCalls.every((call) => call.params.parse_mode === "HTML"),
    "the reminder text has HTML tags but was not sent as HTML",
  );
  assert.ok(reminderCalls.some((call) => String(call.params.text ?? "").includes("<b>")));

  const rows = await selectAll(sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignment.id)}`);
  assert.equal(rows[0].status, "sent");
});

test("a second tick right after the first one is skipped", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  await scheduleReminder(assignment.id, group.id, "2026-10-30T07:50:00.000Z", reminderType("morning"));

  await runDueWork(NOW);
  const second = await runDueWork(NOW);
  assert.equal(second.skipped, true);

  const rows = await selectAll(sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignment.id)}`);
  assert.equal(rows[0].status, "sent");
  // Teachers receive no private reminders for their own assignments
  assert.equal(apiCallsFor("sendMessage").length, 2);
});

test("the tick timestamp is stored so the throttle survives between invocations", async () => {
  freshDatabase();
  await runDueWork(NOW);
  const rows = await selectAll(sql`SELECT value FROM app_settings WHERE ${eq("key", TICK_LAST_RUN_KEY)}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].value, NOW);
});

test("the message handler runs the tick for every incoming message", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  await scheduleReminder(assignment.id, group.id, minutesAgo(), reminderType("morning"));

  await messageHandler({ chat: { id: 100, type: "private" }, from: { id: 100 }, text: "سلام" }, {});

  const rows = await selectAll(sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignment.id)}`);
  assert.equal(rows[0].status, "sent");
});

test("the mini app overview endpoint runs the tick too", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  await scheduleReminder(assignment.id, group.id, minutesAgo(), reminderType("morning"));

  await meEndpoint({}, { initData: { user: { id: 100 } } });

  const rows = await selectAll(sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignment.id)}`);
  assert.equal(rows[0].status, "sent");
});

test("the bot setup runs once and registers the command menu", async () => {
  freshDatabase();
  await setSetting("admin_ids", "100");

  const first = await ensureBotSetup();
  assert.equal(first.ran, true);
  assert.ok(apiCallsFor("setMyCommands").length >= 3, "the command scopes were not registered");

  const rows = await selectAll(sql`SELECT value FROM app_settings WHERE ${eq("key", BOT_SETUP_KEY)}`);
  assert.ok(rows[0].value, "the setup state was not stored");
  assert.notEqual(rows[0].value, "true");

  resetApiMock();
  const second = await ensureBotSetup();
  assert.equal(second.ran, false);
  assert.equal(apiCallsFor("setMyCommands").length, 0);
});

test("a new command makes the menu register again", async () => {
  freshDatabase();
  await ensureBotSetup();

  GROUP_COMMANDS.push({ command: "sync_test", description: "آزمایش" });
  try {
    resetApiMock();
    const again = await ensureBotSetup();
    assert.equal(again.ran, true);
    assert.ok(apiCallsFor("setMyCommands").length >= 3);
  } finally {
    GROUP_COMMANDS.pop();
  }
});

test("the Mini App button is registered with the Open label", async () => {
  freshDatabase();
  await setSetting("webapp_url", "https://app12.tgcloud.ai/");
  resetApiMock();

  await ensureBotSetup();

  const button = apiCallsFor("setChatMenuButton").at(-1);
  assert.ok(button, "the Mini App button was not registered");
  assert.equal(button.params.menu_button.text, "Open");
  assert.equal(button.params.menu_button.web_app.url, "https://app12.tgcloud.ai/");
});

test("the command menu of the teacher scope reaches every teacher of the groups", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(100, "teacher");
  const colleague = await getOrCreateUser(300, "colleague");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "owner");
  await addMember(group.id, colleague.id, "admin");

  resetApiMock();
  await ensureBotSetup();

  const scopes = apiCallsFor("setMyCommands").map((call) => call.params.scope);
  assert.ok(
    scopes.some((scope) => scope?.type === "chat" && scope.chat_id === teacher.telegram_id),
    "the main admin has no private chat menu",
  );
  assert.ok(
    scopes.some((scope) => scope?.type === "chat" && scope.chat_id === colleague.telegram_id),
    "the teacher has no private chat menu",
  );
});

test("a teacher does not get the assignments of the group", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(100, "teacher");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "owner");
  await addMember(group.id, student.id, "member");
  const assignment = await createAssignment({
    groupId: group.id,
    title: "تکلیف",
    description: "شرح",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  assert.deepEqual(await getActiveAssignmentsForUser(teacher.id, new Date().toISOString()), []);
  const forStudent = await getActiveAssignmentsForUser(student.id, new Date().toISOString());
  assert.equal(forStudent.length, 1);
  assert.equal(forStudent[0].id, assignment.id);
});

test("a group teacher can claim the admin role while no admin is set", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();

  const result = await settingsEndpoint(
    { admin_ids: "100", webapp_url: "https://app12.tgcloud.ai/" },
    { initData: { user: { id: teacher.telegram_id } } },
  );

  assert.deepEqual(result.applied.sort(), ["admin_ids", "webapp_url"]);
  const settings = await loadSettings();
  assert.deepEqual(settings.adminIds, [100]);
  assert.equal(settings.webapp_url, "https://app12.tgcloud.ai/");
});

test("a student cannot change the settings", async () => {
  freshDatabase();
  const { student } = await seedClassroom();

  await assert.rejects(
    () => settingsEndpoint({ admin_ids: "999" }, { initData: { user: { id: student.telegram_id } } }),
    /admin/i,
  );
});

test("after the admin is set, only the admin can change the settings", async () => {
  freshDatabase();
  const { teacher, student } = await seedClassroom();
  await setSetting("admin_ids", String(teacher.telegram_id));

  await assert.rejects(
    () => settingsEndpoint({ admin_ids: "999" }, { initData: { user: { id: student.telegram_id } } }),
    /admin/i,
  );

  const result = await settingsEndpoint(
    { gemini_model: "gemini-3.8-flash" },
    { initData: { user: { id: teacher.telegram_id } } },
  );
  assert.deepEqual(result.applied, ["gemini_model"]);
});

test("the gemini key is never returned to the client", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();
  await setSetting("admin_ids", String(teacher.telegram_id));
  await setSetting("gemini_api_key", "secret-key");

  const result = await settingsEndpoint({}, { initData: { user: { id: teacher.telegram_id } } });
  assert.equal(result.settings.gemini_api_key, "set");
  assert.ok(!JSON.stringify(result).includes("secret-key"));
});

test("an invalid setting value is refused", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();
  await setSetting("admin_ids", String(teacher.telegram_id));

  await assert.rejects(
    () =>
      settingsEndpoint(
        { webapp_url: "http://insecure.example.com/" },
        { initData: { user: { id: teacher.telegram_id } } },
      ),
    /invalid/i,
  );
});

test("the review queue tells the teacher how many submissions each group has", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const second = await getOrCreateGroup(-501, "کلاس دوم");
  await addMember(second.id, teacher.id, "admin");
  const emptyGroup = await getOrCreateGroup(-502, "کلاس خالی");
  await addMember(emptyGroup.id, teacher.id, "admin");
  const secondAssignment = await createAssignment({
    groupId: second.id,
    title: "تمرین صفحه ۴",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");
  await addMember(second.id, student.id, "member");
  await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-a",
    fileType: "document",
    fileSize: 10,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });
  await createSubmission({
    assignmentId: secondAssignment.id,
    userId: student.id,
    fileId: "file-b",
    fileType: "document",
    fileSize: 10,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });

  const all = await reviewQueueEndpoint({}, { initData: { user: { id: teacher.telegram_id } } });
  assert.equal(all.pending_total, 2);
  assert.equal(all.groups.length, 3);
  const counts = all.groups.map((entry) => entry.pending).sort();
  assert.deepEqual(counts, [0, 1, 1]);
  assert.equal(
    all.groups.find((entry) => entry.id === emptyGroup.id).pending,
    0,
    "a group with no pending work is missing",
  );

  const one = await reviewQueueEndpoint(
    { group_id: group.id },
    { initData: { user: { id: teacher.telegram_id } } },
  );
  assert.equal(one.items.length, 1, "the queue of the other group was sent too");
  assert.equal(one.items[0].assignment.group_id, group.id);
  assert.equal(one.pending_total, 2, "the total of every group is lost");
  assert.equal(one.groups.length, 3, "the group metadata of the filtered response is missing");

  const summary = await reviewQueueEndpoint(
    { summary_only: true },
    { initData: { user: { id: teacher.telegram_id } } },
  );
  assert.equal(summary.items.length, 0, "the summary loaded the submissions too");
  assert.equal(summary.groups.length, 3);
  assert.equal(summary.pending_total, 2);
});

test("the mini app creates an assignment and schedules its reminders", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();

  const result = await createAssignmentEndpoint(
    {
      group_id: String(group.id),
      title: "تکلیف مینی اپ",
      description: "شرح کوتاه",
      ...futureWindow(1),
      reminder_slots: "morning,noon,afternoon,evening",
    },
    { initData: { user: { id: teacher.telegram_id } } },
  );

  assert.equal(result.assignment.title, "تکلیف مینی اپ");
  assert.equal(result.assignment.group_id, group.id);
  assert.equal(result.group_sent, true);
  assert.equal(result.reminders_scheduled, true);
  assert.ok(result.reminder_count > 0, "the reminders were not scheduled");
  assert.equal(apiCallsFor("sendMessage").length, 1, "the group announcement was not sent");
});

test("the mini app creates an assignment with an attachment", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("sendDocument", {
    message_id: 55,
    document: { file_id: "doc-1", file_size: 2 },
  });

  const result = await createAssignmentEndpoint(
    {
      group_id: String(group.id),
      title: "تکلیف با فایل",
      description: "",
      ...futureWindow(1),
      reminder_slots: "evening",
      file_base64: "aGk=",
      filename: "a.txt",
      mime_type: "text/plain",
    },
    { initData: { user: { id: teacher.telegram_id } } },
  );

  assert.equal(result.assignment.has_attachment, true);
  assert.equal(result.assignment.attachment_type, "document");
  assert.equal(apiCallsFor("sendDocument").length, 2, "the file was not sent to the teacher and group");
});

test("an attachment upload failure has a clear endpoint error", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  throwApiError("sendDocument", 400, "bad file");

  await assert.rejects(
    () =>
      createAssignmentEndpoint(
        {
          group_id: String(group.id),
          title: "تکلیف با فایل",
          description: "",
          ...futureWindow(1),
          reminder_slots: "evening",
          file_base64: "aGk=",
          filename: "a.txt",
          mime_type: "text/plain",
        },
        { initData: { user: { id: teacher.telegram_id } } },
      ),
    (error) =>
      error?.type === "ENDPOINT_ERROR" &&
      error.parameters?.code === "attachment_upload_failed" &&
      error.parameters?.status === 503,
  );
});

test("the mini app refuses an unbounded assignment window", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();

  await assert.rejects(
    () =>
      createAssignmentEndpoint(
        {
          group_id: String(group.id),
          title: "تکلیف طولانی",
          description: "",
          ...futureWindow(40),
          reminder_slots: "evening",
        },
        { initData: { user: { id: teacher.telegram_id } } },
      ),
    (error) =>
      error?.type === "ENDPOINT_ERROR" && error.parameters?.code === "invalid_range",
  );
  assert.equal(apiCallsFor("sendMessage").length, 0, "an invalid range reached the group");
});

test("many reminders are scheduled in one idempotent batch", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const window = futureWindow(10);
  const assignment = await createAssignment({
    groupId: group.id,
    title: "تکلیف چندروزه",
    startsOn: window.starts_on,
    endsOn: window.ends_on,
    dueAt: `${window.ends_on}T20:29:59.000Z`,
    reminderSlots: "morning,noon,afternoon,evening",
    isRecurring: false,
    createdBy: teacher.id,
  });

  const first = await scheduleForAssignment(assignment, "Asia/Tehran");
  const second = await scheduleForAssignment(assignment, "Asia/Tehran");
  const rows = await selectAll(
    sql`SELECT * FROM reminders WHERE ${eq("assignment_id", assignment.id)}`,
  );

  assert.equal(first.length, 40);
  assert.equal(second.length, 0, "the same reminder plan was inserted twice");
  assert.equal(rows.length, 40);
});

test("reminders keep their unique key so the tick cannot send them twice", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();

  const first = await scheduleReminder(
    assignment.id,
    group.id,
    "2026-10-30T07:50:00.000Z",
    reminderType("morning"),
  );
  const second = await scheduleReminder(
    assignment.id,
    group.id,
    "2026-10-30T07:50:00.000Z",
    reminderType("morning"),
  );

  assert.ok(first);
  assert.equal(second, null);
  assert.equal((await getByUniqueKey(first.unique_key)).status, "pending");
});

test("a teacher attachment chunk is idempotent and completion creates one assignment", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const uploadId = "assignment_upload_direct_123";
  const context = { initData: { user: { id: teacher.telegram_id } } };
  const fields = {
    group_id: String(group.id),
    title: "تکلیف تکه‌ای",
    description: "",
    ...futureWindow(1),
    reminder_slots: "evening",
  };
  const chunk = {
    action: "attachment_chunk",
    upload_id: uploadId,
    chunk_index: 0,
    total_chunks: 1,
    file_size: 5,
    chunk_size: 5,
    filename: "a.txt",
    mime_type: "text/plain",
    chunk_base64: "aGVsbG8=",
    ...fields,
  };
  setApiResponse("sendDocument", {
    message_id: 71,
    document: { file_id: "assignment-doc", file_size: 5 },
  });

  const first = await createAssignmentEndpoint(chunk, context);
  const repeated = await createAssignmentEndpoint(chunk, context);
  assert.equal(first.received_chunks, 1);
  assert.equal(repeated.received_chunks, 1);

  await assert.rejects(
    () =>
      createAssignmentEndpoint(
        { ...chunk, chunk_base64: "aGVsbG9=" },
        context,
      ),
    (error) => error?.parameters?.code === "upload_chunk_mismatch",
  );

  const completed = await createAssignmentEndpoint(
    { action: "attachment_complete", upload_id: uploadId },
    context,
  );
  const repeatedComplete = await createAssignmentEndpoint(
    { action: "attachment_complete", upload_id: uploadId },
    context,
  );
  assert.equal(repeatedComplete.assignment.id, completed.assignment.id);
  assert.equal(apiCallsFor("sendDocument").length, 2, "the file was sent more than once");

  const assignments = await selectAll(sql`
    SELECT id, source_upload_id, file_id, file_type
    FROM assignments
    WHERE ${eq("source_upload_id", uploadId)}
  `);
  assert.equal(assignments.length, 1);
  assert.equal(assignments[0].file_id, "assignment-doc");
  assert.equal(assignments[0].file_type, "document");

  const uploads = await selectAll(sql`
    SELECT assignment_id, state, kind FROM submission_uploads
    WHERE ${eq("upload_id", uploadId)}
  `);
  assert.equal(uploads[0].assignment_id, completed.assignment.id);
  assert.equal(uploads[0].state, "accepted");
  assert.equal(uploads[0].kind, "assignment");
});

test("a large teacher attachment is sent directly to Telegram", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const uploadId = "assignment_upload_large_123";
  const context = { initData: { user: { id: teacher.telegram_id } } };
  const content = new Uint8Array(600 * 1024 + 1);
  content.set(new TextEncoder().encode("%PDF-1.4\n"));
  const fields = {
    group_id: String(group.id),
    title: "تکلیف بزرگ",
    description: "",
    ...futureWindow(1),
    reminder_slots: "evening",
  };
  setApiResponse("sendDocument", {
    message_id: 72,
    document: { file_id: "large-assignment-doc", file_size: content.length },
  });

  await createAssignmentEndpoint(
    {
      action: "attachment_chunk",
      upload_id: uploadId,
      chunk_index: 0,
      total_chunks: 1,
      file_size: content.length,
      chunk_size: content.length,
      filename: "large.pdf",
      mime_type: "application/pdf",
      chunk_base64: base64Encode(content),
      ...fields,
    },
    context,
  );
  const completed = await createAssignmentEndpoint(
    { action: "attachment_complete", upload_id: uploadId },
    context,
  );
  const documentCount = apiCallsFor("sendDocument").length;
  const repeated = await createAssignmentEndpoint(
    { action: "attachment_complete", upload_id: uploadId },
    context,
  );

  assert.equal(repeated.assignment.id, completed.assignment.id);
  assert.equal(apiCallsFor("sendDocument").length, documentCount, "the attachment was announced twice");
  assert.equal(completed.assignment.attachment_type, "document");
  assert.equal(
    apiCallsFor("sendMessage").some((call) => call.params.reply_markup),
    false,
    "a file link was sent instead of the document",
  );
  const teacherDocument = apiCallsFor("sendDocument").find(
    (call) => call.params.chat_id === teacher.telegram_id,
  );
  assert.ok(teacherDocument, "the teacher did not receive the attachment");
  assert.equal(teacherDocument.params.document.filename, "large.pdf");
  assert.deepEqual(teacherDocument.params.document.bytes, content);

  const assignments = await selectAll(sql`
    SELECT file_id, file_type, source_upload_id FROM assignments
    WHERE ${eq("source_upload_id", uploadId)}
  `);
  assert.equal(assignments.length, 1);
  assert.equal(assignments[0].file_id, "large-assignment-doc");
  assert.equal(assignments[0].file_type, "document");
});
