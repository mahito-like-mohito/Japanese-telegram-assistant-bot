
import { t } from "./i18n/index.js";

// Telegram can finish loading after module execution starts
function getTg() {
  return globalThis.Telegram?.WebApp ?? globalThis.window?.Telegram?.WebApp ?? null;
}

export const isTelegram = Boolean(getTg()?.initData);

export function serverlessBridge() {
  const host = typeof window !== "undefined" ? window : globalThis;
  const bridge = host?.Telegram?.WebApp?.Serverless;
  return typeof bridge?.call === "function" ? bridge : null;
}

export function initData() {
  return getTg()?.initData ?? "";
}

export function telegramTheme() {
  const scheme = getTg()?.colorScheme;
  return scheme === "dark" || scheme === "light" ? scheme : null;
}

export function telegramLanguage() {
  const code = getTg()?.initDataUnsafe?.user?.language_code;
  if (!code) return null;
  return code.toLowerCase().startsWith("fa") ? "fa" : "en";
}

export function ready() {
  getTg()?.ready?.();
  getTg()?.expand?.();
  getTg()?.disableVerticalSwipes?.();
}

// Closing confirmation is enabled only during uploads and exams
export function closingConfirmation(enabled) {
  const tg = getTg();
  if (!tg) return;
  try {
    if (enabled) tg.enableClosingConfirmation?.();
    else tg.disableClosingConfirmation?.();
  } catch {
  // Older Telegram versions may lack these methods
  }
}

export function paintChrome(theme) {
  const color = theme === "dark" ? "#171717" : "#faf9f4";
  try {
    getTg()?.setHeaderColor?.(color);
    getTg()?.setBackgroundColor?.(color);
  } catch {
  // Older Telegram versions may lack these methods
  }
}

export function haptic(kind = "light") {
  const haptics = getTg()?.HapticFeedback;
  if (!haptics) return;
  try {
    if (kind === "success" || kind === "error" || kind === "warning") {
      haptics.notificationOccurred(kind);
    } else {
      haptics.impactOccurred(kind);
    }
  } catch {
  }
}

export function onThemeChange(handler) {
  getTg()?.onEvent?.("themeChanged", handler);
}

// Telegram handles document viewing and the call has no effect outside Telegram
export function openTelegramLink(url) {
  const tg = getTg();
  if (!tg || !url) return false;
  try {
    if (typeof tg.openTelegramLink !== "function") return false;
    tg.openTelegramLink(url);
    return true;
  } catch {
    return false;
  }
}

export function botStartLink(botUsername, payload) {
  const username = String(botUsername ?? "").trim().replace(/^@/, "");
  const value = String(payload ?? "").trim();
  if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) return null;
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  return `https://t.me/${username}?start=${encodeURIComponent(value)}`;
}

export function backButton(visible, handler) {
  const button = getTg()?.BackButton;
  if (!button) return;
  if (visible) {
    if (handler) button.onClick(handler);
    button.show();
  } else {
    button.hide();
  }
}

// Catching bridge failures prevents pending promises
export function confirmDialog(message) {
  return new Promise((resolve) => {
    const tg = getTg();
    if (tg?.showConfirm) {
      try {
        tg.showConfirm(message, (ok) => resolve(Boolean(ok)));
        return;
      } catch {
      // The in app dialog covers unsupported Telegram versions
      }
    }
    resolve(domConfirm(message));
  });
}

function domConfirm(message) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const dialog = document.createElement("div");
    dialog.className = "sheet sheet--center";

    const scrim = document.createElement("div");
    scrim.className = "sheet__scrim";

    const panel = document.createElement("div");
    panel.className = "sheet__panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.style.maxWidth = "340px";

    const text = document.createElement("p");
    text.className = "card__text";
    text.style.margin = "0 0 16px";
    text.textContent = message;

    const row = document.createElement("div");
    row.className = "btn-row";
    row.style.marginTop = "16px";

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn";
    okBtn.textContent = t("app.confirm");

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "btn btn--ghost";
    noBtn.textContent = t("app.cancel");

    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      dialog.remove();
      document.removeEventListener("keydown", onKey);
      // Duck typing avoids DOM classes in test environments
      if (opener && typeof opener.focus === "function") opener.focus({ preventScroll: true });
      resolve(ok);
    };
    const onKey = (event) => {
      if (event.key === "Escape") done(false);
    };
    scrim.addEventListener("click", () => done(false));
    okBtn.addEventListener("click", () => done(true));
    noBtn.addEventListener("click", () => done(false));
    document.addEventListener("keydown", onKey);

    row.append(okBtn, noBtn);
    panel.append(text, row);
    dialog.append(scrim, panel);
    document.body.append(dialog);
    okBtn.focus({ preventScroll: true });
  });
}
