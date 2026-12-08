
import { sql } from "./db.js";
import { isoUtc, parseIso } from "./time.js";

export function toBool(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value === "1" || value.toLowerCase() === "true";
  return Boolean(value);
}

export function toIso(value) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : parseIso(String(value));
  if (!date || Number.isNaN(date.getTime())) throw new Error(`invalid timestamp: ${value}`);
  return isoUtc(date);
}

export function nowIso(value = null) {
  if (value === null || value === undefined) return isoUtc();
  return toIso(value);
}

export function minuteStamp(value) {
  const date = parseIso(toIso(value));
  const pad = (part) => String(part).padStart(2, "0");
  const year = date.getUTCFullYear();
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  const hour = pad(date.getUTCHours());
  const minute = pad(date.getUTCMinutes());
  return `${year}${month}${day}${hour}${minute}`;
}

export function field(data, camel, snake) {
  if (!data) return undefined;
  const value = data[camel];
  return value !== undefined ? value : data[snake];
}

export function inWhere(column, values) {
  if (!values || values.length === 0) return { text: "1 = 0", params: {} };
  const params = {};
  const placeholders = values.map((value, index) => {
    const name = `:v${index}`;
    params[name] = value;
    return name;
  });
  return { text: `${column} IN (${placeholders.join(", ")})`, params };
}

export function inFragment(column, values) {
  if (!values || values.length === 0) return sql`1 = 0`;
  const list = values.map((value) => sql`${value}`);
  return sql`${sql.raw(column)} IN (${list.reduce((acc, item) => sql`${acc}, ${item}`)})`;
}

export function asDate(value) {
  if (value instanceof Date) return value;
  if (value === null || value === undefined || value === "") return null;
  return parseIso(String(value));
}

export function asIso(value) {
  const date = asDate(value);
  return date ? isoUtc(date) : null;
}

export function utcNowIso() {
  return isoUtc();
}

// Serverless timers return immediately so a delayed retry would hide the original model error
export function sleepMs(milliseconds) {
  const wait = Number(milliseconds);
  if (!Number.isFinite(wait) || wait <= 0) return Promise.resolve();
  const hasTimer =
    typeof globalThis !== "undefined" && typeof globalThis.setTimeout === "function";
  if (!hasTimer) return Promise.resolve();
  return new Promise((resolve) => globalThis.setTimeout(resolve, wait));
}

export function roundHalfEven(value, digits = 0) {
  const factor = 10 ** digits;
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded;
  if (diff > 0.5) rounded = floor + 1;
  else if (diff < 0.5) rounded = floor;
  else rounded = floor % 2 === 0 ? floor : floor + 1;
  return rounded / factor;
}
