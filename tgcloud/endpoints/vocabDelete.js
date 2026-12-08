
import { currentUser, fieldInt, notFound } from "../lib/api.js";
import { deleteVocab } from "../lib/repo/vocab.js";

export default async function vocabDelete(input, ctx) {
  const user = await currentUser(ctx);

  const cardId = fieldInt(input, "card_id");
  const ok = await deleteVocab(cardId, user.id);
  if (!ok) {
    notFound("card_not_found");
  }
  return { deleted: cardId };
}
