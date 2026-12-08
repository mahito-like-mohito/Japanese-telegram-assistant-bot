import { api } from "./api.js";
import { append, chevron, clear, el, icon, ICONS } from "./dom.js";
import {
  dateRange,
  dueIn,
  isRtl,
  num,
  slotLabel,
  statusLabel,
  t,
  timeAgo,
} from "./i18n/index.js";
import { state } from "./store.js";
import { botStartLink, openTelegramLink } from "./telegram.js";

export function tag(status) {
  return el(`span.tag.tag--${status || "not_submitted"}`, { text: statusLabel(status) });
}

export function sectionHead(title, note) {
  return el("div.section__head", null, [
    el("h2.section__title", { text: title }),
    note ? el("span.section__note", { text: note }) : null,
  ]);
}

export function stats(entries) {
  return el(
    "div.stats",
    null,
    entries.map(([label, value]) =>
      el("div.stat", null, [
        el("div.stat__value", { text: num(value) }),
        el("div.stat__label", { text: label }),
      ]),
    ),
  );
}

export function metaRow(parts) {
  const shown = parts.filter(Boolean);
  if (!shown.length) return null;
  return el(
    "div.card__meta",
    null,
    shown.map((part) => el("span", { text: part })),
  );
}

function dueChip(item) {
  const info = dueIn(item.due_at_local || item.due_at);
  if (!info) return null;
  const n = info.days ?? info.hours ?? 0;
  return el(`span.card__due${info.urgent ? ".card__due--soon" : ""}`, {
    text: t(info.key, { n: num(n) }),
  });
}

function quizChip(item) {
  const unanswered = item.quiz?.unanswered ?? 0;
  if (!unanswered) return null;
  return el("span.card__due.card__due--quiz", {
    text: t("quiz.unfinished", { n: num(unanswered) }),
  });
}

export function assignmentCard(item, onOpen) {
  const slots = (item.reminder_slots || []).map(slotLabel).join(" · ");
  const card = el(onOpen ? "button.card" : "div.card", {
    type: onOpen ? "button" : null,
    onclick: onOpen ? () => onOpen(item) : null,
  });

  append(card, [
    el("div.card__top", null, [
      el("div", null, [
        el("h3.card__title", { text: item.title }),
        item.description ? el("p.card__text", { text: item.description }) : null,
      ]),
      item.teacher_view ? null : tag(item.status),
    ]),
    metaRow([dateRange(item.starts_on, item.ends_on), slots || null]),
  ]);

  const quiz = quizChip(item);
  const chip = dueChip(item);
  if (quiz) append(card, quiz);
  if (chip) append(card, chip);

  if (item.progress) {
    append(card, meter(item.progress.done, item.progress.expected));
  }
  return card;
}

export function meter(done, expected) {
  const ratio = expected > 0 ? Math.min(1, done / expected) : 0;
  return el("div.meter", null, [
    el("div.meter__track", null, [
      el("div.meter__fill", { style: `width:${Math.round(ratio * 100)}%` }),
    ]),
    el("div.meter__label", { text: t("groups.progress", { done: num(done), expected: num(expected) }) }),
  ]);
}

export function empty(titleKey, textKey) {
  return el("div.empty", null, [
    el("p.empty__title", { text: t(titleKey) }),
    el("p.empty__text", { text: t(textKey) }),
  ]);
}

export function skeletons(count = 3) {
  return el(
    "div",
    null,
    Array.from({ length: count }, () => el("div.skeleton.skeleton--card")),
  );
}

export function errorState(code, onRetry) {
  return el("div.empty", null, [
    el("p.empty__title", { text: t("app.error") }),
    el("p.empty__text", { text: code }),
    onRetry ? el("button.btn.btn--ghost", { type: "button", onclick: onRetry }, [icon(ICONS.refresh), t("app.retry")]) : null,
  ]);
}

export function updatedNote(key) {
  const at = state.updatedAt?.[key];
  if (!at) return null;
  const when = timeAgo(at);
  if (!when) return null;
  return el("p.updated", { text: t("app.updatedAt", { time: when }) });
}

// Failed refreshes show a stale warning when cached data remains
export function staleNotice(key) {
  const at = state.updatedAt?.[key];
  const when = at ? timeAgo(at) : null;
  return el("p.stale", { text: t("app.stale", { time: when ?? t("app.timeNow") }) });
}

export function keyValue(label, value) {
  return el("div.row", null, [
    el("div", null, [el("div.row__label", { text: label })]),
    el("div.row__value", { text: value }),
  ]);
}

export function navRow(label, hint, onClick) {
  return el("button.row", { type: "button", onclick: onClick }, [
    el("div", null, [
      el("div.row__label", { text: label }),
      hint ? el("div.row__hint", { text: hint }) : null,
    ]),
    el("span.row__value", null, chevron(isRtl())),
  ]);
}

export function backAction(label, onClick) {
  return el("button.btn.btn--ghost.btn--block.mb-4", { type: "button", onclick: onClick }, [
    chevron(!isRtl()),
    el("span", { text: label }),
  ]);
}

export function quote(label, text) {
  return el("blockquote.quote", null, [
    el("span.quote__tag", { text: label }),
    el("span", { text }),
  ]);
}

// Telegram handles actual files so the Mini App never proxies their bytes
export function fileAction(kind, id) {
  const holder = el("div");
  if (kind === "assignment") {
    holder.append(assignmentTelegramButton(id));
    return holder;
  }
  holder.append(telegramFileButton(kind, id));
  return holder;
}

function assignmentTelegramButton(id) {
  const button = el("button.btn.btn--ghost.btn--block", {
    type: "button",
    text: t("file.openAssignmentInTelegram"),
  });
  button.addEventListener("click", () => {
    const link = botStartLink(state.config?.bot_username, `hw_${id}`);
    if (!link || !openTelegramLink(link)) {
      toast(t("file.unavailable"), true);
    }
  });
  return button;
}

function telegramFileButton(kind, id) {
  const button = el("button.btn.btn--ghost.btn--block", {
    type: "button",
    text: t("file.openInTelegram"),
  });
  button.addEventListener("click", async () => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = t("file.sending");
    try {
      const sent = await api.sendFile(kind, id);
      if (sent?.link && openTelegramLink(sent.link)) {
        button.disabled = false;
        button.textContent = label;
        return;
      }
      if (sent?.web_link && openTelegramLink(sent.web_link)) {
        button.disabled = false;
        button.textContent = label;
        return;
      }
      toast(t("file.sentToChat"), true);
      button.disabled = false;
      button.textContent = label;
    } catch (error) {
      toast(t("file.unavailable"), true);
      button.disabled = false;
      button.textContent = label;
    }
  });
  return button;
}

const toastHost = () => document.getElementById("toasts");

export function toast(message, bad = false) {
  const host = toastHost();
  if (!host) return;
  const node = el(`div.toast${bad ? ".toast--bad" : ""}`, { text: message });
  host.append(node);
  setTimeout(() => {
    node.style.opacity = "0";
    node.style.transition = "opacity .2s";
    setTimeout(() => node.remove(), 220);
  }, bad ? 3600 : 2200);
}

let sheetCloser = null;
let sheetOpener = null;

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

export function openSheet(title, content, onClose) {
  const host = document.getElementById("sheet");
  const titleNode = document.getElementById("sheet-title");
  const body = document.getElementById("sheet-body");
  if (!host || !titleNode || !body) return;

  if (host.hidden) sheetOpener = document.activeElement;
  titleNode.textContent = title;
  clear(body);
  append(body, content);
  host.hidden = false;
  sheetCloser = onClose ?? null;

  const focusable = body.querySelector(FOCUSABLE);
  if (focusable) focusable.focus({ preventScroll: true });
}

export function setSheetBody(content) {
  const body = document.getElementById("sheet-body");
  if (!body) return;
  clear(body);
  append(body, content);
}

export function setSheetTitle(title) {
  const node = document.getElementById("sheet-title");
  if (node) node.textContent = title;
}

export function sheetError(code, onRetry) {
  setSheetTitle(t("app.error"));
  setSheetBody(errorState(code, onRetry));
}

export function closeSheet() {
  const host = document.getElementById("sheet");
  if (!host || host.hidden) return;
  host.hidden = true;
  const opener = sheetOpener;
  sheetOpener = null;
  // Focus returns to the opener for screen reader users
  // Duck typing avoids DOM classes in test environments
  if (opener && typeof opener.focus === "function") opener.focus({ preventScroll: true });
  const callback = sheetCloser;
  sheetCloser = null;
  if (callback) callback();
}

export function isSheetOpen() {
  const host = document.getElementById("sheet");
  return Boolean(host && !host.hidden);
}

export function initSheet() {
  const host = document.getElementById("sheet");
  if (!host) return;
  host.addEventListener("click", (event) => {
    if (event.target.closest("[data-sheet-close]")) closeSheet();
  });
  document.addEventListener("keydown", (event) => {
    if (!isSheetOpen()) return;
    if (event.key === "Escape") {
      closeSheet();
      return;
    }
    if (event.key !== "Tab") return;
    // Tab focus stays inside the open panel
    const panel = host.querySelector(".sheet__panel");
    if (!panel) return;
    const nodes = Array.from(panel.querySelectorAll(FOCUSABLE)).filter(
      (node) => node.offsetParent !== null,
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  });
}
