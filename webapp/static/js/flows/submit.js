import { api, ApiError } from "../api.js";
import { append, el, icon, ICONS } from "../dom.js";
import { errorText, fileSize, percent, t } from "../i18n/index.js";
import { closingConfirmation, haptic } from "../telegram.js";
import { closeSheet, openSheet, quote, setSheetBody, setSheetTitle, toast } from "../ui.js";
import { invalidate, rerender } from "../store.js";
import { ACCEPT, SUBMISSION_MAX_MB, tooLarge } from "../upload.js";
import { openExam } from "./exam.js";

function sendingScreen(ratio, onCancel) {
  return el("div.empty", null, [
    el("p.empty__title", { text: t("submit.sending") }),
    el("div.send-progress", null, [
      el("div.meter__track", null, [
        el("div.send-progress__fill", { style: `width:${Math.round(ratio * 100)}%` }),
      ]),
      el("span.send-progress__label", {
        text: percent(Math.round(ratio * 100)),
      }),
    ]),
    el("p.empty__text", { text: t("submit.sendingHint") }),
    el("button.btn.btn--ghost.btn--block", {
      type: "button",
      text: t("app.cancel"),
      onclick: onCancel,
    }),
  ]);
}

function skipButton(submissionId) {
  const button = el("button.btn.btn--ghost", {
    type: "button",
    text: t("exam.skip"),
  });
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await api.skipExam(submissionId);
      invalidate("assignments", "assignmentsPast", "groups", "reviewQueue");
      closeSheet();
      rerender();
      toast(t("exam.skipped"), true);
    } catch (error) {
      const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      toast(message, true);
      button.disabled = false;
    }
  });
  return button;
}

function summaryScreen(submissionId, ai, { assignmentId = null, uploadId = null } = {}) {
  if (ai?.pending && !ai?.available) {
    const actions = [];
    if (assignmentId && uploadId) {
      const retry = el("button.btn.btn--block", {
        type: "button",
        text: t("ai.retry"),
      });
      retry.addEventListener("click", async () => {
        retry.disabled = true;
        try {
          const result = await api.resumeSubmissionAi(assignmentId, uploadId);
          setSheetBody(
            summaryScreen(submissionId, result?.ai ?? result, { assignmentId, uploadId }),
          );
          toast(t("ai.ready"));
        } catch (error) {
          const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
          toast(message, true);
          retry.disabled = false;
        }
      });
      actions.push(retry);
    }
    actions.push(
      el("button.btn.btn--ghost.btn--block", {
        type: "button",
        text: t("exam.done"),
        onclick: () => {
          invalidate("assignments", "assignmentsPast", "groups");
          closeSheet();
          rerender();
        },
      }),
    );
    return el("div", null, [
      el("p.card__title", { text: t("ai.pending") }),
      el("p.card__text", { text: t("ai.pendingText") }),
      ...actions,
      el("div.btn-row.mt-3", null, [skipButton(submissionId)]),
    ]);
  }

  if (!ai?.available) {
    return el("div", null, [
      el("p.card__title", { text: t("ai.unavailable") }),
      el("p.card__text", { text: t("ai.unavailableText") }),
      el("button.btn.btn--block", {
        type: "button",
        text: t("exam.done"),
        onclick: () => {
          invalidate("assignments", "assignmentsPast", "groups");
          closeSheet();
          rerender();
        },
      }),
      el("div.btn-row", null, [skipButton(submissionId)]),
    ]);
  }

  return el("div", null, [
    quote(t("ai.title"), ai.summary ?? ""),
    ai.topic
      ? el("div.card__meta", null, [el("span", { text: `${t("ai.topic")}: ${ai.topic}` })])
      : null,
    el("div.rule"),
    el("p.card__title", { text: t("ai.question") }),
    el("div.btn-row.mt-3", null, [
      el("button.btn", {
        type: "button",
        text: t("ai.yes"),
        onclick: () => openExam(submissionId),
      }),
    ]),
    el("div.btn-row.mb-0", null, [
      skipButton(submissionId),
      el("button.btn.btn--ghost", {
        type: "button",
        text: t("ai.no"),
        onclick: async () => {
          try {
            await api.revise(submissionId);
            invalidate("assignments", "assignmentsPast", "groups");
            closeSheet();
            rerender();
            toast(t("status.revision"));
          } catch (error) {
            const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
            toast(message, true);
          }
        },
      }),
    ]),
  ]);
}

// Active uploads are tracked so closing the sheet can cancel them
let activeUpload = null;

function pickerScreen(assignmentId, { chosen: savedFile, note: savedNote } = {}) {
  const input = el("input", {
    type: "file",
    accept: ACCEPT,
    hidden: true,
  });

  const note = el("textarea.field__input", {
    rows: "2",
    maxlength: "200",
    placeholder: t("submit.notePlaceholder"),
    text: savedNote ?? "",
  });

  const send = el("button.btn.btn--block", {
    type: "button",
    text: t("submit.send"),
    disabled: !savedFile,
  });

  const slot = el("div.mt-4");
  const drop = el("button.drop", { type: "button" }, [
    el("div.empty__mark", null, icon(ICONS.upload)),
    el("span.drop__title", { text: savedFile ? t("submit.change") : t("submit.pick") }),
    el("span.drop__hint", { text: t("submit.pickHint", { mb: SUBMISSION_MAX_MB }) }),
  ]);

  let chosen = savedFile ?? null;
  if (savedFile) show(savedFile);

  function show(file) {
    chosen = file;
    send.disabled = !file;
    drop.querySelector(".drop__title").textContent = t("submit.change");
    slot.replaceChildren();
    if (!file) return;
    append(
      slot,
      el("div.file-chip", null, [
        el("span.empty__mark.file-chip__icon", null, icon(ICONS.file)),
        el("span.file-chip__name", { text: file.name }),
        el("span.file-chip__size", { text: fileSize(file.size) }),
      ]),
    );
  }

  drop.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    if (tooLarge(file)) {
      toast(t("submit.tooLarge", { mb: SUBMISSION_MAX_MB }), true);
      input.value = "";
      return;
    }
    show(file);
  });

  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("is-over");
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (tooLarge(file)) {
      toast(t("submit.tooLarge", { mb: SUBMISSION_MAX_MB }), true);
      return;
    }
    show(file);
  });

  send.addEventListener("click", async () => {
    if (!chosen) return;
    send.disabled = true;
    setSheetTitle(t("submit.sending"));
    closingConfirmation(true);

    const cancelRef = { cancel: null };
    activeUpload = cancelRef;
    let progressNode = null;
    const paintProgress = (ratio) => {
      if (!progressNode?.fill || !progressNode?.label) return;
      progressNode.fill.style.width = `${Math.round(ratio * 100)}%`;
      progressNode.label.textContent = percent(Math.round(ratio * 100));
    };

    setSheetBody(
      sendingScreen(0, () => {
        cancelRef.cancel?.();
        closingConfirmation(false);
      }),
    );
    progressNode = {
      fill: document.getElementById("sheet-body")?.querySelector(".send-progress__fill"),
      label: document.getElementById("sheet-body")?.querySelector(".send-progress__label"),
    };

    try {
      const data = await api.submit(assignmentId, chosen, note.value.trim(), {
        onProgress: paintProgress,
        cancelRef,
      });
      activeUpload = null;
      closingConfirmation(false);
      haptic("success");
      invalidate("assignments", "assignmentsPast", "groups");
      toast(t("submit.done"));
      setSheetTitle(t("ai.title"));
      setSheetBody(
        summaryScreen(data.submission.id, data.ai ?? {}, {
          assignmentId: Number(assignmentId),
          uploadId: data.upload_id ?? null,
        }),
      );
    } catch (error) {
      activeUpload = null;
      closingConfirmation(false);
      const accepted = error?.acceptedResult;
      if (accepted?.submission?.id) {
        // Accepted homework is not offered for resubmission when optional AI work fails
        haptic("success");
        invalidate("assignments", "assignmentsPast", "groups");
        toast(t("submit.done"));
        setSheetTitle(t("ai.title"));
        setSheetBody(
          summaryScreen(accepted.submission.id, accepted.ai ?? {}, {
            assignmentId: Number(assignmentId),
            uploadId: accepted.upload_id ?? null,
          }),
        );
        return;
      }
      if (error instanceof ApiError && error.code === "cancelled") {
        haptic("warning");
        setSheetTitle(t("submit.title"));
        setSheetBody(pickerScreen(assignmentId, { chosen, note: note.value }));
        return;
      }
      const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      haptic("error");
      toast(message, true);
      setSheetTitle(t("submit.title"));
      // Failed uploads keep the selected file and note
      setSheetBody(pickerScreen(assignmentId, { chosen, note: note.value }));
    }
  });

  return el("div", null, [
    input,
    drop,
    slot,
    el("label.field", null, [
      el("span.field__label", { text: t("submit.note") }),
      note,
    ]),
    el("div.mt-5", null, send),
  ]);
}

export function openSubmit(assignmentId) {
  openSheet(t("submit.title"), pickerScreen(assignmentId), () => {
    activeUpload?.cancel?.();
    activeUpload = null;
    closingConfirmation(false);
    rerender();
  });
}
