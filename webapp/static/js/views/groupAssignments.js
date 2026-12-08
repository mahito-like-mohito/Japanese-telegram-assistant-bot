import { api, ApiError } from "../api.js";
import { append, el } from "../dom.js";
import { errorText, num, t } from "../i18n/index.js";
import { haptic } from "../telegram.js";
import { markUpdated, navigate, state } from "../store.js";
import {
  assignmentCard,
  backAction,
  empty,
  errorState,
  sectionHead,
  skeletons,
  updatedNote,
} from "../ui.js";
import { openDetail } from "./detail.js";

function selectedGroup() {
  const id = Number(state.selectedGroupId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (state.groups ?? []).find((group) => Number(group.id) === id) ?? null;
}

export const meta = {
  key: "groupAssignments",
  title: () => selectedGroup()?.title || t("groups.assignmentsTitle"),
  eyebrowKey: "groups.eyebrow",
};

export function openGroup(groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id) || id <= 0) return;
  state.selectedGroupId = id;
  haptic("light");
  navigate("groupAssignments");
}

export function closeGroup() {
  state.selectedGroupId = null;
  haptic("light");
  navigate("groups");
}

export async function render(view) {
  let group = selectedGroup();

  if (!group && !state.groups) {
    append(view, skeletons(2));
    try {
      const data = await api.groups();
      state.groups = data.groups;
      markUpdated("groups");
      group = selectedGroup();
    } catch (error) {
      view.replaceChildren();
      const code = error instanceof ApiError ? errorText(error.code) : t("app.error");
      append(view, errorState(code, () => render(view)));
      return;
    }
    view.replaceChildren();
  }

  if (!group) {
    append(view, [
      backAction(t("groups.back"), closeGroup),
      el("section.section", null, [
        empty("groups.noAssignments", "groups.assignmentsEmpty.text"),
      ]),
    ]);
    return;
  }

  const rows = group.assignments ?? [];
  append(view, [
    backAction(t("groups.back"), closeGroup),
    el("section.section", null, [
      sectionHead(
        t("groups.assignmentsTitle"),
        t("groups.assignmentCount", { n: num(rows.length) }),
      ),
      updatedNote("groups"),
      rows.length
        ? el(
            "div",
            null,
            rows.map((item) => assignmentCard(item, (picked) => openDetail(picked.id))),
          )
        : empty("groups.noAssignments", "groups.assignmentsEmpty.text"),
    ]),
  ]);
}
