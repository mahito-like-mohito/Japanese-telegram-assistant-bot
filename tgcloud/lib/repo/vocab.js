
import { and, deleteRows, eq, insertRow, selectAll, selectOne, sql, updateRow } from "../db.js";
import { isoUtc } from "../time.js";
import { GRADE_AGAIN, nextDueAt, nextInterval, normalizeWord } from "../services/vocab_srs.js";
import { inWhere, nowIso } from "../_shared.js";

export async function upsertVocab(
  userId,
  wordEn,
  translationFa,
  exampleEn = null,
  exampleFa = null,
  pos = null,
  source = "manual",
  assignmentId = null,
  now = null,
) {
  const word = String(wordEn ?? "").trim();
  const translation = String(translationFa ?? "").trim();
  const norm = normalizeWord(word);
  if (!word || !translation) throw new Error("word and translation are required");

  const existing = await selectOne(
    sql`SELECT * FROM vocab_cards WHERE ${and(eq("user_id", userId), eq("word_en_norm", norm))} LIMIT 1`,
  );
  if (existing) {
    const data = { word_en: word, translation_fa: translation, updated_at: isoUtc() };
    if (exampleEn !== null && exampleEn !== undefined) data.example_en = exampleEn;
    if (exampleFa !== null && exampleFa !== undefined) data.example_fa = exampleFa;
    if (pos !== null && pos !== undefined) data.pos = pos;
    await updateRow("vocab_cards", data, "id = :id", { ":id": existing.id });
    return await getVocab(existing.id);
  }

  const current = nowIso(now);
  try {
    const id = await insertRow("vocab_cards", {
      user_id: userId,
      word_en: word,
      word_en_norm: norm,
      translation_fa: translation,
      example_en: exampleEn ?? null,
      example_fa: exampleFa ?? null,
      pos: pos ?? null,
      source,
      assignment_id: assignmentId ?? null,
      ease_factor: 2.5,
      interval_days: 0,
      repetitions: 0,
      lapses: 0,
      due_at: current,
      last_reviewed_at: null,
      created_at: isoUtc(),
      updated_at: isoUtc(),
    });
    return await getVocab(id);
  } catch (error) {
    const raced = await selectOne(
      sql`SELECT * FROM vocab_cards WHERE ${and(eq("user_id", userId), eq("word_en_norm", norm))} LIMIT 1`,
    );
    if (!raced) throw error;
    return await upsertVocab(
      userId,
      wordEn,
      translationFa,
      exampleEn,
      exampleFa,
      pos,
      source,
      assignmentId,
      now,
    );
  }
}

export async function listVocab(userId, limit = 50, offset = 0, q = null) {
  const conditions = [eq("user_id", userId)];
  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim().toLowerCase()}%`;
    conditions.push(sql`(LOWER("word_en") LIKE ${pattern} OR LOWER("translation_fa") LIKE ${pattern})`);
  }
  return await selectAll(sql`
    SELECT * FROM vocab_cards
    WHERE ${and(...conditions)}
    ORDER BY created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `);
}

export async function countVocab(userId) {
  const row = await selectOne(
    sql`SELECT COUNT(*) AS count FROM vocab_cards WHERE ${eq("user_id", userId)}`,
  );
  return Number(row?.count ?? 0);
}

export async function countDue(userId, now = null) {
  const current = nowIso(now);
  const row = await selectOne(sql`
    SELECT COUNT(*) AS count FROM vocab_cards
    WHERE ${and(eq("user_id", userId), sql`due_at <= ${current}`)}
  `);
  return Number(row?.count ?? 0);
}

export async function listDue(userId, limit = 20, now = null) {
  const current = nowIso(now);
  return await selectAll(sql`
    SELECT * FROM vocab_cards
    WHERE ${and(eq("user_id", userId), sql`due_at <= ${current}`)}
    ORDER BY due_at ASC, interval_days ASC
    LIMIT ${limit}
  `);
}

export async function getVocab(cardId) {
  return await selectOne(sql`SELECT * FROM vocab_cards WHERE ${eq("id", cardId)} LIMIT 1`);
}

export async function deleteVocab(cardId, userId) {
  const card = await selectOne(
    sql`SELECT * FROM vocab_cards WHERE ${and(eq("id", cardId), eq("user_id", userId))} LIMIT 1`,
  );
  if (!card) return false;
  await deleteVocabRows([card.id]);
  return true;
}

export async function reviewVocab(cardId, userId, grade, now = null) {
  const card = await selectOne(
    sql`SELECT * FROM vocab_cards WHERE ${and(eq("id", cardId), eq("user_id", userId))} LIMIT 1`,
  );
  if (!card) return null;

  const current = nowIso(now);
  const [ease, interval, repetitions] = nextInterval(
    Number(card.ease_factor ?? 2.5),
    Number(card.interval_days ?? 0),
    Number(card.repetitions ?? 0),
    grade,
  );
  const lapses = Number(card.lapses ?? 0) + (grade === GRADE_AGAIN ? 1 : 0);

  await insertRow("vocab_reviews", {
    user_id: userId,
    card_id: card.id,
    grade,
    reviewed_at: current,
    created_at: isoUtc(),
    updated_at: isoUtc(),
  });
  await updateRow(
    "vocab_cards",
    {
      ease_factor: ease,
      interval_days: interval,
      repetitions,
      lapses,
      last_reviewed_at: current,
      due_at: nextDueAt(interval, current),
      updated_at: isoUtc(),
    },
    "id = :id",
    { ":id": card.id },
  );
  return await getVocab(card.id);
}

export async function deleteVocabRows(cardIds) {
  if (!cardIds || cardIds.length === 0) return 0;
  const reviews = inWhere("card_id", cardIds);
  await deleteRows("vocab_reviews", reviews.text, reviews.params);
  const cards = inWhere("id", cardIds);
  return await deleteRows("vocab_cards", cards.text, cards.params);
}
