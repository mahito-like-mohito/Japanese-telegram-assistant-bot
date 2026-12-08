
import { loadSettings } from "../config.js";
import { formatParts, isoUtc } from "../time.js";
import { asDate } from "../_shared.js";

export async function formatTehran(dt, tzName = null) {
  const date = asDate(dt);
  if (!date) return "";
  let tz = tzName;
  if (!tz) {
    const settings = await loadSettings();
    tz = settings.timezone || "Asia/Tehran";
  }
  const parts = formatParts(date, tz);
  const pad = (value) => String(value).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function utcnow() {
  return isoUtc();
}
