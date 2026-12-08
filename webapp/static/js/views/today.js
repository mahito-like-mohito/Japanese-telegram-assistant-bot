import { api, ApiError } from "../api.js";
import { append, el } from "../dom.js";
import { errorText, num, t } from "../i18n/index.js";
import { openDetail } from "./detail.js";
import {
  assignmentCard,
  empty,
  errorState,
  sectionHead,
  skeletons,
  stats,
  staleNotice,
  updatedNote,
} from "../ui.js";
import { markUpdated, rerender, state } from "../store.js";

export const meta = { key: "today", titleKey: "today.title", eyebrowKey: "today.eyebrow" };

function toggle(history) {
  return el("div.choices", null, [
    el("button.choice", {
      type: "button",
      "aria-pressed": String(!history),
      text: t("today.tab.active"),
      onclick: () => history && swap(false),
    }),
    el("button.choice", {
      type: "button",
      "aria-pressed": String(history),
      text: t("today.tab.past"),
      onclick: () => !history && swap(true),
    }),
  ]);
}

async function swap(history) {
  state.todayHistory = history;
  await rerender({ reload: true });
}

function groupSections(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.group_id ?? null;
    if (!groups.has(key)) groups.set(key, { title: item.group_title, items: [] });
    groups.get(key).items.push(item);
  }
  return [...groups.values()].map((group) =>
    el("section.section", null, [
      sectionHead(
        group.title || t("today.unnamedGroup"),
        t("today.groupCount", { n: num(group.items.length) }),
      ),
      ...group.items.map((item) => assignmentCard(item, (picked) => openDetail(picked.id))),
    ]),
  );
}

export async function render(view, { reload } = {}) {
  const history = Boolean(state.todayHistory);
  const cacheKey = history ? "assignmentsPast" : "assignments";
  let stale = false;

  if (!state[cacheKey] || reload) {
    append(view, skeletons(3));
    try {
      const data = await api.assignments(history);
      state[cacheKey] = data.assignments;
      state[history ? "countsPast" : "counts"] = data.counts;
      if (data.progress) state.progress = data.progress;
      markUpdated(cacheKey);
    } catch (error) {
      if (!state[cacheKey]) {
        view.replaceChildren();
        const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
        append(view, errorState(code, () => render(view, { reload: true })));
        return;
      }
      stale = true;
    }
    view.replaceChildren();
  }

  const items = state[cacheKey] ?? [];
  const counts = state[history ? "countsPast" : "counts"] ?? {};

  const rate = state.progress ?? state.user?.progress;
  const tiles = [
    [t("today.stats.total"), counts.total ?? items.length],
    [t("today.stats.submittable"), counts.submittable ?? 0],
    [t("today.stats.in_review"), counts.in_review ?? 0],
    [t("today.stats.approved"), counts.approved ?? 0],
  ];
  if (!history && rate && rate.total) {
    tiles.push([t("today.stats.rate"), `${num(rate.on_time)}/${num(rate.total)}`]);
  }
  if (!history && rate && rate.answered) {
    tiles.push([t("today.stats.accuracy"), `${num(rate.correct)}/${num(rate.answered)}`]);
  }

  if (!items.length) {
    append(view, [
      toggle(history),
      el("section.section", null, [
        empty(history ? "today.empty.pastTitle" : "today.empty.title", "today.empty.text"),
      ]),
    ]);
    return;
  }

  append(view, [
    toggle(history),
    el("section.section", null, [
      history ? sectionHead(t("today.tab.past")) : stats(tiles),
      stale ? staleNotice(cacheKey) : null,
      updatedNote(cacheKey),
    ]),
    ...groupSections(items),
  ]);
}
