
import { currentUser, intParam } from "../lib/api.js";
import { vocabCardDict } from "../lib/presenters.js";
import { countDue, countVocab, listVocab } from "../lib/repo/vocab.js";

export default async function vocab(input, ctx) {
  const user = await currentUser(ctx);

  const q = input?.q === undefined || input?.q === null ? null : String(input.q);
  const limit = intParam(input?.limit, 50, { min: 1, max: 100, code: "invalid_pagination" });
  const offset = intParam(input?.offset, 0, { min: 0, code: "invalid_pagination" });

  const cards = await listVocab(user.id, limit, offset, q);
  const total = await countVocab(user.id);
  const due = await countDue(user.id);

  return { items: cards.map((card) => vocabCardDict(card)), total, due, q };
}
