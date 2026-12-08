import { api, ApiError } from "../api.js";
import { append, el } from "../dom.js";
import { errorText, levelLabel, num, t } from "../i18n/index.js";
import { setOnline } from "../net.js";
import { closingConfirmation, haptic } from "../telegram.js";
import {
  closeSheet,
  openSheet,
  setSheetBody,
  setSheetTitle,
  sheetError,
  toast,
} from "../ui.js";
import { invalidate, rerender, state } from "../store.js";

const KEYS = ["A", "B", "C", "D"];

let keyHandler = null;

function setKeyHandler(handler) {
  if (keyHandler) document.removeEventListener?.("keydown", keyHandler);
  keyHandler = handler;
}

function choices(values, labelOf, ref) {
  const host = el("div.choices");
  const buttons = values.map((value) => {
    const button = el("button.choice", {
      type: "button",
      "aria-pressed": String(value === ref.value),
      text: labelOf(value),
      onclick: () => {
        ref.value = value;
        for (const [index, node] of buttons.entries()) {
          node.setAttribute("aria-pressed", String(values[index] === value));
        }
      },
    });
    return button;
  });
  append(host, buttons);
  return host;
}

function setupScreen(submissionId, onStarted) {
  const config = state.config ?? {};
  const counts = config.question_counts ?? [3, 5, 10];
  const levels = config.levels ?? ["n5", "n4", "n3", "n2", "n1"];
  const max = config.max_questions ?? counts[counts.length - 1];

  const countRef = { value: counts[0] };
  const levelRef = { value: levels[1] ?? levels[0] };

  const start = el("button.btn.btn--block", { type: "button", text: t("exam.start") });
  start.addEventListener("click", async () => {
    start.disabled = true;
    closingConfirmation(true);
    setSheetBody(
      el("div.empty", null, [
        el("div.boot__mark"),
        el("p.empty__text", { text: t("exam.building") }),
      ]),
    );
    try {
      const data = await api.startExam(submissionId, countRef.value, levelRef.value, state.locale);
      onStarted(data);
    } catch (error) {
      closingConfirmation(false);
      let message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      if (error instanceof ApiError && (error.code === "network" || error.code === "timeout")) {
        message = t("err.exam_build_failed");
        setOnline(true);
      }
      toast(message, true);
      setSheetBody(setupScreen(submissionId, onStarted));
    }
  });

  const skip = el("button.btn.btn--ghost.btn--block.mt-4", {
    type: "button",
    text: t("exam.skip"),
  });
  skip.addEventListener("click", async () => {
    skip.disabled = true;
    closingConfirmation(false);
    try {
      await api.skipExam(submissionId);
      toast(t("exam.skipped"), true);
      invalidate("assignments", "assignmentsPast", "groups", "reviewQueue");
      closeSheet();
      rerender();
    } catch (error) {
      const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      toast(message, true);
      skip.disabled = false;
    }
  });

  return el("div", null, [
    el("div.section", null, [
      el("p.field__label", { text: t("exam.countTitle") }),
      choices(counts, (value) => num(value), countRef),
      el("p.section__note", { text: t("exam.countHint", { max: num(max) }) }),
    ]),
    el("div.section", null, [
      el("p.field__label", { text: t("exam.levelTitle") }),
      choices(levels, levelLabel, levelRef),
    ]),
    start,
    skip,
  ]);
}

function questionScreen(submissionId, quiz, onState) {
  const total = quiz.total;
  const answered = quiz.order_index;

  const dots = el(
    "div.quiz__dots",
    null,
    Array.from({ length: total }, (unused, index) =>
      el(
        `div.quiz__dot${index < answered ? ".is-done" : index === answered ? ".is-now" : ""}`,
      ),
    ),
  );

  const buttons = [];

  async function answer(index) {
    for (const node of buttons) node.disabled = true;
    try {
      const next = await api.answer(submissionId, quiz.order_index, index);
      haptic("light");
      onState(next);
    } catch (error) {
      for (const node of buttons) node.disabled = false;
      const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      toast(message, true);
    }
  }

  const answers = el(
    "div.answers",
    null,
    (quiz.options ?? []).map((option, index) => {
      const key = KEYS[index] ?? String(index + 1);
      const button = el("button.answer", { type: "button", "aria-keyshortcuts": key }, [
        el("span.answer__key", { text: key }),
        el("span.answer__text", { text: option }),
      ]);
      button.addEventListener("click", () => answer(index));
      buttons.push(button);
      return button;
    }),
  );

  setKeyHandler((event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const active = document.activeElement;
    if (active && (/INPUT|TEXTAREA|SELECT/.test(active.tagName) || active.isContentEditable)) return;
    const key = String(event.key ?? "").toUpperCase();
    const index = KEYS.indexOf(key);
    if (index < 0) return;
    const button = buttons[index];
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  });

  return el("div", null, [
    el("div.quiz__step", null, [
      el("span.quiz__count", {
        text: t("exam.progress", { n: num(answered + 1), total: num(total) }),
      }),
      dots,
    ]),
    el("p.quiz__question.exam__question", { text: quiz.question }),
    answers,
  ]);
}

function resultBlock(result) {
  return el("div.result", null, [
    el("p.result__question.exam__question", { text: result.question }),
    el("dl", null, [
      el("div.result__line", null, [
        el("dt", { text: t("exam.yourAnswer") }),
        el("dd", { text: result.chosen_option ?? "—" }),
      ]),
      result.is_correct
        ? null
        : el("div.result__line", null, [
            el("dt", { text: t("exam.correctAnswer") }),
            el("dd", { text: result.correct_option ?? "—" }),
          ]),
      result.is_correct || !result.explanation_fa
        ? null
        : el("div.result__line", null, [
            el("dt", { text: t("exam.explanation") }),
            el("dd", { text: result.explanation_fa }),
          ]),
    ]),
  ]);
}

function scoreScreen(scorecard) {
  const wrong = (scorecard.results ?? []).filter((item) => !item.is_correct);
  return el("div", null, [
    el("div.score", null, [
      el("div.score__value", {
        text: t("exam.score", {
          correct: num(scorecard.correct),
          total: num(scorecard.total),
        }),
      }),
      el("div.score__label", { text: t("exam.scoreLabel") }),
    ]),
    wrong.length
      ? el("div.section", null, [
          el("p.field__label", { text: t("exam.reviewTitle") }),
          ...wrong.map(resultBlock),
        ])
      : el("p.card__text", { text: t("exam.perfect") }),
    el("div.section", null, [
      el("p.card__title", { text: t("exam.afterTitle") }),
      el("p.card__text", { text: t("exam.afterText") }),
    ]),
    el("button.btn.btn--block", {
      type: "button",
      text: t("exam.done"),
      onclick: () => {
        invalidate("assignments", "assignmentsPast", "groups", "reviewQueue");
        closeSheet();
        rerender();
      },
    }),
  ]);
}

function paintExam(submissionId, examState) {
  if (examState.scorecard) {
    setKeyHandler(null);
    closingConfirmation(false);
    setSheetTitle(t("exam.finishedTitle"));
    setSheetBody(scoreScreen(examState.scorecard));
    haptic("success");
    return;
  }
  if (examState.current) {
    // Closing during an exam requires confirmation because answers can be lost
    closingConfirmation(true);
    setSheetTitle(t("exam.title"));
    setSheetBody(
      questionScreen(submissionId, examState.current, (next) =>
        paintExam(submissionId, next),
      ),
    );
    return;
  }
  setKeyHandler(null);
  setSheetTitle(t("exam.title"));
  setSheetBody(
    setupScreen(submissionId, (next) => paintExam(submissionId, next)),
  );
}

let examSeq = 0;

export async function openExam(submissionId, examState = null) {
  const seq = ++examSeq;
  openSheet(t("exam.title"), el("div.skeleton.skeleton--card"), () => {
    setKeyHandler(null);
    closingConfirmation(false);
    invalidate("assignments", "assignmentsPast", "groups", "reviewQueue");
    rerender();
  });

  if (examState) {
    paintExam(submissionId, examState);
    return;
  }
  try {
    const data = await api.exam(submissionId);
    if (seq !== examSeq) return;
    paintExam(submissionId, data);
  } catch (error) {
    if (seq !== examSeq) return;
    const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
    sheetError(message, () => openExam(submissionId, examState));
  }
}
