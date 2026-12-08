
import { textsFor } from "../bot/texts.js";

export const MORNING = "morning";
export const NOON = "noon";
export const AFTERNOON = "afternoon";
export const EVENING = "evening";

export const SLOTS = {
  [MORNING]: { key: MORNING, hour: 8 },
  [NOON]: { key: NOON, hour: 12 },
  [AFTERNOON]: { key: AFTERNOON, hour: 16 },
  [EVENING]: { key: EVENING, hour: 20 },
};

export const SLOT_ORDER = [MORNING, NOON, AFTERNOON, EVENING];

export function isValid(key) {
  return Object.prototype.hasOwnProperty.call(SLOTS, key);
}

export function getSlot(key) {
  return SLOTS[key];
}

export function normalize(keys) {
  const unique = new Set((keys ?? []).filter((key) => isValid(key)));
  return SLOT_ORDER.filter((key) => unique.has(key));
}

export function encode(keys) {
  return normalize(keys).join(",");
}

export function decode(raw) {
  if (!raw) return [];
  return normalize(String(raw).split(",").map((part) => part.trim()));
}

export function labels(keys, locale = "fa") {
  const normalized = normalize(keys);
  if (normalized.length === 0) return "—";
  const table = textsFor(locale);
  return normalized.map((key) => table.slotLabel(key)).join(table.LIST_SEPARATOR);
}

export function reminderType(key) {
  return `slot_${key}`;
}

export function slotFromReminderType(reminderTypeValue) {
  const value = String(reminderTypeValue ?? "");
  if (!value.startsWith("slot_")) return null;
  const key = value.slice("slot_".length);
  return isValid(key) ? SLOTS[key] : null;
}
