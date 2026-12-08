// Suggested words are stored only after student confirmation

import { upsertVocab } from "../repo/vocab.js";

export async function saveVocabWords(userId, words, assignmentId = null) {
  let saved = 0;
  for (const entry of words ?? []) {
    if (!entry || typeof entry !== "object") continue;
    try {
      await upsertVocab(
        userId,
        entry.word,
        entry.translation_fa,
        entry.example_en ?? null,
        entry.example_fa ?? null,
        entry.pos ?? null,
        "auto",
        assignmentId,
      );
      saved += 1;
    } catch (error) {
      console.error("vocab upsert failed", entry.word, error);
    }
  }
  return saved;
}
