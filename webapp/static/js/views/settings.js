
import { append, el } from "../dom.js";
import { t } from "../i18n/index.js";
import { openDelete } from "../flows/deletion.js";
import { keyValue, navRow, sectionHead } from "../ui.js";
import { state } from "../store.js";

export const meta = { key: "settings", titleKey: "settings.title", eyebrowKey: "settings.eyebrow" };

export async function render(view) {
  const user = state.user ?? {};

  append(view, [
    user.is_teacher
      ? el("section.section", null, [
          sectionHead(t("settings.manage")),
          el("div.rows", null, [
            navRow(t("delete.title"), t("delete.allNote"), () => openDelete()),
          ]),
        ])
      : null,

    el("section.section", null, [
      sectionHead(t("settings.account")),
      el("div.rows", null, [
        keyValue(
          t("settings.role"),
          user.is_teacher ? t("settings.roleTeacher") : t("settings.roleStudent"),
        ),
        keyValue(t("settings.timezone"), user.timezone ?? "—"),
      ]),
    ]),
  ]);
}
