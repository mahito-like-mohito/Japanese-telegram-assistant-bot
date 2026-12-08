
import { t } from "./i18n/index.js";

const LOCALE = { fa: "fa-IR", en: "en-GB" };

function loc() {
  return document.documentElement.lang === "en" ? LOCALE.en : LOCALE.fa;
}

function cal() {
  return loc() === "fa-IR" ? "persian" : "gregory";
}

export function dayLabel(day) {
  return new Intl.DateTimeFormat(loc(), { calendar: cal(), day: "numeric" }).format(day);
}

export function monthLabel(year, month) {
  return new Intl.DateTimeFormat(loc(), {
    calendar: cal(),
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month, 15)));
}

export function weekdayLabels() {
  const fmt = new Intl.DateTimeFormat(loc(), { weekday: "short" });
  const startDay = loc() === "fa-IR" ? 31 : 1;
  return Array.from({ length: 7 }, (_, i) =>
    fmt.format(new Date(Date.UTC(2022, 11, startDay + i))),
  );
}

function weekStartIndex(date) {
  const dow = date.getUTCDay();
  return loc() === "fa-IR" ? (dow + 1) % 7 : dow;
}

export function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month, 1));
  const last = new Date(Date.UTC(year, month + 1, 0));

  const days = [];
  const cursor = new Date(first);
  cursor.setUTCDate(cursor.getUTCDate() - weekStartIndex(first));
  const end = new Date(last);
  end.setUTCDate(end.getUTCDate() + (6 - weekStartIndex(last)));
  while (cursor <= end) {
    days.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function isoOf(day) {
  return day.toISOString().slice(0, 10);
}

export function todayIso() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

export function isSameMonth(day, year, month) {
  return day.getUTCFullYear() === year && day.getUTCMonth() === month;
}

export function isBefore(a, b) {
  return a.getTime() < b.getTime();
}

export function daysBetween(a, b) {
  return Math.round((b - a) / 86_400_000) + 1;
}

export function nextSelection(current, picked) {
  if (!current.start || current.end) return { start: picked, end: null };
  if (isBefore(picked, current.start)) return { start: picked, end: null };
  return { start: current.start, end: picked };
}

// UTC midnight prevents date only values from shifting across time zones
export function dayOfMonthLabel(dateText) {
  const date = new Date(`${dateText}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(loc(), {
    calendar: cal(),
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function dayMonthLabel(dateText) {
  const date = new Date(`${dateText}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(loc(), {
    calendar: cal(),
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(date);
}

export function rangeText(selection) {
  if (!selection.start) return "—";
  const fmt = new Intl.DateTimeFormat(loc(), {
    calendar: cal(),
    day: "numeric",
    month: "long",
  });
  const start = fmt.format(selection.start);
  if (!selection.end) return start;
  if (selection.end.getTime() === selection.start.getTime()) {
    return `${start} (${t("create.sameDay")})`;
  }
  const n = daysBetween(selection.start.getTime(), selection.end.getTime());
  return `${start} — ${fmt.format(selection.end)} (${t("calendar.days", { n })})`;
}
