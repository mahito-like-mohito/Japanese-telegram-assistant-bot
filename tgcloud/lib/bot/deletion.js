// Only teachers can permanently delete assignments for every member

import { approvedIds } from "../services/deletion.js";
import { deleteMenuKeyboard, deletePickKeyboard } from "./keyboards.js";
import { texts } from "./texts.js";

export function scopeTitle() {
  return texts.DELETE_TITLE_ALL;
}

export function scopeNote() {
  return texts.DELETE_SCOPE_ALL_NOTE;
}

export function pickItems(scope) {
  return scope.items.map((item) => [
    item.assignment.id,
    `${item.assignment.title}${item.fullyApproved ? texts.DELETE_ITEM_APPROVED_SUFFIX : ""}`,
  ]);
}

export function deleteMenu(scope) {
  const approved = approvedIds(scope);
  return {
    lines: texts.deleteMenuLines({
      itemCount: scope.items.length,
      approvedCount: approved.length,
    }),
    keyboard: deleteMenuKeyboard({
      hasApproved: approved.length > 0,
    }),
  };
}

export function deletePick(scope, selected = []) {
  return deletePickKeyboard(pickItems(scope), selected);
}
