
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { resetApiMock, setApiResponse } from "sdk";
import { resetFetchMock, setFetchHandler } from "sdk/fetch";

import * as schema from "../tgcloud/schema.js";
import { resetSettingsCache, setSetting } from "../tgcloud/lib/config.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { createSubmission } from "../tgcloud/lib/repo/submissions.js";
import { listQuizzesForSubmission } from "../tgcloud/lib/repo/quizzes.js";
import examEndpoint from "../tgcloud/endpoints/exam.js";
import startExamEndpoint from "../tgcloud/endpoints/startExam.js";
import answerEndpoint from "../tgcloud/endpoints/answer.js";

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetApiMock();
  resetFetchMock();
  resetSettingsCache();
  return database;
}

function activeWindow() {
  const now = Date.now();
  return {
    startsOn: new Date(now - 86400000).toISOString().slice(0, 10),
    endsOn: new Date(now + 3 * 86400000).toISOString().slice(0, 10),
    dueAt: new Date(now + 3 * 86400000).toISOString(),
  };
}

async function seedStudentSubmission() {
  const teacher = await getOrCreateUser(100, "teacher");
  const student = await getOrCreateUser(200, "student");
  const group = await getOrCreateGroup(-500, "class");
  await addMember(group.id, teacher.id, "admin");
  await addMember(group.id, student.id, "member");
  const assignment = await createAssignment({
    groupId: group.id,
    title: "homework",
    ...activeWindow(),
    reminderSlots: "evening",
    isRecurring: false,
    createdBy: teacher.id,
  });
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "exam-file",
    fileType: "document",
    fileSize: 2048,
    submittedAt: new Date().toISOString(),
    status: "pending",
  });
  return { teacher, student, group, assignment, submission };
}

function studentContext() {
  return { initData: { user: { id: 200, username: "student" } } };
}

function homeworkBytes() {
  const bytes = new Uint8Array(2048);
  bytes.set(new TextEncoder().encode("%PDF-1.4\n"));
  bytes.set(new TextEncoder().encode("\n%%EOF"), bytes.length - 6);
  return bytes;
}

test("the mini app exam flow goes from the setup to the scorecard", async () => {
  freshDatabase();
  const { submission } = await seedStudentSubmission();
  setApiResponse("getFileContent", homeworkBytes());

  const empty = await examEndpoint({ submission_id: submission.id }, studentContext());
  assert.equal(empty.total, 0);
  assert.equal(empty.current, null);
  assert.equal(empty.scorecard, null);

  const started = await startExamEndpoint(
    { submission_id: submission.id, count: 3, level: "n4", locale: "fa" },
    studentContext(),
  );
  assert.equal(started.total, 3);
  assert.ok(started.current, "the first question is missing");
  assert.equal(started.current.options.length, 4);
  assert.equal(typeof started.current.order_index, "number");
  assert.equal(typeof started.current.total, "number");

  let state = started;
  while (state.current) {
    const question = state.current;
    state = await answerEndpoint(
      {
        submission_id: submission.id,
        order_index: question.order_index,
        answer: 0,
      },
      studentContext(),
    );
  }

  assert.equal(state.finished, true);
  assert.ok(state.scorecard, "the scorecard is missing");
  assert.equal(state.scorecard.total, 3);
  assert.equal(state.scorecard.results.length, 3);
});

test("the mini app exam keeps the level and the wanted question count", async () => {
  freshDatabase();
  const { submission } = await seedStudentSubmission();
  setApiResponse("getFileContent", homeworkBytes());

  const started = await startExamEndpoint(
    { submission_id: submission.id, count: 3, level: "n3", locale: "fa" },
    studentContext(),
  );
  assert.equal(started.level, "n3", "the level is not in the exam state");
  assert.equal(started.requested, 3, "the wanted count is not in the exam state");

  const quizzes = await listQuizzesForSubmission(submission.id);
  assert.equal(quizzes.length, 3);
  for (const quiz of quizzes) {
    assert.equal(quiz.level, "n3", "the level of the exam is missing in the database");
    assert.equal(Number(quiz.requested_count), 3, "the wanted count is missing in the database");
  }
});

test("the mini app exam state keeps the order index as a number", async () => {
  freshDatabase();
  const { submission } = await seedStudentSubmission();
  setApiResponse("getFileContent", homeworkBytes());

  const started = await startExamEndpoint(
    { submission_id: submission.id, count: 3, level: "n3", locale: "en" },
    studentContext(),
  );
  const orderIndex = started.current.order_index;
  assert.equal(Number.isInteger(orderIndex), true, `order_index is ${typeof orderIndex}`);

  const answered = await answerEndpoint(
    { submission_id: submission.id, order_index: orderIndex, answer: 1 },
    studentContext(),
  );
  assert.equal(answered.answered, 1);
  assert.ok(answered.current, "the second question is missing");
});

test("the mini app exam is built when the model writes a Persian gloss in an option", async () => {
  freshDatabase();
  const { submission } = await seedStudentSubmission();
  await setSetting("gemini_api_key", "test-key");
  resetSettingsCache();
  setApiResponse("getFileContent", homeworkBytes());

  // The model adds a Persian gloss beside a Japanese option
  const answer = {
    questions: Array.from({ length: 3 }, (_, index) => ({
      question: `کدام جمله درست است؟ ${index + 1}`,
      options: [
        `昨日、学校へ行きました。 ${index + 1}`,
        `昨日、学校へ行きます。 ${index + 1}`,
        index === 1 ? "夢（ゆめ） — رویا" : `昨日、学校に行きました。 ${index + 1}`,
        `昨日、学校に行きます。 ${index + 1}`,
      ],
      correct_index: 0,
      explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
    })),
  };
  setFetchHandler(GEMINI_URL, () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }],
  }));

  const started = await startExamEndpoint(
    { submission_id: submission.id, count: 3, level: "n5", locale: "fa" },
    studentContext(),
  );

  assert.equal(started.total, 3, "the exam was not built");
  const quizzes = await listQuizzesForSubmission(submission.id);
  assert.equal(quizzes.length, 3, "the questions were not saved");
  for (const quiz of quizzes) {
    const options = JSON.parse(quiz.options_json);
    for (const option of options) {
      assert.ok(
        !/[\u0600-\u06FF]/.test(option),
        `the saved option still has Persian text: ${option}`,
      );
    }
  }
});
