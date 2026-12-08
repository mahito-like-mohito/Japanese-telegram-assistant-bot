import { api, ApiError } from "../api.js";
import { append, chevron, el } from "../dom.js";
import { errorText, isRtl, num, t } from "../i18n/index.js";
import { openGroup } from "./groupAssignments.js";
import {
  empty,
  errorState,
  metaRow,
  skeletons,
  staleNotice,
  updatedNote,
} from "../ui.js";
import { markUpdated, state } from "../store.js";

export const meta = { key: "groups", titleKey: "groups.title", eyebrowKey: "groups.eyebrow" };

function groupCard(group) {
  const rows = group.assignments ?? [];
  return el(
    "button.card.group-card",
    {
      type: "button",
      onclick: () => openGroup(group.id),
    },
    [
      el("div.card__top", null, [
        el("h3.card__title", { text: group.title || t("today.unnamedGroup") }),
        el("span.group-card__arrow", null, chevron(isRtl())),
      ]),
      metaRow([
        t("groups.members", { n: num(group.member_count ?? 0) }),
        t("groups.assignmentCount", { n: num(rows.length) }),
      ]),
    ],
  );
}

export async function render(view, { reload } = {}) {
  let stale = false;
  if (!state.groups || reload) {
    append(view, skeletons(2));
    try {
      const data = await api.groups();
      state.groups = data.groups;
      markUpdated("groups");
    } catch (error) {
      if (!state.groups) {
        view.replaceChildren();
        const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
        append(view, errorState(code, () => render(view, { reload: true })));
        return;
      }
      stale = true;
    }
    view.replaceChildren();
  }

  const groups = state.groups ?? [];
  if (!groups.length) {
    append(view, empty("groups.empty.title", "groups.empty.text"));
    return;
  }

  append(view, [
    stale ? staleNotice("groups") : null,
    updatedNote("groups"),
    el("div.group-list", null, groups.map(groupCard)),
  ]);
}
