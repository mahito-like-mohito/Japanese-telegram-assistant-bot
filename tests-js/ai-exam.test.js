
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";
import { resetFetchMock, setFetchHandler } from "sdk/fetch";

import * as schema from "../tgcloud/schema.js";
import { resetSettingsCache } from "../tgcloud/lib/config.js";
import { MockAIProvider } from "../tgcloud/lib/ai/mock.js";
import { GeminiProvider, isSupportedMimeType, mimeTypeForFilename } from "../tgcloud/lib/ai/gemini.js";
import { ExamResult } from "../tgcloud/lib/ai/schemas.js";
import { examPrompt, LEVEL_FORMATS, LEVEL_GUIDE } from "../tgcloud/lib/ai/prompts.js";
import { detectMimeType, isCompletePdf } from "../tgcloud/lib/services/submission_file.js";
import { buildExam, EXAM_ERROR_FILE_MISSING, EXAM_ERROR_FILE_REJECTED, EXAM_ERROR_INVALID_LEVEL, EXAM_ERROR_MODEL_FAILED, ExamBuildError, LEVELS, summarizeSubmission } from "../tgcloud/lib/services/ai_feedback.js";

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  return database;
}

class RecordingProvider {
  constructor(questions) {
    this.questions = questions;
    this.calls = [];
  }

  async generateStructured(prompt, schemaArg, fileBytes = null, mimeType = null) {
    this.calls.push({ prompt, fileBytes, mimeType });
    return { questions: this.questions };
  }
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("the exam is written by a Japanese teacher with Japanese options", () => {
  const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, "n5", { locale: "fa" });

  assert.ok(
    prompt.includes("You are an experienced Japanese teacher"),
    "the prompt does not assign the teacher role",
  );
  const fallbackPrompt = examPrompt("", "", 3, "n5", { locale: "fa" });
  assert.ok(
    fallbackPrompt.includes("日本語の文法・語彙"),
    "the fallback topic is not Japanese",
  );
  assert.ok(
    fallbackPrompt.includes("general Japanese") === false,
    "the fallback topic is still English",
  );
  assert.ok(
    prompt.includes("Every question has exactly 4 distinct options"),
    "the number of options is not fixed",
  );
  assert.ok(
    prompt.includes("answer choices must be Japanese"),
    "the assessed content is not required to be Japanese",
  );
  assert.ok(
    prompt.includes("Never add Latin letters or Persian text there"),
    "Latin or Persian text is allowed in the assessed material",
  );
  assert.ok(
    prompt.includes("never translate an answer choice"),
    "an answer choice may be translated",
  );
  assert.ok(
    prompt.includes("may refer to an answer by its number or"),
    "the prompt does not protect explanations from randomized option order",
  );
  assert.ok(prompt.includes("～た形"), "the topic of the homework is missing");
});

test("a blank is written with three dots and never with the old brackets", () => {
  for (const level of LEVELS) {
    const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, level, { locale: "fa" });

    assert.ok(
      prompt.includes("mark every blank"),
      `the ${level} prompt does not ask for a blank marker`,
    );
    assert.ok(
      prompt.includes("with three dots"),
      `the ${level} prompt does not ask for three dots`,
    );
    assert.ok(
      prompt.includes("（　）") === false,
      `the ${level} prompt still uses the old bracket blank`,
    );
  }
  assert.equal(
    LEVEL_GUIDE.n4.includes("「...に入れるのに最も適切なもの"),
    false,
    "the N4 guide duplicates the language-rule example",
  );
  assert.equal(
    LEVEL_GUIDE.n3.includes("「...に入れるのに最も適切なもの"),
    false,
    "the N3 guide duplicates the language-rule example",
  );
  assert.ok(
    examPrompt("～た形", "خلاصهٔ تمرین", 3, "n3", { locale: "fa" }).includes("「...に入れるのに最も適切なもの"),
    "the N3 prompt does not use the three dots blank",
  );
});

test("the explanation answers the student who picked wrong and keeps the Japanese in Japanese", () => {
  const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, "n5", { locale: "fa" });
  // Prompt phrases are checked without line breaks because the prompt wraps its lines
  const flat = prompt.replace(/\s+/g, " ");

  assert.ok(
    flat.includes("explanation_fa is the \"why\""),
    "the prompt does not ask for an explanation of the wrong pick",
  );
  assert.ok(
    flat.includes("say in the first sentence that the option they picked does not fit"),
    "the explanation does not speak to the student who chose wrong",
  );
  assert.ok(
    flat.includes("name the correct option exactly as it"),
    "the explanation does not name the correct option in Japanese",
  );
  assert.ok(
    flat.includes("Keep the Japanese material in Japanese"),
    "the explanation may turn the Japanese answer into Persian",
  );
  assert.ok(
    flat.includes("the cue that only the correct option satisfies"),
    "the explanation does not give the reason of the correct answer",
  );
  assert.ok(
    flat.includes("not list every wrong option one by one"),
    "the prompt still asks for every wrong option to be listed",
  );
  assert.ok(
    flat.includes("you cannot know which one, so it must work for all three") === false,
    "the prompt still asks for an explanation that fits every wrong pick",
  );
  assert.ok(
    flat.includes("why their own pick was wrong"),
    "the prompt does not teach the student why their own pick was wrong",
  );
});

test("the question text follows the interface language of the student", () => {
  const persian = examPrompt("～た形", "خلاصه", 3, "n4", { locale: "fa" });
  const english = examPrompt("～た形", "خلاصه", 3, "n4", { locale: "en" });

  assert.ok(
    persian.includes("write one short, complete and meaningful instruction in Persian (Farsi)"),
    "the Persian question is not requested",
  );
  assert.ok(
    english.includes("write one short, complete and meaningful instruction in English"),
    "the English question is not requested",
  );
  assert.ok(
    persian.includes("including every answer option, stays in Japanese"),
    "the answer options may stop being Japanese",
  );
});

test("a question that is entirely Japanese stays Japanese at every level", () => {
  const prompts = LEVELS.map((level) =>
    examPrompt("～た形", "خلاصه", 3, level, { locale: level === "n3" ? "en" : "fa" }),
  );

  for (const [index, prompt] of prompts.entries()) {
    const level = LEVELS[index];
    assert.ok(
      prompt.includes("write the entire question in Japanese"),
      `the ${level} level does not keep a Japanese question in Japanese`,
    );
    assert.ok(
      prompt.includes("including every answer option, stays in Japanese"),
      `the ${level} level does not keep the options in Japanese`,
    );
    assert.ok(
      LEVEL_GUIDE[level].includes("Question language:"),
      `the ${level} guide does not name the question language`,
    );
  }
  assert.ok(
    prompts[0].includes("write one short, complete and meaningful instruction in Persian (Farsi)"),
    "the Persian instruction is missing",
  );
  assert.ok(
    prompts[2].includes("write one short, complete and meaningful instruction in English"),
    "the English instruction is missing",
  );
});

test("the difficulty is about the Japanese level, not about the interface language", () => {
  const persian = examPrompt("～た形", "خلاصه", 3, "n3", { locale: "fa" });
  const english = examPrompt("～た形", "خلاصه", 3, "n3", { locale: "en" });

  // Level guidance stays identical across locales because Japanese proficiency sets difficulty
  assert.ok(persian.includes(LEVEL_GUIDE.n3), "the N3 guide is missing");
  assert.ok(english.includes(LEVEL_GUIDE.n3), "the N3 guide is missing");
  assert.ok(
    persian.includes("Target level for every question"),
    "the difficulty is not tied to the selected Japanese level",
  );
  // Only guidance language changes between locales
  const strip = (text) =>
    text.replace(
      /Question language is set by the level guide\.[\s\S]*?never mentions option numbers or letters\./g,
      "[LANGUAGE RULE]",
    );
  assert.equal(
    strip(persian),
    strip(english),
    "the interface language changed something else in the prompt",
  );
});

test("the prompt keeps the answer choices out of the question text", () => {
  const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, "n5", { locale: "fa" });
  const flat = prompt.replace(/\s+/g, " ");

  assert.ok(
    flat.includes("The question holds only the stem"),
    "the prompt does not ask for a question without the choices",
  );
  assert.ok(
    flat.includes("The four choices belong only in the options array"),
    "the prompt does not keep the choices in the options array only",
  );
  assert.ok(
    flat.includes("never write, number, or repeat them inside the question text"),
    "the prompt allows a numbered list of choices inside the question",
  );
});

test("a question that repeats the choices in its text loses that copy", () => {
  const options = ["進める", "進ませる", "進められる", "進み始める"];
  const question = {
    question:
      "جای خالی را با مناسب‌ترین گزینه کامل کنید.\n来週の会議に向けて、新しい企画を...。 1. 進める 2. 進ませる 3. 進められる 4. 進み始める",
    options,
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜てから」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");
  const stem = parsed.questions[0].question;

  assert.equal(
    stem,
    "جای خالی را با مناسب‌ترین گزینه کامل کنید.\n来週の会議に向けて、新しい企画を...。",
    "the copy of the choices was not removed from the question",
  );
  for (const option of options) {
    assert.ok(
      stem.includes(option) === false,
      `the choice "${option}" is still written in the question`,
    );
  }
  assert.equal(parsed.questions[0].options.length, 4, "the choices were lost");
});

test("a question that uses a choice word in its stem keeps the stem", () => {
  const question = {
    question: "昨日、映画館に行く途中で、友だちに会いました。",
    options: ["途中で", "途中に", "途中の", "途径"],
    correct_index: 0,
    explanation_fa: "در این جمله از عبارت 「途中で」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");

  assert.equal(
    parsed.questions[0].question,
    "昨日、映画館に行く途中で、友だちに会いました。",
    "the stem was shortened because it uses a choice word",
  );
});

test("the Japanese sentence goes to the next line under the instruction", () => {
  const options = ["のに", "ので", "ため", "からには"];
  const question = {
    question:
      "جای خالی را با مناسب‌ترین گزینه کامل کنید. 雨が降ってきた...、私たちはバーベキューを中止しました。",
    options,
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜から」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");

  assert.equal(
    parsed.questions[0].question,
    "جای خالی را با مناسب‌ترین گزینه کامل کنید.\n雨が降ってきた...、私たちはバーベキューを中止しました。",
    "the Japanese sentence stayed on the line of the instruction",
  );
});

test("an English instruction also gets the Japanese sentence on the next line", () => {
  const question = {
    question: "Choose the best option to fill in the blank. 昨日、雨が...。",
    options: ["のに", "ので", "ため", "からには"],
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜から」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "en");

  assert.equal(
    parsed.questions[0].question,
    "Choose the best option to fill in the blank.\n昨日、雨が...。",
    "the Japanese sentence stayed on the line of the English instruction",
  );
});

test("a question that is already on two lines is kept as it is", () => {
  const question = {
    question: "جای خالی را با مناسب‌ترین گزینه کامل کنید.\n昨日、雨が...。",
    options: ["のに", "ので", "ため", "からには"],
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜から」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");

  assert.equal(
    parsed.questions[0].question,
    "جای خالی را با مناسب‌ترین گزینه کامل کنید.\n昨日、雨が...。",
    "a question that was already on two lines was changed",
  );
});

test("a question without an instruction is kept as it is", () => {
  const question = {
    question: "昨日、雨が...。",
    options: ["のに", "ので", "ため", "からには"],
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜から」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");

  assert.equal(
    parsed.questions[0].question,
    "昨日、雨が...。",
    "a question without an instruction was changed",
  );
});

test("a grammar point inside the instruction keeps the question on one line", () => {
  const question = {
    question: "جملهٔ زیر را با الگوی 〜た形 کامل کنید. 昨日、雨が...。",
    options: ["のに", "ので", "ため", "からには"],
    correct_index: 0,
    explanation_fa: "در این جمله از الگوی 「〜た形」 استفاده می‌کنیم.",
  };

  const parsed = ExamResult.parse({ questions: [question] }, 1, "fa");

  assert.equal(
    parsed.questions[0].question,
    "جملهٔ زیر را با الگوی 〜た形 کامل کنید. 昨日、雨が...。",
    "the line was broken inside the grammar point of the instruction",
  );
});

test("the plan gives every question its own format", () => {
  for (const level of LEVELS) {
    const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, level, { locale: "fa" });
    const plan = prompt.slice(prompt.indexOf("QUESTION PLAN"), prompt.indexOf("SILENT QUALITY CHECK"));
    const formats = [...plan.matchAll(/^\d+\.\s+(\S+)/gm)].map((match) => match[1]);

    assert.equal(formats.length, 3, `the ${level} plan does not list three formats`);
    assert.equal(
      new Set(formats).size,
      formats.length,
      `the ${level} plan repeats a format`,
    );
    for (const format of formats) {
      assert.ok(
        LEVEL_FORMATS[level].includes(format),
        `the ${level} plan uses a format outside the level list: ${format}`,
      );
      assert.ok(
        LEVEL_GUIDE[level].includes(format),
        `the ${level} guide does not explain the planned format: ${format}`,
      );
    }
  }
});

test("a long exam continues the plan instead of repeating one format", () => {
  const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 10, "n3", { locale: "fa" });
  const plan = prompt.slice(prompt.indexOf("QUESTION PLAN"), prompt.indexOf("SILENT QUALITY CHECK"));
  const formats = [...plan.matchAll(/^\d+\.\s+(\S+)/gm)].map((match) => match[1]);

  assert.equal(formats.length, LEVEL_FORMATS.n3.length, "the plan does not list every format");
  assert.equal(new Set(formats).size, formats.length, "the plan repeats a format");
  assert.ok(
    plan.includes("continue this list from the top"),
    "the plan does not say how the remaining questions are built",
  );
  assert.ok(
    plan.includes("never more than twice in the exam"),
    "the plan does not limit how often a format may be used",
  );
});

test("the prompt fixes the format of the questions and keeps its length", () => {
  const prompt = examPrompt("～た形", "خلاصهٔ تمرین", 3, "n4", { locale: "fa" });

  assert.ok(
    prompt.includes("the question plan below fixes the format of every"),
    "the moves section still lets the model choose the format",
  );
  assert.ok(
    prompt.includes("vary them across the exam") === false,
    "the soft variety rule is still in the prompt",
  );
  assert.ok(
    prompt.includes("5. Format test:"),
    "the silent check does not test the format of the questions",
  );
  assert.ok(
    prompt.includes("the Japanese material (a sentence"),
    "the question rule still asks for a sentence with a blank",
  );
  // The question plan must not grow into a long instruction sheet
  assert.ok(prompt.length < 14500, `the prompt grew to ${prompt.length} characters`);
});

test("the level decides the kind of Japanese questions", () => {
  for (const level of LEVELS) {
    const prompt = examPrompt("～た形", "خلاصه", 3, level, { locale: "fa" });
    assert.ok(prompt.includes(LEVEL_GUIDE[level]), `the ${level} guide is missing`);
    assert.ok(
      prompt.includes("Do not mix levels"),
      `the ${level} prompt does not keep one exact difficulty`,
    );
  }

  assert.ok(
    LEVEL_GUIDE.n5.includes("one simple inference (who, what, why)"),
    "the N5 challenge is missing",
  );
  assert.ok(LEVEL_GUIDE.n4.includes("two-step inference"), "the N4 challenge is missing");
  assert.ok(LEVEL_GUIDE.n3.includes("two relevant cues"), "the N3 challenge is missing");
  assert.ok(
    LEVEL_GUIDE.n2.includes("at least two advanced cues"),
    "the N2 challenge is missing",
  );
  assert.ok(
    LEVEL_GUIDE.n1.includes("at least two high-level linguistic cues"),
    "the N1 challenge is missing",
  );
  // Every level defines its source use formats language distractors challenge and boundaries
  for (const guide of Object.values(LEVEL_GUIDE)) {
    assert.ok(guide.includes("Target:"), "the level has no language target");
    assert.ok(guide.includes("Source use:"), "the level does not use the homework file");
    assert.ok(guide.includes("Formats:"), "the level has no question formats");
    assert.ok(guide.includes("Question language:"), "the level does not name the question language");
    assert.ok(guide.includes("Distractors:"), "the level has no distractor rules");
    assert.ok(guide.includes("Challenge:"), "the level has no reasoning challenge");
    assert.ok(guide.includes("Avoid:"), "the level has no difficulty boundaries");
  }
});

test("the levels are the five JLPT bands", () => {
  assert.deepEqual(LEVELS, ["n5", "n4", "n3", "n2", "n1"]);
  assert.ok(LEVEL_GUIDE.n5.includes("N5"), "the N5 level is missing");
  assert.ok(LEVEL_GUIDE.n4.includes("N4"), "the N4 level is missing");
  assert.ok(LEVEL_GUIDE.n3.includes("N3"), "the N3 level is missing");
  assert.ok(LEVEL_GUIDE.n2.includes("N2"), "the N2 level is missing");
  assert.ok(LEVEL_GUIDE.n1.includes("N1"), "the N1 level is missing");
  assert.notEqual(LEVEL_GUIDE.n2, LEVEL_GUIDE.n1, "N2 and N1 must not share one standard");
});

test("the model must return exactly the requested question count", () => {
  const oneQuestion = {
    question: "正しい文はどれですか。",
    options: ["昨日、学校へ行きました。", "昨日、学校へ行きます。", "昨日、学校に行きました。", "昨日、学校に行きます。"],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  };

  assert.throws(
    () => ExamResult.parse({ questions: [oneQuestion] }, 3),
    /exactly 3 questions required/,
  );
});

test("the exam builder rejects a model response with the wrong question count", async () => {
  freshDatabase();
  const provider = new RecordingProvider([
    {
      question: "正しい文はどれですか。",
      options: ["昨日、学校へ行きました。", "昨日、学校へ行きます。", "昨日、学校に行きました。", "昨日、学校に行きます。"],
      correct_index: 0,
      explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
    },
  ]);

  await assert.rejects(
    () =>
      buildExam(provider, "～た形", "خلاصه", 3, "n5", {
        locale: "fa",
        fileBytes: new Uint8Array([1, 2, 3]),
        mimeType: "application/pdf",
      }),
    (error) => {
      assert.ok(error instanceof ExamBuildError);
      assert.equal(error.code, EXAM_ERROR_MODEL_FAILED);
      return true;
    },
  );
});

test("the model cannot replace the Persian explanation with English", () => {
  const question = {
    question: "正しい文はどれですか。",
    options: ["昨日、学校へ行きました。", "昨日、学校へ行きます。", "昨日、学校に行きました。", "昨日、学校に行きます。"],
    correct_index: 0,
    explanation_fa: "The past tense ends in た.",
  };

  assert.throws(
    () => ExamResult.parse({ questions: [question] }, 1),
    /explanation_fa must contain Persian script/,
  );
});

test("source technical terms in Latin script are accepted", () => {
  const technicalOption = {
    question: "کدام روش در متن بهترین دقت را داشت؟",
    options: [
      "Paragraph Group Chunking",
      "Fixed Character Chunking",
      "Dense Retrieval Setup",
      "Relevance Evaluation",
    ],
    correct_index: 0,
    explanation_fa: "روش Paragraph Group Chunking در متن دقت بهتری داشت.",
  };

  const parsed = ExamResult.parse({ questions: [technicalOption] }, 1, "fa");
  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].options[0], "Paragraph Group Chunking");

  const persianOption = {
    ...technicalOption,
    options: [
      "روش اول",
      "روش دوم",
      "روش سوم",
      "روش چهارم",
    ],
  };
  assert.throws(
    () => ExamResult.parse({ questions: [persianOption] }, 1, "fa"),
    /every option must contain Japanese or a Latin technical term and no Persian text/,
  );
});

test("the question stem follows the requested interface locale", () => {
  const options = ["昨日、学校へ行きました。", "昨日、学校へ行きます。", "昨日、学校に行きました。", "昨日、学校に行きます。"];
  const english = {
    question: "Which sentence is correct?",
    options,
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  };
  const persian = {
    ...english,
    question: "کدام جمله درست است؟",
  };

  assert.doesNotThrow(
    () => ExamResult.parse({ questions: [english] }, 1, "fa"),
    "a source-grounded English question must be usable for a non-Japanese file",
  );
  assert.throws(
    () => ExamResult.parse({ questions: [persian] }, 1, "en"),
    /English question must not contain Persian text/,
  );
});

test("a question whose stem is only the blank marker is left out", () => {
  const options = ["雨が降ったから、出かけました。", "雨が降るなら、肉を焼きます。", "雨が降ったので、バーベキューは中止になりました。", "雨が降っても、中止しませんでした。"];
  const broken = {
    question: "کدام گزینه به درستی استفاده شده است؟\n...",
    options,
    correct_index: 2,
    explanation_fa: "در این جمله از الگوی 「〜から」 استفاده می‌کنیم.",
  };

  assert.throws(
    () => ExamResult.parse({ questions: [broken] }, 1, "fa"),
    /the question must hold the material/,
    "a stem without any material is accepted",
  );

  // Instruction only stems remain valid because options can be the sentences
  const english = {
    ...broken,
    question: "Which sentence uses the expression correctly?",
  };
  assert.doesNotThrow(
    () => ExamResult.parse({ questions: [english] }, 1, "fa"),
    "a source-grounded English question must be usable for a non-Japanese file",
  );
});

test("an unsupported level is rejected instead of silently changing difficulty", async () => {
  assert.throws(
    () => examPrompt("～た形", "خلاصه", 3, "expert", { locale: "fa" }),
    /unsupported exam level/,
  );

  freshDatabase();
  let calls = 0;
  const provider = {
    async generateStructured() {
      calls += 1;
      return { questions: [] };
    },
  };
  await assert.rejects(
    () =>
      buildExam(provider, "～た形", "خلاصه", 3, "expert", {
        locale: "fa",
        fileBytes: new Uint8Array([1, 2, 3]),
        mimeType: "application/pdf",
      }),
    (error) => {
      assert.ok(error instanceof ExamBuildError);
      assert.equal(error.code, EXAM_ERROR_INVALID_LEVEL);
      return true;
    },
  );
  assert.equal(calls, 0, "the model was called for an invalid level");
});

test("the prompt points to the homework file of the student", () => {
  const prompt = examPrompt("～た形", "خلاصه", 3, "n5", { locale: "fa" });

  assert.ok(prompt.includes("attached homework"), "the attached homework is not mentioned");
  assert.ok(
    prompt.includes("only authoritative source"),
    "the file is not the sole source of the questions",
  );
});

test("every level requires file-grounded reasoning instead of copying", () => {
  for (const level of LEVELS) {
    const prompt = examPrompt("～た形", "خلاصه", 3, level, { locale: "fa" });

    assert.ok(
      prompt.includes("only authoritative source"),
      `the ${level} prompt does not make the file authoritative`,
    );
    assert.ok(
      prompt.includes("Stay on the file's topic and skills"),
      `the ${level} prompt allows content outside the file`,
    );
    assert.ok(
      prompt.includes("never depend on outside facts"),
      `the ${level} prompt allows content outside the file`,
    );
    assert.ok(
      prompt.includes("Never ask what the file says or which sentence appears in it"),
      `the ${level} prompt allows literal recall questions`,
    );
    assert.ok(
      prompt.includes("Never lower the task to trivial recall"),
      `the ${level} prompt cannot raise the challenge when the file is simple`,
    );
    assert.ok(prompt.includes("Do not mix levels"), `the ${level} prompt mixes levels`);
    assert.ok(
      prompt.includes("original Japanese context") === false,
      `the ${level} prompt still allows an invented context`,
    );
    // Detailed exam prompts still need a strict size bound
    assert.ok(prompt.length < 16000, `the ${level} prompt is too long`);
  }
});

test("the exam is built from the file and the language of the student", async () => {
  freshDatabase();
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const provider = new RecordingProvider(
    Array.from({ length: 3 }, (_, index) => ({
      question: `کدام جمله درست است؟ ${index + 1}`,
      options: ["昨日、学校へ行きました。", "昨日、学校へ行きます。", "昨日、学校に行きました。", "昨日、学校に行きます。"],
      correct_index: 0,
      explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
    })),
  );

  const exam = await buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
    locale: "fa",
    fileBytes: bytes,
    mimeType: "image/jpeg",
  });

  assert.equal(provider.calls.length, 1, "the model was not asked for the exam");
  assert.equal(provider.calls[0].fileBytes, bytes, "the homework file was not sent");
  assert.equal(provider.calls[0].mimeType, "image/jpeg", "the type of the homework file is wrong");
  assert.ok(provider.calls[0].prompt.includes("Persian (Farsi)"), "the question language is wrong");
  assert.ok(provider.calls[0].prompt.includes("attached homework"), "the homework is missing");
  assert.equal(exam.questions.length, 3, "the exam was not built");
});

test("the correct answers are randomized across all four choices", async () => {
  freshDatabase();
  const sourceQuestions = Array.from({ length: 5 }, (_, index) => ({
    question: `کدام جمله درست است؟ ${index + 1}`,
    options: [
      `昨日、学校へ行きました。 ${index + 1}`,
      `昨日、学校へ行きます。 ${index + 1}`,
      `昨日、学校に行きました。 ${index + 1}`,
      `昨日、学校に行きます。 ${index + 1}`,
    ],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  }));
  const provider = new RecordingProvider(sourceQuestions);

  const exam = await buildExam(provider, "～た形", "خلاصهٔ تمرین", 5, "n5", {
    locale: "fa",
    fileBytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/jpeg",
    random: seededRandom(20261126),
  });

  const positions = exam.questions.map((question) => question.correct_index);
  assert.equal(new Set(positions).size, 4, "the correct answers did not cover all four choices");
  assert.ok(positions.some((position) => position < 2), "only the last choices were used");
  assert.ok(positions.some((position) => position >= 2), "only the first choices were used");
  assert.notDeepEqual(
    positions.slice(0, 4),
    [0, 1, 2, 3],
    "the correct answers still follow a fixed 1,2,3,4 order",
  );

  for (const [index, question] of exam.questions.entries()) {
    assert.equal(
      question.options[question.correct_index],
      sourceQuestions[index].options[sourceQuestions[index].correct_index],
      `question ${index + 1} lost its correct answer while it was shuffled`,
    );
  }
  assert.equal(sourceQuestions[0].correct_index, 0, "the model response was mutated");
});

test("an exam with a Persian gloss in an option is repaired instead of lost", async () => {
  freshDatabase();
  const sourceQuestions = Array.from({ length: 3 }, (_, index) => ({
    question: `کدام جمله درست است؟ ${index + 1}`,
    options: [
      `昨日、学校へ行きました。 ${index + 1}`,
      `昨日、学校へ行きます。 ${index + 1}`,
      `昨日、学校に行きました。 ${index + 1}`,
      `昨日、学校に行きます。 ${index + 1}`,
    ],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  }));
  // The model adds a Persian gloss beside a Japanese option
  sourceQuestions[1].options[2] = "夢（ゆめ） — رویا";
  const provider = new RecordingProvider(sourceQuestions);

  const exam = await buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
    locale: "fa",
    fileBytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/jpeg",
    random: seededRandom(7),
  });

  assert.equal(provider.calls.length, 1, "the model was asked again for the exam");
  assert.equal(exam.questions.length, 3, "the repaired exam lost a question");
  const repaired = exam.questions[1];
  assert.ok(
    repaired.options.some((option) => option === "夢（ゆめ）"),
    "the Persian gloss was not removed from the option",
  );
  for (const option of repaired.options) {
    assert.ok(
      !/[\u0600-\u06FF]/.test(option),
      `the repaired option still has Persian text: ${option}`,
    );
  }
  assert.equal(
    repaired.options[repaired.correct_index],
    sourceQuestions[1].options[0],
    "the correct answer moved away from its option",
  );
});

test("a question whose option is only Persian is left out and the exam stays", async () => {
  freshDatabase();
  const sourceQuestions = Array.from({ length: 3 }, (_, index) => ({
    question: `کدام جمله درست است؟ ${index + 1}`,
    options: [
      `昨日、学校へ行きました。 ${index + 1}`,
      `昨日、学校へ行きます。 ${index + 1}`,
      `昨日、学校に行きました。 ${index + 1}`,
      `昨日、学校に行きます。 ${index + 1}`,
    ],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  }));
  // This option has no Japanese content after repair
  sourceQuestions[0].options[3] = "دیروز به مدرسه رفتم";
  const provider = new RecordingProvider(sourceQuestions);

  const exam = await buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
    locale: "fa",
    fileBytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/jpeg",
    random: seededRandom(11),
  });

  assert.equal(exam.questions.length, 2, "the broken question was not left out");
  for (const question of exam.questions) {
    for (const option of question.options) {
      assert.ok(
        !/[\u0600-\u06FF]/.test(option),
        `the repaired option still has Persian text: ${option}`,
      );
    }
  }
});

test("a question with a missing Persian explanation is kept without an explanation", async () => {
  freshDatabase();
  const sourceQuestions = Array.from({ length: 3 }, (_, index) => ({
    question: `کدام جمله درست است؟ ${index + 1}`,
    options: [
      `昨日、学校へ行きました。 ${index + 1}`,
      `昨日、学校へ行きます。 ${index + 1}`,
      `昨日、学校に行きました。 ${index + 1}`,
      `昨日、学校に行きます。 ${index + 1}`,
    ],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود.",
  }));
  // One explanation uses the wrong language
  sourceQuestions[2].explanation_fa = "The past tense ends in た.";
  const provider = new RecordingProvider(sourceQuestions);

  const exam = await buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
    locale: "fa",
    fileBytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/jpeg",
    random: seededRandom(3),
  });

  assert.equal(exam.questions.length, 3, "the question was lost over its explanation");
  const withoutExplanation = exam.questions.find(
    (question) => question.explanation_fa === null,
  );
  assert.ok(withoutExplanation, "the question without an explanation is missing");
});

test("the exam still fails when a question cannot be repaired at all", async () => {
  freshDatabase();
  const provider = new RecordingProvider([
    {
      question: "کدام جمله درست است؟",
      options: ["رویا", "خواب", "آرزو", "دیدار"],
      correct_index: 0,
      explanation_fa: "پاسخ درست همان گزینهٔ اول است.",
    },
  ]);

  await assert.rejects(
    () =>
      buildExam(provider, "～た形", "خلاصهٔ تمرین", 1, "n5", {
        locale: "fa",
        fileBytes: new Uint8Array([1, 2, 3]),
        mimeType: "image/jpeg",
      }),
    (error) => {
      assert.ok(error instanceof ExamBuildError);
      assert.equal(error.code, EXAM_ERROR_MODEL_FAILED);
      return true;
    },
  );
  assert.equal(provider.calls.length, 1, "the model was asked again for the exam");
});

test("the offline model answers with Japanese options", async () => {
  freshDatabase();
  const provider = new MockAIProvider();
  const raw = await provider.generateStructured(
    examPrompt("～た形", "خلاصه", 2, "n5", { locale: "fa" }),
    { properties: { questions: {} } },
  );

  assert.equal(raw.questions.length, 2, "the wrong number of questions was made");
  for (const item of raw.questions) {
    assert.ok(item.question.includes("گرامری"), "the question is not in Persian");
    for (const option of item.options) {
      assert.ok(/[぀-ヿ一-鿿]/.test(option), `the option "${option}" is not Japanese`);
    }
  }
});

test("the type of the homework file is read from its own bytes", () => {
  const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n%%EOF");
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
  const text = new TextEncoder().encode("今日は学校へ行きます。");

  assert.equal(detectMimeType(pdf), "application/pdf", "the pdf was not recognized");
  assert.equal(detectMimeType(jpeg), "image/jpeg", "the photo was not recognized");
  assert.equal(detectMimeType(png), "image/png", "the png was not recognized");
  assert.equal(detectMimeType(text), "text/plain", "the text file was not recognized");
  assert.equal(detectMimeType(docx), null, "a ZIP subtype was guessed from its bytes");
});

test("Office and OpenDocument MIME types are supported by Gemini", () => {
  const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  assert.equal(isSupportedMimeType(docx), true);
  assert.equal(isSupportedMimeType("application/msword"), true);
  assert.equal(isSupportedMimeType("application/vnd.oasis.opendocument.text"), true);
  assert.equal(isSupportedMimeType("application/octet-stream"), false);
  assert.equal(mimeTypeForFilename("homework.docx"), docx);
  assert.equal(mimeTypeForFilename("homework.pptx"),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(mimeTypeForFilename("homework.xlsx"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});

test("an incomplete pdf is not sent to the model", () => {
  const complete = new TextEncoder().encode("%PDF-1.4\n1 0 obj\nendobj\nstartxref\n%%EOF");
  const cut = new TextEncoder().encode("%PDF-1.5\n1 0 obj\nendobj");

  assert.equal(isCompletePdf(complete), true, "a complete pdf was called incomplete");
  assert.equal(isCompletePdf(cut), false, "a cut pdf was called complete");
});

test("a file the model cannot read is not sent with the prompt", async () => {
  freshDatabase();
  resetFetchMock();
  const requests = [];
  setFetchHandler(GEMINI_URL, (options) => {
    requests.push(JSON.parse(options.body));
    return { candidates: [{ content: { parts: [{ text: "{}" }] } }] };
  });

  const provider = new GeminiProvider("test-key");
  await provider.generateStructured(
    "prompt",
    { properties: { questions: {} } },
    new Uint8Array([1, 2, 3]),
    "application/octet-stream",
  );

  assert.equal(requests.length, 1, "the model was not called");
  assert.equal(
    requests[0].contents[0].parts.length,
    1,
    "the file with the unknown type was sent to the model",
  );
});

test("the homework file is sent with the type read from its bytes", async () => {
  freshDatabase();
  resetFetchMock();
  const requests = [];
  setFetchHandler(GEMINI_URL, (options) => {
    requests.push(JSON.parse(options.body));
    return { candidates: [{ content: { parts: [{ text: "{}" }] } }] };
  });

  const provider = new GeminiProvider("test-key");
  await provider.generateStructured(
    "prompt",
    { properties: { questions: {} } },
    new TextEncoder().encode("%PDF-1.4\n%%EOF"),
    "application/pdf",
  );

  assert.equal(requests[0].contents[0].parts.length, 2, "the file was not sent");
  assert.equal(
    requests[0].contents[0].parts[1].inline_data.mime_type,
    "application/pdf",
    "the file was sent with the wrong type",
  );
});

test("a file larger than one megabyte gets an AI summary through the Gemini Files API", async () => {
  freshDatabase();
  resetFetchMock();
  const uploadUrl = "https://upload.example.test/gemini-file";
  const deleteUrl = `${GeminiProvider.BASE_URL}/files/test-large-file`;
  let uploadedBytes = null;
  let generateBody = null;
  let deleted = false;

  setFetchHandler(GeminiProvider.FILES_UPLOAD_URL, (options) => {
    assert.equal(options.headers["X-Goog-Upload-Header-Content-Length"], String(1024 * 1024 + 1));
    return {
      __status: 200,
      __headers: { "x-goog-upload-url": uploadUrl },
    };
  });
  setFetchHandler(uploadUrl, (options) => {
    uploadedBytes = options.body;
    return {
      file: {
        name: "files/test-large-file",
        uri: "https://generativelanguage.googleapis.com/v1beta/files/test-large-file",
        state: "ACTIVE",
      },
    };
  });
  setFetchHandler(GEMINI_URL, (options) => {
    generateBody = JSON.parse(options.body);
    return {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary_fa: "این فایل دربارهٔ زمان گذشته است.",
                  topic: "～た",
                }),
              },
            ],
          },
        },
      ],
    };
  });
  setFetchHandler(deleteUrl, () => {
    deleted = true;
    return {};
  });

  const summary = await summarizeSubmission(
    new GeminiProvider("test-key"),
    new Uint8Array(1024 * 1024 + 1),
    "application/pdf",
  );

  assert.equal(summary.summary_fa, "این فایل دربارهٔ زمان گذشته است.");
  assert.equal(summary.topic, "～た");
  assert.equal(uploadedBytes.length, 1024 * 1024 + 1, "the complete file was not uploaded");
  const filePart = generateBody.contents[0].parts.find((part) => part.file_data);
  assert.ok(filePart, "the model request does not reference the uploaded file");
  assert.equal(filePart.file_data.mime_type, "application/pdf");
  assert.match(filePart.file_data.file_uri, /files\/test-large-file$/);
  assert.equal(
    generateBody.contents[0].parts.some((part) => part.inline_data),
    false,
    "the large file was still sent as inline Base64",
  );
  assert.equal(deleted, true, "the temporary Gemini file was not removed");
});

test("no exam is built when the model refuses the homework file", async () => {
  freshDatabase();
  let calls = 0;
  const provider = {
    async generateStructured(prompt, schemaArg, fileBytes = null) {
      calls += 1;
      const error = new Error("gemini request failed with status 400");
      error.status = 400;
      throw error;
    },
  };

  await assert.rejects(
    () =>
      buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
        locale: "fa",
        fileBytes: new Uint8Array([1, 2, 3]),
        mimeType: "application/pdf",
      }),
    (error) => {
      assert.ok(error instanceof ExamBuildError, "the reason of the failure was not reported");
      assert.equal(error.code, EXAM_ERROR_FILE_REJECTED, "the file was not reported as rejected");
      return true;
    },
  );
  assert.equal(calls, 1, "the model was asked again without the file");
});

test("no exam is built without the homework file", async () => {
  freshDatabase();
  let calls = 0;
  const provider = {
    async generateStructured() {
      calls += 1;
      return { questions: [] };
    },
  };

  await assert.rejects(
    () => buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", { locale: "fa" }),
    (error) => {
      assert.ok(error instanceof ExamBuildError, "the reason of the failure was not reported");
      assert.equal(error.code, EXAM_ERROR_FILE_MISSING, "the missing file was not reported");
      return true;
    },
  );
  assert.equal(calls, 0, "the model was asked without the homework file");
});

test("a refused request is not repeated and wastes no quota", async () => {
  freshDatabase();
  let calls = 0;
  const provider = {
    async generateStructured() {
      calls += 1;
      const error = new Error("gemini request failed with status 400");
      error.status = 400;
      throw error;
    },
  };

  await assert.rejects(
    () =>
      buildExam(provider, "～た形", "خلاصهٔ تمرین", 3, "n5", {
        locale: "fa",
        fileBytes: new Uint8Array([1, 2, 3]),
        mimeType: "application/pdf",
      }),
    (error) => error instanceof ExamBuildError,
  );

  assert.equal(calls, 1, "the request was repeated although it can never succeed");
});
