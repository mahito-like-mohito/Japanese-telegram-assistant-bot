
import { currentUser, intParam } from "../lib/api.js";
import { vocabCardDict } from "../lib/presenters.js";
import { listDue } from "../lib/repo/vocab.js";

export default async function vocabDue(input, ctx) {
  const user = await currentUser(ctx);
  const limit = intParam(input?.limit, 20, { min: 1, max: 50, code: "invalid_limit" });
  const cards = await listDue(user.id, limit);
  return { items: cards.map((card) => vocabCardDict(card)), count: cards.length };
}
