
import { api, ApiError } from "../api.js";
import { append, chevron, el } from "../dom.js";
import { dateTime, errorText, isRtl, num, t } from "../i18n/index.js";
import { haptic } from "../telegram.js";
import {
  backAction,
  closeSheet,
  empty,
  errorState,
  fileAction,
  metaRow,
  openSheet,
  quote,
  skeletons,
  staleNotice,
  toast,
  updatedNote,
} from "../ui.js";
import { markUpdated, navigate, rerender, state } from "../store.js";

export const meta = { key: "review", titleKey: "review.title", eyebrowKey: "review.eyebrow" };

function selectedGroup() {
  const id = Number(state.reviewGroupId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (state.reviewGroups ?? []).find((group) => Number(group.id) === id) ?? null;
}

export const groupMeta = {
  key: "reviewGroup",
  title: () => selectedGroup()?.title || t("review.title"),
  eyebrowKey: "review.eyebrow",
};

function studentName(student) {
  return String(student?.label ?? "").trim() || t("review.unknownStudent");
}

function decisionSheet(item, onDone) {
  const note = el("textarea.field__input", {
    rows: "2",
    maxlength: "500",
    placeholder: t("review.notePlaceholder"),
  });

  async function decide(action) {
    const buttons = [approve, ret];
    for (const button of buttons) button.disabled = true;
    try {
      await api.decide(item.submission.id, action, note.value.trim());
      haptic("success");
      toast(action === "approve" ? t("review.approved") : t("review.returned"));
      if (Array.isArray(state.reviewQueue)) {
        state.reviewQueue = state.reviewQueue.filter(
          (entry) => entry.submission.id !== item.submission.id,
        );
      }
      const group = selectedGroup();
      if (group && Number(group.pending) > 0) group.pending = Number(group.pending) - 1;
      closeSheet();
      onDone();
    } catch (error) {
      for (const button of buttons) button.disabled = false;
      const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
      toast(message, true);
    }
  }

  const approve = el("button.btn", {
    type: "button",
    text: t("review.approve"),
    onclick: () => decide("approve"),
  });
  const ret = el("button.btn.btn--ghost", {
    type: "button",
    text: t("review.return"),
    onclick: () => decide("return"),
  });

  return el("div", null, [
    el("div.card__meta", null, [
      el("span", { text: `${t("review.student")}: ${studentName(item.student)}` }),
      item.assignment.group_title ? el("span", { text: item.assignment.group_title }) : null,
      el("span", {
        text: dateTime(item.submission.submitted_at_local || item.submission.submitted_at),
      }),
    ]),
    item.assignment.description
      ? el("div.mt-3", null, [
          el("span.field__label", { text: t("review.description") }),
          el("p.card__text", { text: item.assignment.description }),
        ])
      : null,
    item.submission.note
      ? el("div.mt-3", null, [
          el("span.field__label", { text: t("review.studentNote") }),
          el("p.card__text", { text: item.submission.note }),
        ])
      : null,
    item.ai_summary ? el("div.mt-3", null, quote(t("detail.summary"), item.ai_summary)) : null,
    item.quiz_feedback ? el("div.mt-3", null, quote(t("review.quizFeedback"), item.quiz_feedback)) : null,
    item.submission.has_file
      ? el("div.mt-3", null, [
          el("p.field__label", { text: t("review.submittedFile") }),
          fileAction("submission", item.submission.id),
        ])
      : null,
    el("label.field", null, [
      el("span.field__label", { text: t("review.note") }),
      note,
    ]),
    el("div.btn-row.mt-4", null, [approve, ret]),
  ]);
}

function queueCard(item, onDone) {
  return el(
    "button.card",
    {
      type: "button",
      onclick: () => openSheet(item.assignment.title, decisionSheet(item, onDone)),
    },
    [
      el("div.card__top", null, [
        el("div", null, [
          el("h3.card__title", { text: item.assignment.title }),
          el("p.card__text", { text: studentName(item.student) }),
        ]),
        el("span.tag.tag--in_review", { text: t("status.in_review") }),
      ]),
      el("div.card__meta", null, [
        item.assignment.group_title ? el("span", { text: item.assignment.group_title }) : null,
        el("span", {
          text: dateTime(item.submission.submitted_at_local || item.submission.submitted_at),
        }),
        item.topic ? el("span", { text: item.topic }) : null,
      ]),
    ],
  );
}

function reviewGroupCard(group) {
  return el(
    "button.card.group-card",
    {
      type: "button",
      onclick: () => openReviewGroup(group.id),
    },
    [
      el("div.card__top", null, [
        el("h3.card__title", { text: group.title || t("review.unnamedGroup") }),
        el("span.group-card__arrow", null, chevron(isRtl())),
      ]),
      metaRow([t("review.groupPending", { n: num(group.pending ?? 0) })]),
    ],
  );
}

function paintGroups(view, groups, { stale = false } = {}) {
  view.replaceChildren();
  if (stale) append(view, staleNotice("reviewQueue"));
  if (!groups.length) {
    append(view, empty("review.groupsEmpty.title", "review.groupsEmpty.text"));
    return;
  }
  append(view, [
    updatedNote("reviewQueue"),
    el("div.group-list", null, groups.map(reviewGroupCard)),
  ]);
}

function filterByGroup(items, groupId) {
  if (!groupId) return items;
  return items.filter((item) => Number(item.assignment?.group_id) === Number(groupId));
}

function paintQueue(view, group, items, { stale = false } = {}) {
  view.replaceChildren();
  append(view, backAction(t("review.back"), closeReviewGroup));
  if (stale) append(view, staleNotice("reviewQueue"));

  append(
    view,
    el("section.section", null, [
      el("div.section__head", null, [
        el("span.section__note", { text: t("review.count", { n: num(group.pending ?? 0) }) }),
      ]),
      updatedNote("reviewQueue"),
      items.length
        ? el("div", null, items.map((item) => queueCard(item, refresh)))
        : empty("review.empty.title", "review.empty.text"),
    ]),
  );
}

export function openReviewGroup(groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id) || id <= 0) return;
  state.reviewGroupId = id;
  state.reviewQueue = null;
  state.reviewQueueGroupId = null;
  haptic("light");
  navigate("reviewGroup");
}

export function closeReviewGroup() {
  state.reviewGroupId = null;
  state.reviewQueue = null;
  state.reviewQueueGroupId = null;
  haptic("light");
  navigate("review");
}

function refresh() {
  rerender();
}

export async function render(view) {
  const cached = Array.isArray(state.reviewGroups) ? state.reviewGroups : null;
  if (cached) paintGroups(view, cached);
  else append(view, skeletons(2));

  let stale = false;
  try {
    const data = await api.reviewQueue(null, { summaryOnly: true });
    const groups = Array.isArray(data?.groups) ? data.groups : [];
    state.reviewGroups = groups;
    if (typeof data?.pending_total === "number") {
      state.reviewPendingTotal = data.pending_total;
    } else {
      state.reviewPendingTotal = groups.reduce(
        (sum, group) => sum + Number(group.pending ?? 0),
        0,
      );
    }
    markUpdated("reviewQueue");
  } catch (error) {
    if (!cached) {
      view.replaceChildren();
      const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
      append(view, errorState(code, () => render(view)));
      return;
    }
    stale = true;
  }

  paintGroups(view, state.reviewGroups ?? [], { stale });
}

export async function renderGroup(view) {
  const groupId = Number(state.reviewGroupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    view.replaceChildren();
    append(view, [
      backAction(t("review.back"), closeReviewGroup),
      empty("review.groupsEmpty.title", "review.groupsEmpty.text"),
    ]);
    return;
  }

  let group = selectedGroup();
  if (!group && !state.reviewGroups) {
    append(view, skeletons(2));
    try {
      const data = await api.reviewQueue(null, { summaryOnly: true });
      state.reviewGroups = Array.isArray(data?.groups) ? data.groups : [];
      group = selectedGroup();
    } catch (error) {
      view.replaceChildren();
      const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
      append(view, errorState(code, () => renderGroup(view)));
      return;
    }
  }

  if (!group) {
    view.replaceChildren();
    append(view, [
      backAction(t("review.back"), closeReviewGroup),
      empty("review.groupsEmpty.title", "review.groupsEmpty.text"),
    ]);
    return;
  }

  const cached =
    Array.isArray(state.reviewQueue) && Number(state.reviewQueueGroupId) === groupId
      ? state.reviewQueue
      : null;
  if (cached) paintQueue(view, group, cached);
  else {
    view.replaceChildren();
    append(view, [backAction(t("review.back"), closeReviewGroup), skeletons(2)]);
  }

  let stale = false;
  try {
    const data = await api.reviewQueue(groupId);
    if (Number(state.reviewGroupId) !== groupId) return;
    const raw = Array.isArray(data?.items) ? data.items : [];
    state.reviewQueue = filterByGroup(raw, groupId);
    state.reviewQueueGroupId = groupId;
    if (Array.isArray(data?.groups)) state.reviewGroups = data.groups;
    if (typeof data?.pending_total === "number") {
      state.reviewPendingTotal = data.pending_total;
    }
    markUpdated("reviewQueue");
    group = selectedGroup() ?? group;
  } catch (error) {
    if (!cached) {
      view.replaceChildren();
      const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
      append(view, [
        backAction(t("review.back"), closeReviewGroup),
        errorState(code, () => renderGroup(view)),
      ]);
      return;
    }
    stale = true;
  }

  paintQueue(view, group, state.reviewQueue ?? [], { stale });
}
