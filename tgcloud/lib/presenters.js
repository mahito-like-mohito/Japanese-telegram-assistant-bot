// Responses expose raw status keys and dates while presentation stays in the client

import { getOptions } from "./repo/quizzes.js";
import { decode } from "./services/reminder_slots.js";
import { formatParts, timeZoneOffsetMs } from "./time.js";

const DEFAULT_TIMEZONE = "Asia/Tehran";

function pad(value) {
  return String(value).padStart(2, "0");
}

export function iso(value) {
  if (value === null || value === undefined) return null;
  return String(value);
}

export function localIso(value, tzName) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  const zone = tzName || DEFAULT_TIMEZONE;
  let parts;
  let offsetMinutes;
  try {
    parts = formatParts(date, zone);
    offsetMinutes = Math.round(timeZoneOffsetMs(date, zone) / 60000) || 0;
  } catch {
    parts = formatParts(date, DEFAULT_TIMEZONE);
    offsetMinutes = Math.round(timeZoneOffsetMs(date, DEFAULT_TIMEZONE) / 60000) || 0;
  }
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);
  const hours = pad(Math.floor(absolute / 60));
  const minutes = pad(absolute % 60);
  return (
    `${parts.year}-${pad(parts.month)}-${pad(parts.day)}` +
    `T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}${sign}${hours}:${minutes}`
  );
}

export function userDict(user, isSuperadmin, isTeacher) {
  return {
    id: user.id,
    telegram_id: user.telegram_id,
    username: user.username ?? null,
    locale: user.locale ?? null,
    theme: user.theme ?? null,
    timezone: user.timezone ?? DEFAULT_TIMEZONE,
    is_superadmin: Boolean(isSuperadmin),
    is_teacher: Boolean(isTeacher),
  };
}

export function assignmentDict(assignment, status, tzName, group = null) {
  return {
    id: assignment.id,
    group_id: assignment.group_id,
    group_title: group ? (group.title ?? null) : null,
    title: assignment.title,
    description: assignment.description ?? null,
    has_attachment: Boolean(assignment.file_id || assignment.file_type),
    attachment_type: assignment.file_type ?? null,
    starts_on: iso(assignment.starts_on),
    ends_on: iso(assignment.ends_on),
    due_at: iso(assignment.due_at),
    due_at_local: localIso(assignment.due_at, tzName),
    reminder_slots: decode(assignment.reminder_slots),
    status: status ?? null,
  };
}

export function submissionDict(submission, tzName) {
  return {
    id: submission.id,
    assignment_id: submission.assignment_id,
    user_id: submission.user_id,
    status: submission.status,
    has_file: Boolean(submission.file_id),
    file_type: submission.file_type ?? null,
    file_size: submission.file_size ?? null,
    note: submission.transcript ?? null,
    submitted_at: iso(submission.submitted_at),
    submitted_at_local: localIso(submission.submitted_at, tzName),
  };
}

export function groupDict(group) {
  return {
    id: group.id,
    chat_id: group.chat_id,
    title: group.title ?? null,
    timezone: group.timezone ?? DEFAULT_TIMEZONE,
    is_active: Boolean(group.is_active),
  };
}

// Teacher views show names or usernames and never expose numeric Telegram ids
export function memberLabel(user) {
  if (!user) return "—";
  const name = String(user.first_name ?? "").trim();
  if (name) return name;
  if (user.username) return `@${user.username}`;
  return "دانش‌آموز";
}

// Correct answers stay hidden until the student answer has been stored
export function quizQuestionDict(quiz, total) {
  return {
    order_index: quiz.order_index,
    total,
    question: quiz.question,
    options: getOptions(quiz),
    answered: quiz.user_answer !== null && quiz.user_answer !== undefined,
    user_answer: quiz.user_answer ?? null,
    is_correct: quiz.is_correct ?? null,
  };
}

export function quizResultDict(quiz) {
  const options = getOptions(quiz);
  const answer = quiz.user_answer;
  const chosen =
    answer !== null && answer !== undefined && answer >= 0 && answer < options.length
      ? options[answer]
      : null;
  const correctIndex = Number(quiz.correct_index ?? -1);
  const correctOption =
    Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < options.length
      ? options[correctIndex]
      : null;
  return {
    order_index: quiz.order_index,
    question: quiz.question,
    options,
    user_answer: answer ?? null,
    chosen_option: chosen,
    correct_index: quiz.correct_index ?? null,
    correct_option: correctOption,
    is_correct: Boolean(quiz.is_correct),
    explanation_fa: quiz.explanation_fa ?? null,
  };
}

export function examScorecard(quizzes) {
  const total = quizzes.length;
  const correct = quizzes.filter((quiz) => quiz.is_correct).length;
  const ordered = [...quizzes].sort((left, right) => left.order_index - right.order_index);
  return {
    total,
    correct,
    wrong: total - correct,
    results: ordered.map((quiz) => quizResultDict(quiz)),
  };
}

export function examState(submission, quizzes) {
  const total = quizzes.length;
  const pending = quizzes.filter((quiz) => quiz.user_answer === null || quiz.user_answer === undefined);
  const levelRow = quizzes.find((quiz) => quiz.level) ?? null;
  const requestedRow =
    quizzes.find((quiz) => quiz.requested_count !== null && quiz.requested_count !== undefined) ?? null;
  const state = {
    submission_id: submission.id,
    status: submission.status,
    total,
    answered: total - pending.length,
    finished: total > 0 && pending.length === 0,
    level: levelRow ? String(levelRow.level) : null,
    requested: requestedRow ? Number(requestedRow.requested_count) : null,
    current: null,
    scorecard: null,
  };
  if (pending.length > 0) {
    const next = pending.reduce((lowest, quiz) =>
      quiz.order_index < lowest.order_index ? quiz : lowest,
    );
    state.current = quizQuestionDict(next, total);
  } else if (total > 0) {
    state.scorecard = examScorecard(quizzes);
  }
  return state;
}

export function vocabCardDict(card) {
  return {
    id: card.id,
    word_en: card.word_en,
    translation_fa: card.translation_fa,
    example_en: card.example_en ?? null,
    example_fa: card.example_fa ?? null,
    pos: card.pos ?? null,
    source: card.source ?? null,
    due_at: iso(card.due_at),
    interval_days: card.interval_days ?? 0,
    repetitions: card.repetitions ?? 0,
    ease_factor: card.ease_factor ?? null,
  };
}
