// Private reminders use the member locale while group announcements stay Persian

import { textsFor } from "../bot/texts.js";
import { esc, rtlBlock } from "../text.js";
import { DateRange, formatRange } from "./schedule_window.js";

export function slotReminderText(assignment, slot, locale = "fa") {
  const table = textsFor(locale);
  const lines = [
    table.reminderHeader(slot.key),
    "",
    `${table.REMINDER_TITLE} ${esc(assignment.title)}`,
  ];
  if (assignment.description) {
    lines.push(`${table.REMINDER_DESCRIPTION} ${esc(assignment.description)}`);
  }
  lines.push(`${table.REMINDER_RANGE} ${formatRange(windowOf(assignment), locale)}`);
  lines.push("");
  lines.push(...table.reminderBody(slot.key));
  lines.push("");
  lines.push(table.REMINDER_SEND_FILE);
  return rtlBlock(lines);
}

export function slotGroupText(assignment, slot, pending, total, locale = "fa") {
  const table = textsFor(locale);
  const lines = [
    table.reminderHeader(slot.key),
    "",
    `${table.REMINDER_TITLE} ${esc(assignment.title)}`,
    `${table.REMINDER_RANGE} ${formatRange(windowOf(assignment), locale)}`,
    "",
  ];
  if (total === 0) {
    lines.push(table.REMINDER_GROUP_NO_MEMBERS);
  } else if (pending === 0) {
    lines.push(table.REMINDER_GROUP_ALL_DONE);
  } else {
    lines.push(table.reminderGroupPending(pending, total));
    lines.push(...table.reminderBody(slot.key));
  }
  return rtlBlock(lines);
}

function windowOf(assignment) {
  return new DateRange(assignment.starts_on, assignment.ends_on);
}
