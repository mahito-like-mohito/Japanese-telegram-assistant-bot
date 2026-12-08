
import { DEFAULT_LOCALE, DIRECTION, LOCALES, MESSAGES } from "./messages.js";

const CALENDAR = { fa: "fa-IR", en: "en-GB" };

let current = DEFAULT_LOCALE;

export function setLocale(locale) {
  current = LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
  const root = document.documentElement;
  root.lang = current;
  root.dir = DIRECTION[current];
  return current;
}

export function isRtl() {
  return DIRECTION[current] === "rtl";
}

export function t(key, vars) {
  const table = MESSAGES[current] || MESSAGES[DEFAULT_LOCALE];
  let text = table[key];
  if (text === undefined) text = MESSAGES[DEFAULT_LOCALE][key];
  if (text === undefined) return key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

export function statusLabel(status) {
  return t(`status.${status || "not_submitted"}`);
}

export function slotLabel(slot) {
  return t(`slot.${slot}`);
}

export function levelLabel(level) {
  return t(`level.${level}`);
}

export function num(value) {
  return new Intl.NumberFormat(CALENDAR[current]).format(value);
}

export function percent(value) {
  const number = num(value);
  return current === "fa" ? `٪${number}` : `${number}%`;
}

function dateFormat(options) {
  return new Intl.DateTimeFormat(CALENDAR[current], options);
}

// Date only values use UTC to avoid shifting the calendar day
function isDateOnly(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ""));
}

export function shortDate(iso) {
  if (!iso) return "—";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "—";
  const options = { day: "numeric", month: "short" };
  if (isDateOnly(iso)) options.timeZone = "UTC";
  return dateFormat(options).format(value);
}

export function dateTime(iso) {
  if (!iso) return "—";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "—";
  return dateFormat({
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

export function dateRange(startIso, endIso) {
  if (!startIso || !endIso) return "—";
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "—";
  if (startIso === endIso) return shortDate(startIso);
  const dayOnly = isDateOnly(startIso) && isDateOnly(endIso);
  const sameMonth = dayOnly
    ? start.getUTCFullYear() === end.getUTCFullYear() &&
      start.getUTCMonth() === end.getUTCMonth()
    : start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();
  if (sameMonth) {
    const options = { day: "numeric" };
    if (dayOnly) options.timeZone = "UTC";
    const day = dateFormat(options).format(start);
    return `${day} – ${shortDate(endIso)}`;
  }
  return `${shortDate(startIso)} – ${shortDate(endIso)}`;
}

export function fileSize(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${num(bytes)} B`;
  if (bytes < 1024 * 1024) return `${num(Math.round(bytes / 1024))} KB`;
  return `${num(Math.round((bytes / (1024 * 1024)) * 10) / 10)} MB`;
}

export function dueIn(iso, now = Date.now()) {
  if (!iso) return null;
  const due = new Date(iso);
  if (Number.isNaN(due.getTime())) return null;
  const ms = due.getTime() - now;
  if (ms < 0) return { key: "due.overdue", urgent: true };
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return { key: "due.hoursLeft", urgent: true, hours };
  const days = Math.floor(hours / 24);
  return { key: "due.daysLeft", urgent: false, days };
}

export function errorText(code) {
  const key = `err.${code}`;
  const table = MESSAGES[current] || MESSAGES[DEFAULT_LOCALE];
  if (table[key]) return table[key];
  return t("app.error");
}

export function timeAgo(timestamp, now = Date.now()) {
  if (!timestamp) return null;
  const ms = now - timestamp;
  if (ms < 0) return t("app.timeNow");
  if (ms < 60_000) return t("app.timeNow");
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t("app.timeMinutes", { n: num(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("app.timeHours", { n: num(hours) });
  const days = Math.floor(hours / 24);
  return t("app.timeDays", { n: num(days) });
}
