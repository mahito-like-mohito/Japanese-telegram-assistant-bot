// Persian text needs explicit direction markers so Telegram does not reverse mixed language lines

export const RLM = "‏";

export const CAPTION_LIMIT = 1024;

const AMP = "&";

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, `${AMP}amp;`)
    .replace(/</g, `${AMP}lt;`)
    .replace(/>/g, `${AMP}gt;`);
}

export function truncateCaption(text, limit = CAPTION_LIMIT) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  const cut = value
    .slice(0, Math.max(0, limit - 1))
    .replace(/<[^>]*$/, "")
    .replace(/&[a-zA-Z#0-9]+;?$/, "")
    .trimEnd();
  return `${cut}…`;
}

export function rtl(line) {
  if (!line) return line;
  if (!isRtlLine(line)) return line;
  return `${RLM}${line}`;
}

export function rtlBlock(lines) {
  return lines.map((line) => rtl(line)).join("\n");
}

const RTL_CHARS = /[֐-׿؀-ۿ܀-ݏݐ-ݿࢠ-ࣿיִ-﷿ﹰ-﻿]/;
const LTR_CHARS = /[A-Za-zÀ-ɏ]/;

export function isRtlLine(line) {
  const plain = String(line ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-zA-Z]+;/g, " ")
    .replace(/&#[0-9]+;/g, " ");

  for (const char of plain) {
    if (RTL_CHARS.test(char)) return true;
    if (LTR_CHARS.test(char)) return false;
  }
  return false;
}
