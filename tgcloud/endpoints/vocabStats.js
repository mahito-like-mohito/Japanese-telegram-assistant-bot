
import { currentUser } from "../lib/api.js";
import { vocabStats } from "../lib/services/vocab_stats.js";

export default async function vocabStatsEndpoint(input, ctx) {
  const user = await currentUser(ctx);
  return await vocabStats(user.id);
}
