// Reports only include groups managed by the teacher

import { api, ApiError } from "../api.js";
import { el } from "../dom.js";
import { errorText, num, percent, shortDate, t } from "../i18n/index.js";
import { haptic } from "../telegram.js";
import { empty, errorState, sectionHead, skeletons } from "../ui.js";
import { markUpdated, state } from "../store.js";

export const meta = { key: "report", titleKey: "report.title", eyebrowKey: "report.eyebrow" };

const RANGES = [7, 30, 90];

const SORTS = ["activity", "score", "recent"];

let range = 30;
let groupId = null;
let sortKey = "activity";
let rangeNodes = [];
let groupNodes = [];
let sortNodes = [];
let groupBoxNode = null;
let lastData = null;

function rateText(value) {
  if (value === null || value === undefined) return "—";
  return percent(Math.round(Number(value) * 100));
}

function scoreTone(value) {
  if (value === null || value === undefined) return "none";
  const score = Number(value);
  if (score >= 0.7) return "ok";
  if (score >= 0.4) return "warn";
  return "stop";
}

function studentName(row) {
  const name = String(row?.name ?? "").trim();
  if (name) return name;
  const handle = String(row?.username ?? "").trim();
  if (handle) return `@${handle}`;
  return t("report.student.unknown");
}

function rangeChips(onChange) {
  rangeNodes = RANGES.map((days) => ({
    days,
    node: el("button.chip", {
      type: "button",
      "aria-pressed": String(range === days),
      text: t(`report.range.${days}`),
      onclick: () => {
        if (range === days) return;
        range = days;
        haptic("light");
        syncChips();
        onChange();
      },
    }),
  }));
  syncChips();
  return el(
    "div.chips",
    null,
    rangeNodes.map((item) => item.node),
  );
}

function groupChips(groups, onChange) {
  const options = [
    { id: null, title: t("report.allGroups") },
    ...groups.map((group) => ({
      id: group.id,
      title: group.title || t("today.unnamedGroup"),
    })),
  ];
  groupNodes = options.map((item) => ({
    id: item.id,
    node: el("button.chip", {
      type: "button",
      "aria-pressed": String(groupId === item.id),
      text: item.title,
      onclick: () => {
        if (groupId === item.id) return;
        groupId = item.id;
        haptic("light");
        syncChips();
        onChange();
      },
    }),
  }));
  syncChips();
  return el(
    "div.chips",
    null,
    groupNodes.map((item) => item.node),
  );
}

function sortChips(onChange) {
  sortNodes = SORTS.map((key) => ({
    key,
    node: el("button.chip", {
      type: "button",
      "aria-pressed": String(sortKey === key),
      text: t(`report.sort.${key}`),
      onclick: () => {
        if (sortKey === key) return;
        sortKey = key;
        haptic("light");
        syncChips();
        onChange();
      },
    }),
  }));
  syncChips();
  return el(
    "div.chips",
    null,
    sortNodes.map((item) => item.node),
  );
}

function syncChips() {
  for (const item of rangeNodes) {
    item.node.setAttribute("aria-pressed", String(item.days === range));
  }
  for (const item of groupNodes) {
    item.node.setAttribute("aria-pressed", String(item.id === groupId));
  }
  for (const item of sortNodes) {
    item.node.setAttribute("aria-pressed", String(item.key === sortKey));
  }
}

function sortRows(rows) {
  const copy = [...rows];
  if (sortKey === "score") {
    copy.sort((left, right) => {
      const a = left.avg_score ?? -1;
      const b = right.avg_score ?? -1;
      if (b !== a) return b - a;
      return Number(right.submissions ?? 0) - Number(left.submissions ?? 0);
    });
    return copy;
  }
  if (sortKey === "recent") {
    copy.sort((left, right) => {
      const a = String(left.last_activity ?? "");
      const b = String(right.last_activity ?? "");
      if (b !== a) return b.localeCompare(a);
      return Number(right.submissions ?? 0) - Number(left.submissions ?? 0);
    });
    return copy;
  }
  copy.sort((left, right) => {
    if (Number(right.submissions ?? 0) !== Number(left.submissions ?? 0)) {
      return Number(right.submissions ?? 0) - Number(left.submissions ?? 0);
    }
    if (Number(right.vocab_reviews ?? 0) !== Number(left.vocab_reviews ?? 0)) {
      return Number(right.vocab_reviews ?? 0) - Number(left.vocab_reviews ?? 0);
    }
    const a = String(left.last_activity ?? "");
    const b = String(right.last_activity ?? "");
    if (b !== a) return b.localeCompare(a);
    return studentName(left).localeCompare(studentName(right));
  });
  return copy;
}

function summaryCard(rows) {
  const students = new Set(rows.map((row) => row.user_id)).size;
  const active = rows.filter(
    (row) => Number(row.submissions ?? 0) > 0 || Number(row.vocab_reviews ?? 0) > 0,
  ).length;
  const submissions = rows.reduce((sum, row) => sum + Number(row.submissions ?? 0), 0);
  const approved = rows.reduce((sum, row) => sum + Number(row.approved ?? 0), 0);
  const reviews = rows.reduce((sum, row) => sum + Number(row.vocab_reviews ?? 0), 0);
  const scores = rows
    .map((row) => row.avg_score)
    .filter((value) => value !== null && value !== undefined);
  const avgScore = scores.length > 0 ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null;
  const approvalRate = submissions > 0 ? approved / submissions : null;

  return el("div.summary", null, [
    el("div.summary__head", null, [
      el("h3.summary__title", { text: t("report.summaryTitle") }),
      el("span.summary__note", { text: t(`report.range.${range}`) }),
    ]),
    el("div.summary__grid", null, [
      el("div.summary__item", null, [
        el("span.summary__value", { text: num(students) }),
        el("span.summary__label", { text: t("report.summary.students") }),
      ]),
      el("div.summary__item", null, [
        el("span.summary__value", { text: num(active) }),
        el("span.summary__label", { text: t("report.summary.active") }),
      ]),
      el("div.summary__item", null, [
        el("span.summary__value", { text: num(submissions) }),
        el("span.summary__label", { text: t("report.summary.submissions") }),
      ]),
      el("div.summary__item", null, [
        el("span.summary__value", { text: rateText(approvalRate) }),
        el("span.summary__label", { text: t("report.summary.approvalRate") }),
      ]),
      el("div.summary__item", null, [
        el("span.summary__value", { text: rateText(avgScore) }),
        el("span.summary__label", { text: t("report.summary.avgScore") }),
      ]),
      el("div.summary__item", null, [
        el("span.summary__value", { text: num(reviews) }),
        el("span.summary__label", { text: t("report.summary.vocabReviews") }),
      ]),
    ]),
  ]);
}

function approvalBar(row) {
  const submissions = Number(row.submissions ?? 0);
  const approved = Number(row.approved ?? 0);
  const ratio = submissions > 0 ? approved / submissions : 0;
  const tone = submissions === 0 ? "none" : ratio >= 0.7 ? "ok" : ratio >= 0.4 ? "warn" : "stop";
  return el("div.student__bar", null, [
    el("div.student__track", null, [
      el("div.student__fill", {
        class: `student__fill student__fill--${tone}`,
        style: `width:${Math.round(ratio * 100)}%`,
      }),
    ]),
    el("span.student__barLabel", {
      text: `${t("report.student.approvalRate")}: ${num(approved)}/${num(submissions)}`,
    }),
  ]);
}

function metric(label, value) {
  return el("div.metric", null, [
    el("span.metric__value", { text: value }),
    el("span.metric__label", { text: label }),
  ]);
}

function studentCard(row) {
  const tone = scoreTone(row.avg_score);

  const metrics = el("div.student__metrics", null, [
    metric(t("report.student.submissions"), num(row.submissions ?? 0)),
    metric(t("report.student.approved"), num(row.approved ?? 0)),
    metric(t("report.student.quizzes"), num(row.quizzes ?? 0)),
    metric(t("report.student.avgScore"), rateText(row.avg_score)),
    metric(t("report.student.vocabReviews"), num(row.vocab_reviews ?? 0)),
    metric(t("report.student.vocabCards"), num(row.vocab_learned ?? 0)),
  ]);

  const notes = [];
  if (Number(row.returned ?? 0) > 0) {
    notes.push(el("span.student__note.student__note--stop", {
      text: `${t("report.student.returned")}: ${num(row.returned)}`,
    }));
  }
  if (Number(row.pending ?? 0) > 0) {
    notes.push(el("span.student__note", {
      text: `${t("report.student.pending")}: ${num(row.pending)}`,
    }));
  }

  const foot = el("div.student__foot", null, [
    el("span.student__since", {
      text: row.last_activity
        ? `${t("report.student.lastActivity")}: ${shortDate(row.last_activity)}`
        : t("report.student.never"),
    }),
    ...notes,
  ]);

  return el("article.student", null, [
    el("div.student__head", null, [
      el("h3.student__name", { text: studentName(row) }),
      el("span.student__score", {
        class: `student__score student__score--${tone}`,
        text: rateText(row.avg_score),
      }),
    ]),
    approvalBar(row),
    metrics,
    foot,
  ]);
}

function studentSection(data, onSort) {
  const rows = data.student_activity ?? [];
  const groups = data.groups ?? [];
  const titles = new Map(groups.map((group) => [group.id, group.title || t("today.unnamedGroup")]));

  if (rows.length === 0) {
    return el("div.section", null, [
      sectionHead(t("report.studentsTitle")),
      el("p.card__text", { text: t("report.studentsEmpty") }),
    ]);
  }

  const children = [
    sectionHead(t("report.studentsTitle"), t("report.sortLabel")),
    sortChips(onSort),
  ];

  const grouped = new Map();
  for (const row of rows) {
    const key = row.group_id ?? null;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  const groupOrder = groups.map((group) => group.id);
  for (const row of rows) {
    if (!groupOrder.includes(row.group_id)) groupOrder.push(row.group_id);
  }
  for (const groupIdKey of groupOrder) {
    const groupRows = grouped.get(groupIdKey);
    if (!groupRows || groupRows.length === 0) continue;
    children.push(
      el("h4.student__group", {
        text: data.selected_group
          ? (titles.get(groupIdKey) ?? t("today.unnamedGroup"))
          : t("report.studentsGroup", { name: titles.get(groupIdKey) ?? t("today.unnamedGroup") }),
      }),
    );
    for (const row of sortRows(groupRows)) {
      children.push(studentCard(row));
    }
  }
  return el("div.section", null, children);
}

function reportSections(data, onSort) {
  const rows = data.student_activity ?? [];
  return [
    el("div.section", null, [summaryCard(rows)]),
    studentSection(data, onSort),
  ];
}

let paintSeq = 0;

async function paint(body) {
  const seq = ++paintSeq;
  body.replaceChildren(skeletons(2));

  let data;
  try {
    data = await api.report({ days: range, groupId });
    if (seq !== paintSeq) return;
    state.report = data;
    lastData = data;
    markUpdated("report");
  } catch (error) {
    if (seq !== paintSeq) return;
    body.replaceChildren(
      errorState(error instanceof ApiError ? errorText(error.code) : t("app.error"), () =>
        paint(body),
      ),
    );
    return;
  }

  const groups = data.groups ?? [];
  if (groups.length === 0) {
    groupBoxNode?.replaceChildren();
    body.replaceChildren(empty("report.emptyTitle", "report.emptyText"));
    return;
  }

  groupBoxNode?.replaceChildren(
    el("div.field", null, [
      el("span.field__label", { text: t("report.groupLabel") }),
      groupChips(groups, () => paint(body)),
    ]),
  );

  body.replaceChildren(...reportSections(data, () => repaint(body)));
}

function repaint(body) {
  if (!lastData) return;
  body.replaceChildren(...reportSections(lastData, () => repaint(body)));
}

export async function render(view) {
  const body = el("div");
  const controls = el("div.section", null, [
    el("div.field", null, [
      el("span.field__label", { text: t("report.rangeLabel") }),
      rangeChips(() => paint(body)),
    ]),
  ]);
  groupBoxNode = el("div.section");

  view.replaceChildren(controls, groupBoxNode, body);
  await paint(body);
}
