
import { formatTemplate } from "../ai/prompts.js";

export const VOCAB_PROMPT_TEMPLATE = `You are a Japanese teacher.

{homework}
Title: {title}
Summary: {summary}
Topic: {topic}

From the title, the summary and the student's own work, extract 5-10 useful Japanese
words/phrases the student touched or should learn next.
Return ONLY valid JSON:

{{
  "words": [
    {{"word": "学校（がっこう）", "translation_fa": "مدرسه", "example_en": "学校へ行きます。", "example_fa": "به مدرسه می‌روم.", "pos": "noun"}},
    ...
  ]
}}

Rules:
- "word" is the Japanese word in Japanese script (kanji, hiragana or katakana). If it has
  kanji, put its kana reading in full-width parentheses after it, like 学校（がっこう）.
- Never write an English word in "word".
- "translation_fa" is Persian, concise.
- "pos" one of: noun, verb, adjective, adverb, phrase, other.
- "example_en" is a legacy field name; its value must be a short Japanese example
  sentence, and "example_fa" is its Persian translation; both are optional but preferred.
- No duplicates.
`;

export const VOCAB_SCHEMA = {
  type: "object",
  properties: {
    words: {
      type: "array",
      items: {
        type: "object",
        properties: {
          word: { type: "string" },
          translation_fa: { type: "string" },
          example_en: { type: "string" },
          example_fa: { type: "string" },
          pos: { type: "string" },
        },
        required: ["word", "translation_fa"],
      },
    },
  },
  required: ["words"],
};

export async function extractVocab(
  provider,
  title,
  summary,
  topic,
  fileBytes = null,
  mimeType = null,
) {
  const hasHomework = Boolean(fileBytes && fileBytes.length);
  const prompt = formatTemplate(VOCAB_PROMPT_TEMPLATE, {
    title: title || "-",
    summary: summary || "-",
    topic: topic || "-",
    homework: hasHomework
      ? "The student's homework is the file or image attached to this message; take the words from it."
      : "The homework file is not attached; use only the title, the summary and the topic.",
  });

  let raw;
  try {
    raw = await provider.generateStructured(prompt, VOCAB_SCHEMA, fileBytes, mimeType);
  } catch {
    return [];
  }

  const words = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.words : null;
  if (!Array.isArray(words)) return [];

  const cleaned = [];
  const seen = new Set();
  for (const item of words.slice(0, 15)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const word = cleanWord(item.word);
    const translation = String(item.translation_fa ?? "").trim();
    if (!word || !translation || !HAS_PERSIAN.test(translation) || seen.has(word)) continue;
    if (word.split(" ").length > 3 || word.length > 48) continue;
    seen.add(word);
    const entry = { word, translation_fa: translation };
    for (const key of ["example_en", "example_fa", "pos"]) {
      const value = String(item[key] ?? "").trim();
      if (!value) continue;
      if (key === "example_en" && !HAS_JAPANESE.test(value)) continue;
      if (key === "example_fa" && !HAS_PERSIAN.test(value)) continue;
      entry[key] = value.slice(0, 500);
    }
    cleaned.push(entry);
    if (cleaned.length >= 10) break;
  }
  return cleaned;
}

const DISALLOWED_WORD_CHARS = new RegExp(
  "[^\\u3040-\\u309F\\u30A0-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF" +
    "\\uF900-\\uFAFF\\uFF66-\\uFF9F\\uFF08\\uFF09" +
    "\\s]",
  "g",
);
const HAS_JAPANESE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]/;
const HAS_PERSIAN = /[\u0600-\u06FF]/;

function cleanWord(word) {
  let value = String(word ?? "").trim();
  value = value.replace(DISALLOWED_WORD_CHARS, "");
  value = value.replace(/\s+/g, " ").trim();
  return HAS_JAPANESE.test(value) ? value : "";
}
