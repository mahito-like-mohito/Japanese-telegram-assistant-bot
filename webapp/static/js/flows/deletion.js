// Only teachers can permanently delete assignments for every member

import { api, ApiError } from "../api.js";
import { append, el } from "../dom.js";
import { dateRange, errorText, num, t } from "../i18n/index.js";
import { confirmDialog, haptic } from "../telegram.js";
import { closeSheet, openSheet, setSheetBody, sheetError, toast } from "../ui.js";
import { invalidate, rerender } from "../store.js";

function checkRow(item, selected, onToggle) {
  const isSelected = selected.has(item.id);
  const row = el("button.check", {
    type: "button",
    "aria-pressed": String(isSelected),
  });
  append(row, [
    el("span.check__box", { "aria-hidden": "true" }, isSelected ? "✓" : ""),
    el("span", null, [
      el("span.check__title", { text: item.title }),
      el("span.check__meta", {
        text: [
          dateRange(item.starts_on, item.ends_on),
          item.group_title,
          item.fully_approved ? t("delete.approvedMark") : null,
        ]
          .filter(Boolean)
          .join(" · "),
      }),
    ]),
  ]);
  row.addEventListener("click", () => {
    if (selected.has(item.id)) selected.delete(item.id);
    else selected.add(item.id);
    row.setAttribute("aria-pressed", String(selected.has(item.id)));
    row.querySelector(".check__box").textContent = selected.has(item.id) ? "✓" : "";
    onToggle();
  });
  return row;
}

function screen(scope, selected) {
  const items = scope.items ?? [];
  const counter = el("span.section__note");
  const run = el("button.btn.btn--block", { type: "button", text: t("delete.execute") });

  function sync() {
    counter.textContent = t("delete.selected", { n: num(selected.size) });
    run.disabled = selected.size === 0;
  }

  const rows = el(
    "div",
    null,
    items.map((item) => checkRow(item, selected, sync)),
  );

  function reselect(ids) {
    selected.clear();
    for (const id of ids) selected.add(id);
    setSheetBody(screen(scope, selected));
  }

  run.addEventListener("click", async () => {
    const message = t("delete.confirmAll", { n: num(selected.size) });
    if (!(await confirmDialog(message))) return;

    run.disabled = true;
    try {
      const data = await api.runDelete([...selected]);
      haptic("success");
      toast(t("delete.done", { n: num(data.removed) }));
      invalidate("assignments", "assignmentsPast", "groups", "reviewQueue");
      closeSheet();
      rerender({ reload: true });
    } catch (error) {
      run.disabled = false;
      const text = error instanceof ApiError ? errorText(error.code) : t("app.error");
      toast(text, true);
    }
  });

  const node = el("div", null, [
    el("p.section__note", { text: t("delete.allNote") }),
    items.length
      ? el("div", null, [
          el("div.choices.choices--tight.mt-3.mb-4", null, [
            scope.approved_ids?.length
              ? el("button.choice", {
                  type: "button",
                  text: t("delete.selectApproved"),
                  onclick: () => reselect(scope.approved_ids),
                })
              : null,
            el("button.choice", {
              type: "button",
              text: t("delete.selectAll"),
              onclick: () => reselect(scope.all_ids ?? []),
            }),
            el("button.choice", {
              type: "button",
              text: t("delete.clear"),
              onclick: () => reselect([]),
            }),
          ]),
          rows,
          el("div.mt-3.mb-2", null, counter),
          run,
        ])
      : el("p.card__text.mt-3", { text: t("delete.empty.text") }),
  ]);

  sync();
  return node;
}

async function open() {
  openSheet(t("delete.title"), el("div.skeleton.skeleton--card"));
  try {
    const scope = await api.deleteScope();
    setSheetBody(screen(scope, new Set()));
  } catch (error) {
    const message = error instanceof ApiError ? errorText(error.code) : t("app.error");
    sheetError(message, () => open());
  }
}

export function openDelete() {
  return open();
}
