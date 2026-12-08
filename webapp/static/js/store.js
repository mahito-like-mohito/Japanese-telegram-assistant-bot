
import { api } from "./api.js";
import { setLocale } from "./i18n/index.js";
import { paintChrome, telegramLanguage, telegramTheme } from "./telegram.js";

const THEME_KEY = "ht.theme";
const LOCALE_KEY = "ht.locale";

export const state = {
  user: null,
  config: null,
  theme: "light",
  locale: "fa",
  route: "today",
  todayHistory: false,
  progress: null,
  assignments: null,
  assignmentsPast: null,
  counts: null,
  countsPast: null,
  groups: null,
  selectedGroupId: null,
  report: null,
  reviewQueue: null,
  reviewQueueGroupId: null,
  reviewGroups: null,
  reviewGroupId: null,
  reviewPendingTotal: null,
  updatedAt: {},
};

function readStored(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
  }
}

export function resolveTheme(user) {
  return user?.theme || readStored(THEME_KEY) || telegramTheme() || "light";
}

export function resolveLocale(user, fallback = "fa") {
  return user?.locale || readStored(LOCALE_KEY) || telegramLanguage() || fallback;
}

// Only explicit theme choices persist so Telegram can change guessed themes later
export function applyTheme(theme, persist = true) {
  state.theme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = state.theme;
  paintChrome(state.theme);
  if (persist) writeStored(THEME_KEY, state.theme);
  return state.theme;
}

export function applyLocale(locale, persist = true) {
  state.locale = setLocale(locale);
  if (persist) writeStored(LOCALE_KEY, state.locale);
  return state.locale;
}

export async function savePreference(prefs) {
  if (prefs.theme) applyTheme(prefs.theme);
  if (prefs.locale) applyLocale(prefs.locale);
  try {
    const data = await api.preferences(prefs);
    if (data?.user) state.user = data.user;
  } catch {
  }
}

export function invalidate(...keys) {
  for (const key of keys) {
    state[key] = null;
    delete state.updatedAt[key];
  }
  if (keys.some((k) => k.startsWith("assignments"))) {
    state.counts = null;
    state.countsPast = null;
    delete state.updatedAt.counts;
    delete state.updatedAt.countsPast;
    state.progress = null;
    delete state.updatedAt.progress;
  }
  if (keys.includes("reviewQueue")) {
    state.reviewPendingTotal = null;
    state.reviewGroups = null;
    state.reviewQueueGroupId = null;
    delete state.updatedAt.reviewQueue;
  }
}

export function markUpdated(key, at = Date.now()) {
  state.updatedAt[key] = at;
}

// The render callback avoids an import cycle
let rerenderFn = null;

export function setRerender(handler) {
  rerenderFn = handler;
}

export function rerender(options) {
  if (rerenderFn) rerenderFn(options ?? { reload: true });
}

export function navigate(route) {
  if (route !== "groupAssignments") state.selectedGroupId = null;
  if (route !== "reviewGroup") {
    state.reviewGroupId = null;
    state.reviewQueue = null;
    state.reviewQueueGroupId = null;
  }
  state.route = route;
  rerender({ reload: true });
}
