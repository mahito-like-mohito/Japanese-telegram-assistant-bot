
import { getOptions } from "../repo/quizzes.js";
import { textsFor } from "../bot/texts.js";
import { esc } from "../text.js";

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function faNum(value) {
  return String(value).replace(/[0-9]/g, (digit) => FA_DIGITS[Number(digit)]);
}

export function formatNumber(value, locale = "fa") {
  return locale === "en" ? String(value) : faNum(value);
}

export function questionLines(quiz, total, locale = "fa") {
  const table = textsFor(locale);
  const number = Number(quiz.order_index ?? 0) + 1;
  return [
    table.examQuestionHeader(formatNumber(number, locale), formatNumber(total, locale)),
    "",
    esc(quiz.question),
    "",
    table.EXAM_CHOOSE_OPTION,
  ];
}

export function quizScore(quizzes) {
  const list = quizzes ?? [];
  const answered = list.filter((quiz) => quiz.user_answer !== null && quiz.user_answer !== undefined);
  const levelRow = list.find((quiz) => quiz.level) ?? null;
  const requestedRow = list.find((quiz) => quiz.requested_count !== null && quiz.requested_count !== undefined) ?? null;
  return {
    correct: answered.filter((quiz) => quiz.is_correct).length,
    total: list.length,
    answered: answered.length,
    level: levelRow ? String(levelRow.level) : null,
    requested: requestedRow ? Number(requestedRow.requested_count) : null,
  };
}

export function feedbackLines(quizzes, locale = "fa") {
  const table = textsFor(locale);
  const total = quizzes.length;
  const correct = quizzes.filter((quiz) => quiz.is_correct).length;
  const wrong = quizzes.filter((quiz) => !quiz.is_correct);

  const lines = [
    table.EXAM_FINISHED,
    "",
    table.examScoreLine(formatNumber(correct, locale), formatNumber(total, locale)),
  ];

  if (wrong.length === 0) {
    lines.push("", table.EXAM_PERFECT);
    return lines;
  }

  lines.push("", table.EXAM_REVIEW_TITLE);
  for (const quiz of wrong) {
    const options = getOptions(quiz);
    const answer = quiz.user_answer;
    const chosen =
      answer !== null && answer !== undefined && answer >= 0 && answer < options.length
        ? options[answer]
        : "—";
    const correctIndex = Number(quiz.correct_index ?? -1);
    const correctText =
      Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < options.length
        ? options[correctIndex]
        : "—";
    lines.push(
      "",
      `${table.examReviewHeading(formatNumber(Number(quiz.order_index ?? 0) + 1, locale))} ${esc(quiz.question)}`,
      table.examYourAnswer(esc(chosen)),
      table.examCorrectAnswer(esc(correctText)),
      table.examHint(quiz.explanation_fa ? esc(quiz.explanation_fa) : "—"),
    );
  }
  return lines;
}
