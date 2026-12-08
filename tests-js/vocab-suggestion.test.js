
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { apiCallsFor, resetApiMock, setApiResponse } from "sdk";
import { resetFetchMock, setFetchHandler } from "sdk/fetch";

import * as schema from "../tgcloud/schema.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { addMember } from "../tgcloud/lib/repo/members.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { resetSettingsCache, setSetting } from "../tgcloud/lib/config.js";
import { extractVocab } from "../tgcloud/lib/services/vocab_extract.js";
import { countVocab, listVocab } from "../tgcloud/lib/repo/vocab.js";
import messageHandler from "../tgcloud/handlers/message.js";
import callbackHandler from "../tgcloud/handlers/callback_query.js";

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

const WORDS = [
  {
    word: "学校（がっこう）",
    translation_fa: "مدرسه",
    example_en: "学校へ行きます。",
    example_fa: "به مدرسه می‌روم.",
    pos: "noun",
  },
  {
    word: "先生（せんせい）",
    translation_fa: "معلم",
    example_en: "先生は親切です。",
    example_fa: "معلم مهربان است.",
    pos: "noun",
  },
];

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  resetApiMock();
  resetFetchMock();
  return database;
}

function fakeGemini(words = WORDS) {
  setFetchHandler(GEMINI_URL, (options) => {
    const body = JSON.parse(options.body);
    const prompt = body.contents?.[0]?.parts?.[0]?.text ?? "";
    if (prompt.includes("extract 5-10 useful")) {
      return geminiReply({ words });
    }
    return geminiReply({
      summary_fa: "تو زمان گذشته را تمرین کرده‌ای.",
      topic: "～た形",
    });
  });
}

function geminiReply(body) {
  return {
    candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }],
  };
}

function activeWindow(daysAhead = 3) {
  const now = Date.now();
  return {
    startsOn: new Date(now - 86400000).toISOString().slice(0, 10),
    endsOn: new Date(now + daysAhead * 86400000).toISOString().slice(0, 10),
    dueAt: new Date(now + daysAhead * 86400000).toISOString(),
  };
}

async function seedClassroom() {
  const teacher = await getOrCreateUser(100, "teacher");
  const group = await getOrCreateGroup(-500, "کلاس");
  await addMember(group.id, teacher.id, "admin");

  const student = await getOrCreateUser(200, "student");
  await addMember(group.id, student.id, "member");

  const assignment = await createAssignment({
    groupId: group.id,
    title: "تمرین صفحه ۳",
    description: "صفحهٔ سوم کتاب",
    ...activeWindow(),
    reminderSlots: "morning",
    isRecurring: false,
    createdBy: teacher.id,
  });

  return { teacher, group, student, assignment };
}

async function sendHomework(student) {
  setApiResponse(
    "getFileContent",
    new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF"),
  );
  setApiResponse("sendMessage", { message_id: 12 });

  await messageHandler(
    {
      chat: { id: student.telegram_id, type: "private" },
      from: { id: student.telegram_id, username: "student" },
      message_id: 9,
      document: { file_id: "file-1", file_size: 30 },
    },
    {},
  );
}

function suggestionMessage() {
  return apiCallsFor("sendMessage")
    .filter((call) => String(call.params.text ?? "").includes("学校"))
    .at(-1);
}

test("the suggested words are not saved before the student confirms", async () => {
  freshDatabase();
  const { student } = await seedClassroom();
  await setSetting("gemini_api_key", "test-key");
  fakeGemini();

  await sendHomework(student);

  assert.equal(await countVocab(student.id), 0, "the words were saved without a confirmation");

  const suggestion = suggestionMessage();
  assert.ok(suggestion, "the suggestion was not shown to the student");
  assert.ok(
    suggestion.params.text.includes("برای افزودن این واژه‌ها به فهرست خود"),
    "the student was not asked to confirm",
  );
  const buttons = suggestion.params.reply_markup.inline_keyboard.flat();
  assert.ok(
    buttons.some((button) => button.callback_data.startsWith("vocab_add:")),
    "there is no confirm button",
  );
  assert.ok(
    buttons.some((button) => button.callback_data.startsWith("vocab_no:")),
    "there is no skip button",
  );
  const skip = buttons.find((button) => button.callback_data.startsWith("vocab_no:"));
  assert.equal(skip.text, "نه، اضافه نکن", "the skip button does not explain the action");
});

test("the words are saved when the student says yes", async () => {
  freshDatabase();
  const { student } = await seedClassroom();
  await setSetting("gemini_api_key", "test-key");
  fakeGemini();

  await sendHomework(student);

  const suggestion = suggestionMessage();
  const add = suggestion.params.reply_markup.inline_keyboard
    .flat()
    .find((button) => button.callback_data.startsWith("vocab_add:"));

  await callbackHandler(
    {
      id: "cb-vocab-add",
      from: { id: student.telegram_id, username: "student" },
      message: { chat: { id: student.telegram_id }, message_id: 9 },
      data: add.callback_data,
    },
    {},
  );

  const cards = await listVocab(student.id);
  assert.equal(cards.length, 2, "the confirmed words were not saved");
  assert.equal(cards[0].word_en, "学校（がっこう）", "the Japanese word is wrong");
  assert.equal(cards[0].translation_fa, "مدرسه", "the Persian meaning is wrong");
  assert.equal(cards[0].source, "auto", "the source of the card is wrong");

  const edit = apiCallsFor("editMessageText").at(-1);
  assert.ok(edit, "the student was not told what happened");
  assert.ok(edit.params.text.includes("۲ واژه به فهرست شما اضافه شد"), "the count of the saved words is wrong");
});

test("no word is saved when the student says no", async () => {
  freshDatabase();
  const { student } = await seedClassroom();
  await setSetting("gemini_api_key", "test-key");
  fakeGemini();

  await sendHomework(student);

  const suggestion = suggestionMessage();
  const skip = suggestion.params.reply_markup.inline_keyboard
    .flat()
    .find((button) => button.callback_data.startsWith("vocab_no:"));

  await callbackHandler(
    {
      id: "cb-vocab-no",
      from: { id: student.telegram_id, username: "student" },
      message: { chat: { id: student.telegram_id }, message_id: 9 },
      data: skip.callback_data,
    },
    {},
  );

  assert.equal(await countVocab(student.id), 0, "a word was saved after the student said no");
  const edit = apiCallsFor("editMessageText").at(-1);
  assert.ok(edit, "the student was not told what happened");
  assert.ok(edit.params.text.includes("اضافه نشد"), "the student was not told that nothing was added");
});

test("an English vocabulary item is discarded", async () => {
  const provider = {
    async generateStructured() {
      return {
        words: [
          { word: "abandon", translation_fa: "رها کردن" },
          {
            word: "学校（がっこう）",
            translation_fa: "مدرسه",
            example_en: "I go to school.",
            example_fa: "به مدرسه می‌روم.",
          },
        ],
      };
    },
  };

  const words = await extractVocab(provider, "تمرین", "خلاصه", "語彙");

  assert.deepEqual(
    words.map((item) => item.word),
    ["学校（がっこう）"],
  );
  assert.equal(words[0].example_en, undefined, "the English example was kept");
});

test("the same suggestion cannot be confirmed twice", async () => {
  freshDatabase();
  const { student } = await seedClassroom();
  await setSetting("gemini_api_key", "test-key");
  fakeGemini();

  await sendHomework(student);

  const suggestion = suggestionMessage();
  const add = suggestion.params.reply_markup.inline_keyboard
    .flat()
    .find((button) => button.callback_data.startsWith("vocab_add:"));

  const press = async (id) => {
    await callbackHandler(
      {
        id,
        from: { id: student.telegram_id, username: "student" },
        message: { chat: { id: student.telegram_id }, message_id: 9 },
        data: add.callback_data,
      },
      {},
    );
  };

  await press("cb-vocab-add-1");
  await press("cb-vocab-add-2");

  assert.equal(await countVocab(student.id), 2, "the words were saved twice");
  const answers = apiCallsFor("answerCallbackQuery");
  const last = answers.at(-1);
  assert.ok(last.params.text.includes("معتبر نیست"), "the second press was not refused");
});
