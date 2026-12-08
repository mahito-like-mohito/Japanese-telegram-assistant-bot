// Shared text tables are safe because each invocation is a fresh isolate
// Per recipient messages use separate locale tables

import { normalize } from "../services/locale.js";
import * as fa from "./texts_fa.js";
import * as en from "./texts_en.js";

const FA = { ...fa };
const EN = { ...en };

export function textsFor(locale) {
  const table = normalize(locale) === "en" ? EN : FA;
  const merged = {};
  for (const key of Object.keys(FA)) merged[key] = table[key] ?? FA[key];
  return merged;
}

export const texts = textsFor("fa");

let current = "fa";

export function currentLocale() {
  return current;
}

export function setTextsLocale(locale) {
  current = normalize(locale);
  const next = textsFor(current);
  for (const key of Object.keys(texts)) texts[key] = next[key];
  return texts;
}

export function fill(template, values = {}) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}
