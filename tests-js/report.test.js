
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";

import * as schema from "../tgcloud/schema.js";
import { execute, selectAll, sql } from "../tgcloud/lib/db.js";
import { resetSettingsCache } from "../tgcloud/lib/config.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import {
  createSubmission,
  createSubmissionUpload,
  updateSubmissionStatus,
} from "../tgcloud/lib/repo/submissions.js";
import { scheduleReminder } from "../tgcloud/lib/repo/reminders.js";
import { createQuiz, recordQuizAnswer } from "../tgcloud/lib/repo/quizzes.js";
import { upsertVocab, reviewVocab } from "../tgcloud/lib/repo/vocab.js";
import { buildStudentActivity, studentName } from "../tgcloud/lib/services/analytics.js";
import { runRetention } from "../tgcloud/lib/services/retention.js";
import { tick } from "../tgcloud/lib/bot/tick.js";
import reportEndpoint from "../tgcloud/endpoints/report.js";

const DAY = "2026-06-07";
const AT = "2026-06-07T10:00:00Z";
const NOW = "2026-06-08T10:00:00Z";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  return database;
}

async function stamp(table, id, columns) {
  const sets = Object.keys(columns).map((name) => `${name} = :${name}`).join(", ");
  const params = { ":id": id };
  for (const [name, value] of Object.entries(columns)) params[`:${name}`] = value;
  await execute(`UPDATE ${table} SET ${sets} WHERE id = :id`, params);
}

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher", "Teacher One");
  const student = await getOrCreateUser(200, "student", "Student One");
  const group = await getOrCreateGroup(-500, "کلاس اول");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");
  await stamp("group_member_history", 1, { joined_at: AT });
  await stamp("group_member_history", 2, { joined_at: AT });

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین",
    startsOn: DAY,
    endsOn: DAY,
    dueAt: "2026-06-07T12:00:00Z",
    createdBy: teacher.id,
  });
  await stamp("assignments", assignment.id, { created_at: AT });

  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    submittedAt: AT,
    status: "in_review",
  });
  await stamp("submissions", submission.id, { submitted_at: AT, updated_at: AT });

  const reminder = await scheduleReminder(
    assignment.id,
    group.id,
    "2026-06-07T08:00:00Z",
    "morning",
  );
  await stamp("reminders", reminder.id, { run_at: AT, sent_at: AT, status: "sent" });

  const card = await upsertVocab(student.id, "cat", "گربه", null, null, null, "manual", null, AT);
  await reviewVocab(card.id, student.id, 2, AT);

  return { teacher, student, group, assignment, submission, card };
}

test("the name of the user is stored and refreshed", async () => {
  freshDatabase();
  const user = await getOrCreateUser(100, "teacher", "Teacher One");
  assert.equal(user.first_name, "Teacher One");

  const renamed = await getOrCreateUser(100, "teacher", "Teacher Two");
  assert.equal(renamed.first_name, "Teacher Two");

  const rows = await selectAll(sql`SELECT first_name FROM users WHERE telegram_id = 100`);
  assert.equal(rows[0].first_name, "Teacher Two");
});

test("the student activity counts the work of every student of the group", async () => {
  freshDatabase();
  const { teacher, student, group, assignment, submission } = await seedClassroom();
  const other = await getOrCreateUser(201, "other", "Other One");
  await addMember(group.id, other.id, "member");

  await updateSubmissionStatus(submission.id, "approved");
  await stamp("submissions", submission.id, { updated_at: AT });
  const quiz = await createQuiz(submission.id, "سؤال", ["الف", "ب"], 0);
  await recordQuizAnswer(quiz.id, 0, true);
  assert.ok(quiz.id > 0);

  const activity = await buildStudentActivity({
    groups: [group],
    days: 7,
    now: NOW,
    timezone: "Asia/Tehran",
  });

  assert.equal(activity.length, 2, "both students must be listed");
  const row = activity.find((item) => item.user_id === student.id);
  assert.equal(row.submissions, 1);
  assert.equal(row.approved, 1);
  assert.equal(row.quizzes, 1);
  assert.equal(row.quiz_correct, 1);
  assert.equal(row.avg_score, 1);
  assert.equal(row.vocab_reviews, 1);
  assert.equal(row.vocab_success, 1);
  assert.equal(row.vocab_cards, 1);
  assert.equal(row.vocab_learned, 1);
  assert.equal(row.last_activity, AT);

  const idle = activity.find((item) => item.user_id === other.id);
  assert.equal(idle.submissions, 0);
  assert.equal(idle.avg_score, null);
  assert.equal(idle.last_activity, null);
  assert.ok(teacher.id > 0 && assignment.id > 0);
});

test("the student activity shows the name and not the telegram id", async () => {
  freshDatabase();
  const { student, group } = await seedClassroom();

  const activity = await buildStudentActivity({
    groups: [group],
    days: 7,
    now: NOW,
    timezone: "Asia/Tehran",
  });

  const row = activity.find((item) => item.user_id === student.id);
  assert.equal(row.name, "Student One");
  assert.equal(row.username, "student");
  assert.equal(row.telegram_id, undefined, "the telegram id must not be sent");
  assert.equal(studentName(row), "Student One");
});

test("the teachers are not counted as students", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();

  const activity = await buildStudentActivity({
    groups: [group],
    days: 7,
    now: NOW,
    timezone: "Asia/Tehran",
  });

  assert.equal(activity.some((row) => row.user_id === teacher.id), false);
});

test("the student activity of one group does not mix the other groups", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const otherGroup = await getOrCreateGroup(-501, "کلاس دوم");
  const stranger = await getOrCreateUser(300, "stranger");
  await addMember(otherGroup.id, stranger.id, "member");

  const mine = await buildStudentActivity({
    groups: [group],
    days: 7,
    now: NOW,
    timezone: "Asia/Tehran",
  });
  assert.equal(mine.some((row) => row.user_id === stranger.id), false);

  const both = await buildStudentActivity({
    groups: [group, otherGroup],
    days: 7,
    now: NOW,
    timezone: "Asia/Tehran",
  });
  assert.equal(both.some((row) => row.user_id === stranger.id), true);
  assert.ok(teacher.id > 0);
});

test("a teacher sees only the groups of their own", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const strangerGroup = await getOrCreateGroup(-501, "کلاس دیگر");
  const stranger = await getOrCreateUser(300, "stranger");
  await addMember(strangerGroup.id, stranger.id, "admin");

  const mine = await reportEndpoint({}, { initData: { user: { id: teacher.telegram_id } } });
  assert.equal(mine.groups.length, 1);
  assert.equal(mine.groups[0].id, group.id);

  await assert.rejects(
    () =>
      reportEndpoint(
        { group_id: strangerGroup.id },
        { initData: { user: { id: teacher.telegram_id } } },
      ),
    /not managed|forbidden/i,
  );
});

test("the report endpoint gives the teacher the activity of their own students", async () => {
  freshDatabase();
  const { teacher, student, group } = await seedClassroom();

  const mine = await reportEndpoint({}, { initData: { user: { id: teacher.telegram_id } } });
  assert.equal(mine.student_activity.length, 1);
  assert.equal(mine.student_activity[0].user_id, student.id);
  assert.equal(mine.student_activity[0].group_id, group.id);
  assert.equal(mine.student_activity[0].name, "Student One");
});

test("the report endpoint has no old summary or chart", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();

  const mine = await reportEndpoint({}, { initData: { user: { id: teacher.telegram_id } } });
  assert.equal(mine.totals, undefined);
  assert.equal(mine.series, undefined);
  assert.equal(mine.groups_breakdown, undefined);
  assert.equal(mine.live, undefined);
});

test("a student cannot see the report", async () => {
  freshDatabase();
  const { student } = await seedClassroom();

  await assert.rejects(
    () => reportEndpoint({}, { initData: { user: { id: student.telegram_id } } }),
    /teacher/i,
  );
});

test("the tick runs the retention and keeps no daily stats", async () => {
  freshDatabase();
  await seedClassroom();

  const result = await tick(NOW);

  assert.equal(result.analytics, undefined, "the old analytics must not run");
  assert.ok(result.retention, "the tick did not run the retention");
  assert.equal(result.retention.skipped, false);

  const tables = await selectAll(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'daily_stats'`,
  );
  assert.equal(tables.length, 0, "the daily stats table must be gone");
});

test("the retention removes the old rows but keeps the cards and the pending reminders", async () => {
  freshDatabase();
  const { teacher, group, assignment, student, card } = await seedClassroom();

  const old = await scheduleReminder(
    assignment.id,
    group.id,
    "2026-01-01T08:00:00Z",
    "morning",
  );
  await stamp("reminders", old.id, { run_at: "2026-01-01T08:00:00Z", status: "sent" });
  const pending = await scheduleReminder(
    assignment.id,
    group.id,
    "2027-01-01T08:00:00Z",
    "evening",
  );

  await reviewVocab(card.id, student.id, 2, "2026-01-02T10:00:00Z");
  await execute(
    "UPDATE vocab_reviews SET reviewed_at = :at WHERE id = :id",
    { ":at": "2026-01-02T10:00:00Z", ":id": 2 },
  );

  const result = await runRetention("2026-06-08T10:00:00Z");

  assert.ok(result.reminders.rows >= 1, "the old reminder was not removed");
  assert.ok(result.vocab_reviews.rows >= 1, "the old vocab review was not removed");

  const reminders = await selectAll(sql`SELECT * FROM reminders`);
  assert.equal(reminders.some((row) => row.id === old.id), false);
  assert.equal(reminders.some((row) => row.id === pending.id), true, "the pending reminder was removed");

  const cards = await selectAll(sql`SELECT * FROM vocab_cards`);
  assert.equal(cards.length, 1, "the vocabulary card was removed");
  assert.ok(teacher.id > 0 && group.id > 0 && student.id > 0);
});

test("the retention keeps an accepted upload while its AI summary is unfinished", async () => {
  freshDatabase();
  const { student, assignment } = await seedClassroom();
  const old = "2026-01-01T00:00:00.000Z";

  const pending = await createSubmissionUpload({
    uploadId: "upload_retention_pending",
    userId: student.id,
    assignmentId: assignment.id,
    filename: "homework.pdf",
    mimeType: "application/pdf",
    fileSize: 1024 * 1024 + 1,
    totalChunks: 2,
  });
  const abandoned = await createSubmissionUpload({
    uploadId: "upload_retention_abandoned",
    userId: student.id,
    assignmentId: assignment.id,
    filename: "abandoned.pdf",
    mimeType: "application/pdf",
    fileSize: 1024,
    totalChunks: 1,
  });

  await execute(
    `UPDATE submission_uploads
     SET state = 'accepted', ai_state = 'pending', updated_at = :updated_at
     WHERE upload_id = :upload_id`,
    { ":updated_at": old, ":upload_id": pending.upload_id },
  );
  await execute(
    `UPDATE submission_uploads
     SET state = 'uploading', updated_at = :updated_at
     WHERE upload_id = :upload_id`,
    { ":updated_at": old, ":upload_id": abandoned.upload_id },
  );
  for (const uploadId of [pending.upload_id, abandoned.upload_id]) {
    await execute(
      `INSERT INTO submission_upload_chunks (upload_id, chunk_index, data, created_at)
       VALUES (:upload_id, 0, :data, :created_at)`,
      {
        ":upload_id": uploadId,
        ":data": "Y2h1bms=",
        ":created_at": old,
      },
    );
  }

  await runRetention("2026-06-08T10:00:00Z");

  const uploads = await selectAll(sql`SELECT * FROM submission_uploads`);
  const chunks = await selectAll(sql`SELECT * FROM submission_upload_chunks`);
  assert.equal(
    uploads.some((row) => row.upload_id === pending.upload_id),
    true,
    "the accepted upload with unfinished AI work was removed",
  );
  assert.equal(
    uploads.some((row) => row.upload_id === abandoned.upload_id),
    false,
    "the abandoned upload was not removed",
  );
  assert.equal(
    chunks.some((row) => row.upload_id === pending.upload_id),
    true,
    "the resumable AI chunks were removed",
  );
  assert.equal(
    chunks.some((row) => row.upload_id === abandoned.upload_id),
    false,
    "the abandoned chunks were not removed",
  );
});
