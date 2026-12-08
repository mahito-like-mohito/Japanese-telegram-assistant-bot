
import { badRequest, currentUser, fieldInt, notFound } from "../lib/api.js";
import { vocabCardDict } from "../lib/presenters.js";
import { reviewVocab } from "../lib/repo/vocab.js";
import { GRADE_AGAIN, GRADE_EASY, GRADE_GOOD, GRADE_HARD } from "../lib/services/vocab_srs.js";

const VALID_GRADES = [GRADE_AGAIN, GRADE_HARD, GRADE_GOOD, GRADE_EASY];

export default async function vocabReview(input, ctx) {
  const user = await currentUser(ctx);

  const cardId = fieldInt(input, "card_id");
  const grade = fieldInt(input, "grade");
  if (!VALID_GRADES.includes(grade)) {
    badRequest("invalid_grade", `grade must be one of ${VALID_GRADES}`);
  }

  const card = await reviewVocab(cardId, user.id, grade);
  if (!card) {
    notFound("card_not_found");
  }
  return { card: vocabCardDict(card) };
}
