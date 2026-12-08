// Telegram rejects unsupported HTML tags with a 400 response

import test from "node:test";
import assert from "node:assert/strict";

import { MESSAGES } from "../tgcloud/lib/services/locale.js";
import { GROUP_COMMANDS, MEMBER_COMMANDS, MENU_BUTTON_TEXT, TEACHER_COMMANDS } from "../tgcloud/lib/bot/commands.js";
import { buildGroupAnnouncement } from "../tgcloud/lib/services/broadcast.js";
import * as texts from "../tgcloud/lib/bot/texts_fa.js";
import * as textsEn from "../tgcloud/lib/bot/texts_en.js";

const ALLOWED = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "ins",
  "s",
  "strike",
  "del",
  "span",
  "tg-spoiler",
  "a",
  "code",
  "pre",
  "blockquote",
]);

function collect(value, path, found) {
  if (typeof value === "string") {
    for (const match of value.matchAll(/<\/?([a-zA-Z0-9_-]+)/g)) {
      found.push({ path, tag: match[1] });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collect(item, `${path}[${index}]`, found));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      collect(item, `${path}.${key}`, found);
    }
  }
}

test("every bot message uses only html tags that telegram understands", () => {
  const found = [];
  collect(MESSAGES, "MESSAGES", found);
  collect(texts, "texts.fa", found);
  collect(textsEn, "texts.en", found);

  const bad = found.filter((entry) => !ALLOWED.has(entry.tag.toLowerCase()));
  assert.deepEqual(bad, [], `unsupported html tags: ${JSON.stringify(bad)}`);
});

test("the two text tables have the same names so the locale can swap them", () => {
  const fa = Object.keys(texts).filter((key) => key !== "default").sort();
  const en = Object.keys(textsEn).filter((key) => key !== "default").sort();
  assert.deepEqual(en, fa);
});

test("the locale tables have the same keys in both languages", () => {
  const fa = Object.keys(MESSAGES.fa).sort();
  const en = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(en, fa);
});

for (const [name, table] of [
  ["fa", texts],
  ["en", textsEn],
]) {
  test(`the private help of a teacher hides the student commands (${name})`, () => {
    const lines = table.helpPrivateLines(true).join("\n");
    assert.ok(lines.includes("/status"), "the teacher must see /status");
    assert.ok(!lines.includes("/today"), "a teacher has no assignments of their own");
    assert.ok(!lines.includes("/mytasks"), "a teacher has no assignments of their own");
  });

  test(`the private help of a student hides the teacher command (${name})`, () => {
    const lines = table.helpPrivateLines(false).join("\n");
    assert.ok(lines.includes("/today"), "the student must see /today");
    assert.ok(lines.includes("/mytasks"), "the student must see /mytasks");
    assert.ok(!lines.includes("/status"), "the group status is for teachers");
  });

  test(`the first start is a short guide and points to the full help (${name})`, () => {
    for (const lines of [table.startLines(true), table.startLines(false)]) {
      assert.equal(lines.length, 3, "the first guide must have three lines");
      assert.ok(lines.join("\n").includes("/help"), "the full help is not linked");
      assert.ok(!lines.join("\n").includes("/today"), "the short guide must not list commands");
      assert.ok(!lines.join("\n").includes("/mytasks"), "the short guide must not list commands");
      assert.ok(!lines.join("\n").includes("/status"), "the short guide must not list commands");
    }
  });

  test(`the whoami text drops the chat id in a private chat (${name})`, () => {
    const privateLines = table.whoamiLines(42, 42, "private", 7, false).join("\n");
    assert.ok(privateLines.includes("user_id"), "the user id must stay");
    assert.ok(!privateLines.includes("chat_id"), "the chat id is a duplicate in a private chat");

    const groupLines = table.whoamiLines(42, -100, "supergroup", 7, false).join("\n");
    assert.ok(groupLines.includes("chat_id"), "the group chat id is useful");
  });

  test(`the assignment title prompt has no empty line after the group name (${name})`, () => {
    const lines = table.groupChosenLines("تست");
    assert.ok(!lines.includes(""), "there is an empty line between the group and the prompt");
    assert.equal(lines.length, 2);
    assert.ok(lines[0].includes("تست"));
  });
}

test("the exported text functions keep the same signatures in both languages", () => {
  for (const key of Object.keys(texts)) {
    assert.equal(typeof textsEn[key], typeof texts[key], `the kind of ${key} is different`);
    if (typeof texts[key] !== "function") continue;
    assert.equal(textsEn[key].length, texts[key].length, `the signature of ${key} is different`);
  }
});

test("every registered command is listed with its purpose in the matching help", () => {
  const cases = [
    [MEMBER_COMMANDS, texts.helpPrivateLines(false), textsEn.helpPrivateLines(false)],
    [TEACHER_COMMANDS, texts.helpPrivateLines(true), textsEn.helpPrivateLines(true)],
    [GROUP_COMMANDS, texts.HELP_GROUP_LINES, textsEn.HELP_GROUP_LINES],
  ];

  for (const [commands, faLines, enLines] of cases) {
    const fa = faLines.join("\n");
    const en = enLines.join("\n");
    for (const item of commands) {
      assert.ok(item.description.trim(), `${item.command} has no menu description`);
      assert.ok(fa.includes(`<code>/${item.command}</code>`), `${item.command} is missing from the Persian help`);
      assert.ok(en.includes(`<code>/${item.command}</code>`), `${item.command} is missing from the English help`);
    }
  }
});

test("the rewritten assignment, exam, review, delete, and admin messages explain the next action", () => {
  const faSend = [...texts.sendPickHeaderLines(), ...texts.assignmentChosenLines("تمرین")].join("\n");
  assert.ok(faSend.includes("انتخاب کنید"));
  assert.ok(faSend.includes("<code>/cancel</code>"));

  const faExam = texts.submissionReviewedLines("خلاصه").join("\n");
  assert.ok(faExam.includes("بررسی اولیهٔ تکلیف انجام شد"));
  assert.ok(faExam.includes("امتحان را بگیرید یا آن را رد کنید"));

  const faReview = texts.reviewGroupMenuLines(3).join("\n");
  assert.ok(faReview.includes("3 تکلیف در انتظار بررسی"));
  assert.ok(faReview.includes("گروه موردنظر را انتخاب کنید"));

  const faDelete = texts.deleteMenuLines({ itemCount: 4, approvedCount: 1 }).join("\n");
  assert.ok(faDelete.includes("تعداد موارد: 4"));
  assert.ok(faDelete.includes("برگشت‌پذیر نیست"));
  assert.ok(faDelete.includes("روش حذف را انتخاب کنید"));

  const faAdmins = texts.ADMINS_NO_GROUPS_LINES.join("\n");
  assert.ok(faAdmins.includes("مدیریت معلم‌ها"));
  assert.ok(faAdmins.includes("<code>/add_member</code>"));

  const enSend = [...textsEn.sendPickHeaderLines(), ...textsEn.assignmentChosenLines("Practice")].join("\n");
  assert.ok(enSend.includes("Choose the assignment"));
  assert.ok(enSend.includes("<code>/cancel</code>"));

  const enExam = textsEn.submissionReviewedLines("Summary").join("\n");
  assert.ok(enExam.includes("Initial assignment review completed"));
  assert.ok(enExam.includes("take the quiz or skip it"));

  const enReview = textsEn.reviewGroupMenuLines(3).join("\n");
  assert.ok(enReview.includes("3 assignments waiting for review"));
  assert.ok(enReview.includes("Choose the group"));

  const enDelete = textsEn.deleteMenuLines({ itemCount: 4, approvedCount: 1 }).join("\n");
  assert.ok(enDelete.includes("Items: 4"));
  assert.ok(enDelete.includes("cannot be undone"));
  assert.ok(enDelete.includes("Choose a deletion method"));

  const enAdmins = textsEn.ADMINS_NO_GROUPS_LINES.join("\n");
  assert.ok(enAdmins.includes("manage teachers"));
  assert.ok(enAdmins.includes("<code>/add_member</code>"));
});

test("dynamic bot text escapes user supplied names and titles", () => {
  for (const table of [texts, textsEn]) {
    const role = table.setRolePickLine("<name> & test");
    assert.ok(role.includes("&" + "amp;"));
    assert.ok(!role.includes("<name>"));

    const assignment = table.assignmentChosenLines("<title> & test").join("\n");
    assert.ok(assignment.includes("&" + "amp;"));
    assert.ok(!assignment.includes("<title>"));
  }
});

test("the Mini App button says Open and the old Persian label is gone", () => {
  assert.equal(MENU_BUTTON_TEXT, "Open");
  assert.equal(texts.BTN_OPEN_APP, "Open");
  assert.equal(textsEn.BTN_OPEN_APP, "Open");

  const announcement = buildGroupAnnouncement({
    title: "تکلیف",
    description: null,
    starts_on: "2026-10-29",
    ends_on: "2026-10-31",
    reminder_slots: "morning",
  });
  assert.ok(announcement.includes("«Open»"), announcement);
  assert.equal(announcement.includes("برنامه"), false, announcement);

  for (const table of [texts, textsEn]) {
    for (const [key, value] of Object.entries(table)) {
      if (typeof value === "function") continue;
      const parts = Array.isArray(value) ? value : [value];
      for (const part of parts) {
        if (typeof part !== "string") continue;
        assert.equal(part.includes("برنامه"), false, `${key} still says برنامه`);
      }
    }
  }
});

test("the Persian JLPT labels match the canonical bands", () => {
  assert.equal(texts.levelLabel("n5"), "مقدماتی (N5)");
  assert.equal(texts.levelLabel("n4"), "پایه (N4)");
  assert.equal(texts.levelLabel("n3"), "متوسط (N3)");
  assert.equal(texts.levelLabel("n2"), "پیشرفته (N2)");
  assert.equal(texts.levelLabel("n1"), "بسیار پیشرفته (N1)");
});

test("the vocab example is on its own line", () => {
  for (const locale of ["fa", "en"]) {
    const lines = MESSAGES[locale].vocab_add_usage.split("\n");
    const index = lines.findIndex((line) => line.includes("/vocab_add 学校"));
    assert.ok(index > 0, `the example is missing (${locale})`);
    assert.ok(
      !lines[index - 1].includes("/vocab_add 学校"),
      `the example shares a line with something else (${locale})`,
    );
  }
});
