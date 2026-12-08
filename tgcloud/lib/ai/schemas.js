
const HAS_JAPANESE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]/;
const HAS_PERSIAN = /[\u0600-\u06FF]/;
const HAS_LATIN = /[A-Za-z]/;
const HAS_LATIN_OR_NUMBER = /[A-Za-z0-9]/;
// Persian text and invisible direction marks need explicit detection
const PERSIAN_SCRIPT = /[\u0600-\u06FF\u200c\u200f]/g;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

// Persian glosses are removed only when Japanese or Latin answer content remains
export function stripPersianGloss(value) {
  return String(value ?? "")
    .replace(PERSIAN_SCRIPT, " ")
    .replace(/[（(]\s*[）)]/g, "")
    .replace(/[\s\u3000]+/g, " ")
    .replace(/^[\s\-–—:：]+/, "")
    .replace(/[\s\-–—:：]+$/, "")
    .trim();
}

// Repeated option lists are removed from question stems without cutting shared words
export function stripOptionsFromQuestion(question, options) {
  const text = String(question ?? "");
  const list = (options ?? [])
    .map((option) => String(option ?? "").trim())
    .filter((option) => option.length > 0);
  if (list.length === 0) return text;
  const start = optionListStart(text, list);
  if (start < 0) return text;
  const before = text.slice(0, start);
  // The first option number belongs to the copied list
  const marker = /[\s\u3000]*\d{1,2}\s*[.、)．:：]\s*$/.exec(before);
  const stem = (marker ? before.slice(0, marker.index) : before)
    .replace(/[\s\u3000:：]+$/, "")
    .trim();
  // The copied list must not consume the entire question
  if (!stem) return text;
  return stem;
}

// The latest ordered copy is removed so shared stem words stay intact
function optionListStart(text, list) {
  let best = -1;
  let from = 0;
  for (;;) {
    const index = text.indexOf(list[0], from);
    if (index < 0) break;
    if (choicesFollowInOrder(text, list, index)) best = index;
    from = index + 1;
  }
  if (best < 0) return -1;
  // A copy needs a numbered start or separate option lines
  const before = text.slice(Math.max(0, best - 16), best);
  const after = text.slice(best);
  const numbered = /\d{1,2}\s*[.、)．]/.test(before) || /\d{1,2}\s*[.、)．]/.test(after);
  if (!numbered && !after.includes("\n")) return -1;
  return best;
}

function choicesFollowInOrder(text, list, start) {
  let cursor = start;
  for (let index = 1; index < list.length; index += 1) {
    const next = text.indexOf(list[index], cursor + list[index - 1].length);
    if (next < 0) return false;
    cursor = next;
  }
  return true;
}

const JAPANESE_OPENERS = ["「", "『", "【", "（"];

// Japanese sentences start on a new line so mixed scripts stay readable
export function splitInstructionAndJapanese(question) {
  const text = String(question ?? "");
  const index = text.search(HAS_JAPANESE);
  if (index < 0) return text;
  const prefix = text.slice(0, index);
  if (prefix.includes("\n")) return text;
  let head = prefix.replace(/[\s\u3000]+$/, "");
  if (!head) return text;
  // Text before the Japanese sentence must be an interface instruction
  if (!/[\u0600-\u06FF\u200cA-Za-z0-9]/.test(head)) return text;
  // Grammar notes inside the instruction do not force a line split
  if (/[~\u301c]$/.test(head)) return text;
  let carry = "";
  const opener = head[head.length - 1];
  if (JAPANESE_OPENERS.includes(opener)) {
    carry = opener;
    head = head.slice(0, -1).replace(/[\s\u3000]+$/, "");
    if (!head) return text;
  }
  const tail = text.slice(index).replace(/^[\s\u3000]+/, "");
  return `${head}\n${carry}${tail}`;
}

export class QuizData {
  constructor(question, options, correctIndex, explanationFa) {
    this.question = question;
    this.options = options;
    this.correct_index = correctIndex;
    this.explanation_fa = explanationFa;
  }

  static parse(raw, locale = null, parseOptions = {}) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ValidationError("question must be an object");
    }
    const question = raw.question;
    if (typeof question !== "string" || question.trim() === "") {
      throw new ValidationError("question must not be empty");
    }
    const options = raw.options;
    if (!Array.isArray(options)) {
      throw new ValidationError("options must be a list");
    }
    if (options.length !== 4) {
      throw new ValidationError("exactly 4 options required");
    }
    if (options.some((option) => typeof option !== "string" || option.trim() === "")) {
      throw new ValidationError("options must not be empty");
    }
    if (
      options.some(
        (option) =>
          (!HAS_JAPANESE.test(option) && !HAS_LATIN_OR_NUMBER.test(option)) ||
          HAS_PERSIAN.test(option),
      )
    ) {
      throw new ValidationError(
        "every option must contain Japanese or a Latin technical term and no Persian text",
      );
    }
    const normalizedOptions = options.map((option) => option.trim());
    if (new Set(normalizedOptions).size !== normalizedOptions.length) {
      throw new ValidationError("options must be distinct");
    }
    // Option copies are removed and Japanese sentences are split before validation
    const stem = splitInstructionAndJapanese(
      stripOptionsFromQuestion(question, normalizedOptions),
    );
    // Blank only stems are rejected while instruction only stems can use options as sentences
    const lastLine = stem.split("\n").pop() ?? "";
    if (!lastLine.replace(/[.\u2026\s\u3000]/g, "")) {
      throw new ValidationError("the question must hold the material");
    }
    // Latin technical terms from source files remain valid answer content
    if (locale === "en" && HAS_PERSIAN.test(stem)) {
      throw new ValidationError("an English question must not contain Persian text");
    }
    if (locale !== "fa" && locale !== "en" && HAS_LATIN.test(stem) && HAS_PERSIAN.test(stem)) {
      throw new ValidationError("question must not mix Latin and Persian text");
    }
    const correctIndex = raw.correct_index;
    if (typeof correctIndex !== "number" || !Number.isInteger(correctIndex)) {
      throw new ValidationError("correct_index must be an integer");
    }
    if (correctIndex < 0 || correctIndex > 3) {
      throw new ValidationError("correct_index must be between 0 and 3");
    }
    const explanationFa = raw.explanation_fa;
    // Missing explanations become null during repair
    const allowMissingExplanation = parseOptions?.allowMissingExplanation === true;
    let explanation = null;
    if (typeof explanationFa !== "string" || explanationFa.trim() === "") {
      if (!allowMissingExplanation) {
        throw new ValidationError("explanation_fa must not be empty");
      }
    } else if (!HAS_PERSIAN.test(explanationFa)) {
      if (!allowMissingExplanation) {
        throw new ValidationError("explanation_fa must contain Persian script");
      }
    } else {
      explanation = explanationFa;
    }
    return new QuizData(stem, [...options], correctIndex, explanation);
  }
}

export class SummaryResult {
  constructor(summaryFa, topic) {
    this.summary_fa = summaryFa;
    this.topic = topic;
  }

  static parse(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ValidationError("summary must be an object");
    }
    const summaryFa = raw.summary_fa;
    if (typeof summaryFa !== "string" || summaryFa.trim() === "") {
      throw new ValidationError("summary_fa must not be empty");
    }
    if (!HAS_PERSIAN.test(summaryFa)) {
      throw new ValidationError("summary_fa must contain Persian script");
    }
    const topic = raw.topic === undefined || raw.topic === null ? "" : raw.topic;
    if (typeof topic !== "string" || topic.trim() === "") {
      throw new ValidationError("topic must not be empty");
    }
    // Technical labels in another script do not invalidate an otherwise useful summary
    return new SummaryResult(summaryFa, topic);
  }
}

export class ExamResult {
  constructor(questions) {
    this.questions = questions;
  }

  static parse(raw, expectedCount = null, locale = null) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ValidationError("exam must be an object");
    }
    const questions = raw.questions;
    if (!Array.isArray(questions)) {
      throw new ValidationError("questions must be a list");
    }
    if (questions.length === 0) {
      throw new ValidationError("at least one question required");
    }
    if (expectedCount !== null && questions.length !== expectedCount) {
      throw new ValidationError(`exactly ${expectedCount} questions required`);
    }
    const parsed = questions.map((item) => QuizData.parse(item, locale));
    const stems = new Set(parsed.map((question) => question.question.trim()));
    if (stems.size !== parsed.length) {
      throw new ValidationError("questions must be distinct");
    }
    return new ExamResult(parsed);
  }
}
