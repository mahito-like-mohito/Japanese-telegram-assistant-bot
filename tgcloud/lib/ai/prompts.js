

export const SUMMARY_PROMPT_V1 = `You are a Japanese teacher analyzing a student's Japanese homework submission (an image of the practice or a file with it).

Write a SHORT Persian summary (1-2 sentences, friendly but accurate) of what the student
understood or practised, and name the grammar or vocabulary topic in it.

Return ONLY valid JSON with exactly this schema:
{
  "summary_fa": "...",
  "topic": "..."
}

Rules:
- summary_fa must be in Persian script and contain no Latin letters.
- topic must be a short Japanese label in Japanese script only for the grammar,
  particles, kanji, vocabulary or expression practised, e.g. "～た形", "助詞 は・が",
  "敬語", "旅行の語彙".
`;

// JLPT level controls Japanese difficulty while interface locale only controls instructions
export const LEVEL_GUIDE = {
  n5: `JLPT N5 (basic)
Target: about 800 basic words and 100 basic kanji; particles (は が を に で へ と も の か),
です/ます, plain present and past, ない, basic て-form and ている, たい, numbers, time, counters,
い- and な-adjectives, simple sentence structure.
Source use: take the word, particle or form practised in the file and put it in a NEW short
everyday sentence or two-line situation of your own (school, shopping, family, food, routine,
directions).
Formats: particle or ending in a blank; the word that fits a blank, all four options in one word
class (文脈規定); reading of a basic kanji word (漢字読み); the kanji for a hiragana word (表記);
the sentence closest in meaning (言い換え類義); one simple inference (who, what, why) from a short
situation (内容理解).
Question language: a short instruction in the exam language, then the Japanese material.
Sentences stay short (about 25 characters or fewer), mostly hiragana with only basic kanji, and
test one grammar point each.
Distractors: same word class and form as the answer, differing in one thing beginners confuse: a
particle (に/で/を/が), tense or polarity (ます/ました/ません), a similar verb (行く/来る/帰る), an
opposite adjective, or a wrong counter.
Challenge: the sentence holds one decisive cue (a time word, a place word, the meaning of the verb)
that rules out every wrong option.
Avoid: bare dictionary lookup, copying the source, long sentences, rare kanji, keigo, multiple
grammar points in one question.`,
  n4: `JLPT N4 (elementary)
Target: about 1,500 words and 300 kanji; everyday grammar and exchanges, including plain, past,
て and potential forms, the volitional, common conditionals (と・ば・たら・なら), relative clauses,
giving and receiving, introductory passive, causative and keigo, compound expressions
(そうだ・ようだ・ために・ように・すぎる・ながら・てしまう・ておく), and particles in context.
Source use: the everyday expressions and structures practised in the file, rebuilt in a NEW short
exchange of your own (two-line dialogue, short note, announcement).
Formats: grammar form or expression in a blank (文法形式の判断); two similar forms or particles
chosen by context; repair one realistic error (誤用修正); the natural reply or the rewrite with the
same meaning (言い換え類義); the word that fits a blank (文脈規定); reading or kanji of a word
sharing a kanji or word family with the file (漢字読み・表記); a two-step inference from an action
and its result (内容理解).
Question language: a short instruction in the exam language is the default, but blank-filling,
rewrite and reply questions may be fully Japanese. Sentences stay under about 40 characters; use only
kanji a learner at N4 or below would know and write other words in hiragana.
Distractors: same grammatical category as the answer: other て, た, ない or potential forms of the
same verb, sibling patterns (ように/ために, たら/ば/と, そうだ/ようだ, ている/てある), a plausible
but wrong conjugation, or a near-synonym with a different nuance.
Challenge: distinguish two similar forms or particles, repair one realistic error, choose a
natural response or rewrite, or make a two-step inference from action and result; the answer must
depend on a cue in the sentence that a careless reader would miss.
Avoid: advanced keigo, literary or technical wording, abstract arguments, and answers found by
matching one visible word.`,
  n3: `JLPT N3 (intermediate)
Target: about 3,700 words and 650 kanji; natural everyday Japanese, standard grammar in context,
complex sentences, cause and result, passive, causative and causative-passive patterns, idioms
and set phrases, basic keigo.
Source use: the grammar and vocabulary in the file, rebuilt in a NEW sentence pair, short dialogue
or short passage (2-3 sentences) of your own on the same theme.
Formats: grammar form or expression in a blank (文法形式の判断); the word that fits a blank by
meaning and collocation (文脈規定); reading of a kanji word (漢字読み); closest meaning of a marked
word or phrase (言い換え類義); the sentence in which a word is used correctly (用法); a natural
rewrite; the connective or expression that completes a short text (文章の文法); inference of intent,
cause, condition or omitted information from a short passage (内容理解).
Question language: fully Japanese wording is the default; add an exam-language instruction only when
a question type truly needs one. Sentences may be complex, but the vocabulary stays at N3 or below.
Distractors: sibling grammar patterns that differ in one condition (ばかり/だけ/しか,
わけだ/はずだ, ことになる/ことにする, によって/に対して/について), near-synonyms or same-field
words that differ in collocation, the right verb in the wrong voice (受身/使役), and a mixed-up
polite, humble or respectful form.
Challenge: combine grammar and meaning, choose a natural rewrite or expression, infer intent, cause,
condition or omitted information, or distinguish close idioms; the answer must depend on
two relevant cues.
Avoid: literary or technical difficulty, ambiguous wording, one-word trivia.`,
  n2: `JLPT N2 (advanced)
Target: about 6,000 words and 1,000 kanji; advanced natural and formal Japanese, multi-clause text,
abstract or technical vocabulary, nuanced synonyms, advanced grammar, full keigo
(尊敬語・謙譲語・丁寧語).
Source use: the advanced material and relationships in the file, rebuilt in a NEW multi-clause
sentence, formal or business exchange, or short passage (2-4 sentences) of your own on the same
theme.
Formats: grammar form in a blank where every option fits the syntax but only one fits the logic
(文法形式の判断); abstract or technical word in a blank (文脈規定); reading of a compound (漢字読み)
or word formation with prefixes and suffixes (語形成); closest meaning (言い換え類義); correct usage
of a word (用法); honorific or humble form for a given relationship and register; connective or
demonstrative that keeps a passage coherent (文章の文法); the writer's stance, reason, implied
consequence or most faithful reading (内容理解).
Question language: entirely Japanese in standard exam wording; no exam-language text.
Distractors: patterns of the same family that express a different relationship (cause, concession,
condition, purpose, limit); synonyms that differ in nuance, register or positive or negative
colour; swapped respectful and humble forms; connectives with the wrong logical relation. Each
wrong option fits the grammar or part of the meaning, but not the whole context.
Challenge: combine clause relations, register and lexical nuance; infer unstated intent, condition,
consequence or the writer's stance; or choose the most faithful reading; the answer must depend on
at least two advanced cues.
Avoid: simple conjugation or translation, trivia, outside facts, examples unrelated to the file's
topic.`,
  n1: `JLPT N1 (highest proficiency)
Target: about 10,000 words and 2,000 kanji; abstract, journalistic, literary or specialised
Japanese; compressed syntax; implicit meaning, subtle register, rhetorical nuance, context-dependent
expressions.
Source use: the evidence and themes in the file, rebuilt in a NEW compact passage (2-4 sentences,
essay or editorial register) or sentence of your own on the same theme. The file is the anchor; the
difficulty comes from the band.
Formats: fine-grained choice among near-equivalent formal or literary grammar patterns
(文法形式の判断); nuanced word choice in an abstract sentence (文脈規定); reading of a kanji word
(漢字読み); paraphrase of a compressed or idiomatic expression (言い換え類義); correct usage (用法);
cohesion, i.e. what a connective or reference word points to (文章の文法); implied meaning,
presupposition, attitude or rhetorical purpose, choosing the most precise interpretation
(内容理解).
Question language: entirely Japanese; no exam-language text.
Distractors: interpretations or expressions that are partly right: right topic but wrong degree,
right logic but wrong attitude, reversed cause and effect, over-generalisation, or a literal reading
that misses the implication; near-equivalent patterns that differ in register or presupposition.
Each wrong option is tempting and wrong for exactly one identifiable reason.
Challenge: resolve ambiguity, identify implied meaning, presupposition, cohesion, attitude or
rhetorical purpose, then compare interpretations and choose the most precise one; the answer must
rely on at least two high-level linguistic cues found in the question's own text.
Avoid: literal recall, elementary grammar, trivia, outside knowledge, obscure or archaic words no
N1 test would use, and context unrelated to the file's topic.`,
};

export const LEVELS = Object.keys(LEVEL_GUIDE);

// The question plan only uses formats allowed by the selected level
export const LEVEL_FORMATS = {
  n5: ["文脈規定", "言い換え類義", "内容理解", "漢字読み", "表記"],
  n4: ["文脈規定", "言い換え類義", "誤用修正", "内容理解", "漢字読み"],
  n3: ["文脈規定", "言い換え類義", "内容理解", "用法", "漢字読み"],
  n2: ["文脈規定", "言い換え類義", "内容理解", "用法", "語形成"],
  n1: ["文脈規定", "言い換え類義", "内容理解", "用法", "漢字読み"],
};

// Each format includes its shape so the model does not fall back to blank questions
const FORMAT_GLOSS = {
  文脈規定: "a Japanese sentence with a blank (...) and four short word options",
  言い換え類義: "a Japanese sentence with the phrase 「」 marked (no blank) and four paraphrase options",
  内容理解: "a short Japanese text (no blank) and four interpretation options",
  誤用修正: "a wrong Japanese sentence (no blank) and four corrected versions as the options",
  用法: "the tested word in 「」 as the stem (no example sentence) and four full-sentence options, exactly one using it correctly",
  漢字読み: "a Japanese kanji word and four readings",
  表記: "a Japanese hiragana word and four kanji spellings",
  語形成: "a Japanese word and four formed words",
};

// A numbered format plan prevents the model from repeating one question shape
function formatPlan(count, level) {
  const formats = LEVEL_FORMATS[level] ?? [];
  if (formats.length === 0) return "";
  const wanted = Math.max(1, Number(count) || 1);
  const listed = formats.slice(0, Math.min(wanted, formats.length));
  const lines = listed.map(
    (format, index) => `${index + 1}. ${format} (${FORMAT_GLOSS[format] ?? ""})`,
  );
  const more =
    wanted > formats.length
      ? " For the remaining questions, continue this list from the top, but never use a format twice in a row and never more than twice in the exam."
      : "";
  return (
    "QUESTION PLAN (one format per question, in this order):\n" +
    `${lines.join("\n")}\n` +
    "Neighbouring questions never repeat a format; if the file does not support a planned one, use the next in the list." +
    more
  );
}

export const EXAM_PROMPT_TEMPLATE = `You are an experienced Japanese teacher and JLPT item writer creating a level-calibrated exam from a student's attached homework (an image, a PDF, or another file).

SOURCE
Topic guess (unreliable): {topic}
AI summary (unreliable): {summary}
The attached file or image is the only authoritative source of what the student studied. Use the
topic guess and summary only as hints; the file wins when they disagree. Use only what you can
read with confidence, and never treat a mistake in the file (for example a wrong answer) as correct.

MISSION
Create exactly {count} multiple-choice questions grounded in the attached file. Each tests a readable
file target with the planned skill and has four options: exactly one correct, three realistic near misses.

HOW THE EXAM IS USED
On a phone, the student sees one question at a time and never the file, so questions must be compact
and self-contained.

DESIGN METHOD
- Extract exact Japanese learning targets first and cover central or repeated ones first. Each question
  tests one target or a distinct angle (form, meaning, nuance, contrast, register, inference); never use
  a minor detail while a central target is untested. With fewer targets than questions, vary the angle.
- Write new material: every question is a NEW sentence, dialogue or situation in a fresh context,
  never a copied sentence or long phrase from the file (reusing a single word or pattern is fine).
  Never ask what the file says or which sentence appears in it; the student must understand and
  apply the targets, not recognise them.
- Stay on the file's topic and skills. New sentences use only vocabulary and grammar at or below the
  selected level and never depend on outside facts, culture, history or trivia.
- The level comes from the selected band, never from the file. If it is easier, keep the exact targets
  and raise only the frame, nuance and closeness of alternatives within that family; never introduce
  unrelated grammar. If it is harder, test only the part that fits the band in band-level Japanese.
  Never lower the task to trivial recall.

QUESTION FORM
With the target fixed, the question plan below fixes the format of every question; the context, not
option shape, decides the answer.
When a format tests a marked word or phrase, use 「 」 (not an underline); mark every blank
with three dots, like this: ...
In dialogues, name the speakers in Japanese (for example 田中 and 山田), never in Latin.

DISTRACTOR DESIGN (critical)
- All options have the same kind and form: particles with particles, forms of the same verb, or full
  sentences of similar length, politeness and structure. Interpretations stay the same kind of statement.
- Each wrong option is a natural near miss with one clear cause: a confusable particle or pattern, wrong
  conjugation/tense/voice/politeness, sibling nuance, wrong collocation, look-alike kanji or reversed meaning.
- Exactly one option is defensible: test every option in the stem and change the frame if two work. No
  non-words, nonsense forms, unrelated words or absurd options.
- No clues from form: the correct option is not the longest, most detailed or most regular one; never use
  "all of the above", "none of the above" or "both", and never reveal the answer in the stem.

LEVEL CALIBRATION
Target level for every question: {level_guide}

Do not mix levels, and use only the question formats the level guide lists. Challenge comes from
reasoning and discrimination between close alternatives, as in the real JLPT, not obscure
vocabulary, long passages or unfair traps. Aim every question at the upper half of the band: a
student who studied the target must use context to distinguish one correct option from close alternatives.

{format_plan}

SILENT QUALITY CHECK (do this before you write the JSON; never print it)
1. File test: every question applies a clear file target in new material; no outside topic or copied sentence.
2. Answer test: insert each option in the stem; exactly one is natural and correct.
3. Distractor test: each wrong option is a same-kind near miss of similar length, wrong for one clear reason.
4. Independence test: no question reveals another's answer or tests the same point in the same way.
5. Format test: the stem matches its planned format, and neighbouring questions use different formats.

Return ONLY valid JSON with exactly this schema:
{{
  "questions": [
    {{
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "correct_index": 0,
      "explanation_fa": "..."
    }}
  ]
}}

Rules:
- Exactly {count} questions, no more, no less, and never repeat the same question.
- Every question has exactly 4 distinct options and exactly one defensible answer.
- The question holds only the stem: the short instruction and the Japanese material (a sentence
  with a blank, a marked phrase, a wrong sentence, or a short passage). The four choices belong
  only in the options array, one per entry; never write, number, or repeat them inside the
  question text. The stem always shows the material, never the options alone.
- Every question follows the format of its line in the question plan: only a 文脈規定 question has
  a blank (...) in the stem, and the other planned formats have none. In 用法, the stem is only the
  tested word in 「」 and each option is a full sentence using it, exactly one correctly. A repair
  question shows a wrong sentence in the stem and its correct option is a different sentence.
- Apart from the short instruction the language rule below allows, all assessed content,
  sentences, blanks, grammar points, vocabulary and answer choices must be Japanese, in Japanese
  script only (kanji, hiragana or katakana); write numbers with kanji numerals (for example
  三時, 二千円), not digits. Never add Latin letters or Persian text there and
  never translate an answer choice. Never translate or paraphrase the Japanese situation in the interface language.
- {language_rule}
- Use plain text only (no Markdown, HTML, asterisks, backticks, underscores or angle brackets)
  and keep every question compact for a phone: the whole question, instruction included, under about
  300 characters, each option under about 60. When a question has both an instruction in the exam
  language and Japanese material, put the instruction on its own first line and separate it from the
  Japanese material with a line break (written as \\n inside the JSON string).
- Every question targets a concrete grammar point, word or expression from the file and needs
  understanding; never reduce the exam to copying, transcription, dictionary lookup or one-word
  trivia.
- correct_index is an integer between 0 and 3.
- Neither the question nor explanation_fa may refer to an answer by its number or position
  (for example "the first option"), because the choices are randomized after creation.
- explanation_fa is the "why" the student reads right after a wrong pick. Write it in Persian and teach
  why their own pick was wrong: say in the first sentence that the option they picked does not fit this
  question, then name the correct option exactly as it is written in the choices and give the cue that
  only the correct option satisfies. Keep the Japanese material in Japanese: the correct option, tested
  word, cue and grammar point stay in Japanese script and only the explanation around them is Persian.
  Do not list every wrong option one by one. Friendly and encouraging, three to four short sentences, no Latin letters.
`;

function languageRule(locale) {
  if (locale === "en") {
    return (
      "Question language is set by the level guide. Where it allows an instruction in the " +
      "exam language, write one short, complete and meaningful instruction in English (for " +
      "example \"Choose the best word for the blank.\" for a blank, or \"Which option is " +
      "closest in meaning to the marked phrase?\" for a marked phrase), then the Japanese " +
      "material. Where it calls for fully Japanese questions, write the entire question in " +
      "Japanese with standard exam wording such as 「最も適切なものを選びなさい。」 for general " +
      "questions, or 「...に入れるのに最も適切なものを選びなさい。」 for blanks, and add no " +
      "English. All Japanese material, including every answer option, stays in Japanese, and an " +
      "instruction never mentions option numbers or letters."
    );
  }
  return (
    "Question language is set by the level guide. Where it allows an instruction in the " +
    "exam language, write one short, complete and meaningful instruction in Persian (Farsi), " +
    "for example «جای خالی را با مناسب‌ترین گزینه کامل کنید.» for a blank, or «کدام گزینه " +
    "نزدیک‌ترین معنای عبارت مشخص‌شده را دارد؟» for a marked phrase, then the Japanese material. " +
    "Where it calls for fully Japanese questions, write the entire question in " +
    "Japanese with standard exam wording such as 「最も適切なものを選びなさい。」 for general " +
    "questions, or 「...に入れるのに最も適切なものを選びなさい。」 for blanks, and add no " +
    "Persian. All Japanese material, including every answer option, stays in Japanese, and an " +
    "instruction never mentions option numbers or letters."
  );
}

export function examPrompt(topic, summary, count, level, options = {}) {
  if (!LEVEL_GUIDE[level]) {
    throw new RangeError(`unsupported exam level: ${level}`);
  }
  const locale = options.locale === "en" ? "en" : "fa";
  return formatTemplate(EXAM_PROMPT_TEMPLATE, {
    topic: topic || "日本語の文法・語彙",
    summary: summary || "-",
    count,
    level_guide: LEVEL_GUIDE[level],
    language_rule: languageRule(locale),
    format_plan: formatPlan(count, level),
  });
}

export function formatTemplate(template, values = {}) {
  return String(template).replace(/{{|}}|\{(\w+)\}/g, (match, name) => {
    if (match === "{{") return "{";
    if (match === "}}") return "}";
    return Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match;
  });
}
