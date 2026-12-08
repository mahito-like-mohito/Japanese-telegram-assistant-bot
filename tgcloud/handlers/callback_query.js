
import { getActiveAssignmentsForUser, getAssignment, createAssignment } from "../lib/repo/assignments.js";
import { getGroup, getGroupByChatId, listAdminGroupsForUser } from "../lib/repo/groups.js";
import { addMemberWithStatus, getMember } from "../lib/repo/members.js";
import {
  createQuizzes,
  getOptions,
  getQuizAt,
  listQuizzesForSubmission,
  recordQuizAnswer,
} from "../lib/repo/quizzes.js";
import { getReviewForSubmission, markReviewQuizReady, updateReviewStatus } from "../lib/repo/reviews.js";
import { userCanManageSubmission } from "../lib/repo/review_queue.js";
import { getSubmission, getSubmissionFor, updateSubmissionStatus } from "../lib/repo/submissions.js";
import { listDue, listVocab, reviewVocab } from "../lib/repo/vocab.js";
import { buildAiProvider } from "../lib/services/webapp_intake.js";
import {
  buildExam,
  EXAM_ERROR_FILE_MISSING,
  EXAM_ERROR_FILE_REJECTED,
  ExamBuildError,
  LEVELS,
  MAX_QUESTIONS,
  QUESTION_COUNTS,
} from "../lib/services/ai_feedback.js";
import { maybeAutoApprove } from "../lib/services/auto_approve.js";
import { broadcastAssignment } from "../lib/services/broadcast.js";
import { allIds, approvedIds, buildScope, performDelete } from "../lib/services/deletion.js";
import { purgeGroup } from "../lib/services/membership.js";
import { GROUP_REASON_GONE } from "../lib/services/membership_sync.js";
import { feedbackLines, formatNumber, questionLines, quizScore } from "../lib/services/exam.js";
import { t, localeLines } from "../lib/services/locale.js";
import { changeRole, roleLabel } from "../lib/services/roles.js";
import {
  ADMIN,
  MEMBER,
  OWNER,
  canManageGroup,
  canManageGroupRoles,
  groupOwners,
  groupStudents,
  groupTeachers,
  setTeacherRole,
  teacherGroups,
  wasTeacherOfGroup,
} from "../lib/services/teachers.js";
import { encode, labels, normalize } from "../lib/services/reminder_slots.js";
import { scheduleForAssignment } from "../lib/services/reminders.js";
import { ensureBotSetup } from "../lib/bot/commands.js";
import { reportQuizScore } from "../lib/services/submission_report.js";
import { resolveSubmissionFile } from "../lib/services/submission_file.js";
import { saveVocabWords } from "../lib/services/vocab_suggestion.js";
import {
  buildRange,
  endOfDayUtc,
  formatRange,
  monthLabel,
  resolveYear,
} from "../lib/services/schedule_window.js";
import {
  APPROVED,
  IN_REVIEW,
  REVISION,
  isOccupied,
  labelFor,
} from "../lib/services/submission_status.js";
import { todayIn } from "../lib/time.js";
import { loadSettings } from "../lib/config.js";
import { utcnow } from "../lib/services/assignments.js";
import { getOrCreateUser, getUserById, getUserByTelegramId, setPreferences } from "../lib/users.js";
import { esc } from "../lib/text.js";

import { currentLocale, fill, setTextsLocale, texts, textsFor } from "../lib/bot/texts.js";
import * as keyboards from "../lib/bot/keyboards.js";
import {
  AssignmentState,
  DeletionState,
  SubmissionState,
  clearState,
  getState,
  setState,
} from "../lib/bot/state.js";
import { deletePick, scopeNote, scopeTitle } from "../lib/bot/deletion.js";
import { groupMenu, groupQueue, pendingCounts, sendReviewItems } from "../lib/bot/review.js";
import { GRADES } from "../lib/bot/vocab.js";
import {
  adminGroupIds,
  answerCallback,
  callbackMessage,
  editReplyMarkup,
  editText,
  isChatAdmin,
  isSuperadmin,
  parseIntOrNull,
  sendText,
} from "../lib/bot/_helpers.js";

const DEFAULT_TIMEZONE = "Asia/Tehran";

function localeOf(dbUser) {
  return dbUser?.locale || "fa";
}

export default async function (callback, ctx) {
  if (!callback?.id) return;
  const data = typeof callback.data === "string" ? callback.data : "";
  if (!data) return;
  const from = callback.from;
  if (!from?.id) return;

  const target = callbackMessage(callback);
  if (!target) {
    await answerCallback(callback, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const { chatId, messageId } = target;
  const dbUser = await getOrCreateUser(from.id, from.username ?? null, from.first_name ?? null);
  setTextsLocale(localeOf(dbUser));
  const state = await getState(chatId, from.id);
  const stateName = state?.state ?? null;
  const payload = state?.payload ?? {};

  const view = {
    callback,
    chatId,
    messageId,
    userId: from.id,
    dbUser,
    stateName,
    payload,
    answered: false,
  };

  try {
    if (data.startsWith("grp:")) await handleGroupChoice(view, data);
    else if (data.startsWith("mon:")) await handleMonthChoice(view, data);
    else if (data.startsWith("sday:")) await handleStartDayChoice(view, data);
    else if (data.startsWith("eday:")) await handleEndDayChoice(view, data);
    else if (data.startsWith("slot:")) await handleSlotChoice(view, data);
    else if (data.startsWith("assign:")) await handleAssignAction(view, data);
    else if (data.startsWith("send:")) await handleSendAction(view, data);
    else if (data.startsWith("ack:")) await handleAcknowledge(view, data);
    else if (data.startsWith("nosq:")) await handleSkipQuiz(view, data);
    else if (data.startsWith("exq:")) await handleExamCount(view, data);
    else if (data.startsWith("exl:")) await handleExamLevel(view, data);
    else if (data.startsWith("rej:")) await handleRejectFeedback(view, data);
    else if (data.startsWith("quiz:")) await handleQuizAnswer(view, data);
    else if (data.startsWith("revgrp:")) await handleReviewGroup(view, data);
    else if (data.startsWith("rev:")) await handleReviewAction(view, data);
    else if (data.startsWith("del:")) await handleDeleteAction(view, data);
    else if (data.startsWith("delpick:")) await handleDeletePick(view, data);
    else if (data.startsWith("delok:")) await handleDeleteConfirm(view, data);
    else if (data.startsWith("lang:")) await handleLang(view, data);
    else if (data.startsWith("vocab_show:")) await handleVocabShow(view, data);
    else if (data.startsWith("vocab_add:")) await handleVocabConfirmAdd(view, data);
    else if (data.startsWith("vocab_no:")) await handleVocabConfirmSkip(view, data);
    else if (data.startsWith("vocab_g:")) await handleVocabGrade(view, data);
    else if (data.startsWith("memadd:")) await handleMemberAdd(view, data);
    else if (data.startsWith("mempick:")) await handleMemberPick(view, data);
    else if (data.startsWith("memrole:")) await handleMemberRole(view, data);
    else if (data.startsWith("admgrp:")) await handleTeacherGroup(view, data);
    else if (data.startsWith("admpromote:")) await handleTeacherPromoteList(view, data);
    else if (data.startsWith("memdemote:")) await handleTeacherDemote(view, data);
    else if (data.startsWith("memowner:")) await handleTeacherMakeOwner(view, data);
    else if (data.startsWith("mempromote:")) await handleTeacherPromote(view, data);
    else if (data.startsWith("syncpurgeok:")) await handleSyncPurge(view, data, true);
    else if (data.startsWith("syncpurge:")) await handleSyncPurge(view, data, false);
    else if (data === "syncpurgecancel") await handleSyncPurgeCancel(view);
    else if (data === "admback") await handleTeacherMenu(view);
    else await answer(view, texts.INVALID_CALLBACK_DATA, true);
  } catch (error) {
    console.error("callback failed", data, error);
    try {
      await answer(view, texts.INVALID_CALLBACK_DATA, true);
    } catch {
    }
    return;
  }

  // Every callback branch clears the Telegram spinner
  if (!view.answered) {
    try {
      await answer(view);
    } catch (error) {
      console.error("could not answer the callback", data, error);
    }
  }
}

async function handleGroupChoice(view, data) {
  if (!(await requireState(view, AssignmentState.GROUP))) return;
  const groupId = parseIntOrNull(argOf(data, 1));
  if (groupId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const group = await getGroup(groupId);
  if (!group) {
    await answer(view, texts.GROUP_NOT_FOUND, true);
    return;
  }

  await setState(view.chatId, view.userId, AssignmentState.TITLE, {
    group_id: group.id,
    group_timezone: group.timezone,
  });
  await editText(view.chatId, view.messageId, texts.groupChosenLines(group.title));
}

async function handleMonthChoice(view, data) {
  if (!(await requireState(view, AssignmentState.MONTH))) return;
  const month = parseIntOrNull(argOf(data, 1));
  if (month === null || month < 1 || month > 12) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const timezone = view.payload.group_timezone || DEFAULT_TIMEZONE;
  const year = resolveYear(month, todayIn(timezone));
  await setState(view.chatId, view.userId, AssignmentState.START_DAY, { month, year });

  await editText(
    view.chatId,
    view.messageId,
    texts.monthChosenLines(monthLabel(month, localeOf(view.dbUser)), year),
    keyboards.daysKeyboard(year, month, "sday"),
  );
}

async function handleStartDayChoice(view, data) {
  if (!(await requireState(view, AssignmentState.START_DAY))) return;
  const startDay = parseIntOrNull(argOf(data, 1));
  const { year, month } = view.payload;
  if (startDay === null || !Number.isInteger(year) || !Number.isInteger(month)) {
    await expireSession(view);
    return;
  }

  await setState(view.chatId, view.userId, AssignmentState.END_DAY, { start_day: startDay });
  await editText(
    view.chatId,
    view.messageId,
    texts.startDayChosenLines(monthLabel(month, localeOf(view.dbUser)), year, startDay),
    keyboards.daysKeyboard(year, month, "eday", startDay),
  );
}

async function handleEndDayChoice(view, data) {
  if (!(await requireState(view, AssignmentState.END_DAY))) return;
  const endDay = parseIntOrNull(argOf(data, 1));
  const { year, month, start_day: startDay } = view.payload;
  if (endDay === null || !Number.isInteger(year) || !Number.isInteger(month)) {
    await expireSession(view);
    return;
  }

  let window;
  try {
    window = buildRange(year, month, startDay, endDay);
  } catch {
    await answer(view, texts.INVALID_RANGE, true);
    return;
  }

  await setState(view.chatId, view.userId, AssignmentState.SLOTS, {
    end_day: endDay,
    selected_slots: [],
  });
  await editText(
    view.chatId,
    view.messageId,
    texts.rangeChosenLines(formatRange(window, localeOf(view.dbUser))),
    keyboards.slotsKeyboard([]),
  );
}

async function handleSlotChoice(view, data) {
  if (!(await requireState(view, AssignmentState.SLOTS))) return;
  const key = argOf(data, 1);

  if (key === "done") {
    await finishSlotChoice(view);
    return;
  }

  const current = normalize(view.payload.selected_slots ?? []);
  const selected = current.includes(key)
    ? current.filter((item) => item !== key)
    : normalize([...current, key]);

  await setState(view.chatId, view.userId, AssignmentState.SLOTS, { selected_slots: selected });
  await editReplyMarkup(view.chatId, view.messageId, keyboards.slotsKeyboard(selected));
  await answer(view, texts.selectedSlotsNote(labels(selected, localeOf(view.dbUser))));
}

async function finishSlotChoice(view) {
  const selected = normalize(view.payload.selected_slots ?? []);
  if (selected.length === 0) {
    await answer(view, texts.PICK_AT_LEAST_ONE_SLOT, true);
    return;
  }

  const { year, month, start_day: startDay, end_day: endDay } = view.payload;
  let window;
  try {
    window = buildRange(year, month, startDay, endDay);
  } catch {
    await expireSession(view);
    return;
  }

  await setState(view.chatId, view.userId, AssignmentState.CONFIRM);
  await editText(
    view.chatId,
    view.messageId,
    texts.assignmentPreviewLines({
      title: view.payload.title,
      description: view.payload.description,
      attachment: texts.fileAttachmentLabel(view.payload.file_type),
      rangeLabel: formatRange(window, localeOf(view.dbUser)),
      slotsLabel: labels(selected, localeOf(view.dbUser)),
      days: window.days,
    }),
    keyboards.confirmKeyboard(),
  );
}

async function handleAssignAction(view, data) {
  if (!(await requireState(view, AssignmentState.CONFIRM))) return;
  const action = argOf(data, 1);

  if (action === "cancel") {
    await clearState(view.chatId, view.userId);
    await editText(view.chatId, view.messageId, texts.ASSIGN_CANCELLED_LINES);
    return;
  }
  if (action !== "publish") {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const { group_id: groupId, title } = view.payload;
  if (!Number.isInteger(groupId) || !title) {
    await expireSession(view);
    return;
  }

  const group = await getGroup(groupId);
  if (!group) {
    await clearState(view.chatId, view.userId);
    await answer(view, texts.GROUP_NOT_FOUND, true);
    return;
  }

  const { year, month, start_day: startDay, end_day: endDay } = view.payload;
  let window;
  try {
    window = buildRange(year, month, startDay, endDay);
  } catch {
    await clearState(view.chatId, view.userId);
    await answer(view, texts.INVALID_RANGE_RETRY, true);
    return;
  }

  const selected = normalize(view.payload.selected_slots ?? []);
  const assignment = await createAssignment({
    groupId: group.id,
    title,
    description: view.payload.description ?? null,
    fileId: view.payload.file_id ?? null,
    fileType: view.payload.file_type ?? null,
    startsOn: window.start,
    endsOn: window.end,
    dueAt: endOfDayUtc(window.end, group.timezone),
    reminderSlots: encode(selected),
    isRecurring: false,
    recurrenceRule: null,
    createdBy: view.dbUser.id,
  });
  await clearState(view.chatId, view.userId);

  await editText(view.chatId, view.messageId, texts.PUBLISHING_LINES);

  const reminders = await scheduleForAssignment(assignment, group.timezone);
  const result = await broadcastAssignment(assignment, group);

  if (result.groupSent) {
    await editText(
      view.chatId,
      view.messageId,
      texts.assignmentPublishedLines({
        groupLabel: group.title || group.chat_id,
        title: assignment.title,
        rangeLabel: formatRange(window, localeOf(view.dbUser)),
        slotsLabel: labels(selected, localeOf(view.dbUser)),
        reminderCount: reminders.length,
      }),
    );
    return;
  }

  await editText(view.chatId, view.messageId, texts.assignmentNotPublishedLines(assignment.title));
}

async function handleSendAction(view, data) {
  if (!(await requireState(view, SubmissionState.WAITING_FILE))) return;
  const action = argOf(data, 1);

  if (action === "cancel") {
    await clearState(view.chatId, view.userId);
    await editText(view.chatId, view.messageId, texts.SEND_CANCELLED_LINES);
    return;
  }

  const assignmentId = parseIntOrNull(action);
  if (assignmentId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const activeAssignments = await getActiveAssignmentsForUser(view.dbUser.id, utcnow());
  const assignment = activeAssignments.find((item) => item.id === assignmentId);
  if (!assignment) {
    await answer(view, texts.ASSIGNMENT_NOT_FOUND, true);
    return;
  }

  const submission = await getSubmissionFor(assignmentId, view.dbUser.id);
  if (submission && isOccupied(submission.status)) {
    await clearState(view.chatId, view.userId);
    await editText(
      view.chatId,
      view.messageId,
      texts.assignmentOccupiedLines(labelFor(submission.status, localeOf(view.dbUser))),
    );
    return;
  }

  await setState(view.chatId, view.userId, SubmissionState.WAITING_FILE, {
    assignment_id: assignmentId,
  });
  await editText(view.chatId, view.messageId, texts.assignmentChosenLines(assignment.title));
}

async function handleAcknowledge(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await ownSubmission(view, submissionId))) return;

  await editText(
    view.chatId,
    view.messageId,
    texts.examIntroLines(formatNumber(MAX_QUESTIONS, localeOf(view.dbUser))),
    keyboards.examCountKeyboard(submissionId, QUESTION_COUNTS),
  );
}

async function handleSkipQuiz(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const submission = await ownSubmission(view, submissionId);
  if (!submission) return;
  if (submission.status === APPROVED) {
    await answer(view, texts.APPROVED_CANNOT_RETURN, true);
    return;
  }
  if (submission.status === REVISION) {
    await answer(view, texts.ALREADY_RETURNED, true);
    return;
  }

  // Skipped exams move submissions to teacher review
  await updateSubmissionStatus(submissionId, IN_REVIEW);
  const review = await getReviewForSubmission(submissionId);
  if (review) {
    await updateReviewStatus(review.id, "quiz_skipped");
  }
  await reportQuizResult(submission, { skipped: true });
  await editText(view.chatId, view.messageId, texts.examSkippedLines());
}

// Quiz scores update the existing teacher caption
async function reportQuizResult(submission, score) {
  try {
    const assignment = await getAssignment(submission.assignment_id);
    if (!assignment) return;
    const group = await getGroup(assignment.group_id);
    if (!group) return;
    const submitter = await getUserById(submission.user_id);
    const review = await getReviewForSubmission(submission.id);
    await reportQuizScore(
      assignment,
      group,
      submitter,
      submission,
      score,
      review?.ai_summary ?? null,
    );
  } catch (error) {
    console.error("could not report the quiz result", submission?.id, error);
  }
}

async function handleExamCount(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  const count = parseIntOrNull(argOf(data, 2));
  if (submissionId === null || count === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await ownSubmission(view, submissionId))) return;

  if (!QUESTION_COUNTS.includes(count) || count > MAX_QUESTIONS) {
    await answer(view, texts.maxQuestionsNote(formatNumber(MAX_QUESTIONS, localeOf(view.dbUser))), true);
    return;
  }

  await editText(
    view.chatId,
    view.messageId,
    texts.examCountChosenLines(formatNumber(count, localeOf(view.dbUser))),
    keyboards.examLevelKeyboard(submissionId, count, LEVELS),
  );
}

async function handleExamLevel(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  const count = parseIntOrNull(argOf(data, 2));
  const level = argOf(data, 3);
  if (submissionId === null || count === null || !level) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  const submission = await ownSubmission(view, submissionId);
  if (!submission) return;

  if (!QUESTION_COUNTS.includes(count) || count > MAX_QUESTIONS || !LEVELS.includes(level)) {
    await answer(view, texts.INVALID_CHOICE, true);
    return;
  }

  const existing = await listQuizzesForSubmission(submissionId);
  if (existing.length > 0) {
    const pending = existing.filter((quiz) => quiz.user_answer === null || quiz.user_answer === undefined);
    if (pending.length === 0) {
      await advanceExam(view, submissionId, existing[existing.length - 1].order_index);
      return;
    }
    await showQuestion(view, submissionId, Math.min(...pending.map((quiz) => quiz.order_index)));
    return;
  }

  const review = await getReviewForSubmission(submissionId);

  await editText(view.chatId, view.messageId, texts.BUILDING_QUESTIONS_LINES);

  // Staged Gemini files are reused before downloading the original Telegram file
  const provider = await buildAiProvider();
  const homework = await resolveSubmissionFile(submission, provider);
  let exam;
  try {
    exam = await buildExam(
      provider,
      review?.topic || "",
      review?.ai_summary || "",
      count,
      level,
      {
        locale: localeOf(view.dbUser),
        fileBytes: homework.bytes,
        mimeType: homework.mimeType,
        fileReference: homework.fileReference,
      },
    );
  } catch (error) {
    if (error instanceof ExamBuildError) {
      // File failures and malformed model responses need different feedback
      let lines;
      if (error.code === EXAM_ERROR_FILE_REJECTED) {
        lines = texts.HOMEWORK_FILE_REJECTED_LINES;
      } else if (error.code === EXAM_ERROR_FILE_MISSING) {
        lines = texts.HOMEWORK_FILE_MISSING_LINES;
      } else {
        lines = texts.BUILD_QUESTIONS_FAILED_LINES;
      }
      await editText(
        view.chatId,
        view.messageId,
        lines,
        keyboards.confirmUnderstoodKeyboard(submissionId),
      );
      return;
    }
    throw error;
  }
  if (!exam || !exam.questions || exam.questions.length === 0) {
    await editText(
      view.chatId,
      view.messageId,
      texts.BUILD_QUESTIONS_FAILED_LINES,
      keyboards.confirmUnderstoodKeyboard(submissionId),
    );
    return;
  }

  const sourceVersion = Number(submission.content_version ?? 1);
  const quizzes = await createQuizzes(
    submissionId,
    exam.questions.map((question) => [
      question.question,
      question.options,
      question.correct_index,
      question.explanation_fa ?? null,
    ]),
    sourceVersion,
    { level, requestedCount: count },
  );
  if (quizzes.length !== exam.questions.length) {
    await editText(
      view.chatId,
      view.messageId,
      texts.BUILD_QUESTIONS_FAILED_LINES,
      keyboards.confirmUnderstoodKeyboard(submissionId),
    );
    return;
  }
  if (review) {
    await markReviewQuizReady(review.id, sourceVersion);
  }
  await showQuestion(view, submissionId, 0);
}

async function handleRejectFeedback(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const submission = await ownSubmission(view, submissionId);
  if (!submission) return;

  if (submission.status === APPROVED) {
    await answer(view, texts.APPROVED_CANNOT_RETURN, true);
    return;
  }
  if (submission.status === REVISION) {
    await answer(view, texts.ALREADY_RETURNED, true);
    return;
  }

  await updateSubmissionStatus(submissionId, REVISION);
  await editText(view.chatId, view.messageId, texts.FEEDBACK_REJECTED_LINES);
}

async function handleQuizAnswer(view, data) {
  const submissionId = parseIntOrNull(argOf(data, 1));
  const orderIndex = parseIntOrNull(argOf(data, 2));
  const answerIndex = parseIntOrNull(argOf(data, 3));
  if (submissionId === null || orderIndex === null || answerIndex === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await ownSubmission(view, submissionId))) return;

  const quiz = await getQuizAt(submissionId, orderIndex);
  if (!quiz) {
    await answer(view, texts.QUESTION_NOT_FOUND, true);
    return;
  }

  const options = getOptions(quiz);
  if (answerIndex < 0 || answerIndex >= options.length) {
    await answer(view, texts.INVALID_CHOICE, true);
    return;
  }

  if (quiz.user_answer !== null && quiz.user_answer !== undefined) {
    await answer(view, texts.ALREADY_ANSWERED);
    await advanceExam(view, submissionId, orderIndex);
    return;
  }

  await recordQuizAnswer(quiz.id, answerIndex, answerIndex === Number(quiz.correct_index));
  await answer(view, texts.ANSWER_RECORDED);
  await advanceExam(view, submissionId, orderIndex);
}

async function showQuestion(view, submissionId, orderIndex) {
  const quizzes = await listQuizzesForSubmission(submissionId);
  const quiz = quizzes.find((item) => Number(item.order_index) === Number(orderIndex));
  if (!quiz) {
    await editText(view.chatId, view.messageId, [texts.QUESTION_NOT_FOUND]);
    return;
  }
  await editText(
    view.chatId,
    view.messageId,
    questionLines(quiz, quizzes.length, localeOf(view.dbUser)),
    keyboards.quizKeyboard(submissionId, getOptions(quiz), quiz.order_index),
  );
}

async function advanceExam(view, submissionId, answeredIndex) {
  const quizzes = await listQuizzesForSubmission(submissionId);
  const pending = quizzes.filter((quiz) => quiz.user_answer === null || quiz.user_answer === undefined);
  if (pending.length > 0) {
    const after = pending.filter((quiz) => Number(quiz.order_index) > Number(answeredIndex));
    const next = (after.length > 0 ? after : pending).reduce((best, quiz) =>
      Number(quiz.order_index) < Number(best.order_index) ? quiz : best,
    );
    await showQuestion(view, submissionId, next.order_index);
    return;
  }

  let current = await getSubmission(submissionId);
  let statusLabel;
  let suffix;
  const loc = localeOf(view.dbUser);

  if (current && current.status !== APPROVED) {
    await updateSubmissionStatus(submissionId, IN_REVIEW);
    current = (await getSubmission(submissionId)) ?? current;
    try {
      const review = await getReviewForSubmission(submissionId);
      const refreshed = await listQuizzesForSubmission(submissionId);
      const approved = await maybeAutoApprove(current, refreshed, review);
      if (approved) current = (await getSubmission(submissionId)) ?? current;
    } catch (error) {
      console.error("auto approve failed", submissionId, error);
    }
    statusLabel = labelFor(current.status, loc);
    suffix = current.status === APPROVED ? texts.AUTO_APPROVED_SUFFIX : texts.AWAITING_TEACHER_SUFFIX;
  } else {
    statusLabel = labelFor(current ? APPROVED : IN_REVIEW, loc);
    suffix = texts.AWAITING_TEACHER_SUFFIX;
  }

  await editText(view.chatId, view.messageId, [
    ...feedbackLines(quizzes, loc),
    "",
    fill(texts.EXAM_STATUS_LINE, { status: statusLabel }),
    suffix,
  ]);

  // Teachers receive the quiz score
  await reportQuizResult(current, quizScore(quizzes));
}

async function handleReviewGroup(view, data) {
  const arg = argOf(data, 1);
  const groups = await listAdminGroupsForUser(view.dbUser.id, await isSuperadmin(view.userId));
  if (groups.length === 0) {
    await answer(view, texts.NO_REVIEW_ACCESS_ALERT, true);
    return;
  }

  if (arg === "menu") {
    const counts = await pendingCounts(groups);
    const menu = groupMenu(groups, counts);
    await editHeading(view, menu.lines, menu.keyboard);
    await answer(view);
    return;
  }

  const groupId = parseIntOrNull(arg);
  const group = groups.find((item) => item.id === groupId);
  if (!group) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const counts = await pendingCounts([group]);
  const pending = counts.get(group.id) ?? 0;
  if (pending === 0) {
    await answer(view, texts.NO_PENDING_REVIEW_ALERT, true);
    return;
  }

  const { rows, lines } = await groupQueue(group, pending);
  // The spinner clears early because queue delivery can take several seconds
  await answer(view);
  await editHeading(view, lines, keyboards.reviewGroupBackKeyboard());
  await sendReviewItems(view.chatId, rows);
}

// Unchanged Telegram captions do not break the review queue
async function editHeading(view, lines, keyboard) {
  try {
    await editText(view.chatId, view.messageId, lines, keyboard);
  } catch (error) {
    console.error("could not edit the review heading", view.messageId, error);
  }
}

async function handleReviewAction(view, data) {
  const action = argOf(data, 1);
  const submissionId = parseIntOrNull(argOf(data, 2));
  if (submissionId === null || (action !== "ok" && action !== "fix")) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const groupIds = await adminGroupIds(view.dbUser, view.userId);
  if (groupIds.length === 0 || !(await userCanManageSubmission(submissionId, groupIds))) {
    await answer(view, texts.NO_REVIEW_ACCESS_ALERT, true);
    return;
  }

  const submission = await getSubmission(submissionId);
  if (!submission) {
    await answer(view, texts.SUBMISSION_NOT_FOUND, true);
    return;
  }

  const target = action === "ok" ? APPROVED : REVISION;
  if (submission.status === target) {
    await answer(view, texts.SAME_REVIEW_STATUS, true);
    return;
  }

  await updateSubmissionStatus(submissionId, target);

  const review = await getReviewForSubmission(submissionId);
  if (review) {
    await updateReviewStatus(review.id, target, undefined, view.dbUser.id);
  }

  const student = await getUserById(submission.user_id);
  const note = action === "ok" ? texts.REVIEW_APPROVED_NOTE : texts.REVIEW_REVISION_NOTE;

  if (student) {
    const studentTexts = textsFor(student.locale ?? "fa");
    const studentLines =
      action === "ok" ? studentTexts.STUDENT_APPROVED_LINES : studentTexts.STUDENT_REVISION_LINES;
    try {
      await sendText(student.telegram_id, studentLines);
    } catch (error) {
      console.error("could not notify student", student.telegram_id, error);
    }
  }

  // Results arrive as new messages when only the keyboard can be removed
  await editReplyMarkup(view.chatId, view.messageId, null);
  await answer(view, note);
  await sendText(view.chatId, [note]);
}

async function handleDeleteAction(view, data) {
  const action = argOf(data, 1);

  if (action === "cancel") {
    await clearState(view.chatId, view.userId);
    await editText(view.chatId, view.messageId, texts.DELETE_CANCELLED_LINES);
    return;
  }

  if (!(await requireState(view, DeletionState.MENU))) return;

  if (action === "manual") {
    await startManualDelete(view);
    return;
  }
  if (action === "approved") {
    await confirmApprovedDelete(view);
    return;
  }
  if (action === "all") {
    await confirmAllDelete(view);
    return;
  }

  await answer(view, texts.INVALID_CALLBACK_DATA, true);
}

async function startManualDelete(view) {
  const scope = await buildScope(view.dbUser, view.userId);
  if (scope.items.length === 0) {
    await clearState(view.chatId, view.userId);
    await answer(view, texts.NOTHING_TO_DELETE_ITEMS, true);
    return;
  }

  await setState(view.chatId, view.userId, DeletionState.PICKING, { selected: [] });
  await editText(
    view.chatId,
    view.messageId,
    texts.deleteManualHeaderLines(scopeTitle()),
    deletePick(scope, []),
  );
}

async function handleDeletePick(view, data) {
  if (!(await requireState(view, DeletionState.PICKING))) return;
  const action = argOf(data, 1);

  if (action === "done") {
    await confirmManualDelete(view);
    return;
  }

  const assignmentId = parseIntOrNull(action);
  if (assignmentId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const current = Array.isArray(view.payload.selected) ? view.payload.selected : [];
  const selected = current.includes(assignmentId)
    ? current.filter((item) => item !== assignmentId)
    : [...current, assignmentId];

  await setState(view.chatId, view.userId, DeletionState.PICKING, { selected });

  const scope = await buildScope(view.dbUser, view.userId);
  await editReplyMarkup(view.chatId, view.messageId, deletePick(scope, selected));
  await answer(view, texts.selectedCountNote(selected.length));
}

async function confirmManualDelete(view) {
  const selected = Array.isArray(view.payload.selected) ? view.payload.selected : [];
  if (selected.length === 0) {
    await answer(view, texts.NOTHING_SELECTED, true);
    return;
  }

  await setState(view.chatId, view.userId, DeletionState.CONFIRM, { selected });

  await editText(
    view.chatId,
    view.messageId,
    texts.deleteConfirmLines(selected.length, scopeNote()),
    keyboards.deleteConfirmKeyboard(),
  );
}

async function confirmApprovedDelete(view) {
  const scope = await buildScope(view.dbUser, view.userId);
  const targets = approvedIds(scope);
  if (targets.length === 0) {
    await answer(view, texts.NO_APPROVED_ITEMS, true);
    return;
  }

  await setState(view.chatId, view.userId, DeletionState.CONFIRM, { selected: targets });
  await editText(
    view.chatId,
    view.messageId,
    texts.deleteApprovedConfirmLines(targets.length),
    keyboards.deleteConfirmKeyboard(),
  );
}

async function confirmAllDelete(view) {
  const scope = await buildScope(view.dbUser, view.userId);
  const targets = allIds(scope);
  if (targets.length === 0) {
    await answer(view, texts.NOTHING_TO_DELETE_ITEMS, true);
    return;
  }

  await setState(view.chatId, view.userId, DeletionState.CONFIRM, { selected: targets });
  await editText(
    view.chatId,
    view.messageId,
    texts.deleteAllConfirmLines(targets.length, scopeNote()),
    keyboards.deleteConfirmKeyboard(),
  );
}

async function handleDeleteConfirm(view, data) {
  if (!(await requireState(view, DeletionState.CONFIRM))) return;
  if (argOf(data, 1) !== "go") {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const selected = Array.isArray(view.payload.selected) ? view.payload.selected : [];
  const scope = await buildScope(view.dbUser, view.userId);
  const removed = await performDelete(scope, selected);
  await clearState(view.chatId, view.userId);

  if (removed === 0) {
    await editText(view.chatId, view.messageId, [texts.NOTHING_DELETED]);
    return;
  }
  await editText(view.chatId, view.messageId, texts.deleteAllDoneLines(removed));
}

async function handleLang(view, data) {
  const locale = argOf(data, 1);
  if (locale !== "fa" && locale !== "en") {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  await setPreferences(view.dbUser.id, { locale });
  setTextsLocale(locale);
  await editText(view.chatId, view.messageId, [
    t(locale, locale === "fa" ? "lang_set_fa" : "lang_set_en"),
  ]);
}

// Confirmed suggestions clear their state so the same words cannot be added twice
async function handleVocabConfirmAdd(view, data) {
  const loc = localeOf(view.dbUser);
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const words = await confirmedWords(view, submissionId);
  if (!words) {
    await answer(view, t(loc, "vocab_suggestion_expired"), true);
    return;
  }

  const submission = await getSubmission(submissionId);
  if (!submission || submission.user_id !== view.dbUser.id) {
    await answer(view, t(loc, "vocab_not_found"), true);
    return;
  }

  const saved = await saveVocabWords(view.dbUser.id, words, submission.assignment_id);
  await clearState(view.chatId, view.userId);
  await editText(
    view.chatId,
    view.messageId,
    [t(loc, "vocab_suggestion_added", { n: formatNumber(saved, loc) })],
    keyboards.vocabShowKeyboard(submissionId, loc),
  );
}


async function handleVocabConfirmSkip(view, data) {
  const loc = localeOf(view.dbUser);
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (view.stateName !== SubmissionState.VOCAB_CONFIRM) {
    await answer(view, t(loc, "vocab_suggestion_expired"), true);
    return;
  }

  await clearState(view.chatId, view.userId);
  await editText(view.chatId, view.messageId, [t(loc, "vocab_suggestion_skipped")]);
}

async function confirmedWords(view, submissionId) {
  if (view.stateName !== SubmissionState.VOCAB_CONFIRM) return null;
  const payloadId = Number(view.payload.vocab_submission_id ?? 0);
  if (!payloadId || payloadId !== Number(submissionId)) return null;
  const words = view.payload.vocab_words;
  if (!Array.isArray(words) || words.length === 0) return null;
  return words;
}

async function handleVocabShow(view, data) {
  const loc = localeOf(view.dbUser);
  const submissionId = parseIntOrNull(argOf(data, 1));
  if (submissionId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const submission = await getSubmission(submissionId);
  if (!submission || submission.user_id !== view.dbUser.id) {
    await answer(view, t(loc, "vocab_not_found"), true);
    return;
  }

  const cards = await listVocab(view.dbUser.id, 50);
  const related = cards.filter(
    (card) => Number(card.assignment_id) === Number(submission.assignment_id),
  );
  if (related.length === 0) {
    await answer(view, t(loc, "vocab_show_not_found"), true);
    return;
  }

  const out = [t(loc, "vocab_show_header"), ""];
  for (const card of related.slice(0, 10)) {
    out.push(texts.vocabShowItemLines(card.word_en, card.translation_fa));
  }
  out.push(...localeLines(loc, "vocab_show_footer"));
  await editText(view.chatId, view.messageId, out);
}

async function handleVocabGrade(view, data) {
  const loc = localeOf(view.dbUser);
  const cardId = parseIntOrNull(argOf(data, 1));
  const grade = parseIntOrNull(argOf(data, 2));
  if (cardId === null || grade === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!Object.values(GRADES).includes(grade)) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const card = await reviewVocab(cardId, view.dbUser.id, grade);
  if (!card) {
    await answer(view, t(loc, "vocab_not_found"), true);
    return;
  }
  await answer(view, texts.ANSWER_RECORDED);

  const next = await listDue(view.dbUser.id, 1);
  if (next.length === 0) {
    await editText(view.chatId, view.messageId, [t(loc, "vocab_review_finished")]);
    return;
  }
  await editText(
    view.chatId,
    view.messageId,
    [
      t(loc, "vocab_next_card", {
        word: esc(next[0].word_en),
        translation: esc(next[0].translation_fa),
      }),
    ],
    keyboards.vocabGradeKeyboard(next[0].id, GRADES, loc),
  );
}

// Recent speakers replace reply metadata for group member management
async function handleMemberAdd(view, data) {
  const telegramId = parseIntOrNull(argOf(data, 1));
  if (telegramId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const group = await requireGroupAdmin(view);
  if (!group) return;

  const user = await getOrCreateUser(telegramId, null);
  const { member, created } = await addMemberWithStatus(group.id, user.id, "member");
  const name = user.username ? `@${user.username}` : String(user.telegram_id);

  const lines = created
    ? texts.memberAddedLines(name, user.telegram_id)
    : texts.memberAlreadyAddedLines(name, user.telegram_id, roleLabel(member.role, currentLocale()));

  await editText(view.chatId, view.messageId, lines);
}

async function handleMemberPick(view, data) {
  const telegramId = parseIntOrNull(argOf(data, 1));
  if (telegramId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const group = await requireGroupAdmin(view);
  if (!group) return;

  const user = await getUserByTelegramId(telegramId);
  if (!user) {
    await answer(view, texts.SET_ROLE_UNKNOWN_TARGET_LINES, true);
    return;
  }

  const name = user.username ? `@${user.username}` : String(user.telegram_id);
  await editText(
    view.chatId,
    view.messageId,
    [texts.setRolePickLine(name)],
    keyboards.memberRoleKeyboard(user.telegram_id),
  );
}

async function handleMemberRole(view, data) {
  const role = argOf(data, 1);
  const telegramId = parseIntOrNull(argOf(data, 2));
  if (telegramId === null || (role !== "admin" && role !== "member")) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const group = await requireGroupAdmin(view);
  if (!group) return;

  const user = await getUserByTelegramId(telegramId);
  if (!user) {
    await answer(view, texts.SET_ROLE_UNKNOWN_TARGET_LINES, true);
    return;
  }

  const result = await changeRole(group.id, user.id, role, view.dbUser.id);
  const name = user.username ? `@${user.username}` : String(user.telegram_id);

  if (!result.ok) {
    await editText(view.chatId, view.messageId, texts.roleFailureLines(result.reason, name));
    return;
  }

  const lines =
    result.reason === "unchanged"
      ? texts.roleUnchangedLines(name, roleLabel(role, currentLocale()))
      : texts.roleChangedLines(
          name,
          roleLabel(result.previous, currentLocale()),
          roleLabel(result.role, currentLocale()),
          user.telegram_id,
        );

  await editText(view.chatId, view.messageId, lines);
}

// Private teacher management uses database roles instead of Telegram admin status

async function handleTeacherMenu(view) {
  const groups = await teacherGroups(view.dbUser.id, await isSuperadmin(view.userId));
  if (groups.length === 0) {
    await editText(view.chatId, view.messageId, texts.ADMINS_NO_GROUPS_LINES);
    await answer(view);
    return;
  }

  const items = groups.map((group) => [
    group.id,
    group.title || texts.groupFallbackTitle(group.id),
  ]);
  await editHeading(
    view,
    texts.adminsMenuLines(groups.length),
    keyboards.teacherGroupsKeyboard(items),
  );
  await answer(view);
}

async function handleTeacherGroup(view, data) {
  const groupId = parseIntOrNull(argOf(data, 1));
  if (groupId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await canManageTeachers(view, groupId))) {
    await answer(view, texts.ADMINS_NO_ACCESS_ALERT, true);
    return;
  }

  const group = await getGroup(groupId);
  if (!group) {
    await answer(view, texts.GROUP_NOT_FOUND, true);
    return;
  }

  const teachers = await groupTeachers(groupId);
  const title = group.title || texts.groupFallbackTitle(group.id);
  const owners = await groupOwners(groupId);
  const canManage = await canManageGroupRoles(view.dbUser.id, groupId);

  if (teachers.length === 0) {
    await editHeading(
      view,
      texts.ADMINS_NO_TEACHERS_LINES,
      canManage
        ? keyboards.groupStudentsKeyboard(group.id, await studentItems(group.id))
        : keyboards.adminsReadOnlyKeyboard(),
    );
    await answer(view);
    return;
  }

  if (!canManage) {
    await editHeading(
      view,
      texts.adminsGroupReadOnlyLines(title, teachers.length),
      keyboards.adminsReadOnlyKeyboard(),
    );
    await answer(view);
    return;
  }

  await editHeading(
    view,
    teacherGroupLines(title, teachers, owners),
    keyboards.groupTeachersKeyboard(group.id, await teacherItems(teachers, owners)),
  );
  await answer(view);
}

function teacherGroupLines(title, teachers, owners) {
  const lines = texts.adminsGroupLines(title, teachers.length);
  for (const owner of owners) {
    lines.push(texts.adminsOwnerLine(userName(owner.user)));
  }
  for (const teacher of teachers.filter((row) => row.member.role !== OWNER)) {
    lines.push(texts.adminsTeacherLine(userName(teacher.user)));
  }
  return lines;
}

async function handleTeacherPromoteList(view, data) {
  const groupId = parseIntOrNull(argOf(data, 1));
  if (groupId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await canManageTeachers(view, groupId))) {
    await answer(view, texts.ADMINS_NO_ACCESS_ALERT, true);
    return;
  }
  if (!(await canManageGroupRoles(view.dbUser.id, groupId))) {
    await answer(view, texts.ADMINS_OWNER_ONLY_ALERT, true);
    return;
  }

  const group = await getGroup(groupId);
  if (!group) {
    await answer(view, texts.GROUP_NOT_FOUND, true);
    return;
  }

  const students = await groupStudents(groupId);
  const title = group.title || texts.groupFallbackTitle(group.id);
  if (students.length === 0) {
    await editHeading(view, texts.ADMINS_NO_STUDENTS_LINES, keyboards.adminsBackKeyboard());
    await answer(view);
    return;
  }

  await editHeading(
    view,
    texts.adminsStudentsLines(title, students.length),
    keyboards.groupStudentsKeyboard(group.id, await studentItems(group.id)),
  );
  await answer(view);
}

async function handleTeacherDemote(view, data) {
  const groupId = parseIntOrNull(argOf(data, 1));
  const telegramId = parseIntOrNull(argOf(data, 2));
  if (groupId === null || telegramId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await canManageTeachers(view, groupId))) {
    await answer(view, texts.ADMINS_NO_ACCESS_ALERT, true);
    return;
  }
  // Teachers may step down while other role changes require an owner
  if (telegramId !== view.userId && !(await canManageGroupRoles(view.dbUser.id, groupId))) {
    await answer(view, texts.ADMINS_OWNER_ONLY_ALERT, true);
    return;
  }

  const target = await getUserByTelegramId(telegramId);
  if (!target) {
    await answer(view, texts.SET_ROLE_UNKNOWN_TARGET_LINES, true);
    return;
  }

  const targetMember = await getMember(groupId, target.id);
  const nextRole = targetMember?.role === OWNER ? ADMIN : MEMBER;

  const result = await setTeacherRole(groupId, target.id, nextRole, view.dbUser.id, {
    allowSelfDemote: true,
    source: "admins",
  });
  const name = userName(target);

  if (!result.ok) {
    await editHeading(view, texts.roleFailureLines(result.reason, name));
    await answer(view);
    return;
  }

  const resultLines =
    result.reason === "unchanged"
      ? texts.roleUnchangedLines(name, roleLabel(result.role, currentLocale()))
      : texts.roleChangedLines(
          name,
          roleLabel(result.previous, currentLocale()),
          roleLabel(result.role, currentLocale()),
          target.telegram_id,
        );

  await renderTeacherGroup(view, groupId, resultLines);
  await answer(view);
  await refreshCommandMenu();
}

// Full access allows role changes and only owners can grant it
async function handleTeacherMakeOwner(view, data) {
  const groupId = parseIntOrNull(argOf(data, 1));
  const telegramId = parseIntOrNull(argOf(data, 2));
  if (groupId === null || telegramId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await canManageTeachers(view, groupId))) {
    await answer(view, texts.ADMINS_NO_ACCESS_ALERT, true);
    return;
  }
  if (!(await canManageGroupRoles(view.dbUser.id, groupId))) {
    await answer(view, texts.ADMINS_OWNER_ONLY_ALERT, true);
    return;
  }

  const target = await getUserByTelegramId(telegramId);
  if (!target) {
    await answer(view, texts.SET_ROLE_UNKNOWN_TARGET_LINES, true);
    return;
  }

  const result = await setTeacherRole(groupId, target.id, OWNER, view.dbUser.id, {
    source: "admins",
  });
  const name = userName(target);

  if (!result.ok) {
    await editHeading(view, texts.roleFailureLines(result.reason, name));
    await answer(view);
    return;
  }

  await renderTeacherGroup(view, groupId, texts.adminsOwnerGivenLines(name));
  await answer(view);
  await refreshCommandMenu();
}

async function handleTeacherPromote(view, data) {
  const groupId = parseIntOrNull(argOf(data, 1));
  const telegramId = parseIntOrNull(argOf(data, 2));
  if (groupId === null || telegramId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }
  if (!(await canManageTeachers(view, groupId))) {
    await answer(view, texts.ADMINS_NO_ACCESS_ALERT, true);
    return;
  }
  if (!(await canManageGroupRoles(view.dbUser.id, groupId))) {
    await answer(view, texts.ADMINS_OWNER_ONLY_ALERT, true);
    return;
  }

  const target = await getUserByTelegramId(telegramId);
  if (!target) {
    await answer(view, texts.SET_ROLE_UNKNOWN_TARGET_LINES, true);
    return;
  }

  const result = await setTeacherRole(groupId, target.id, ADMIN, view.dbUser.id, {
    source: "admins",
  });
  const name = userName(target);

  if (!result.ok) {
    await editHeading(view, texts.roleFailureLines(result.reason, name));
    await answer(view);
    return;
  }

  const resultLines =
    result.reason === "unchanged"
      ? texts.roleUnchangedLines(name, roleLabel(result.role, currentLocale()))
      : texts.roleChangedLines(
          name,
          roleLabel(result.previous, currentLocale()),
          roleLabel(result.role, currentLocale()),
          target.telegram_id,
        );

  await renderTeacherGroup(view, groupId, resultLines);
  await answer(view);
}

// Only confirmed dead groups can be permanently erased by their former teachers
async function handleSyncPurge(view, data, confirmed) {
  const groupId = parseIntOrNull(argOf(data, 1));
  if (groupId === null) {
    await answer(view, texts.INVALID_CALLBACK_DATA, true);
    return;
  }

  const group = await getGroup(groupId);
  if (!group || group.is_active || group.deactivate_reason !== GROUP_REASON_GONE) {
    await answer(view, texts.SYNC_PURGE_NOT_ALLOWED_ALERT, true);
    return;
  }

  const superadmin = await isSuperadmin(view.userId);
  if (!superadmin && !(await wasTeacherOfGroup(view.dbUser.id, groupId))) {
    await answer(view, texts.SYNC_PURGE_NOT_ALLOWED_ALERT, true);
    return;
  }

  const title = group.title || texts.groupFallbackTitle(group.id);
  if (!confirmed) {
    await editHeading(
      view,
      texts.syncPurgeConfirmLines(title),
      keyboards.syncPurgeConfirmKeyboard(group.id),
    );
    await answer(view);
    return;
  }

  await purgeGroup(group, {
    actorTelegramId: view.userId,
    actorUsername: view.dbUser.username ?? null,
    source: "sync",
  });
  await editHeading(view, texts.syncPurgeDoneLines(title));
  await answer(view);
}

async function handleSyncPurgeCancel(view) {
  await editHeading(view, texts.SYNC_PURGE_CANCELED_LINES);
  await answer(view);
}

async function renderTeacherGroup(view, groupId, resultLines) {
  const group = await getGroup(groupId);
  if (!group) {
    await editHeading(view, texts.GROUP_NOT_FOUND);
    return;
  }

  const teachers = await groupTeachers(groupId);
  const owners = await groupOwners(groupId);
  const title = group.title || texts.groupFallbackTitle(group.id);
  await editHeading(
    view,
    [...resultLines, "", ...teacherGroupLines(title, teachers, owners)],
    keyboards.groupTeachersKeyboard(group.id, await teacherItems(teachers, owners)),
  );
}

async function canManageTeachers(view, groupId) {
  const superadmin = await isSuperadmin(view.userId);
  return await canManageGroup(view.dbUser.id, groupId, superadmin);
}

// Menu refresh failures do not break role changes
async function refreshCommandMenu() {
  try {
    await ensureBotSetup();
  } catch (error) {
    console.error("could not refresh the command menu", error);
  }
}


async function teacherItems(teachers, owners = []) {
  const ownerIds = new Set(owners.map((row) => row.member.user_id));
  return teachers.map(({ member, user }) => ({
    telegramId: user.telegram_id,
    label: userName(user),
    role: ownerIds.has(member.user_id) ? OWNER : ADMIN,
  }));
}

async function studentItems(groupId) {
  const students = await groupStudents(groupId);
  return students.map(({ user }) => [user.telegram_id, texts.adminsPromoteLabel(userName(user))]);
}

function userName(user) {
  return user?.username ? `@${user.username}` : String(user?.telegram_id ?? "");
}

// Non admins receive an answer instead of group management access
async function requireGroupAdmin(view) {
  const settings = await loadSettings();
  const isAdmin = (settings.adminIds ?? []).includes(Number(view.userId));
  if (!(await isChatAdmin(view.chatId, view.userId, isAdmin))) {
    await answer(view, texts.NO_REVIEW_ACCESS_ALERT, true);
    return null;
  }

  const group = await getGroupByChatId(view.chatId);
  if (!group) {
    await answer(view, texts.GROUP_NOT_REGISTERED_LINES, true);
    return null;
  }
  return group;
}

// Telegram accepts only one answer for each button press
async function answer(view, text = "", showAlert = false) {
  if (view.answered) return;
  view.answered = true;
  await answerCallback(view.callback, text, showAlert);
}

function argOf(data, index) {
  const parts = String(data ?? "").split(":");
  return parts[index] ?? "";
}

// Missing conversation state is reported as an expired session
async function requireState(view, expected, expiredText = null) {
  if (view.stateName === expected) return true;
  const message = expiredText ?? (String(expected).startsWith("assignment.")
    ? texts.WIZARD_EXPIRED
    : texts.SESSION_EXPIRED);
  await answer(view, message, true);
  return false;
}

async function expireSession(view) {
  await clearState(view.chatId, view.userId);
  await answer(view, texts.WIZARD_EXPIRED, true);
}

// Users can access only their own submissions
async function ownSubmission(view, submissionId) {
  const submission = await getSubmission(submissionId);
  if (!submission || submission.user_id !== view.dbUser.id) {
    await answer(view, texts.SUBMISSION_NOT_FOUND, true);
    return null;
  }
  return submission;
}
