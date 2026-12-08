
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock } from "sdk";

import * as schema from "../tgcloud/schema.js";
import { getOrCreateUser, setPreferences } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { scheduleReminder } from "../tgcloud/lib/repo/reminders.js";
import { resetSettingsCache } from "../tgcloud/lib/config.js";
import { questionLines } from "../tgcloud/lib/services/exam.js";
import { labelFor } from "../tgcloud/lib/services/submission_status.js";
import { roleLabel } from "../tgcloud/lib/services/roles.js";
import { labels } from "../tgcloud/lib/services/reminder_slots.js";
import { reminderType } from "../tgcloud/lib/services/reminder_slots.js";
import { formatRange, DateRange } from "../tgcloud/lib/services/schedule_window.js";
import { runDueWork } from "../tgcloud/lib/bot/tick.js";
import { setTextsLocale, texts } from "../tgcloud/lib/bot/texts.js";
import * as keyboards from "../tgcloud/lib/bot/keyboards.js";
import messageHandler from "../tgcloud/handlers/message.js";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  resetApiMock();
  return database;
}

function activeWindow(daysAhead = 3) {
  const now = Date.now();
  const start = new Date(now - 86400000);
  const due = new Date(now + daysAhead * 86400000);
  return {
    startsOn: start.toISOString().slice(0, 10),
    endsOn: due.toISOString().slice(0, 10),
    dueAt: due.toISOString(),
  };
}

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین صفحه ۳",
    description: "صفحهٔ سوم کتاب",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  return { teacher, group, assignment };
}

function minutesAgo(minutes = 1) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

test("the status labels follow the language of the user", () => {
  assert.equal(labelFor("approved", "fa"), "تأیید شده");
  assert.equal(labelFor("approved", "en"), "Approved");
  assert.equal(labelFor(null, "fa"), "تحویل نشده");
  assert.equal(labelFor(null, "en"), "Not submitted");
});

test("the role labels follow the language of the user", () => {
  assert.equal(roleLabel("admin", "fa"), "معلم");
  assert.equal(roleLabel("admin", "en"), "Teacher");
  assert.equal(roleLabel("member", "en"), "Student");
});

test("the reminder times and the date range follow the language of the user", () => {
  assert.equal(labels(["morning", "evening"], "fa"), "صبح، شب");
  assert.equal(labels(["morning", "evening"], "en"), "Morning, Evening");

  const range = new DateRange("2026-10-29", "2026-10-31");
  assert.equal(formatRange(range, "fa"), "اکتبر — از روز 29 تا روز 31");
  assert.equal(formatRange(range, "en"), "October — day 29 to day 31");
});

test("the exam question follows the language of the student", () => {
  const quiz = { order_index: 0, question: "Choose the right form", options: ["a", "b"] };
  const persian = questionLines(quiz, 3, "fa");
  assert.ok(persian[0].includes("سؤال ۱ از ۳"), persian[0]);
  assert.ok(persian.includes("گزینهٔ درست را انتخاب کنید:"), persian.join(" | "));

  const english = questionLines(quiz, 3, "en");
  assert.ok(english[0].includes("Question 1 of 3"), english[0]);
  assert.ok(english.includes("Pick the right option:"), english.join(" | "));
});

test("the keyboard labels follow the current language", () => {
  try {
    setTextsLocale("en");
    const slots = keyboards.slotsKeyboard([]);
    assert.ok(slots.inline_keyboard[0][0].text.includes("Morning"), slots.inline_keyboard[0][0].text);
    assert.equal(slots.inline_keyboard.at(-1)[0].text, texts.BTN_CONFIRM_SLOTS);

    const englishMonths = keyboards.monthsKeyboard();
    assert.ok(
      englishMonths.inline_keyboard.flat().some((button) => button.text === "October"),
      "the English month keyboard is missing October",
    );

    setTextsLocale("fa");
    const persian = keyboards.slotsKeyboard([]);
    assert.ok(persian.inline_keyboard[0][0].text.includes("صبح"), persian.inline_keyboard[0][0].text);
    assert.equal(persian.inline_keyboard.at(-1)[0].text, "تأیید بازه‌ها");

    const persianMonths = keyboards.monthsKeyboard();
    assert.ok(
      persianMonths.inline_keyboard.flat().some((button) => button.text === "اکتبر"),
      "the Persian month keyboard is missing اکتبر",
    );
    assert.equal(
      persianMonths.inline_keyboard.flat().some((button) => button.text === "October"),
      false,
      "the Persian month keyboard kept an English month",
    );
  } finally {
    setTextsLocale("fa");
  }
});

test("the assignment list of an english student is in english", async () => {
  freshDatabase();
  const { group } = await seedClassroom();
  const student = await getOrCreateUser(200, "englishstudent");
  await setPreferences(student.id, { locale: "en" });
  await addMember(group.id, student.id, "member");

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, username: "englishstudent" },
      text: "/today",
    },
    {},
  );

  const call = apiCallsFor("sendMessage").at(-1);
  assert.ok(call, "the assignment list was not sent");
  assert.ok(call.params.text.includes("Status: Not submitted"), call.params.text);
  assert.ok(call.params.text.includes("Reminders: Morning"), call.params.text);

  // English lines stay left to right while Persian titles retain direction marks
  const englishLine = call.params.text.split("\n").find((line) => line.includes("Status:"));
  assert.ok(!englishLine.includes("‏"), "the english line is marked right-to-left");
});

test("the delete menu follows the language of the teacher", async () => {
  freshDatabase();
  const { teacher } = await seedClassroom();
  await setPreferences(teacher.id, { locale: "en" });

  await messageHandler(
    {
      chat: { id: teacher.telegram_id, type: "private" },
      from: { id: teacher.telegram_id, username: "teacher" },
      text: "/del",
    },
    {},
  );

  const call = apiCallsFor("sendMessage").at(-1);
  assert.ok(call, "the delete menu was not sent");
  assert.ok(call.params.text.includes("Delete assignments for every member"), call.params.text);
  assert.equal(call.params.reply_markup.inline_keyboard[0][0].text, "Select assignments");
  assert.equal(call.params.reply_markup.inline_keyboard.at(-1)[0].text, "Cancel");
});

test("the private reminder follows the language of the member", async () => {
  freshDatabase();
  const { group, assignment } = await seedClassroom();
  const student = await getOrCreateUser(200, "englishstudent");
  await setPreferences(student.id, { locale: "en" });
  await addMember(group.id, student.id, "member");
  await scheduleReminder(assignment.id, group.id, minutesAgo(), reminderType("morning"));

  await runDueWork();

  const calls = apiCallsFor("sendMessage");
  const personal = calls.find((call) => call.params.chat_id === student.telegram_id);
  assert.ok(personal, "the student did not get the reminder");
  assert.ok(personal.params.text.includes("Good morning"), personal.params.text);
  assert.ok(!personal.params.text.includes("صبح"), "the reminder is still Persian");

  // Group messages remain Persian because groups have no locale
  const inGroup = calls.find((call) => call.params.chat_id === group.chat_id);
  assert.ok(inGroup, "the group did not get the reminder");
  assert.ok(inGroup.params.text.includes("صبح بخیر"), inGroup.params.text);
});
