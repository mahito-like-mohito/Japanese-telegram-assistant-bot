
import { badRequest, currentUser, forbidden, roleFlags } from "../lib/api.js";
import { ensureBotSetup } from "../lib/bot/commands.js";
import { loadSettings, setSetting } from "../lib/config.js";

export const ADMIN_KEYS = [
  "admin_ids",
  "webapp_url",
  "gemini_api_key",
  "gemini_model",
  "timezone",
  "default_locale",
  "auto_approve_threshold",
  "ai_timeout_seconds",
  "ai_max_retries",
  "vocab_auto_extract",
];

export const BOOTSTRAP_KEYS = ["admin_ids", "webapp_url"];

const LOCALES = ["fa", "en"];

export default async function settings(input, ctx) {
  const user = await currentUser(ctx);
  const roles = await roleFlags(user);
  const payload = input && typeof input === "object" ? input : {};

  const current = await loadSettings();
  const hasAdmin = (current.adminIds ?? []).length > 0;
  const bootstrap = !hasAdmin && roles.teacher;

  if (!roles.superadmin && !bootstrap) {
    forbidden("admin_only", "only a bot admin can change these settings");
  }

  const allowed = bootstrap ? BOOTSTRAP_KEYS : ADMIN_KEYS;
  const changes = [];
  for (const key of allowed) {
    if (!(key in payload)) continue;
    const value = normalizeValue(key, payload[key]);
    if (value === null) {
      badRequest("invalid_setting", `${key} has an invalid value`);
    }
    changes.push([key, value]);
  }

  for (const [key, value] of changes) {
    await setSetting(key, value);
  }
  const applied = changes.map(([key]) => key);

  let setup = null;
  if (applied.includes("webapp_url") || applied.includes("admin_ids")) {
    setup = await ensureBotSetup({ force: true });
  }

  return {
    applied,
    bootstrap,
    setup: setup ? { ran: setup.ran, menu_set: setup.menu?.set ?? false } : null,
    settings: await publicSettings(),
  };
}

// Clients only learn whether the Gemini key exists and never receive its value
export async function publicSettings() {
  const settings = await loadSettings();
  return {
    admin_ids: settings.admin_ids ?? "",
    webapp_url: settings.webapp_url ?? "",
    gemini_api_key: settings.gemini_api_key ? "set" : "not_set",
    gemini_model: settings.gemini_model ?? "",
    timezone: settings.timezone ?? "",
    default_locale: settings.default_locale ?? "",
    auto_approve_threshold: settings.auto_approve_threshold ?? "",
    ai_timeout_seconds: settings.ai_timeout_seconds ?? "",
    ai_max_retries: settings.ai_max_retries ?? "",
    vocab_auto_extract: settings.vocab_auto_extract === "true",
  };
}

export function normalizeValue(key, raw) {
  if (raw === null || raw === undefined) return null;

  switch (key) {
    case "admin_ids": {
      if (typeof raw !== "string" && typeof raw !== "number") return null;
      const parts = String(raw)
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "");
      if (parts.some((part) => !/^-?\d+$/.test(part))) return null;
      return parts.join(",");
    }
    case "webapp_url": {
      const url = String(raw).trim();
      if (url === "") return "";
      if (!url.startsWith("https://")) return null;
      return url;
    }
    case "vocab_auto_extract": {
      if (typeof raw === "boolean") return raw ? "true" : "false";
      const value = String(raw).trim().toLowerCase();
      if (["true", "1", "yes"].includes(value)) return "true";
      if (["false", "0", "no", ""].includes(value)) return "false";
      return null;
    }
    case "auto_approve_threshold": {
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      return String(value);
    }
    case "ai_timeout_seconds":
    case "ai_max_retries": {
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0) return null;
      return String(value);
    }
    case "default_locale": {
      const value = String(raw).trim().toLowerCase();
      return LOCALES.includes(value) ? value : null;
    }
    case "gemini_api_key":
    case "gemini_model":
    case "timezone": {
      const value = String(raw).trim();
      if (key === "timezone" && value === "") return null;
      return value;
    }
    default:
      return null;
  }
}
