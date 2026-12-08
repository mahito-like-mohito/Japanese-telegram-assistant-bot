import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { installDom } from "./helpers/dom.js";

const { document, body } = installDom();
void document;
void body;

const css = readFileSync(
  new URL("../webapp/static/styles.css", import.meta.url),
  "utf-8",
);

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function luminance([r, g, b]) {
  const channels = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = luminance(hexToRgb(hexA));
  const l2 = luminance(hexToRgb(hexB));
  const [light, dark] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (light + 0.05) / (dark + 0.05);
}

function token(name) {
  const match = css.match(new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*(#[0-9a-fA-F]{3,8})`));
  assert.ok(match, `token ${name} missing`);
  return match[1].toLowerCase();
}

test("design tokens: آبی تلگرام در تم روشن", () => {
  assert.equal(token("--accent"), "#1e77c1", "accent روشن باید آبی تلگرام باشد");
  assert.equal(token("--bg"), "#f8fafc");
  assert.equal(token("--surface"), "#ffffff");
  assert.equal(token("--ink"), "#0f172a");
  assert.equal(token("--line"), "#e2e8f0");
  assert.equal(token("--accent-soft"), "#e8f3fe");
  assert.ok(css.includes("--accent-hover"), "hover token missing");
  assert.ok(css.includes("--accent-press"), "press token missing");
  assert.ok(css.includes("--ok-soft"), "ok-soft missing");
  assert.ok(css.includes("--warn-soft"), "warn-soft missing");
});

test("design tokens: تم تیره آبی روشن تلگرام", () => {
  const darkBlock = css.slice(css.indexOf('[data-theme="dark"]'));
  assert.ok(darkBlock.includes("--accent: #2aabee"), "dark accent باید آبی تلگرام #2AABEE باشد");
  assert.ok(darkBlock.includes("--bg: #0b1220"), "dark bg باید سرمه‌ای عمیق باشد");
  assert.ok(darkBlock.includes("--surface: #0f172a"), "dark surface باید سرمه‌ای باشد");
  assert.ok(darkBlock.includes("--ink: #f1f5f9"), "dark ink باید توسی روشن باشد");
  assert.ok(darkBlock.includes("--accent-ink: #062030"), "dark accent-ink باید تیره باشد");
});

test("design tokens: رنگ‌های قدیمی گرم/سبز لجنی دیگر نیست", () => {
  assert.equal(css.includes("#5d7350"), false, "سبز لجنی قدیمی مانده است");
  assert.equal(css.includes("#faf9f4"), false, "کاغذ وشی قدیمی مانده است");
  assert.equal(css.includes("#23211c"), false, "جوهر گرم قدیمی مانده است");
});

test("contrast: متن اصلی در هر دو تم روی پس‌زمینه خواناست", () => {
  assert.ok(contrastRatio("#0f172a", "#f8fafc") >= 4.5, `ink/bg روشن ${contrastRatio("#0f172a", "#f8fafc").toFixed(2)}`);
  assert.ok(contrastRatio("#0f172a", "#ffffff") >= 4.5, "ink/surface روشن");
  assert.ok(contrastRatio("#f1f5f9", "#0b1220") >= 4.5, "ink/bg تیره");
  assert.ok(contrastRatio("#f1f5f9", "#0f172a") >= 4.5, "ink/surface تیره");
});

test("contrast: متن روی دکمه اصلی خواناست", () => {
  assert.ok(contrastRatio("#ffffff", "#1e77c1") >= 4.5, `white/accent روشن ${contrastRatio("#ffffff", "#1e77c1").toFixed(2)}`);
  assert.ok(contrastRatio("#062030", "#2aabee") >= 4.5, `dark accent-ink/accent تیره ${contrastRatio("#062030", "#2aabee").toFixed(2)}`);
});

test("contrast: متن فرعی (muted) هنوز روی پس‌زمینه خواناست", () => {
  assert.ok(contrastRatio("#334155", "#ffffff") >= 4.5, "ink-soft روشن");
  assert.ok(contrastRatio("#cbd5e1", "#0f172a") >= 4.5, "ink-soft تیره");
});

test("touch targets حداقلی 44px", () => {
  assert.ok(/\.btn\s*\{[^}]*min-height:\s*48px/.test(css), "دکمه اصلی باید 48px باشد");
  assert.ok(/\.tab\s*\{[^}]*min-height:\s*56px/.test(css), "تب باید 56px باشد");
  assert.ok(/\.cal__day\s*\{[^}]*max-height:\s*44px/.test(css), "روز تقویم باید قابل لمس باشد");
});

test("focus-visible با accent مشخص است", () => {
  assert.ok(/:focus-visible\s*\{[^}]*var\(--accent\)/.test(css), "focus باید accent باشد");
});

test("reduced motion رعایت شده است", () => {
  assert.ok(css.includes("prefers-reduced-motion"), "prefers-reduced-motion missing");
});

test("فونت استعداد لوکال بدون فونت بیرونی", () => {
  assert.ok(css.includes('@font-face'), "font-face missing");
  assert.ok(css.includes("estedad-arabic-var.woff2"), "Estedad arabic missing");
  assert.ok(css.includes("estedad-latin-var.woff2"), "Estedad latin missing");
  assert.equal(css.includes("fonts.googleapis.com"), false, "فونت بیرونی نباید باشد");
  assert.equal(css.includes("@import"), false, "@import بیرونی نباید باشد");
});

for (const selector of [
  ".topbar",
  ".tabbar",
  ".tab",
  ".card",
  ".group-card",
  ".btn",
  ".tag",
  ".meter",
  ".choice",
  ".chip",
  ".field__input",
  ".drop",
  ".check",
  ".quiz__dot",
  ".answer",
  ".quote",
  ".empty",
  ".skeleton",
  ".sheet__panel",
  ".toast",
  ".rows",
  ".cal__day",
  ".stages",
  ".summary",
  ".student",
  ".metric",
  ".stats",
  ".stat",
  ".file-chip",
  ".send-progress",
  ".pill",
]) {
  test(`component: ${selector} در CSS تعریف شده`, () => {
    assert.ok(css.includes(selector), `${selector} missing`);
  });
}

test("کارت‌ها سایه نرم و هاور دارند", () => {
  assert.ok(/\.card\s*\{[^}]*box-shadow:\s*var\(--shadow\)/.test(css), "کارت باید سایه داشته باشد");
  assert.ok(/button\.card:hover\s*\{[^}]*box-shadow:\s*var\(--shadow-lg\)/.test(css), "هاور کارت باید سایه عمیق‌تر داشته باشد");
});

test("متن بلند کارت به خط بعدی می‌رود و صفحه را افقی نمی‌کند", () => {
  assert.ok(
    /\.card__top\s*>\s*:first-child\s*\{[^}]*min-width:\s*0/.test(css),
    "ستون متن کارت باید min-width: 0 داشته باشد تا کوچک شود",
  );
  assert.ok(
    /\.card__title\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css),
    "عنوان کارت باید کلمهٔ بلند را بشکند",
  );
  assert.ok(
    /\.card__text\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css),
    "توضیح کارت باید کلمهٔ بلند را بشکند",
  );
  assert.ok(
    /html\s*\{[^}]*overflow-x:\s*hidden/.test(css),
    "صفحه نباید افقی اسکرول شود",
  );
});

test("سؤال امتحان: دستور و جملهٔ ژاپنی در دو خط جدا دیده می‌شوند", () => {
  // Instructions and Japanese sentences must stay on separate lines
  assert.ok(
    /\.exam__question\s*\{[^}]*white-space:\s*pre-line/.test(css),
    "شکست‌خط داخل سؤال باید در رابط کاربری دیده شود",
  );
});

test("هر متنی که کاربر یا مدل می‌نویسد داخل کادر خودش می‌ماند", () => {
  // All user and model text must wrap inside its container
  assert.ok(
    /body\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css),
    "body باید overflow-wrap: anywhere داشته باشد تا همهٔ متن‌ها بشکنند",
  );
  assert.ok(
    /\.section__title\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css),
    "نام گروه باید کلمهٔ بلند را بشکند",
  );
});

test("دکمه اصلی hover/press دارد", () => {
  assert.ok(css.includes(".btn:hover"), "btn hover missing");
  assert.ok(css.includes(".btn:active"), "btn active missing");
});

test("tabs: تب فعال پس‌زمینه accent-soft دارد", () => {
  assert.ok(css.includes('.tab[aria-current="page"]'), "tab active missing");
  assert.ok(/\.tab\[aria-current="page"\]\s*\{[^}]*background:\s*var\(--accent-soft\)/.test(css), "تب فعال باید پس‌زمینه نرم داشته باشد");
});

test("تگ‌های وضعیت پس‌زمینه نرم دارند", () => {
  assert.ok(css.includes(".tag--approved"), "tag approved missing");
  assert.ok(css.includes(".tag--in_review"), "tag in_review missing");
  assert.ok(/\.tag--approved\s*\{[^}]*background:\s*var\(--ok-soft\)/.test(css), "tag approved باید ok-soft داشته باشد");
});

test("تقویم: شروع/پایان آبی هستند", () => {
  assert.ok(css.includes(".cal__day.is-start"), "cal start missing");
  assert.ok(/\.cal__day\.is-start\s*,\s*\.cal__day\.is-end\s*\{[^}]*background:\s*var\(--accent\)/.test(css), "شروع/پایان باید accent باشد");
});

test("تقویم فارسی: نام روزهای هفته در یک خط و بدون شکستن حروف می‌ماند", () => {
  assert.match(css, /\.cal__grid\s*\{[^}]*grid-template-columns:\s*repeat\(7, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.cal__head\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.cal__head\s*\{[^}]*overflow-wrap:\s*normal/);
  assert.match(css, /html\[lang="fa"\] \.cal__head\s*\{[^}]*font-size:\s*clamp\(/);
});

test("تقویم: علامت ماه قبل و بعد با تغییر جهت صفحه جابه‌جا نمی‌شود", () => {
  assert.match(css, /\.cal__nav::before\s*\{[^}]*content:\s*"<"/, "ماه قبل باید علامت < داشته باشد");
  assert.match(css, /\.cal__nav--next::before\s*\{[^}]*content:\s*">"/, "ماه بعد باید علامت > داشته باشد");
  assert.doesNotMatch(css, /\[dir=["']rtl["']\]\s+\.cal__nav/, "علامت تقویم نباید با جهت صفحه برعکس شود");
});

test("stats: عددها accent و پررنگ هستند", () => {
  assert.ok(/\.stat__value\s*\{[^}]*color:\s*var\(--accent\)/.test(css), "stat value باید accent باشد");
  assert.ok(/\.stat__value\s*\{[^}]*font-weight:\s*800/.test(css), "stat value باید 800 باشد");
});

test("chip انتخاب‌شده آبی توپر است (نه نرم)", () => {
  assert.ok(/\.chip\[aria-pressed="true"\]\s*\{[^}]*background:\s*var\(--accent\)/.test(css), "chip منتخب باید accent توپر باشد");
});

for (const [file, key] of [
  ["today", "today"],
  ["vocab", "vocab"],
  ["groups", "groups"],
  ["groupAssignments", "groupAssignments"],
  ["create", "create"],
  ["review", "review"],
  ["report", "report"],
  ["settings", "settings"],
]) {
  test(`view ${file}: render و meta دارند`, async () => {
    const mod = await import(`../webapp/static/js/views/${file}.js`);
    assert.equal(typeof mod.render, "function", `${file}.render missing`);
    assert.equal(mod.meta?.key, key, `${file}.meta.key wrong`);
  });
}

for (const [file, fn] of [
  ["submit", "openSubmit"],
  ["exam", "openExam"],
  ["deletion", "openDelete"],
]) {
  test(`flow ${file}: ${fn} دارد`, async () => {
    const mod = await import(`../webapp/static/js/flows/${file}.js`);
    assert.equal(typeof mod[fn], "function", `${file}.${fn} missing`);
  });
}

test("i18n: fa و en هر دو بارگذاری می‌شوند", async () => {
  const { setLocale, t } = await import("../webapp/static/js/i18n/index.js");
  setLocale("fa");
  assert.ok(t("app.name").length > 0, "fa app.name missing");
  setLocale("en");
  assert.ok(t("app.name").length > 0, "en app.name missing");
});

test("privacy: memberLabel هرگز شناسه عددی لو نمی‌دهد", async () => {
  const { memberLabel } = await import("../tgcloud/lib/presenters.js");
  assert.equal(memberLabel({ username: "student", first_name: "علی" }), "علی", "باید نام را بدهد");
  assert.equal(memberLabel({ username: "student", first_name: null }), "@student", "باید @username بدهد");
  assert.equal(memberLabel({ username: null, first_name: null, telegram_id: 12345 }), "دانش‌آموز", "باید placeholder بدهد نه ID");
  assert.equal(memberLabel(null), "—");
  for (const label of [
    memberLabel({ username: "a", first_name: "ب" }),
    memberLabel({ username: "a" }),
    memberLabel({ telegram_id: 99999 }),
  ]) {
    assert.equal(/\d{4,}/.test(label), false, `ID عددی در برچسب دیده شد: ${label}`);
  }
});

test("privacy: هیچ fallback به chat_id/ID عددی در ویوها نیست", () => {
  for (const file of ["groups", "groupAssignments", "create", "report"]) {
    const src = readFileSync(
      new URL(`../webapp/static/js/views/${file}.js`, import.meta.url),
      "utf-8",
    );
    assert.equal(src.includes("String(group.chat_id)"), false, `${file} هنوز chat_id را نشان می‌دهد`);
    assert.equal(src.includes("String(currentGroup)"), false, `${file} هنوز group id را نشان می‌دهد`);
    assert.equal(src.includes("user.telegram_id"), false, `${file} هنوز telegram_id را نشان می‌دهد`);
  }
  const settings = readFileSync(
    new URL("../webapp/static/js/views/settings.js", import.meta.url),
    "utf-8",
  );
  assert.equal(settings.includes("telegram_id"), false, "settings هنوز telegram_id نشان می‌دهد");
  assert.equal(settings.includes("settings.telegramId"), false, "settings هنوز ردیف ID دارد");
});

test("structure: report گروه‌بندی اول، مرتب داخل گروه (سربرگ تکراری ندارد)", () => {
  const src = readFileSync(
    new URL("../webapp/static/js/views/report.js", import.meta.url),
    "utf-8",
  );
  assert.ok(src.includes("grouped = new Map()"), "grouping map missing");
  assert.ok(src.includes("groupOrder"), "group order missing");
  assert.ok(src.includes("sortRows(groupRows)"), "sort within group missing");
});

test("structure: vocab ضد مسابقه (request token) دارد", () => {
  const src = readFileSync(
    new URL("../webapp/static/js/views/vocab.js", import.meta.url),
    "utf-8",
  );
  assert.ok(src.includes("vocabToken"), "vocabToken missing");
  assert.ok(src.includes("token !== vocabToken"), "stale guard missing");
});

test("structure: section head حرفه‌ای است", () => {
  assert.ok(/\.section__title\s*\{[^}]*font-weight:\s*800/.test(css), "section title باید 800 باشد");
});

test("students: کارت فقط نام + نمره است — بدون آواتار و @username", () => {
  const src = readFileSync(
    new URL("../webapp/static/js/views/report.js", import.meta.url),
    "utf-8",
  );
  assert.equal(src.includes("student__handle"), false, "handle هنوز در report هست");
  assert.equal(src.includes("el(\"div.student__ident\""), false, "ident هنوز در report هست");
  assert.equal(src.includes('el("span.avatar"'), false, "avatar نباید باشد");
  assert.ok(src.includes('el("h3.student__name"'), "name missing");
  assert.ok(src.includes("student__score"), "score missing");
});
