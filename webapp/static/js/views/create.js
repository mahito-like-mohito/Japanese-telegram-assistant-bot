
import { api, ApiError } from "../api.js";
import {
  daysBetween,
  dayLabel,
  isoOf,
  isSameMonth,
  monthGrid,
  monthLabel,
  nextSelection,
  rangeText,
  todayIso,
  weekdayLabels,
} from "../calendar.js";
import { append, el, icon, ICONS } from "../dom.js";
import { errorText, fileSize, slotLabel, t } from "../i18n/index.js";
import { closingConfirmation, confirmDialog, haptic } from "../telegram.js";
import { empty, errorState, skeletons, toast } from "../ui.js";
import { invalidate, navigate, rerender, state } from "../store.js";
import { ACCEPT, ASSIGNMENT_MAX_MB, tooLarge } from "../upload.js";

export const meta = { key: "create", titleKey: "create.title", eyebrowKey: "create.eyebrow" };

const SLOTS = ["morning", "noon", "afternoon", "evening"];

// Calendar days use UTC so selected and stored dates stay aligned
function startOfMonth(now = new Date()) {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
}

function shiftMonth(anchor, steps) {
  return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + steps, 1));
}

function freshDraft(groupId = null) {
  return {
    groupId,
    title: "",
    description: "",
    anchor: startOfMonth(),
    selection: { start: null, end: null },
    slots: new Set(["evening"]),
    file: null,
  };
}

let draft = freshDraft();

function fieldBlock(labelKey, hintKey, body) {
  return el("div.field", null, [
    el("span.field__label", { text: t(labelKey) }),
    hintKey ? el("span.field__hint", { text: t(hintKey) }) : null,
    body,
  ]);
}

function chip(label, active, onPick) {
  return el("button.chip", {
    type: "button",
    text: label,
    "aria-pressed": active ? "true" : "false",
    onclick: onPick,
  });
}

function calendarCard() {
  const year = draft.anchor.getUTCFullYear();
  const month = draft.anchor.getUTCMonth();
  const grid = monthGrid(year, month);
  const headers = weekdayLabels().map((label) =>
    el("span.cal__head", { text: label, "aria-hidden": "true" }),
  );

  const head = el("div.cal__top", null, [
    el("button.cal__nav", {
      type: "button",
      "aria-label": t("create.prevMonth"),
      onclick: () => {
        draft.anchor = shiftMonth(draft.anchor, -1);
        rerender();
      },
    }),
    el("span.cal__month", { text: monthLabel(year, month) }),
    el("button.cal__nav.cal__nav--next", {
      type: "button",
      "aria-label": t("create.nextMonth"),
      onclick: () => {
        draft.anchor = shiftMonth(draft.anchor, 1);
        rerender();
      },
    }),
  ]);

  const startIso = draft.selection.start ? isoOf(draft.selection.start) : null;
  const endIso = draft.selection.end ? isoOf(draft.selection.end) : null;
  const today = todayIso();

  const days = grid.map((day) => {
    const iso = isoOf(day);
    const inMonth = isSameMonth(day, year, month);
    const isPast = iso < today;
    const classes = ["cal__day"];
    if (!inMonth) classes.push("is-outside");
    if (iso === today) classes.push("is-today");
    if (isPast) classes.push("is-past");
    if (iso === startIso) classes.push("is-start");
    if (iso === endIso) classes.push("is-end");
    if (startIso && endIso && iso >= startIso && iso <= endIso) classes.push("is-in-range");

    return el(
      `button.${classes.join(".")}`,
      {
        type: "button",
        "aria-pressed": iso === startIso || iso === endIso ? "true" : "false",
        "aria-label": iso,
        disabled: isPast ? true : null,
        tabindex: inMonth && !isPast ? null : "-1",
        onclick: isPast
          ? null
          : () => {
              haptic("light");
              draft.selection = nextSelection(draft.selection, day);
              rerender();
            },
      },
      [el("span", { text: dayLabel(day) })],
    );
  });

  return el("div.card.cal", null, [head, el("div.cal__grid", null, [...headers, ...days])]);
}

function windowSummary() {
  const label = (day) => (day ? rangeText({ start: day, end: null }) : "—");
  const { start, end } = draft.selection;
  const total = start && end ? daysBetween(start, end) : null;

  return el("div.card__meta.card__meta--window", null, [
    el("span", { text: `${t("create.start")}: ${label(start)}` }),
    el("span", { text: `${t("create.end")}: ${label(end)}` }),
    total ? el("span", { text: rangeText(draft.selection) }) : null,
  ]);
}

function fileRow(file) {
  return el("div.file-chip", null, [
    el("span.empty__mark.file-chip__icon", null, icon(ICONS.file)),
    el("span.file-chip__name", { text: file.name }),
    el("span.file-chip__size", { text: fileSize(file.size) }),
  ]);
}

function attachmentField() {
  const input = el("input", { type: "file", accept: ACCEPT, hidden: true });
  const slot = el("div.mt-2");
  if (draft.file) slot.append(fileRow(draft.file));

  const pick = el("button.btn.btn--ghost.btn--block", {
    type: "button",
    text: draft.file ? t("create.changeFile") : t("create.attach"),
  });

  pick.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    if (tooLarge(file, ASSIGNMENT_MAX_MB)) {
      toast(t("submit.tooLarge", { mb: ASSIGNMENT_MAX_MB }), true);
      input.value = "";
      return;
    }
    draft.file = file;
    slot.replaceChildren(fileRow(file));
    pick.textContent = t("create.changeFile");
  });

  return el("div", null, [input, pick, slot]);
}

function validate() {
  if (!draft.groupId) return "create.err.group";
  if (!draft.title.trim()) return "create.err.title";
  if (!draft.selection.start || !draft.selection.end) return "create.err.window";
  // Past ranges are rejected because their deadlines have already expired
  const today = todayIso();
  if (isoOf(draft.selection.start) < today || isoOf(draft.selection.end) < today) {
    return "create.err.window";
  }
  if (!draft.slots.size) return "create.err.slots";
  return null;
}

function publishButton() {
  const button = el("button.btn.btn--block.btn--publish", {
    type: "button",
    text: t("create.publish"),
  });

  button.addEventListener("click", async () => {
    const errorKey = validate();
    if (errorKey) {
      haptic("error");
      toast(t(errorKey), true);
      return;
    }

    const title = draft.title.trim();
    if (!(await confirmDialog(t("create.confirm", { title })))) return;

    button.disabled = true;
    button.textContent = t("create.publishing");
    closingConfirmation(true);

    try {
      const data = await api.createAssignment(
        {
          group_id: draft.groupId,
          title,
          description: draft.description.trim(),
          starts_on: isoOf(draft.selection.start),
          ends_on: isoOf(draft.selection.end),
          reminder_slots: [...draft.slots].join(","),
        },
        draft.file,
      );

      haptic("success");
      const message =
        data?.reminders_scheduled === false
          ? t("create.publishedWarning")
          : data?.group_sent === false
            ? t("create.publishedPartial")
            : t("create.published");
      toast(message);
      draft = freshDraft(draft.groupId);
      invalidate("assignments", "assignmentsPast", "groups");
      navigate("groups");
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "cancelled")) {
        haptic("error");
        const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
        toast(message, true);
      }
    } finally {
      closingConfirmation(false);
      button.disabled = false;
      button.textContent = t("create.publish");
    }
  });

  return button;
}

function form() {
  const title = el("input.field__input", {
    type: "text",
    maxlength: "255",
    placeholder: t("create.assignmentTitlePlaceholder"),
    "aria-label": t("create.assignmentTitle"),
    value: draft.title,
  });
  title.addEventListener("input", () => {
    draft.title = title.value;
  });

  const description = el("textarea.field__input", {
    rows: "3",
    maxlength: "2000",
    placeholder: t("create.descriptionPlaceholder"),
    "aria-label": t("create.description"),
    text: draft.description,
  });
  description.addEventListener("input", () => {
    draft.description = description.value;
  });

  const owned = (state.groups ?? []).filter(
    (group) => group.role === "admin" || group.role === "owner",
  );

  return el("div.section", null, [
    fieldBlock(
      "create.group",
      "create.groupHint",
      el(
        "div.chips",
        null,
        owned.map((group) =>
          chip(
            group.title || t("today.unnamedGroup"),
            draft.groupId === String(group.id),
            () => {
              draft.groupId = String(group.id);
              rerender();
            },
          ),
        ),
      ),
    ),
    fieldBlock("create.assignmentTitle", null, title),
    fieldBlock("create.description", null, description),
    fieldBlock(
      "create.window",
      "create.windowHint",
      el("div", null, [calendarCard(), windowSummary()]),
    ),
    fieldBlock(
      "create.reminders",
      null,
      el(
        "div.chips",
        null,
        SLOTS.map((slot) =>
          chip(slotLabel(slot), draft.slots.has(slot), () => {
            const next = new Set(draft.slots);
            if (next.has(slot)) next.delete(slot);
            else next.add(slot);
            draft.slots = next;
            haptic("light");
            rerender();
          }),
        ),
      ),
    ),
    fieldBlock("create.attach", null, attachmentField()),
    el("div.mt-5", null, publishButton()),
  ]);
}

export async function render(view, { reload } = {}) {
  if (!state.groups || reload) {
    append(view, skeletons(2));
    try {
      const data = await api.groups();
      state.groups = data.groups;
    } catch (error) {
      view.replaceChildren();
      const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
      append(view, errorState(code, () => render(view, { reload: true })));
      return;
    }
    view.replaceChildren();
  }

  const owned = (state.groups ?? []).filter(
    (group) => group.role === "admin" || group.role === "owner",
  );
  if (!owned.length) {
    append(view, empty("create.empty.title", "create.empty.text"));
    return;
  }

  if (!draft.groupId || !owned.some((group) => String(group.id) === draft.groupId)) {
    draft.groupId = String(owned[0].id);
  }

  append(view, form());
}
