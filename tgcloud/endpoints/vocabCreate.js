
import { badRequest, currentUser, fieldStr } from "../lib/api.js";
import { vocabCardDict } from "../lib/presenters.js";
import { upsertVocab } from "../lib/repo/vocab.js";
import { normalizeWord } from "../lib/services/vocab_srs.js";

export default async function vocabCreate(input, ctx) {
  const user = await currentUser(ctx);

  const word = fieldStr(input, "word_en", true, 128);
  const translation = fieldStr(input, "translation_fa", true, 255);
  if (!word || !translation) {
    badRequest("missing_field", "word_en and translation_fa are required");
  }
  const exampleEn = fieldStr(input, "example_en", false, 500);
  const exampleFa = fieldStr(input, "example_fa", false, 500);
  const pos = fieldStr(input, "pos", false, 32);

  if (!normalizeWord(word)) {
    badRequest("invalid_word", "word is empty");
  }

  const card = await upsertVocab(
    user.id,
    word.trim(),
    translation.trim(),
    exampleEn,
    exampleFa,
    pos,
  );
  return { card: vocabCardDict(card) };
}
