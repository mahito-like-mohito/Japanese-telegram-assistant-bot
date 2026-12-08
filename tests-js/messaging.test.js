
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock, setApiResponse } from "sdk";
import { resetFetchMock, setFetchHandler } from "sdk/fetch";

import * as schema from "../tgcloud/schema.js";
import { selectAll, sql, eq } from "../tgcloud/lib/db.js";
import { getOrCreateUser, getUserById, setPreferences } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember, getGroupMembers, removeMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { createSubmission } from "../tgcloud/lib/repo/submissions.js";
import { createReview } from "../tgcloud/lib/repo/reviews.js";
import { resetSettingsCache, setSetting } from "../tgcloud/lib/config.js";
import { broadcastAssignment } from "../tgcloud/lib/services/broadcast.js";
import { markMissedQuizzes } from "../tgcloud/lib/services/quiz_timeout.js";
import { createQuizzes, listQuizzesForSubmission } from "../tgcloud/lib/repo/quizzes.js";
import { quizScore } from "../tgcloud/lib/services/exam.js";
import { reportQuizScore, sendSubmissionReport } from "../tgcloud/lib/services/submission_report.js";
import { intakeSubmission } from "../tgcloud/lib/services/webapp_intake.js";
import sendFileEndpoint from "../tgcloud/endpoints/sendFile.js";
import messageHandler from "../tgcloud/handlers/message.js";
import callbackHandler from "../tgcloud/handlers/callback_query.js";
import meEndpoint from "../tgcloud/endpoints/me.js";
import { assignmentIdFromStart } from "../tgcloud/lib/bot/_helpers.js";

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

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین صفحه ۳",
    description: "صفحهٔ سوم کتاب",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  return { teacher, group, assignment };
}

async function seedFileAssignment(group, teacher, fileType = "document") {
  return await createAssignment({
    groupId: group.id,
    title: "تکلیف دارای فایل",
    fileId: `assignment-file-${fileType}`,
    fileType,
    ...activeWindow(),
    reminderSlots: "evening",
    isRecurring: false,
    createdBy: teacher.id,
  });
}

test("the assignment start parser accepts only a positive numeric id", () => {
  assert.equal(assignmentIdFromStart("hw_12"), 12);
  assert.equal(assignmentIdFromStart(" hw_12 "), 12);
  for (const value of ["", "hw_0", "hw_-1", "hw_1.5", "hw_12x", "HW_12", "assignment_12"]) {
    assert.equal(assignmentIdFromStart(value), null, `the payload ${value} must be rejected`);
  }
});

test("a plain start shows the short guide only once", async () => {
  freshDatabase();
  const student = await getOrCreateUser(210, "guide_student");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: "/start",
    },
    {},
  );

  const first = apiCallsFor("sendMessage").filter((call) => call.params.chat_id === student.telegram_id).at(-1);
  assert.ok(first, "the first start did not answer");
  assert.ok(first.params.text.includes("/help"), "the first guide is missing");
  assert.equal(first.params.text.split("\n").length, 3, "the first guide is not three lines");

  resetApiMock();
  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: "/start",
    },
    {},
  );

  const second = apiCallsFor("sendMessage").filter((call) => call.params.chat_id === student.telegram_id).at(-1);
  assert.ok(second, "the second start did not answer");
  assert.equal(second.params.text.includes("سلام!"), false, "the guide was shown twice");
  assert.ok(second.params.text.includes("/help"), "the second start must point to the help");
  assert.equal(second.params.text.split("\n").length, 3, "the repeat answer is not short");

  const user = await getUserById(student.id);
  assert.equal(Number(user.seen_guide), 1, "the guide flag was not stored");
});

test("a forged send callback cannot select an assignment outside the student's active list", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(209, "send_student");
  await addMember(group.id, student.id, "member");

  const otherGroup = await getOrCreateGroup(-501, "کلاس دیگر");
  await addMember(otherGroup.id, teacher.id, "admin");
  const foreignAssignment = await createAssignment({
    groupId: otherGroup.id,
    title: "تکلیف گروه دیگر",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, username: "send_student" },
      text: "/send_assignment",
    },
    {},
  );

  const menu = apiCallsFor("sendMessage").at(-1);
  assert.ok(menu.params.reply_markup, "the assignment picker was not sent");
  assert.ok(
    menu.params.reply_markup.inline_keyboard
      .flat()
      .some((button) => button.callback_data === `send:${assignment.id}`),
    "the student's own assignment is missing",
  );

  resetApiMock();
  await callbackHandler(
    {
      id: "cb-forged-send",
      from: { id: student.telegram_id, username: "send_student" },
      message: { chat: { id: student.telegram_id }, message_id: 22 },
      data: `send:${foreignAssignment.id}`,
    },
    {},
  );

  const answered = apiCallsFor("answerCallbackQuery").at(-1);
  assert.ok(answered, "the forged callback was not answered");
  assert.ok(answered.params.text.includes("تکلیف انتخاب‌شده پیدا نشد"));
  assert.equal(apiCallsFor("editMessageText").length, 0, "the foreign assignment was selected");
});

test("an assignment deep link sends the document without the guide", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(211, "document_student");
  await addMember(group.id, student.id, "member");
  const assignment = await seedFileAssignment(group, teacher, "document");
  setApiResponse("sendDocument", { message_id: 71 });

  const result = await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );

  assert.deepEqual(result, {
    delivered: true,
    assignment_id: assignment.id,
    file_type: "document",
    message_id: 71,
  });
  const document = apiCallsFor("sendDocument").at(-1);
  assert.ok(document, "the assignment document was not sent");
  assert.equal(document.params.chat_id, student.telegram_id);
  assert.equal(document.params.document, "assignment-file-document");
  assert.ok(document.params.caption.includes(assignment.title), "the assignment title is missing");
  assert.equal(apiCallsFor("sendPhoto").length, 0, "the document was sent as a photo");
  assert.equal(
    apiCallsFor("sendMessage").filter((call) => call.params.chat_id === student.telegram_id).length,
    0,
    "the deep link sent a guide message",
  );

  const user = await getUserById(student.id);
  assert.equal(Number(user.seen_guide), 0, "an assignment deep link must not claim the guide");
});

test("an assignment deep link sends a photo with the photo method", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(212, "photo_student");
  await addMember(group.id, student.id, "member");
  const assignment = await seedFileAssignment(group, teacher, "photo");
  setApiResponse("sendPhoto", { message_id: 72 });

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );

  const photo = apiCallsFor("sendPhoto").at(-1);
  assert.ok(photo, "the assignment photo was not sent");
  assert.equal(photo.params.chat_id, student.telegram_id);
  assert.equal(photo.params.photo, "assignment-file-photo");
  assert.equal(apiCallsFor("sendDocument").length, 0, "the photo was sent as a document");
});

test("an assignment deep link checks current membership before sending", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(213, "outsider");
  const assignment = await seedFileAssignment(group, teacher, "document");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );

  assert.equal(apiCallsFor("sendDocument").length, 0, "an outsider received the file");
  const denied = apiCallsFor("sendMessage").find((call) => call.params.chat_id === student.telegram_id);
  assert.ok(denied, "the outsider did not get an answer");
  assert.ok(denied.params.text.includes("در دسترس نیست"), "the denial message is missing");

  await addMember(group.id, student.id, "member");
  resetApiMock();
  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );
  assert.equal(apiCallsFor("sendDocument").length, 1, "the new member did not receive the file");

  await removeMember(group.id, student.id, { reason: "test_revocation" });
  resetApiMock();
  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );
  assert.equal(apiCallsFor("sendDocument").length, 0, "a revoked member received the file again");
  const revoked = apiCallsFor("sendMessage").find((call) => call.params.chat_id === student.telegram_id);
  assert.ok(revoked?.params.text.includes("در دسترس نیست"), "the revoked member did not get a denial");
});

test("an invalid assignment payload never falls through to the guide", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(214, "bad_payload_student");
  await addMember(group.id, student.id, "member");
  const assignment = await seedFileAssignment(group, teacher, "document");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: `/start hw_${assignment.id}x`,
    },
    {},
  );

  assert.equal(apiCallsFor("sendDocument").length, 0, "the invalid payload sent a file");
  const answer = apiCallsFor("sendMessage").find((call) => call.params.chat_id === student.telegram_id);
  assert.ok(answer, "the invalid payload did not get an answer");
  assert.ok(answer.params.text.includes("در دسترس نیست"), "the invalid payload fell through to a guide");
});

test("the assignment deep link caption follows the interface language", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(215, "english_student");
  await addMember(group.id, student.id, "member");
  await setPreferences(student.id, { locale: "en" });
  const assignment = await seedFileAssignment(group, teacher, "document");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, language_code: "fa-IR" },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );

  const document = apiCallsFor("sendDocument").at(-1);
  assert.ok(document, "the English assignment was not sent");
  assert.ok(document.params.caption.includes("Assignment file"), "the English caption is missing");
  assert.ok(document.params.caption.includes("Group"), "the English group label is missing");
  assert.equal(document.params.caption.includes("پیوست تکلیف"), false, "the caption stayed Persian");
});

test("a Telegram language aligns the bot with an unsaved Mini App locale", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(217, "inferred_english_student");
  await addMember(group.id, student.id, "member");
  const assignment = await seedFileAssignment(group, teacher, "document");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, language_code: "en-US" },
      text: `/start hw_${assignment.id}`,
    },
    {},
  );

  const document = apiCallsFor("sendDocument").at(-1);
  assert.ok(document, "the inferred-English assignment was not sent");
  assert.ok(document.params.caption.includes("Assignment file"), "the inferred locale was ignored");
});

test("the mini app receives the real bot username for assignment deep links", async () => {
  freshDatabase();
  const student = await getOrCreateUser(216, "mini_app_student");

  const result = await meEndpoint({}, { initData: { user: { id: student.telegram_id } } });
  assert.equal(result.config.bot_username, "mock_bot");
  assert.equal(result.config.default_locale, "fa");
});

test("the group announcement is sent as HTML so the tags are not shown raw", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();

  await broadcastAssignment(assignment, group);

  const call = apiCallsFor("sendMessage").at(-1);
  assert.ok(call, "the announcement was not sent");
  assert.equal(call.params.parse_mode, "HTML");
  assert.ok(call.params.text.includes("<b>تکلیف جدید</b>"));
  assert.ok(call.params.text.includes("تمرین صفحه ۳"));
});

test("the submission report to the teacher is sent as HTML", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const submitter = await getOrCreateUser(200, "student");

  await sendSubmissionReport(
    assignment,
    group,
    submitter,
    { submitted_at: "2026-10-30T08:00:00.000Z", file_type: null, file_id: null },
    "خلاصهٔ خوب",
  );

  const call = apiCallsFor("sendMessage").at(-1);
  assert.ok(call, "the report was not sent");
  assert.equal(call.params.parse_mode, "HTML");
  assert.equal(call.params.chat_id, teacher.telegram_id);
});

test("the report says who sent the file and which assignment it belongs to", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  const submitter = await getOrCreateUser(200, "student");

  await sendSubmissionReport(
    assignment,
    group,
    submitter,
    {
      submitted_at: "2026-10-30T08:00:00.000Z",
      file_type: null,
      file_id: null,
      transcript: "لطفا بازخورد بدهید",
    },
    "خلاصهٔ خوب",
  );

  const text = apiCallsFor("sendMessage").at(-1).params.text;
  assert.ok(text.includes("@student"), "the username is missing");
  assert.equal(text.includes("200"), false, "the telegram id must not be shown");
  assert.ok(text.includes(assignment.title), "the assignment title is missing");
  assert.ok(text.includes("کلاس"), "the group title is missing");
  assert.ok(!text.includes("صفحهٔ سوم کتاب"), "the assignment description should be skipped");
  assert.ok(text.includes("لطفا بازخورد بدهید"), "the student note is missing");
});

test("the report caption shows the quiz score and always fits the telegram limit", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  const submitter = await getOrCreateUser(200, "student");

  await sendSubmissionReport(
    assignment,
    group,
    submitter,
    { submitted_at: "2026-10-30T08:00:00.000Z", file_type: null, file_id: null },
    "x".repeat(900),
    { score: { correct: 1, total: 3 } },
  );

  const text = apiCallsFor("sendMessage").at(-1).params.text;
  assert.ok(text.includes("۱ از ۳"), "the quiz score is missing");
  assert.ok(text.length <= 1024, `the caption is ${text.length} characters long`);
  assert.ok(!text.includes("x".repeat(400)), "the long summary should be clipped");
});

test("the quiz level and the wanted question count stay in the database", async () => {
  freshDatabase();
  const { assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-level",
    fileType: "document",
    fileSize: 20,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });

  const quizzes = await createQuizzes(
    submission.id,
    [
      ["سؤال یک", ["الف", "ب"], 0, null],
      ["سؤال دو", ["الف", "ب"], 1, null],
      ["سؤال سه", ["الف", "ب"], 0, null],
    ],
    null,
    { level: "n3", requestedCount: 5 },
  );

  assert.equal(quizzes.length, 3, "the questions were not stored");
  const stored = await listQuizzesForSubmission(submission.id);
  for (const quiz of stored) {
    assert.equal(quiz.level, "n3", "the level of the exam is missing");
    assert.equal(Number(quiz.requested_count), 5, "the wanted number of questions is missing");
  }

  const score = quizScore(stored);
  assert.equal(score.level, "n3", "the score does not carry the level");
  assert.equal(score.requested, 5, "the score does not carry the wanted count");
  assert.equal(score.total, 3, "the score does not count the stored questions");
});

test("the teacher report shows the exam level right above the score", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const submitter = await getOrCreateUser(200, "student");

  await sendSubmissionReport(
    assignment,
    group,
    submitter,
    { submitted_at: "2026-10-30T08:00:00.000Z", file_type: null, file_id: null },
    "خلاصهٔ خوب",
    { score: { correct: 1, total: 3, level: "n3" } },
  );

  const text = apiCallsFor("sendMessage").at(-1).params.text;
  assert.ok(text.includes("سطح آزمون"), "the level line is missing");
  assert.ok(text.includes("متوسط (N3)"), "the level label is missing");
  assert.ok(text.includes("۱ از ۳"), "the quiz score is missing");
  const levelAt = text.indexOf("سطح آزمون");
  const scoreAt = text.indexOf("امتیاز آزمون");
  assert.ok(levelAt >= 0 && scoreAt > levelAt, "the level must be right above the score line");
  assert.equal(apiCallsFor("sendMessage").at(-1).params.chat_id, teacher.telegram_id);
});

test("the teacher report keeps the level when the caption is edited after the quiz", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-edit",
    fileType: "document",
    fileSize: 20,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });
  setApiResponse("sendDocument", {
    message_id: 71,
    document: { file_id: "file-edit", file_size: 20 },
  });

  await sendSubmissionReport(
    assignment,
    group,
    student,
    { ...submission, file_type: "document", file_id: "file-edit" },
    "خلاصهٔ خوب",
  );

  const quizzes = await createQuizzes(
    submission.id,
    [["سؤال", ["الف", "ب"], 0, null]],
    null,
    { level: "n5", requestedCount: 3 },
  );

  await reportQuizScore(assignment, group, student, submission, quizScore(quizzes), "خلاصهٔ خوب");

  const edit = apiCallsFor("editMessageCaption").at(-1);
  assert.ok(edit, "the teacher message was not edited");
  const caption = edit.params.caption;
  assert.ok(caption.includes("سطح آزمون"), "the level line is missing in the edited caption");
  assert.ok(caption.includes("مقدماتی (N5)"), "the level label is missing in the edited caption");
  assert.ok(caption.includes("امتیاز آزمون"), "the score line is missing in the edited caption");
  assert.ok(
    caption.indexOf("سطح آزمون") < caption.indexOf("امتیاز آزمون"),
    "the level must be right above the score line",
  );
  assert.equal(edit.params.chat_id, teacher.telegram_id);
});

test("the bot exam stores the level the student chose in the buttons", async () => {
  freshDatabase();
  resetFetchMock();
  const { group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-bot-level",
    fileType: "document",
    fileSize: 20,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });
  await setSetting("gemini_api_key", "test-key");
  resetSettingsCache();
  const homework = new Uint8Array(2048);
  homework.set(new TextEncoder().encode("%PDF-1.4\n"));
  homework.set(new TextEncoder().encode("\n%%EOF"), homework.length - 6);
  setApiResponse("getFileContent", homework);

  const answer = {
    questions: Array.from({ length: 3 }, (_, index) => ({
      question: `کدام جمله درست است؟ ${index + 1}`,
      options: [
        `昨日、学校へ行きました。 ${index + 1}`,
        `昨日、学校へ行きます。 ${index + 1}`,
        `昨日、学校に行きました。 ${index + 1}`,
        `昨日、学校に行きます。 ${index + 1}`,
      ],
      correct_index: 0,
      explanation_fa: "زمان گذشته است.",
    })),
  };
  setFetchHandler(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }),
  );

  await callbackHandler(
    {
      id: "cb-level",
      from: { id: student.telegram_id, username: "student" },
      message: { chat: { id: student.telegram_id }, message_id: 91 },
      data: `exl:${submission.id}:3:n3`,
    },
    {},
  );

  const quizzes = await listQuizzesForSubmission(submission.id);
  assert.equal(quizzes.length, 3, "the bot exam was not built");
  for (const quiz of quizzes) {
    assert.equal(quiz.level, "n3", "the level of the exam is missing in the database");
    assert.equal(Number(quiz.requested_count), 3, "the wanted count is missing in the database");
  }
  assert.equal(quizScore(quizzes).level, "n3", "the score does not carry the level");
});

test("a mini app submission sends the file to the teacher and only a sentence to the student", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  setApiResponse("sendDocument", {
    message_id: 31,
    document: { file_id: "file-31", file_size: 120 },
  });
  setApiResponse("sendMessage", { message_id: 32 });

  await intakeSubmission(
    student,
    assignment,
    group,
    { content: new Uint8Array([1, 2, 3]), filename: "homework.pdf", contentType: "application/pdf" },
    { note: "لطفاً زودتر بررسی کنید" },
  );

  const document = apiCallsFor("sendDocument").at(-1);
  assert.equal(document.params.chat_id, teacher.telegram_id, "the file went to the student");
  assert.ok(document.params.caption.includes("@student"), "the caption does not name the student");
  assert.ok(document.params.caption.includes("لطفاً زودتر بررسی کنید"), "the note is missing");

  const message = apiCallsFor("sendMessage").at(-1);
  assert.equal(message.params.chat_id, student.telegram_id);
  assert.ok(message.params.text.includes(assignment.title), "the task title is missing");
  assert.ok(message.params.text.includes("ثبت شد"), "the confirmation sentence is missing");
  assert.ok(message.params.text.includes("‏"), "the Persian confirmation has no RTL marker");

  const rows = await selectAll(sql`SELECT * FROM submissions WHERE ${eq("user_id", student.id)}`);
  assert.equal(rows[0].file_id, "file-31");
  assert.equal(rows[0].transcript, "لطفاً زودتر بررسی کنید");
});

test("a private chat submission sends the student note and skips the assignment description", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      document: { file_id: "file-7", file_size: 10 },
      caption: "لطفاً زودتر بررسی کنید",
    },
    {},
  );

  const call = apiCallsFor("sendDocument").at(-1);
  assert.ok(call, "the report was not sent");
  assert.equal(call.params.chat_id, teacher.telegram_id);
  const caption = call.params.caption;
  assert.ok(caption.includes("لطفاً زودتر بررسی کنید"), "the student note is missing");
  assert.ok(!caption.includes("صفحهٔ سوم کتاب"), "the assignment description should be skipped");
  assert.ok(caption.includes("@student"), "the username is missing");
  assert.ok(caption.includes(assignment.title), "the assignment title is missing");

  const rows = await selectAll(sql`SELECT * FROM submissions WHERE ${eq("user_id", student.id)}`);
  assert.equal(rows[0].transcript, "لطفاً زودتر بررسی کنید");
});

test("the private chat review list uses the same identity caption", async () => {
  freshDatabase();
  const { teacher, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-9",
    fileType: "document",
    fileSize: 42,
    transcript: "لطفا بازخورد بدهید",
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });

  await messageHandler(
    { chat: { id: teacher.telegram_id, type: "private" }, from: { id: teacher.telegram_id }, text: "/review" },
    {},
  );

  const call = apiCallsFor("sendDocument").at(-1);
  assert.ok(call, "the review item was not sent");
  const caption = call.params.caption;
  assert.ok(caption.includes("@student"), "the username is missing");
  assert.equal(caption.includes("200"), false, "the telegram id must not be shown");
  assert.ok(caption.includes(assignment.title), "the assignment title is missing");
  assert.ok(caption.includes("کلاس"), "the group title is missing");
  assert.ok(!caption.includes("صفحهٔ سوم کتاب"), "the assignment description should be skipped");
  assert.ok(caption.includes("لطفا بازخورد بدهید"), "the student note is missing");
});

test("a teacher with several groups gets a button for each group", async () => {
  freshDatabase();
  const { teacher, assignment } = await seedClassroom();
  const second = await getOrCreateGroup(-501, "کلاس دوم");
  await addMember(second.id, teacher.id, "admin");
  const secondAssignment = await createAssignment({
    groupId: second.id,
    title: "تمرین صفحه ۴",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  const student = await getOrCreateUser(200, "student");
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

  await messageHandler(
    { chat: { id: teacher.telegram_id, type: "private" }, from: { id: teacher.telegram_id }, text: "/review" },
    {},
  );

  const menu = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  assert.ok(menu, "the group menu was not sent");
  const buttons = menu.params.reply_markup.inline_keyboard.flat();
  assert.equal(buttons.length, 2, "there is not one button per group");
  assert.ok(buttons.every((button) => button.callback_data.startsWith("revgrp:")));
  assert.ok(buttons[0].text.includes("کلاس"));
  assert.ok(buttons[0].text.includes("1"), "the pending count is missing on the button");
  assert.equal(apiCallsFor("sendDocument").length, 0);

  resetApiMock();
  await callbackHandler(
    {
      id: "cb-review",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 55 },
      data: buttons[0].callback_data,
    },
    {},
  );

  const sent = apiCallsFor("sendDocument");
  assert.equal(sent.length, 1, "the group queue was not sent");
  assert.ok(sent[0].params.caption.includes("کلاس"));
  assert.ok(!sent[0].params.caption.includes("کلاس دوم"), "another group's submission was sent");
  const edited = apiCallsFor("editMessageText").at(-1);
  assert.ok(edited, "the group heading was not shown");
  assert.ok(edited.params.text.includes("کلاس"));
  assert.equal(
    edited.params.reply_markup.inline_keyboard[0][0].callback_data,
    "revgrp:menu",
    "there is no way back to the group menu",
  );
});

test("a teacher cannot open the review queue of a group they do not manage", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();
  const other = await getOrCreateGroup(-502, "کلاس دیگر");

  await callbackHandler(
    {
      id: "cb-review-denied",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 55 },
      data: `revgrp:${other.id}`,
    },
    {},
  );

  assert.equal(apiCallsFor("sendDocument").length, 0);
  const answers = apiCallsFor("answerCallbackQuery");
  assert.ok(answers.length, "the button press was not answered");
  assert.ok(answers.at(-1).params.show_alert, "the teacher was not warned");
});

test("the student can skip the quiz and the teacher is told there is no score", async () => {
  freshDatabase();
  const { teacher, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-8",
    fileType: "document",
    fileSize: 20,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });

  await callbackHandler(
    {
      id: "cb-skip",
      from: { id: student.telegram_id, username: "student" },
      message: { chat: { id: student.telegram_id }, message_id: 77 },
      data: `nosq:${submission.id}`,
    },
    {},
  );

  const rows = await selectAll(sql`SELECT * FROM submissions WHERE ${eq("id", submission.id)}`);
  assert.equal(rows[0].status, "in_review");

  const report = apiCallsFor("sendMessage").filter((call) => call.params.chat_id === teacher.telegram_id);
  const last = report.at(-1);
  assert.ok(last, "the teacher did not get the quiz result");
  assert.ok(last.params.text.includes("امتحان نداد"), "the skipped exam is not in the caption");
});

test("a review decision notifies the teacher and the student in their own languages", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");
  await setPreferences(teacher.id, { locale: "en" });
  await setPreferences(student.id, { locale: "fa" });

  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-review",
    fileType: "document",
    fileSize: 30,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });
  await createReview(submission.id, null, "pending", null, 1);
  resetApiMock();

  await callbackHandler(
    {
      id: "cb-review-locale",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: teacher.telegram_id }, message_id: 45 },
      data: `rev:ok:${submission.id}`,
    },
    {},
  );

  const calls = apiCallsFor("sendMessage");
  const studentCall = calls.find((call) => call.params.chat_id === student.telegram_id);
  const teacherCall = calls.find((call) => call.params.chat_id === teacher.telegram_id);
  assert.ok(studentCall, "the student was not notified");
  assert.ok(studentCall.params.text.includes("تکلیف شما تأیید شد"));
  assert.ok(studentCall.params.text.includes("‏"), "the Persian student message has no RTL marker");
  assert.ok(teacherCall, "the teacher was not notified");
  assert.ok(teacherCall.params.text.includes("The assignment was approved."));
  assert.ok(!teacherCall.params.text.includes("‏"), "the English teacher message is marked RTL");
});

test("the quiz score is written into the caption of the same report message", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-3",
    fileType: "document",
    fileSize: 30,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });
  setApiResponse("sendDocument", { message_id: 91, document: { file_id: "file-3" } });

  await sendSubmissionReport(assignment, group, student, submission, "خلاصهٔ خوب");
  const updated = await reportQuizScore(
    assignment,
    group,
    student,
    submission,
    { correct: 2, total: 3 },
    "خلاصهٔ خوب",
  );

  assert.equal(updated, 1, "the report caption was not updated");
  const edit = apiCallsFor("editMessageCaption").at(-1);
  assert.ok(edit, "no caption edit was sent");
  assert.equal(edit.params.chat_id, teacher.telegram_id);
  assert.equal(edit.params.message_id, 91);
  assert.ok(edit.params.caption.includes("۲ از ۳"), "the score is missing in the caption");
  assert.equal(apiCallsFor("sendMessage").length, 0, "the teacher should not get a second message");
});

test("a skipped exam is written into the caption of the same report message", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-4",
    fileType: "document",
    fileSize: 30,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });
  setApiResponse("sendDocument", { message_id: 92, document: { file_id: "file-4" } });

  await sendSubmissionReport(assignment, group, student, submission, "خلاصهٔ خوب");
  await reportQuizScore(assignment, group, student, submission, { skipped: true }, "خلاصهٔ خوب");

  const edit = apiCallsFor("editMessageCaption").at(-1);
  assert.ok(edit, "no caption edit was sent");
  assert.equal(edit.params.message_id, 92);
  assert.ok(edit.params.caption.includes("امتحان نداد"), "the skipped exam is not in the caption");
  assert.equal(apiCallsFor("sendMessage").length, 0, "the teacher should not get a second message");
});

test("the mini app file message gets the quiz score instead of a new message", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  setApiResponse("sendDocument", { message_id: 31, document: { file_id: "file-31", file_size: 120 } });
  setApiResponse("sendMessage", { message_id: 32 });

  const intake = await intakeSubmission(
    student,
    assignment,
    group,
    { content: new Uint8Array([1, 2, 3]), filename: "homework.pdf", contentType: "application/pdf" },
    { note: "لطفاً زودتر بررسی کنید" },
  );

  const updated = await reportQuizScore(
    assignment,
    group,
    student,
    intake.submission,
    { correct: 1, total: 2 },
    intake.aiSummary,
  );

  assert.equal(updated, 1, "the file caption was not updated");
  const edit = apiCallsFor("editMessageCaption").at(-1);
  assert.equal(edit.params.chat_id, teacher.telegram_id);
  assert.equal(edit.params.message_id, 31);
  assert.ok(edit.params.caption.includes("۱ از ۲"), "the score is missing in the caption");
  assert.ok(edit.params.caption.includes("لطفاً زودتر بررسی کنید"), "the note is missing");
});

test("a quiz that was never taken is marked in the caption after the deadline", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-5",
    fileType: "document",
    fileSize: 30,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "pending",
  });
  await createReview(submission.id, "خلاصهٔ خوب", "pending_confirmation");
  setApiResponse("sendDocument", { message_id: 93, document: { file_id: "file-5" } });

  await sendSubmissionReport(assignment, group, student, submission, "خلاصهٔ خوب");
  const afterDue = new Date(Date.parse(assignment.due_at) + 86400000).toISOString();
  const marked = await markMissedQuizzes(afterDue);

  assert.equal(marked, 1, "the missed quiz was not marked");
  const edit = apiCallsFor("editMessageCaption").at(-1);
  assert.ok(edit, "no caption edit was sent");
  assert.equal(edit.params.message_id, 93);
  assert.ok(edit.params.caption.includes("امتحان نداد"), "the missed exam is not in the caption");

  const rows = await selectAll(sql`SELECT status FROM submissions WHERE ${eq("id", submission.id)}`);
  assert.equal(rows[0].status, "in_review");
});

test("a teacher can send a submitted file to their own chat and gets a direct link", async () => {
  freshDatabase();
  const { teacher, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "file-1",
    fileType: "document",
    fileSize: 120,
    transcript: "یادداشت من",
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });
  setApiResponse("sendDocument", { message_id: 55 });

  const result = await sendFileEndpoint(
    { kind: "submission", id: submission.id },
    { initData: { user: { id: teacher.telegram_id } } },
  );

  const call = apiCallsFor("sendDocument").at(-1);
  assert.equal(call.params.chat_id, teacher.telegram_id);
  assert.equal(call.params.document, "file-1");
  assert.ok(call.params.caption.includes("@student"), "the caption does not name the student");
  assert.ok(call.params.caption.includes("یادداشت من"), "the caption misses the student note");
  assert.equal(result.message_id, 55);
  assert.equal(result.link, "tg://openmessage?user_id=1&message_id=55");
  assert.equal(result.web_link, "https://t.me/mock_bot/55");
});

test("a submitted photo is sent to Telegram instead of being previewed in the app", async () => {
  freshDatabase();
  const { teacher, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: student.id,
    fileId: "photo-1",
    fileType: "photo",
    fileSize: 4096,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });
  setApiResponse("sendPhoto", { message_id: 56 });

  const result = await sendFileEndpoint(
    { kind: "submission", id: submission.id },
    { initData: { user: { id: teacher.telegram_id } } },
  );

  const call = apiCallsFor("sendPhoto").at(-1);
  assert.equal(call.params.chat_id, teacher.telegram_id);
  assert.equal(call.params.photo, "photo-1");
  assert.equal(apiCallsFor("sendDocument").length, 0);
  assert.equal(apiCallsFor("getFileContent").length, 0);
  assert.equal(result.message_id, 56);
});

test("an assignment is not sent through the direct backend endpoint", async () => {
  freshDatabase();
  const admin = await getOrCreateUser(300, "global_admin");
  const group = await getOrCreateGroup(-700, "گروه مدیر کل");
  const assignment = await createAssignment({
    groupId: group.id,
    title: "تکلیف مدیر کل",
    fileId: "assignment-file",
    fileType: "document",
    ...activeWindow(),
    reminderSlots: "evening",
    isRecurring: false,
    createdBy: admin.id,
  });
  await setSetting("admin_ids", String(admin.telegram_id));
  setApiResponse("sendDocument", { message_id: 88 });

  await assert.rejects(
    () =>
      sendFileEndpoint(
        { kind: "assignment", id: assignment.id },
        { initData: { user: { id: admin.telegram_id } } },
      ),
    /file_not_found/i,
  );
  assert.equal(apiCallsFor("sendDocument").length, 0, "the direct assignment path sent a file");
});

test("a student cannot send the file of somebody else", async () => {
  freshDatabase();
  const { assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  const other = await getOrCreateUser(201, "other");
  const submission = await createSubmission({
    assignmentId: assignment.id,
    userId: other.id,
    fileId: "file-2",
    fileType: "document",
    fileSize: 10,
    submittedAt: "2026-10-30T08:00:00.000Z",
    status: "in_review",
  });

  await assert.rejects(
    () =>
      sendFileEndpoint(
        { kind: "submission", id: submission.id },
        { initData: { user: { id: student.telegram_id } } },
      ),
    /not_found/i,
  );
});

test("a replied message adds its author to the group", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/add_member",
      reply_to_message: { from: { id: 300, username: "newbie" } },
    },
    {},
  );

  const members = await getGroupMembers(group.id);
  assert.equal(members.length, 2);
  const rows = await selectAll(sql`SELECT * FROM users WHERE ${eq("telegram_id", 300)}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].username, "newbie");
});

test("the replied message is also found under an alternative field name", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/add_member",
      reply_to: { from: { id: 301, username: "other" } },
    },
    {},
  );

  const rows = await selectAll(sql`SELECT * FROM users WHERE ${eq("telegram_id", 301)}`);
  assert.equal(rows.length, 1);
});

test("without a reply the bot offers the people who spoke in the group", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/add_member",
    },
    {},
  );

  const replies = apiCallsFor("sendMessage").filter((call) =>
    String(call.params.text ?? "").includes("پیام نداده"),
  );
  assert.equal(replies.length, 1);
  assert.equal((await getGroupMembers(group.id)).length, 1);
});

test("a student who spoke in the group can be added with one button", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });

  await messageHandler(
    {
      message_id: 11,
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: 300, username: "newbie" },
      text: "سلام",
    },
    {},
  );

  resetApiMock();
  setApiResponse("getChatMember", { status: "administrator" });
  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/add_member",
    },
    {},
  );

  const offered = apiCallsFor("sendMessage").find((call) => call.params.reply_markup);
  assert.ok(offered, "the candidate list was not shown");
  const button = offered.params.reply_markup.inline_keyboard[0][0];
  assert.equal(button.callback_data, "memadd:300");

  resetApiMock();
  setApiResponse("getChatMember", { status: "administrator" });
  await callbackHandler(
    {
      id: "cb-1",
      from: { id: teacher.telegram_id, username: "teacher" },
      message: { chat: { id: group.chat_id }, message_id: 55 },
      data: "memadd:300",
    },
    {},
  );

  const rows = await selectAll(sql`SELECT * FROM users WHERE ${eq("telegram_id", 300)}`);
  assert.equal(rows.length, 1);
  const members = await getGroupMembers(group.id);
  assert.equal(members.length, 2);
});

test("a member can be added by username", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });
  await getOrCreateUser(400, "known");

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/add_member @known",
    },
    {},
  );

  const members = await getGroupMembers(group.id);
  assert.equal(members.length, 2);
  const rows = await selectAll(sql`SELECT * FROM users WHERE ${eq("telegram_id", 400)}`);
  assert.equal(rows[0].username, "known");
});

test("the help of a teacher shows the teacher commands", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();

  await messageHandler(
    { chat: { id: teacher.telegram_id, type: "private" }, from: { id: teacher.telegram_id }, text: "/help" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  assert.ok(sent.params.text.includes("/new_assign"), "the teacher commands are missing");
  assert.ok(sent.params.text.includes("/admins"), "the teacher commands are missing");
});

test("the private chat of a teacher hides the student commands", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();

  await messageHandler(
    { chat: { id: teacher.telegram_id, type: "private" }, from: { id: teacher.telegram_id }, text: "/help" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const text = sent.params.text;
  assert.ok(text.includes("/status"), "the teacher must see /status");
  assert.ok(!text.includes("/today"), "a teacher has no assignments of their own");
  assert.ok(!text.includes("/mytasks"), "a teacher has no assignments of their own");
});

test("the private chat of a student hides the teacher command", async () => {
  freshDatabase();
  const student = await getOrCreateUser(200, "student");

  await messageHandler(
    { chat: { id: student.telegram_id, type: "private" }, from: { id: student.telegram_id }, text: "/help" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const text = sent.params.text;
  assert.ok(text.includes("/today"), "the student must see /today");
  assert.ok(text.includes("/mytasks"), "the student must see /mytasks");
  assert.ok(!text.includes("/status"), "the group status is for teachers");
});

test("the whoami answer of a private chat has no chat id", async () => {
  freshDatabase();
  const user = await getOrCreateUser(700, "whoamiuser");

  await messageHandler(
    { chat: { id: user.telegram_id, type: "private" }, from: { id: user.telegram_id }, text: "/whoami" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const text = sent.params.text;
  assert.ok(text.includes("user_id"), "the user id must stay");
  assert.ok(!text.includes("chat_id"), "the chat id is the same as the user id here");
});

test("the group status writes the submitted count as one number pair", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");

  await messageHandler(
    { chat: { id: teacher.telegram_id, type: "private" }, from: { id: teacher.telegram_id }, text: "/status" },
    {},
  );

  const sent = apiCallsFor("sendMessage").at(-1);
  const text = sent.params.text;
  assert.ok(text.includes("0/1"), text);
  assert.ok(!text.includes("0 از 1"), text);
});

test("the role of a member can be changed by username", async () => {
  freshDatabase();
  const { teacher, group } = await seedClassroom();
  setApiResponse("getChatMember", { status: "administrator" });
  await getOrCreateUser(500, "student2");
  await addMember(group.id, (await getOrCreateUser(500, "student2")).id, "member");

  await messageHandler(
    {
      chat: { id: group.chat_id, type: "supergroup" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/set_role admin @student2",
    },
    {},
  );

  const members = await getGroupMembers(group.id);
  const target = members.find((member) => member.user_id !== teacher.id);
  assert.equal(target.role, "admin");
});

test("the vocab answers follow the language the user chose", async () => {
  freshDatabase();
  const english = await getOrCreateUser(600, "englishuser");
  await setPreferences(english.id, { locale: "en" });

  await messageHandler(
    {
      chat: { id: 600, type: "private" },
      from: { id: 600, username: "englishuser" },
      text: "/vocab_add",
    },
    {},
  );

  const englishCall = apiCallsFor("sendMessage").at(-1);
  assert.ok(englishCall.params.text.includes("To add a word,"), englishCall.params.text);
  assert.ok(
    !englishCall.params.text.includes("‏"),
    "the english answer is marked right-to-left",
  );

  resetApiMock();
  const persian = await getOrCreateUser(601, "persianuser");
  await setPreferences(persian.id, { locale: "fa" });

  await messageHandler(
    {
      chat: { id: 601, type: "private" },
      from: { id: 601, username: "persianuser" },
      text: "/vocab_add",
    },
    {},
  );

  const persianCall = apiCallsFor("sendMessage").at(-1);
  assert.ok(persianCall.params.text.includes("برای افزودن واژه"), persianCall.params.text);
  assert.ok(
    persianCall.params.text.includes("‏"),
    "the persian answer has no right-to-left marker",
  );
});

test("the student sees one heading for each class in the task list", async () => {
  freshDatabase();
  const { teacher, group, assignment } = await seedClassroom();
  const second = await getOrCreateGroup(-501, "کلاس دوم");
  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");
  await addMember(second.id, student.id, "member");
  await createAssignment({
    groupId: second.id,
    title: "تمرین صفحه ۴",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id },
      text: "/today",
    },
    {},
  );

  const call = apiCallsFor("sendMessage").at(-1);
  assert.ok(call, "the task list was not sent");
  const text = call.params.text;
  assert.ok(text.includes("<b>کلاس</b>"), "the first class heading is missing");
  assert.ok(text.includes("<b>کلاس دوم</b>"), "the second class heading is missing");
  assert.ok(text.includes(assignment.title), "the assignment title is missing");
  assert.ok(text.includes("تمرین صفحه ۴"), "the second assignment is missing");
});
