
import { api, ApiError } from "../api.js";
import { dayMonthLabel, dayOfMonthLabel } from "../calendar.js";
import { append, el, icon, ICONS } from "../dom.js";
import { errorText, num, percent, t } from "../i18n/index.js";
import { haptic } from "../telegram.js";
import { empty, errorState, sectionHead, skeletons, toast } from "../ui.js";

export const meta = { key: "vocab", titleKey: "vocab.title", eyebrowKey: "vocab.eyebrow" };

let mode = "list";
let query = "";
let searchTimer = null;
let vocabToken = 0;

let searchInput = null;
let addFormNode = null;
let syncAddLabels = null;
let tabNodes = [];
let layout = null;

let wordTotal = 0;
let wordDue = 0;

function addNoteText() {
  return `${num(wordTotal)} · ${t("vocab.dueCount", { n: num(wordDue) })}`;
}

// Stale timers cannot update detached nodes
function clearSearchTimer() {
  if (!searchTimer) return;
  clearTimeout(searchTimer);
  searchTimer = null;
}

function searchField() {
  if (searchInput) return searchInput;
  searchInput = el("input.field__input", {
    type: "search",
    maxlength: "64",
  });
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    if (searchTimer) clearTimeout(searchTimer);
    // Search inputs stay mounted to preserve focus and caret
    searchTimer = setTimeout(() => {
      searchTimer = null;
      paint();
    }, 300);
  });
  return searchInput;
}

function syncTabs() {
  for (const tab of tabNodes) {
    tab.node.setAttribute("aria-pressed", String(mode === tab.key));
    tab.node.textContent = t(tab.labelKey);
  }
}

function tabsNode(onSwitch) {
  if (!tabNodes.length) {
    tabNodes = [
      { key: "list", labelKey: "vocab.tab.all" },
      { key: "due", labelKey: "vocab.tab.due" },
    ].map((tab) => ({
      ...tab,
      node: el("button.choice", {
        type: "button",
        onclick: () => {
          if (mode === tab.key) return;
          mode = tab.key;
          syncTabs();
          onSwitch();
        },
      }),
    }));
  }
  syncTabs();
  return el("div.choices", null, tabNodes.map((tab) => tab.node));
}

function header(onSwitch) {
  const search = searchField();
  search.placeholder = t("vocab.searchPlaceholder");
  search.setAttribute("aria-label", t("vocab.searchPlaceholder"));
  if (search.value !== query) search.value = query;
  return el("div.section", null, [
    el("div.field", null, [
      el("span.field__label", { text: t("vocab.searchLabel") }),
      el("div.search", null, [
        el("span.search__icon", null, icon(ICONS.search)),
        search,
      ]),
    ]),
    tabsNode(onSwitch),
  ]);
}

function vocabCard(card, onDelete) {
  const del = el("button.btn.btn--danger.btn--sm", {
    type: "button",
    "aria-label": t("vocab.delete"),
  }, [icon(ICONS.trash)]);
  del.addEventListener("click", async () => {
    del.disabled = true;
    try {
      await api.vocabDelete(card.id);
      toast(t("vocab.deleted"));
      onDelete();
    } catch (e) {
      toast(e instanceof ApiError ? errorText(e.code) : t("app.error"), true);
      del.disabled = false;
    }
  });

  const meta = [];
  if (card.pos) meta.push(card.pos);
  meta.push(`${t("vocab.interval")}: ${num(card.interval_days ?? 0)}`);

  return el("div.card", null, [
    el("div.card__top", null, [
      el("div", null, [
        el("h3.card__title", { text: card.word_en }),
        el("p.card__text", { text: card.translation_fa }),
        card.example_en ? el("p.card__text", { text: card.example_en }) : null,
      ]),
      del,
    ]),
    el(
      "div.card__meta",
      null,
      meta.map((part) => el("span", { text: part })),
    ),
  ]);
}

function addForm(onAdded) {
  if (addFormNode) return addFormNode;
  const wordInput = el("input.field__input", {
    type: "text",
    maxlength: "128",
  });
  const transInput = el("input.field__input", {
    type: "text",
    maxlength: "255",
  });
  const addBtn = el("button.btn.btn--block.mt-4", { type: "button" });
  addBtn.addEventListener("click", async () => {
    const word = wordInput.value.trim();
    const trans = transInput.value.trim();
    if (!word || !trans) {
      toast(t("vocab.err.bothRequired"), true);
      return;
    }
    addBtn.disabled = true;
    try {
      await api.vocabCreate({ word_en: word, translation_fa: trans });
      haptic("success");
      toast(t("vocab.added"));
      wordInput.value = "";
      transInput.value = "";
      onAdded();
    } catch (e) {
      haptic("error");
      toast(e instanceof ApiError ? errorText(e.code) : t("app.error"), true);
    } finally {
      addBtn.disabled = false;
    }
  });

  const headNode = sectionHead(t("vocab.addTitle"));
  const titleNode = headNode.querySelector(".section__title");
  const noteNode = el("span.section__note");
  append(headNode, noteNode);
  const wordLabel = el("span.field__label", { text: t("vocab.wordLabel") });
  const transLabel = el("span.field__label", { text: t("vocab.translationLabel") });

  addFormNode = el("div", null, [
    headNode,
    el("div.field", null, [wordLabel, wordInput]),
    el("div.field", null, [transLabel, transInput]),
    addBtn,
  ]);

  syncAddLabels = () => {
    if (titleNode) titleNode.textContent = t("vocab.addTitle");
    wordLabel.textContent = t("vocab.wordLabel");
    transLabel.textContent = t("vocab.translationLabel");
    noteNode.textContent = addNoteText();
    wordInput.placeholder = t("vocab.wordPlaceholder");
    wordInput.setAttribute("aria-label", t("vocab.wordPlaceholder"));
    transInput.placeholder = t("vocab.translationPlaceholder");
    transInput.setAttribute("aria-label", t("vocab.translationPlaceholder"));
    addBtn.textContent = t("vocab.add");
  };
  syncAddLabels();
  return addFormNode;
}

function accuracyLabel(accuracy) {
  if (accuracy === null || accuracy === undefined) return t("vocab.noData");
  return percent(Math.round(accuracy * 100));
}

function activitySection(activity) {
  const days = activity ?? [];
  if (!days.length) return null;

  const total = days.reduce((sum, day) => sum + (day.reviews ?? 0), 0);
  let peak = null;
  for (const day of days) {
    if (!peak || (day.reviews ?? 0) > (peak.reviews ?? 0)) peak = day;
  }
  const max = Math.max(1, peak?.reviews ?? 0);

  const summary =
    total > 0 && peak
      ? [
          t("vocab.activitySummary", {
            reviews: num(total),
            days: num(days.length),
          }),
          t("vocab.activityAvg", {
            n: num(Number((total / days.length).toFixed(1))),
          }),
          t("vocab.activityBest", {
            date: dayMonthLabel(peak.date),
            n: num(peak.reviews ?? 0),
          }),
        ]
      : [t("vocab.activityEmpty", { days: num(days.length) })];

  const bars = el(
    "div.bars",
    { role: "img", "aria-label": summary.join(" · ") },
    days.map((day) => {
      const count = day.reviews ?? 0;
      const height = count > 0 ? Math.max(6, Math.round((count / max) * 100)) : 0;
      return el(
        "div.bar",
        { title: `${dayMonthLabel(day.date)}: ${num(count)}` },
        [
          el("div.bar__plot", null, [
            el("div.bar__track", null, [
              height > 0
                ? el("div.bar__fill", { style: `height:${height}%` })
                : null,
            ]),
            el("span.bar__value", {
              style: `bottom:calc(${height}% + 2px)`,
              text: num(count),
            }),
          ]),
          el("div.bar__label", { text: dayOfMonthLabel(day.date) }),
        ],
      );
    }),
  );

  return el("div.mt-4", null, [
    sectionHead(t("vocab.activityTitle")),
    bars,
    el(
      "div.chart__summary",
      null,
      summary.map((line) => el("div", { text: line })),
    ),
  ]);
}

function progressSection(st) {
  const tiles = [
    [t("vocab.statTotal"), st.total ?? 0],
    [t("vocab.statDue"), st.due ?? 0],
    [t("vocab.statMastered"), st.stages?.mastered ?? 0],
    [t("vocab.statAccuracy"), null],
  ];
  const tilesNode = el("div.stats", null, [
    ...tiles.slice(0, 3).map(([label, value]) =>
      el("div.stat", null, [
        el("div.stat__value", { text: num(value) }),
        el("div.stat__label", { text: label }),
      ]),
    ),
    el("div.stat", null, [
      el("div.stat__value", { text: accuracyLabel(st.accuracy_30d) }),
      el("div.stat__label", { text: t("vocab.statAccuracy") }),
    ]),
  ]);

  const total = Math.max(1, st.total ?? 0);
  const segs = ["new", "learning", "mastered"].map((key) => {
    const count = st.stages?.[key] ?? 0;
    const pct = Math.max(count > 0 ? 4 : 0, Math.round((count / total) * 100));
    return el("div.stages__seg", {
      dataset: { stage: key },
      style: `width:${pct}%`,
      title: `${t(`vocab.stage.${key}`)}: ${num(count)}`,
    });
  });
  const legend = el(
    "div.card__meta",
    null,
    ["new", "learning", "mastered"].map((key) =>
      el("span", { text: `${t(`vocab.stage.${key}`)}: ${num(st.stages?.[key] ?? 0)}` }),
    ),
  );

  return el("div.section", null, [
    sectionHead(t("vocab.progressTitle")),
    tilesNode,
    el("div.mt-4", null, [
      sectionHead(t("vocab.stagesTitle")),
      el("div.stages", null, segs),
      legend,
    ]),
    activitySection(st.activity),
  ]);
}

function buildLayout() {
  const stats = el("div.section");
  const head = el("div");
  const add = el("div.mb-4");
  const cards = el("div");
  const list = el("div.section", null, [head, add, cards]);
  add.append(addForm(() => paint()));
  syncAddLabels?.();
  return { stats, head, add, cards, list };
}

async function loadList() {
  const token = ++vocabToken;
  const target = layout;
  target.cards.replaceChildren(skeletons(3));

  let data;
  try {
    data = await api.vocab(query ? { q: query } : {});
  } catch (e) {
    if (token !== vocabToken) return;
    target.cards.replaceChildren(
      errorState(e instanceof ApiError ? errorText(e.code) : t("app.error"), () => paint()),
    );
    return;
  }
  if (token !== vocabToken) return;

  let st = null;
  try {
    st = await api.vocabStats();
  } catch {
  }
  if (token !== vocabToken) return;
  target.stats.replaceChildren(...(st && (st.total ?? 0) > 0 ? [progressSection(st)] : []));

  const items = data?.items ?? [];
  wordTotal = data?.total ?? 0;
  wordDue = data?.due ?? 0;
  target.head.replaceChildren();
  target.add.hidden = false;
  syncAddLabels?.();

  if (!items.length) {
    target.cards.replaceChildren(
      empty("vocab.emptyTitle", query ? "vocab.emptySearchText" : "vocab.emptyText"),
    );
    return;
  }
  target.cards.replaceChildren(...items.map((card) => vocabCard(card, () => paint())));
}

async function loadDue() {
  const token = ++vocabToken;
  const target = layout;
  target.cards.replaceChildren(skeletons(2));

  let data;
  try {
    data = await api.vocabDue();
  } catch (e) {
    if (token !== vocabToken) return;
    target.cards.replaceChildren(
      errorState(e instanceof ApiError ? errorText(e.code) : t("app.error"), () => paint()),
    );
    return;
  }
  if (token !== vocabToken) return;

  const queue = data.items ?? [];
  target.stats.replaceChildren();
  target.add.hidden = true;

  if (!queue.length) {
    target.head.replaceChildren();
    target.cards.replaceChildren(empty("vocab.emptyDueTitle", "vocab.emptyDueText"));
    return;
  }
  target.head.replaceChildren(sectionHead(t("vocab.dueTitle"), t("vocab.dueHint")));

  const cardBox = el("div");
  target.cards.replaceChildren(cardBox);

  let index = 0;

  function showCard() {
    cardBox.replaceChildren();
    if (index >= queue.length) {
      append(cardBox, [
        el("blockquote.quote", null, [
          el("span.quote__tag", { text: t("vocab.doneTag") }),
          el("span", { text: t("vocab.done") }),
        ]),
      ]);
      return;
    }
    const card = queue[index];
    const translation = el("blockquote.quote", { hidden: true }, [
      el("span.quote__tag", { text: t("vocab.translationLabel") }),
      el("span", { text: card.translation_fa }),
    ]);
    const example = card.example_en
      ? el("p.card__text", { hidden: true, text: card.example_en })
      : null;
    const gradeRow = el("div.choices");
    gradeRow.hidden = true;

    const reveal = el("button.btn.btn--ghost.btn--block", {
      type: "button",
      text: t("vocab.reveal"),
    });
    reveal.addEventListener("click", () => {
      haptic("light");
      translation.hidden = false;
      if (example) example.hidden = false;
      reveal.hidden = true;
      gradeRow.hidden = false;
    });

    for (const [grade, labelKey] of [
      [0, "vocab.again"],
      [1, "vocab.hard"],
      [2, "vocab.good"],
      [3, "vocab.easy"],
    ]) {
      const btn = el("button.choice", { type: "button", text: t(labelKey) });
      btn.addEventListener("click", async () => {
        for (const b of gradeRow.children) b.disabled = true;
        try {
          await api.vocabReview(card.id, grade);
          haptic("light");
        } catch (e) {
          haptic("error");
          toast(e instanceof ApiError ? errorText(e.code) : t("app.error"), true);
          for (const b of gradeRow.children) b.disabled = false;
          return;
        }
        index += 1;
        showCard();
      });
      gradeRow.append(btn);
    }

    append(cardBox, [
      el("div.card", null, [
        el("div.quiz__step", null, [
          el("span.quiz__count", { text: `${num(index + 1)} / ${num(queue.length)}` }),
        ]),
        el("p.quiz__question", { text: card.word_en }),
        card.pos ? el("div.card__meta", null, [el("span", { text: card.pos })]) : null,
        translation,
        example,
        el("div.mt-3", null, [reveal]),
        el("div.mt-3", null, [gradeRow]),
      ]),
    ]);
  }

  showCard();
}

async function paint() {
  clearSearchTimer();
  if (!layout) return;
  if (mode === "due") {
    await loadDue();
  } else {
    await loadList();
  }
}

export async function render(view) {
  layout = buildLayout();
  view.replaceChildren(header(() => paint()), layout.stats, layout.list);
  await paint();
}
