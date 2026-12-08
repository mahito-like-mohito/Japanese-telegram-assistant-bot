
import { textsFor } from "../bot/texts.js";
import { addDays, daysBetween, localToUtcIso } from "../time.js";

export const END_OF_DAY_HOUR = 23;
export const END_OF_DAY_MINUTE = 59;
export const END_OF_DAY_SECOND = 59;

export class DateRange {
  constructor(start, end) {
    this.start = start;
    this.end = end;
  }

  get days() {
    return daysBetween(this.start, this.end) + 1;
  }
}

export function monthLabel(month, locale = "fa") {
  return textsFor(locale).monthName(Number(month));
}

export function daysInMonth(year, month) {
  const nextMonthFirst = month === 12 ? Date.UTC(year + 1, 0, 1) : Date.UTC(year, month, 1);
  const first = Date.UTC(year, month - 1, 1);
  return Math.round((nextMonthFirst - first) / 86400000);
}

export function resolveYear(month, today) {
  const currentMonth = Number(String(today).slice(5, 7));
  const currentYear = Number(String(today).slice(0, 4));
  if (month >= currentMonth) return currentYear;
  return currentYear + 1;
}

export function buildRange(year, month, startDay, endDay) {
  const total = daysInMonth(year, month);
  if (!(startDay >= 1 && startDay <= total)) {
    throw new Error(`start_day out of range for month: ${startDay}`);
  }
  if (!(endDay >= 1 && endDay <= total)) {
    throw new Error(`end_day out of range for month: ${endDay}`);
  }
  if (endDay < startDay) {
    throw new Error("end_day must not be before start_day");
  }
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return new DateRange(`${prefix}-${String(startDay).padStart(2, "0")}`, `${prefix}-${String(endDay).padStart(2, "0")}`);
}

export function iterDates(dateRange) {
  const dates = [];
  let current = dateRange.start;
  while (current <= dateRange.end) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

export function localDatetime(day, hour, tzName) {
  return localToUtcIso(day, `${String(hour).padStart(2, "0")}:00`, tzName);
}

export function endOfDayUtc(day, tzName) {
  return localToUtcIso(
    day,
    `${String(END_OF_DAY_HOUR).padStart(2, "0")}:${String(END_OF_DAY_MINUTE).padStart(2, "0")}:${String(END_OF_DAY_SECOND).padStart(2, "0")}`,
    tzName,
  );
}

export function formatRange(dateRange, locale = "fa") {
  const table = textsFor(locale);
  const start = String(dateRange.start);
  const end = String(dateRange.end);
  const month = monthLabel(Number(start.slice(5, 7)), locale);
  const startDay = Number(start.slice(8, 10));
  if (start === end) {
    return table.rangeOneDayLabel(month, startDay);
  }
  const endDay = Number(end.slice(8, 10));
  return table.rangeDaysLabel(month, startDay, endDay);
}
