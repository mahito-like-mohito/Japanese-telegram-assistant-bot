import { api, ApiError } from "../api.js";
import { el } from "../dom.js";
import { dateRange, dateTime, errorText, slotLabel, statusLabel, t } from "../i18n/index.js";
import { openExam } from "../flows/exam.js";
import { openSubmit } from "../flows/submit.js";
import { state } from "../store.js";
import { fileAction, openSheet, quote, setSheetBody, setSheetTitle, sheetError, tag } from "../ui.js";

function line(label, value) {
  return el("div.result__line", null, [
    el("dt", { text: label }),
    el("dd", { text: value }),
  ]);
}

function actionFor(assignment, submission) {
  if (state.user?.is_teacher) return null;
  if (assignment.can_submit) {
    return el("button.btn.btn--block", {
      type: "button",
      text: submission ? t("detail.resend") : t("detail.submit"),
      onclick: () => openSubmit(assignment.id),
    });
  }
  if (!submission) return null;

  if (assignment.status === "pending") {
    return el("button.btn.btn--block", {
      type: "button",
      text: t("detail.continueExam"),
      onclick: () => openExam(submission.id),
    });
  }
  if (assignment.status === "in_review") {
    return el("button.btn.btn--ghost.btn--block", {
      type: "button",
      text: t("detail.viewScore"),
      onclick: () => openExam(submission.id),
    });
  }
  return null;
}

function body(data) {
  const assignment = data.assignment;
  const submission = data.submission;
  const review = data.review;
  const slots = (assignment.reminder_slots ?? []).map(slotLabel).join(" · ");
  const teacherView = Boolean(assignment.teacher_view);

  return el("div", null, [
    el("div.card__top", null, [
      el("div", null, [
        assignment.description
          ? el("p.card__text.card__text--full", { text: assignment.description })
          : null,
      ]),
      teacherView ? null : tag(assignment.status),
    ]),

    el("dl.mt-4", null, [
      line(t("detail.window"), dateRange(assignment.starts_on, assignment.ends_on)),
      line(t("detail.due"), dateTime(assignment.due_at_local || assignment.due_at)),
      assignment.group_title ? line(t("detail.group"), assignment.group_title) : null,
      slots ? line(t("detail.reminders"), slots) : null,
      teacherView ? null : line(t("detail.status"), statusLabel(assignment.status)),
      submission
        ? line(
            t("detail.submittedAt"),
            dateTime(submission.submitted_at_local || submission.submitted_at),
          )
        : null,
    ]),

    assignment.has_attachment
      ? el("div.mt-4", null, [
          el("p.field__label", { text: t("detail.attachment") }),
          fileAction("assignment", assignment.id),
        ])
      : null,

    submission?.has_file
      ? el("div.mt-4", null, [
          el("p.field__label", { text: t("detail.submittedFile") }),
          fileAction("submission", submission.id),
        ])
      : null,

    submission?.note
      ? el("div.mt-4", null, [
          el("p.field__label", { text: t("detail.myNote") }),
          el("p.card__text", { text: submission.note }),
        ])
      : null,

    review?.ai_summary ? el("div.mt-5", null, quote(t("detail.summary"), review.ai_summary)) : null,

    review?.feedback_fa ? el("div.mt-3", null, quote(t("detail.teacherNote"), review.feedback_fa)) : null,

    assignment.status === "approved"
      ? el("p.section__note.mt-4", { text: t("detail.approved") })
      : null,

    !assignment.can_submit && assignment.status === "in_review"
      ? el("p.section__note.mt-4", { text: t("detail.locked") })
      : null,

    assignment.quiz?.unanswered
      ? el("p.section__note.mt-4", { text: t("quiz.unfinishedDetail") })
      : null,

    el("div.mt-5", null, actionFor(assignment, submission)),
  ]);
}

let detailSeq = 0;

export async function openDetail(assignmentId) {
  const seq = ++detailSeq;
  openSheet(t("detail.eyebrow"), el("div.skeleton.skeleton--card"));
  try {
    const data = await api.assignment(assignmentId);
    if (seq !== detailSeq) return;
    setSheetTitle(data.assignment.title);
    setSheetBody(body(data));
  } catch (error) {
    if (seq !== detailSeq) return;
    const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
    sheetError(message, () => openDetail(assignmentId));
  }
}
