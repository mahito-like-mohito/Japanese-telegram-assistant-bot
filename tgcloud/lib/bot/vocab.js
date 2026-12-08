
import { GRADE_AGAIN, GRADE_EASY, GRADE_GOOD, GRADE_HARD } from "../services/vocab_srs.js";
import { sendText } from "./_helpers.js";
import { vocabGradeKeyboard } from "./keyboards.js";
import { textsFor } from "./texts.js";

export const GRADES = {
  again: GRADE_AGAIN,
  hard: GRADE_HARD,
  good: GRADE_GOOD,
  easy: GRADE_EASY,
};

export async function sendVocabReviewCard(chatId, card, locale = "fa") {
  const table = textsFor(locale);
  await sendText(
    chatId,
    table.vocabCardLines(card.word_en, card.translation_fa, card.example_en, card.example_fa),
    vocabGradeKeyboard(card.id, GRADES, locale),
  );
}
