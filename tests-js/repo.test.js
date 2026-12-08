import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import * as schema from "../tgcloud/schema.js";

import { eq, execute, selectAll, sql } from "../tgcloud/lib/db.js";
import { getOrCreateUser, getUserById } from "../tgcloud/lib/users.js";

import {
  deleteGroup,
  getGroup,
  getGroupByChatId,
  getOrCreateGroup,
  listActiveGroups,
  listAdminGroupsForUser,
} from "../tgcloud/lib/repo/groups.js";
import {
  addMember,
  addMemberWithStatus,
  countAdmins,
  getGroupAdminUsers,
  getGroupMembers,
  getGroupMembersWithUsers,
  getMember,
  getUserGroups,
  setMemberRole,
} from "../tgcloud/lib/repo/members.js";
import {
  createAssignment,
  deleteAssignments,
  getActiveAssignmentsForUser,
  getPastAssignmentsForUser,
  listAssignmentsForGroups,
} from "../tgcloud/lib/repo/assignments.js";
import {
  createSubmission,
  deleteSubmissionsForUser,
  getApprovedAssignmentIds,
  getApprovedUserIds,
  getStatusesForUser,
  getSubmission,
  getSubmissionFor,
  getSubmissionStatusesOfUser,
  getSubmittedUserIds,
  replaceSubmissionContent,
  updateSubmissionStatus,
} from "../tgcloud/lib/repo/submissions.js";
import {
  createQuiz,
  createQuizzes,
  getOptions,
  getQuizAt,
  getQuizForSubmission,
  listQuizzesForSubmission,
  quizAnswerStats,
  quizStateForUser,
  recordQuizAnswer,
} from "../tgcloud/lib/repo/quizzes.js";
import { createReview, getReviewForSubmission, updateReviewStatus } from "../tgcloud/lib/repo/reviews.js";
import {
  countPendingByGroup,
  listSubmissionsForReview,
  userCanManageSubmission,
} from "../tgcloud/lib/repo/review_queue.js";
import {
  getHiddenAssignmentIds,
  getHidersOfAssignment,
  hideAssignmentsForUser,
  unhideAllForUser,
} from "../tgcloud/lib/repo/hides.js";
import {
  countDue,
  countVocab,
  deleteVocab,
  listDue,
  listVocab,
  reviewVocab,
  upsertVocab,
} from "../tgcloud/lib/repo/vocab.js";
import {
  buildUniqueKey,
  getByUniqueKey,
  getDueReminders,
  listForAssignment,
  markFailed,
  markSent,
  scheduleReminder,
} from "../tgcloud/lib/repo/reminders.js";
import { deleteUser } from "../tgcloud/lib/users.js";

const NOW = "2026-06-08T00:00:00Z";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  return database;
}

async function makeGroup(chatId = -100, title = "class") {
  return await getOrCreateGroup(chatId, title, "Asia/Tehran");
}

async function makeAssignment(groupId, createdBy, overrides = {}) {
  return await createAssignment({
    groupId,
    title: "homework",
    startsOn: "2026-06-07",
    endsOn: "2026-06-12",
    dueAt: "2026-06-12T20:29:00Z",
    createdBy,
    ...overrides,
  });
}

async function makeSubmission(assignmentId, userId, status = "pending") {
  return await createSubmission({
    assignmentId,
    userId,
    fileId: "F1",
    fileType: "photo",
    submittedAt: "2026-06-08T10:00:00Z",
    status,
  });
}

test("group is created once and its title is refreshed", async () => {
  freshDatabase();
  const first = await getOrCreateGroup(42, "English Class");
  const second = await getOrCreateGroup(42, "English Class v2");
  assert.equal(first.id, second.id);
  assert.equal(second.title, "English Class v2");
  assert.equal(second.is_active, true);
  assert.equal(second.timezone, "Asia/Tehran");
  assert.ok(second.created_at.endsWith("Z"));
  assert.equal(await getGroupByChatId(999), null);
  assert.equal((await getGroup(first.id)).chat_id, 42);
});

test("only active groups and admin memberships are listed", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(1, "teacher");
  const student = await getOrCreateUser(2, "student");
  const group = await makeGroup(-100, "class");
  const archived = await makeGroup(-200, "archived");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");
  await execute("UPDATE groups SET is_active = 0 WHERE id = :id", { ":id": archived.id });

  assert.deepEqual((await listActiveGroups()).map((row) => row.id), [group.id]);
  assert.deepEqual((await listAdminGroupsForUser(teacher.id)).map((row) => row.id), [group.id]);
  assert.deepEqual((await listAdminGroupsForUser(student.id)).map((row) => row.id), []);
  assert.deepEqual((await listAdminGroupsForUser(student.id, true)).map((row) => row.id), [group.id]);
});

test("membership is unique and the role can change", async () => {
  freshDatabase();
  const user = await getOrCreateUser(10, "u");
  const group = await makeGroup(1, "g");
  assert.deepEqual(await getGroupMembers(group.id), []);

  const first = await addMember(group.id, user.id, "member");
  const second = await addMember(group.id, user.id, "admin");
  assert.equal(first.id, second.id);
  assert.equal(second.role, "admin");
  assert.equal(await countAdmins(group.id), 1);

  const status = await addMemberWithStatus(group.id, user.id);
  assert.equal(status.created, false);
  assert.equal(status.member.id, first.id);

  const promoted = await setMemberRole(group.id, user.id, "member");
  assert.equal(promoted.role, "member");
  assert.equal(await setMemberRole(group.id, 999, "admin"), null);
  assert.equal((await getMember(group.id, user.id)).role, "member");
  assert.deepEqual((await getUserGroups(user.id)).map((row) => row.group_id), [group.id]);
});

test("members can be listed together with their users", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(111, "teacher");
  const student = await getOrCreateUser(222, "student");
  const group = await makeGroup(-100, "class");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");

  const pairs = await getGroupMembersWithUsers(group.id);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].member.user_id, teacher.id);
  assert.equal(pairs[0].user.telegram_id, 111);
  assert.equal(pairs[1].user.username, "student");

  const admins = await getGroupAdminUsers(group.id);
  assert.deepEqual(admins.map((row) => row.telegram_id), [111]);
});

test("assignments for a user respect membership, deadline, group state and hides", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(-100, "g");
  await addMember(group.id, user.id, "member");
  const active = await makeAssignment(group.id, user.id);
  const past = await makeAssignment(group.id, user.id, { title: "old", dueAt: "2026-01-01T00:00:00Z" });

  assert.deepEqual((await getActiveAssignmentsForUser(user.id, NOW)).map((row) => row.id), [active.id]);
  assert.deepEqual((await getPastAssignmentsForUser(user.id, NOW)).map((row) => row.id), [past.id]);
  assert.equal(active.is_recurring, false);
  assert.equal(active.reminder_slots, "");
  assert.deepEqual((await listAssignmentsForGroups([group.id])).map((row) => row.id), [active.id, past.id]);
  assert.deepEqual(await listAssignmentsForGroups([]), []);

  await hideAssignmentsForUser(user.id, [active.id]);
  assert.deepEqual(await getActiveAssignmentsForUser(user.id, NOW), []);
  assert.deepEqual((await getActiveAssignmentsForUser(user.id, NOW, true)).map((row) => row.id), [active.id]);

  await execute("UPDATE groups SET is_active = 0 WHERE id = :id", { ":id": group.id });
  assert.deepEqual(await getActiveAssignmentsForUser(user.id, NOW, true), []);
});

test("a submission is unique per assignment and user", async () => {
  freshDatabase();
  const user = await getOrCreateUser(10, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);

  const submission = await makeSubmission(assignment.id, user.id);
  assert.ok(submission.id);
  assert.equal(submission.status, "pending");
  assert.equal(submission.file_id, "F1");

  await assert.rejects(() => makeSubmission(assignment.id, user.id));
  const found = await getSubmissionFor(assignment.id, user.id);
  assert.equal(found.id, submission.id);
  assert.equal(await getSubmissionFor(assignment.id, 999), null);
  assert.equal((await getSubmission(submission.id)).id, submission.id);
});

test("submission status changes are stored and summarised", async () => {
  freshDatabase();
  const user = await getOrCreateUser(10, "u");
  const group = await makeGroup(1, "g");
  const first = await makeAssignment(group.id, user.id);
  const second = await makeAssignment(group.id, user.id, { title: "second" });
  const approved = await makeSubmission(first.id, user.id, "approved");
  await makeSubmission(second.id, user.id, "pending");

  await updateSubmissionStatus(approved.id, "in_review");
  assert.equal((await getSubmission(approved.id)).status, "in_review");

  assert.deepEqual(await getStatusesForUser(user.id, []), {});
  assert.deepEqual(await getStatusesForUser(user.id, [first.id, second.id]), {
    [first.id]: "in_review",
    [second.id]: "pending",
  });
  assert.deepEqual(await getApprovedAssignmentIds(user.id), new Set());
  assert.deepEqual(await getSubmittedUserIds(first.id), new Set([user.id]));
  assert.deepEqual(await getSubmissionStatusesOfUser(user.id), ["in_review", "pending"]);

  await updateSubmissionStatus(approved.id, "approved");
  assert.deepEqual(await getApprovedAssignmentIds(user.id), new Set([first.id]));
  assert.deepEqual(await getApprovedUserIds(first.id), new Set([user.id]));
});

test("replacing submission content clears quiz and review", async () => {
  freshDatabase();
  const user = await getOrCreateUser(10, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id, "revision");
  await createQuiz(submission.id, "q", ["a", "b"], 0);
  await createReview(submission.id, "old", "quiz_ready");

  const updated = await replaceSubmissionContent(
    submission,
    99,
    "F2",
    "document",
    10,
    "2026-06-09T12:00:00Z",
  );
  assert.equal(updated.status, "pending");
  assert.equal(updated.file_id, "F2");
  assert.equal(updated.message_id, 99);
  assert.equal(updated.submitted_at, "2026-06-09T12:00:00.000Z");
  assert.deepEqual(await listQuizzesForSubmission(submission.id), []);
  assert.equal(await getReviewForSubmission(submission.id), null);
});

test("deleting user submissions only touches that user and removes children", async () => {
  freshDatabase();
  const owner = await getOrCreateUser(1, "owner");
  const other = await getOrCreateUser(2, "other");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, owner.id);
  const mine = await makeSubmission(assignment.id, owner.id, "approved");
  await makeSubmission(assignment.id, other.id, "approved");
  await createQuiz(mine.id, "q", ["a"], 0);
  await createReview(mine.id, "summary");

  assert.equal(await deleteSubmissionsForUser(owner.id, []), 0);
  assert.equal(await deleteSubmissionsForUser(owner.id, [assignment.id]), 1);
  const remaining = await selectAll(sql`SELECT * FROM submissions`);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].user_id, other.id);
  assert.deepEqual(await selectAll(sql`SELECT * FROM quizzes`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM reviews`), []);
});

test("quiz questions keep their order and are only created once", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id);

  const quiz = await createQuiz(submission.id, "Which is correct?", ["I goed", "I went"], 1, "توضیح");
  assert.ok(quiz.id);
  assert.deepEqual(getOptions(quiz), ["I goed", "I went"]);
  assert.equal(quiz.is_correct, null);

  const otherUser = await getOrCreateUser(2, "other");
  const other = await makeSubmission(assignment.id, otherUser.id, "revision");
  const created = await createQuizzes(other.id, [
    ["q1", ["a", "b"], 0, null],
    ["q2", ["c", "d"], 1, "توضیح دوم"],
  ]);
  assert.deepEqual(created.map((row) => row.order_index), [0, 1]);
  assert.deepEqual(created.map((row) => row.question), ["q1", "q2"]);
  assert.deepEqual(getOptions(created[1]), ["c", "d"]);

  const again = await createQuizzes(other.id, [["q3", ["e"], 0, null]]);
  assert.deepEqual(again.map((row) => row.question), ["q1", "q2"]);
  assert.equal((await getQuizForSubmission(other.id)).question, "q1");
  assert.equal((await getQuizAt(other.id, 1)).question, "q2");
  assert.equal(await getQuizAt(other.id, 7), null);
});

test("only the first quiz answer is stored", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id);
  const quiz = await createQuiz(submission.id, "q", ["a", "b"], 0);

  await recordQuizAnswer(quiz.id, 0, true);
  const stored = await getQuizAt(submission.id, 0);
  assert.equal(stored.user_answer, 0);
  assert.equal(stored.is_correct, true);
  assert.equal(stored.attempts, 1);

  await recordQuizAnswer(quiz.id, 1, false);
  const again = await getQuizAt(submission.id, 0);
  assert.equal(again.user_answer, 0);
  assert.equal(again.is_correct, true);
  assert.equal(again.attempts, 1);
});

test("quiz state counts total and unanswered questions", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id);
  const first = await createQuiz(submission.id, "q1", ["a"], 0);
  await createQuiz(submission.id, "q2", ["b"], 1, null, 1);
  await recordQuizAnswer(first.id, 0, true);

  assert.deepEqual(await quizStateForUser(user.id, []), {});
  assert.deepEqual(await quizStateForUser(user.id, [assignment.id]), {
    [assignment.id]: { total: 2, unanswered: 1 },
  });
  assert.deepEqual(await quizAnswerStats(user.id), { answered: 1, correct: 1 });
});

test("review keeps the reviewer and the feedback", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const teacher = await getOrCreateUser(2, "teacher");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, teacher.id);
  const submission = await makeSubmission(assignment.id, user.id);

  const review = await createReview(submission.id, "summary", "pending", "grammar");
  assert.equal(review.status, "pending");
  assert.equal(review.topic, "grammar");
  assert.equal(review.ai_summary, "summary");
  assert.equal((await getReviewForSubmission(submission.id)).id, review.id);

  await updateReviewStatus(review.id, "approved", "خوب بود", teacher.id);
  const updated = await getReviewForSubmission(submission.id);
  assert.equal(updated.status, "approved");
  assert.equal(updated.feedback_fa, "خوب بود");
  assert.equal(updated.reviewed_by, teacher.id);
  assert.ok(updated.reviewed_at);
});

test("review queue only lists in_review submissions of the given groups", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(111, "teacher");
  const student = await getOrCreateUser(222, "student");
  const group = await makeGroup(-100, "class");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");
  const assignment = await makeAssignment(group.id, teacher.id);
  const submission = await makeSubmission(assignment.id, student.id, "in_review");

  const rows = await listSubmissionsForReview([group.id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].submission.status, "in_review");
  assert.equal(rows[0].submission.file_id, "F1");
  assert.equal(rows[0].assignment.title, "homework");
  assert.equal(rows[0].user.telegram_id, 222);

  assert.deepEqual(await listSubmissionsForReview([]), []);
  assert.deepEqual(await listSubmissionsForReview([999]), []);
  assert.equal(await userCanManageSubmission(submission.id, [group.id]), true);
  assert.equal(await userCanManageSubmission(submission.id, [999]), false);
  assert.equal(await userCanManageSubmission(submission.id, []), false);

  await updateSubmissionStatus(submission.id, "approved");
  assert.deepEqual(await listSubmissionsForReview([group.id]), []);
});

test("the pending count is given for each group separately", async () => {
  freshDatabase();
  const teacher = await getOrCreateUser(111, "teacher");
  const student = await getOrCreateUser(222, "student");
  const other = await getOrCreateUser(223, "other");
  const first = await makeGroup(-100, "first");
  const second = await makeGroup(-200, "second");
  await addMember(first.id, teacher.id, "admin");
  await addMember(second.id, teacher.id, "admin");
  await addMember(first.id, student.id, "member");
  await addMember(second.id, student.id, "member");
  await addMember(second.id, other.id, "member");

  const firstAssignment = await makeAssignment(first.id, teacher.id);
  const secondAssignment = await makeAssignment(second.id, teacher.id);
  await makeSubmission(firstAssignment.id, student.id, "in_review");
  await makeSubmission(secondAssignment.id, student.id, "in_review");
  await makeSubmission(secondAssignment.id, teacher.id, "in_review");
  await makeSubmission(secondAssignment.id, other.id, "pending");

  const counts = await countPendingByGroup([first.id, second.id]);
  assert.deepEqual(
    counts.sort((left, right) => left.group_id - right.group_id),
    [
      { group_id: first.id, pending: 1 },
      { group_id: second.id, pending: 2 },
    ],
  );

  assert.deepEqual(await countPendingByGroup([]), []);
  assert.deepEqual(await countPendingByGroup([999]), []);
});

test("hiding assignments is idempotent and reversible", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const first = await makeAssignment(group.id, user.id);
  const second = await makeAssignment(group.id, user.id, { title: "second" });

  assert.equal(await hideAssignmentsForUser(user.id, []), 0);
  assert.equal(await hideAssignmentsForUser(user.id, [first.id, second.id]), 2);
  assert.equal(await hideAssignmentsForUser(user.id, [first.id]), 0);
  assert.deepEqual(await getHiddenAssignmentIds(user.id), new Set([first.id, second.id]));
  assert.deepEqual(await getHidersOfAssignment(first.id), new Set([user.id]));
  assert.equal(await unhideAllForUser(user.id), 2);
  assert.deepEqual(await getHiddenAssignmentIds(user.id), new Set());
});

test("vocab upsert is idempotent and review schedules the next repetition", async () => {
  freshDatabase();
  const user = await getOrCreateUser(999, "u");
  const first = await upsertVocab(user.id, "Abandon", "رها کردن");
  const second = await upsertVocab(user.id, "abandon", "رها کردن دوباره");
  assert.equal(first.id, second.id);
  assert.equal(second.translation_fa, "رها کردن دوباره");
  assert.equal(second.word_en, "abandon");
  assert.equal(await countVocab(user.id), 1);
  assert.equal(await countDue(user.id), 1);
  assert.equal((await listDue(user.id)).length, 1);

  const reviewed = await reviewVocab(first.id, user.id, 2);
  assert.ok(reviewed);
  assert.ok(reviewed.interval_days >= 1);
  assert.equal(reviewed.repetitions, 1);
  assert.equal(await countDue(user.id), 0);

  await reviewVocab(first.id, user.id, 2);
  const history = await selectAll(sql`SELECT * FROM vocab_reviews WHERE ${eq("user_id", user.id)}`);
  assert.equal(history.length, 2);
  await assert.rejects(() => upsertVocab(user.id, "   ", "بدون ترجمه"));
});

test("vocab list filters by text and deleting a card removes its history", async () => {
  freshDatabase();
  const user = await getOrCreateUser(999, "u");
  const hello = await upsertVocab(user.id, "Hello", "سلام");
  await upsertVocab(user.id, "World", "دنیا");

  assert.equal((await listVocab(user.id)).length, 2);
  const filtered = await listVocab(user.id, 50, 0, "hel");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, hello.id);

  assert.equal(await deleteVocab(hello.id, user.id), true);
  assert.equal(await deleteVocab(hello.id, user.id), false);
  assert.equal((await selectAll(sql`SELECT * FROM vocab_cards`)).length, 1);
  assert.equal((await selectAll(sql`SELECT * FROM vocab_reviews`)).length, 0);
});

test("reminders are idempotent by unique key", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const runAt = "2026-06-12T08:00:00Z";

  assert.equal(buildUniqueKey(assignment.id, "morning", runAt), `a${assignment.id}:morning:202606120800`);
  const first = await scheduleReminder(assignment.id, group.id, runAt, "morning");
  assert.ok(first);
  assert.equal(first.status, "pending");
  assert.equal(first.unique_key, `a${assignment.id}:morning:202606120800`);
  assert.equal(await scheduleReminder(assignment.id, group.id, runAt, "morning"), null);
  assert.equal((await getByUniqueKey(first.unique_key)).id, first.id);

  await scheduleReminder(assignment.id, group.id, "2026-06-13T08:00:00Z", "morning");
  const due = await getDueReminders("2026-06-12T09:00:00Z");
  assert.equal(due.length, 1);
  assert.equal(due[0].id, first.id);
});

test("reminder status only moves from pending", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const reminder = await scheduleReminder(assignment.id, group.id, "2026-06-12T08:00:00Z", "morning");

  await markSent(reminder.id, "2026-06-12T08:00:01Z");
  const sent = await getByUniqueKey(reminder.unique_key);
  assert.equal(sent.status, "sent");
  assert.equal(sent.sent_at, "2026-06-12T08:00:01.000Z");

  await markFailed(reminder.id);
  assert.equal((await getByUniqueKey(reminder.unique_key)).status, "sent");
  assert.equal((await listForAssignment(assignment.id)).length, 1);
});

test("deleting an assignment removes its children and detaches vocab cards", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id);
  await createQuiz(submission.id, "q", ["a"], 0);
  await createReview(submission.id, "summary");
  await scheduleReminder(assignment.id, group.id, "2026-06-12T08:00:00Z", "morning");
  await hideAssignmentsForUser(user.id, [assignment.id]);
  const card = await upsertVocab(user.id, "hello", "سلام", null, null, null, "manual", assignment.id);

  assert.equal(await deleteAssignments([]), 0);
  assert.equal(await deleteAssignments([assignment.id]), 1);
  assert.deepEqual(await selectAll(sql`SELECT * FROM submissions`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM quizzes`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM reviews`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM reminders`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM assignment_hides`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM assignments`), []);
  const stored = await selectAll(sql`SELECT * FROM vocab_cards WHERE ${eq("id", card.id)}`);
  assert.equal(stored[0].assignment_id, null);
});

test("deleting a group removes its members and assignments", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  await addMember(group.id, user.id, "admin");
  const assignment = await makeAssignment(group.id, user.id);
  await makeSubmission(assignment.id, user.id);

  assert.equal(await deleteGroup(group.id), true);
  assert.equal(await deleteGroup(group.id), false);
  assert.deepEqual(await selectAll(sql`SELECT * FROM group_members`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM assignments`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM submissions`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM groups`), []);
});

test("deleting a user removes memberships, submissions, hides and vocab", async () => {
  freshDatabase();
  const user = await getOrCreateUser(1, "u");
  const group = await makeGroup(1, "g");
  await addMember(group.id, user.id, "member");
  const assignment = await makeAssignment(group.id, user.id);
  const submission = await makeSubmission(assignment.id, user.id);
  await createQuiz(submission.id, "q", ["a"], 0);
  await createReview(submission.id, "summary");
  await hideAssignmentsForUser(user.id, [assignment.id]);
  const card = await upsertVocab(user.id, "hello", "سلام");
  await reviewVocab(card.id, user.id, 2);

  assert.equal(await deleteUser(user.id), true);
  assert.equal(await deleteUser(user.id), false);
  assert.equal(await getUserById(user.id), null);
  assert.deepEqual(await selectAll(sql`SELECT * FROM group_members`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM submissions`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM quizzes`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM reviews`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM assignment_hides`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM vocab_cards`), []);
  assert.deepEqual(await selectAll(sql`SELECT * FROM vocab_reviews`), []);
});
