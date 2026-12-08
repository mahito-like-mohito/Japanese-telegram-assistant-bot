import { ApiError, api } from "./api.js";
import { append, clear, el, icon, ICONS } from "./dom.js";
import { errorText, num, t } from "./i18n/index.js";
import { isOnline, onOnlineChange, setOnline } from "./net.js";
import {
  applyLocale,
  applyTheme,
  resolveLocale,
  resolveTheme,
  savePreference,
  setRerender,
  state,
} from "./store.js";
import {
  backButton,
  haptic,
  onThemeChange,
  paintChrome,
  ready,
} from "./telegram.js";
import { closeSheet, errorState, initSheet, isSheetOpen } from "./ui.js";
import * as createView from "./views/create.js";
import * as groupAssignmentsView from "./views/groupAssignments.js";
import * as groupsView from "./views/groups.js";
import * as reportView from "./views/report.js";
import * as reviewView from "./views/review.js";
import * as settingsView from "./views/settings.js";
import * as todayView from "./views/today.js";
import * as vocabView from "./views/vocab.js";

const VIEWS = {
  today: todayView,
  vocab: vocabView,
  groups: groupsView,
  groupAssignments: groupAssignmentsView,
  create: createView,
  review: reviewView,
  reviewGroup: {
    meta: reviewView.groupMeta,
    render: reviewView.renderGroup,
  },
  report: reportView,
  settings: settingsView,
};

const TABS = [
  { key: "today", labelKey: "nav.today", glyph: ICONS.today, studentOnly: true },
  { key: "vocab", labelKey: "nav.vocab", glyph: ICONS.vocab },
  { key: "groups", labelKey: "nav.groups", glyph: ICONS.groups },
  { key: "create", labelKey: "nav.create", glyph: ICONS.create, teacherOnly: true },
  { key: "review", labelKey: "nav.review", glyph: ICONS.review, teacherOnly: true },
  { key: "report", labelKey: "nav.report", glyph: ICONS.report, teacherOnly: true },
  { key: "settings", labelKey: "nav.settings", glyph: ICONS.settings },
];

const dom = {};

function visibleTabs() {
  const teacher = Boolean(state.user?.is_teacher);
  return TABS.filter(
    (tab) => (!tab.teacherOnly || teacher) && (!tab.studentOnly || !teacher),
  );
}

function defaultRoute() {
  return state.user?.is_teacher ? "groups" : "today";
}

function buildTabs() {
  clear(dom.tabbar);
  const activeRoute =
    state.route === "groupAssignments"
      ? "groups"
      : state.route === "reviewGroup"
        ? "review"
        : state.route;
  for (const tab of visibleTabs()) {
    const button = el(
      "button.tab",
      {
        type: "button",
        "aria-current": activeRoute === tab.key ? "page" : null,
        onclick: () => go(tab.key),
      },
      [
        el("span.tab__glyph", null, icon(tab.glyph)),
        el("span.tab__label", { text: t(tab.labelKey) }),
      ],
    );
    if (tab.key === "review" && state.reviewPendingTotal) {
      button.append(el("span.tab__dot", { text: num(state.reviewPendingTotal) }));
    }
    dom.tabbar.append(button);
  }
}

function paintHeader() {
  const view = VIEWS[state.route] ?? VIEWS[defaultRoute()];
  dom.eyebrow.textContent = t(view.meta.eyebrowKey);
  dom.eyebrow.hidden = !dom.eyebrow.textContent;
  const title =
    typeof view.meta.title === "function"
      ? view.meta.title()
      : (view.meta.title ?? t(view.meta.titleKey));
  dom.title.textContent = title;
  dom.langToggle.textContent = state.locale === "fa" ? "EN" : "فا";
  dom.themeGlyph.replaceChildren(icon(state.theme === "dark" ? ICONS.sun : ICONS.moon));
  document.title = t("app.name");
  dom.tabbar.setAttribute("aria-label", t("app.navLabel"));
  dom.sheetClose?.setAttribute("aria-label", t("app.close"));
  paintNetbar();
}

function paintNetbar() {
  const bar = dom.netbar;
  if (!bar) return;
  const offline = !isOnline();
  bar.textContent = offline ? t("app.offline") : "";
  bar.hidden = !offline;
}

const scrollMemory = new Map();
let paintedRoute = null;

function readScroll() {
  return globalThis.scrollY ?? 0;
}

function writeScroll(top) {
  globalThis.scrollTo?.({ top });
}

let renderToken = 0;

async function draw(options = {}) {
  const token = ++renderToken;
  if (state.user?.is_teacher && state.route === "today") {
    state.route = "groups";
  }
  const route = state.route;
  const view = VIEWS[route] ?? VIEWS[defaultRoute()];

  if (paintedRoute && paintedRoute !== route) {
    scrollMemory.set(paintedRoute, readScroll());
  }
  const sameRoute = paintedRoute === route;
  const target = sameRoute ? readScroll() : (scrollMemory.get(route) ?? 0);

  paintHeader();
  buildTabs();

  // Detached renders commit only when still newest so slow responses cannot replace newer views
  const stage = document.createElement("div");
  const rendering = view.render(stage, options);
  dom.view.replaceChildren(stage);

  try {
    await rendering;
  } catch (error) {
    console.error("render failed", error);
    if (token !== renderToken) return;
    dom.view.replaceChildren();
    append(dom.view, errorState(t("app.error"), () => draw(options)));
    return;
  }

  if (token !== renderToken) return;
  if (stage.parentNode !== dom.view) dom.view.replaceChildren(stage);

  buildTabs();
  paintedRoute = route;
  writeScroll(target);
}

function go(route) {
  if (!VIEWS[route]) return;
  if (route !== "groupAssignments") state.selectedGroupId = null;
  if (route !== "reviewGroup") {
    state.reviewGroupId = null;
    state.reviewQueue = null;
    state.reviewQueueGroupId = null;
  }
  if (state.route === route) {
    draw({ reload: true });
    return;
  }
  scrollMemory.set(state.route, readScroll());
  state.route = route;
  haptic("light");
  draw();
}

function wireChrome() {
  dom.langToggle.addEventListener("click", () => {
    const locale = state.locale === "fa" ? "en" : "fa";
    applyLocale(locale);
    draw();
    savePreference({ locale });
  });

  dom.themeToggle.addEventListener("click", () => {
    const theme = state.theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    paintHeader();
    savePreference({ theme });
  });

  const onBack = () => {
    if (isSheetOpen()) closeSheet();
    backButton(false);
  };
  const observer = new MutationObserver(() => {
    backButton(isSheetOpen(), onBack);
  });
  const sheet = document.getElementById("sheet");
  if (sheet) observer.observe(sheet, { attributes: true, attributeFilter: ["hidden"] });

  onThemeChange(() => {
    if (state.user?.theme) return;
    applyTheme(resolveTheme(null), false);
    paintHeader();
  });

  onOnlineChange(paintNetbar);
  globalThis.addEventListener?.("online", () => setOnline(true));
  globalThis.addEventListener?.("offline", () => setOnline(false));
}

function fail(message) {
  dom.bootText.textContent = message;
  dom.bootMark.style.animation = "none";
  dom.bootMark.style.borderTopColor = "var(--line-strong)";
}

async function boot() {
  dom.boot = document.getElementById("boot");
  dom.bootText = document.getElementById("boot-text");
  dom.bootMark = dom.boot.querySelector(".boot__mark");
  dom.shell = document.getElementById("shell");
  dom.view = document.getElementById("view");
  dom.tabbar = document.getElementById("tabbar");
  dom.title = document.getElementById("topbar-title");
  dom.eyebrow = document.getElementById("topbar-eyebrow");
  dom.langToggle = document.getElementById("lang-toggle");
  dom.themeToggle = document.getElementById("theme-toggle");
  dom.themeGlyph = document.getElementById("theme-glyph");
  dom.netbar = document.getElementById("netbar");
  dom.sheetClose = document.getElementById("sheet-close");

  ready();
  initSheet();
  setRerender((options) => draw(options));
  setOnline(globalThis.navigator?.onLine !== false);
  paintNetbar();

  applyLocale(resolveLocale(null), false);
  applyTheme(resolveTheme(null), false);
  paintChrome(state.theme);
  dom.bootText.textContent = t("app.loading");

  let data;
  try {
    data = await api.me();
    state.user = data.user;
    state.progress = data.progress ?? null;
    state.config = data.config;
  } catch (error) {
    const message = error instanceof ApiError ? errorText(error.code) : t("err.network");
    fail(message);
    return;
  }

  const effectiveLocale = resolveLocale(state.user, state.config?.default_locale || "fa");
  applyLocale(effectiveLocale, Boolean(state.user?.locale));
  applyTheme(resolveTheme(state.user), Boolean(state.user?.theme));

  // Effective locale persists without blocking startup when no preference exists
  if (!state.user?.locale) void savePreference({ locale: effectiveLocale });

  dom.boot.hidden = true;
  dom.shell.hidden = false;
  wireChrome();
  await draw();

  // Accepted AI jobs resume through idempotent backend actions
  void (async () => {
    for (const job of data.pending_ai ?? []) {
      if (!job?.assignment_id || !job?.upload_id) continue;
      try {
        await api.resumeSubmissionAi(job.assignment_id, job.upload_id);
      } catch {
        // A later Mini App open can retry the interrupted job
      }
    }
  })();

  if (state.user?.is_teacher) {
    api
      .reviewQueue(null, { summaryOnly: true })
      .then((data) => {
        // Mixed group boot data is not cached for a single group page
        state.reviewQueue = null;
        state.reviewQueueGroupId = null;
        if (Array.isArray(data.groups)) state.reviewGroups = data.groups;
        if (typeof data.pending_total === "number") {
          state.reviewPendingTotal = data.pending_total;
        } else {
          state.reviewPendingTotal = data.items?.length ?? 0;
        }
        buildTabs();
      })
      .catch(() => {
      });
  }
}

boot();
