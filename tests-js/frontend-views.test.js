
import test from "node:test";
import assert from "node:assert/strict";

import { findAll, installDom, jsonResponse, StubNode } from "./helpers/dom.js";

const { document, body } = installDom();

function shell(tag, id, className = "") {
  const element = new StubNode(tag);
  element.className = className;
  if (id) element.setAttribute("id", id);
  body.append(element);
  return element;
}

shell("div", "sheet", "sheet");
shell("h2", "sheet-title", "sheet__title");
shell("div", "sheet-body", "sheet__body");
shell("div", "toasts", "toasts");

const assignment = {
  id: 1,
  title: "تمرین صفحه ۳",
  description: "صفحهٔ سوم کتاب",
  status: "not_submitted",
  starts_on: "2026-10-28",
  ends_on: "2026-11-03",
  due_at: "2026-11-03T20:00:00Z",
  group_id: 7,
  group_title: "کلاس اول",
  reminder_slots: ["evening"],
  can_submit: true,
  progress: { done: 3, expected: 5 },
  quiz: { unanswered: 0 },
};

const reviewItem = {
  submission: {
    id: 5,
    submitted_at: "2026-10-30T08:00:00.000Z",
    has_file: false,
    file_type: null,
  },
  student: { label: "@student" },
  assignment: {
    id: 1,
    title: "تمرین صفحه ۳",
    description: "",
    group_id: 7,
    group_title: "کلاس اول",
  },
};

const otherReviewItem = {
  ...reviewItem,
  submission: { ...reviewItem.submission, id: 6 },
  student: { label: "@other" },
  assignment: {
    ...reviewItem.assignment,
    id: 2,
    title: "تمرین کلاس دوم",
    group_id: 8,
    group_title: "کلاس دوم",
  },
};

const reviewRequests = [];
const requestedUrls = [];
let assignmentHasAttachment = false;
let assignmentSubmission = null;

globalThis.fetch = async (url) => {
  requestedUrls.push(url);
  if (url.startsWith("/api/assignments/")) {
    return jsonResponse({
      assignment: {
        ...assignment,
        has_attachment: assignmentHasAttachment,
        attachment_type: "document",
        teacher_view: Boolean(state.user?.is_teacher),
      },
      submission: assignmentSubmission,
      review: { ai_summary: "خلاصه‌ی هوش مصنوعی", feedback_fa: "بازخورد معلم" },
    });
  }
  if (url.startsWith("/api/assignments")) {
    return jsonResponse({
      assignments: [assignment],
      counts: { total: 1, submittable: 1, in_review: 0, approved: 0 },
    });
  }
  if (url.startsWith("/api/review")) {
    reviewRequests.push(url);
    const groupId = new URL(url, "http://local.test").searchParams.get("group_id");
    const groups = [
      { id: 7, title: "کلاس اول", pending: 1 },
      { id: 8, title: "کلاس دوم", pending: 0 },
    ];
    const items =
      groupId === "8"
        ? []
        : groupId === "7"
          ? [reviewItem]
          : [reviewItem, otherReviewItem];
    return jsonResponse({ items, groups, pending_total: 1 });
  }
  if (url.startsWith("/api/groups")) {
    return jsonResponse({
      groups: [
        {
          id: 7,
          title: "کلاس اول",
          chat_id: -500,
          role: "admin",
          member_count: 12,
          assignments: [{ ...assignment, teacher_view: true }],
        },
      ],
    });
  }
  if (url.startsWith("/api/deletions")) {
    return jsonResponse({
      items: [
        {
          id: 1,
          title: "تمرین صفحه ۳",
          starts_on: "2026-10-28",
          ends_on: "2026-11-03",
          group_title: "کلاس اول",
          fully_approved: false,
        },
      ],
      all_ids: [1],
      approved_ids: [],
    });
  }
  if (url.startsWith("/api/vocab/stats")) {
    const counts = [3, 0, 8, 5, 0, 12, 7, 2, 0, 9, 4, 6, 0, 5];
    return jsonResponse({
      total: 3,
      due: 1,
      accuracy_30d: 0.5,
      stages: {},
      activity: counts.map((reviews, index) => ({
        date: `2026-11-${String(index + 1).padStart(2, "0")}`,
        reviews,
        success: reviews,
      })),
    });
  }
  if (url.startsWith("/api/report")) {
    return jsonResponse({
      range: { days: 30 },
      student_activity: [
        {
          group_id: 7,
          user_id: 4,
          name: "Student One",
          username: "student",
          submissions: 5,
          approved: 4,
          returned: 1,
          pending: 0,
          quizzes: 2,
          quiz_questions: 6,
          quiz_correct: 4,
          quiz_accuracy: 0.667,
          avg_score: 0.5,
          vocab_cards: 12,
          vocab_learned: 8,
          vocab_reviews: 20,
          vocab_success: 16,
          vocab_accuracy: 0.8,
          last_activity: "2026-06-07T10:00:00Z",
        },
      ],
      groups: [{ id: 7, title: "کلاس اول", chat_id: -500 }],
      selected_group: null,
    });
  }
  if (url.startsWith("/api/vocab")) {
    return jsonResponse({
      items: [{ id: 3, word_en: "cat", translation_fa: "گربه", interval_days: 2 }],
      total: 1,
      due: 1,
    });
  }
  return jsonResponse({});
};

const { state } = await import("../webapp/static/js/store.js");
const { num, setLocale, t } = await import("../webapp/static/js/i18n/index.js");
const { dayMonthLabel } = await import("../webapp/static/js/calendar.js");
const { render: renderToday } = await import("../webapp/static/js/views/today.js");
const { render: renderVocab } = await import("../webapp/static/js/views/vocab.js");
const { render: renderGroups } = await import("../webapp/static/js/views/groups.js");
const { render: renderGroupAssignments, meta: groupAssignmentsMeta } = await import(
  "../webapp/static/js/views/groupAssignments.js"
);
const { render: renderCreate } = await import("../webapp/static/js/views/create.js");
const {
  render: renderReview,
  renderGroup: renderReviewGroup,
  groupMeta: reviewGroupMeta,
} = await import("../webapp/static/js/views/review.js");
const { render: renderReport } = await import("../webapp/static/js/views/report.js");
const { render: renderSettings } = await import("../webapp/static/js/views/settings.js");
const { openDetail } = await import("../webapp/static/js/views/detail.js");
const { openSubmit } = await import("../webapp/static/js/flows/submit.js");
const { openExam } = await import("../webapp/static/js/flows/exam.js");
const { openDelete } = await import("../webapp/static/js/flows/deletion.js");

setLocale("fa");
state.user = { id: 1, telegram_id: 1, is_teacher: true, locale: "fa" };

function buttons(node) {
  return findAll(node, "button");
}

function hasButton(node, text) {
  return buttons(node).some((button) => button.textContent === text);
}

function byClass(node, className) {
  return node.querySelectorAll(`.${className}`);
}

async function renderInto(render) {
  const target = new StubNode("div");
  body.append(target);
  await render(target);
  return target;
}

test("el keeps the children even when they are passed in the attrs slot", async () => {
  const { el } = await import("../webapp/static/js/dom.js");
  const one = el("button", el("span", { text: "یک" }));
  assert.equal(one.children.length, 1, "the node child was dropped");
  assert.equal(one.textContent, "یک");

  const many = el("div", [el("span", { text: "الف" }), el("span", { text: "ب" })]);
  assert.equal(many.children.length, 2, "the children were dropped");
  assert.equal(many.textContent, "الفب");
});

test("the today page keeps its buttons and the assignment card", async () => {
  const view = await renderInto(renderToday);
  assert.ok(hasButton(view, t("today.tab.active")), "the active tab is missing");
  assert.ok(hasButton(view, t("today.tab.past")), "the past tab is missing");
  const cards = buttons(view).filter((node) => node.className.includes("card"));
  assert.equal(cards.length, 1, "the assignment card is missing");
  assert.ok(view.textContent.includes("کلاس اول"), "the class name is missing");
});

test("the vocabulary page keeps the search, the tabs, the add form and the cards", async () => {
  const view = await renderInto(renderVocab);
  assert.ok(hasButton(view, t("vocab.tab.all")), "the all tab is missing");
  assert.ok(hasButton(view, t("vocab.tab.due")), "the due tab is missing");
  assert.ok(hasButton(view, t("vocab.add")), "the add button is missing");
  const del = buttons(view).find((node) => node.getAttribute("aria-label") === t("vocab.delete"));
  assert.ok(del, "the delete button is missing");
  const inputs = findAll(view, "input");
  assert.equal(inputs.length, 3, "the search box and the add form inputs are missing");
});

test("the vocabulary list has no title and the count sits by the add form", async () => {
  const view = await renderInto(renderVocab);
  assert.equal(
    view.textContent.includes("واژگان من"),
    false,
    "the list title is still on the page",
  );
  const heads = byClass(view, "section__head");
  const addHead = heads.find((node) =>
    Array.from(node.children).some((child) => child.textContent === t("vocab.addTitle")),
  );
  assert.ok(addHead, "the add form head is missing");
  const note = byClass(addHead, "section__note");
  assert.equal(note.length, 1, "the count is not next to the add form title");
  assert.ok(
    note[0].textContent.includes(t("vocab.dueCount", { n: num(1) })),
    "the count is wrong",
  );
});

test("the activity chart shows the count of every day and a summary in three lines", async () => {
  const view = await renderInto(renderVocab);

  const values = byClass(view, "bar__value").map((node) => node.textContent);
  assert.equal(values.length, 14, "the daily values are missing");
  assert.equal(values[0], num(3), "the first day is wrong");
  assert.equal(values[5], num(12), "the busiest day is wrong");
  assert.equal(values[1], num(0), "the empty day is wrong");

  assert.equal(byClass(view, "chart__tick").length, 0, "the ruler is still there");
  assert.equal(byClass(view, "bars__line").length, 0, "the grid lines are still there");
  assert.ok(
    !view.textContent.includes("خط‌کش"),
    "the scale note is still there",
  );

  const lines = byClass(view, "chart__summary").flatMap((node) =>
    Array.from(node.children).map((child) => child.textContent),
  );
  assert.deepEqual(
    lines,
    [
      t("vocab.activitySummary", { reviews: num(61), days: num(14) }),
      t("vocab.activityAvg", { n: num(4.4) }),
      t("vocab.activityBest", { date: dayMonthLabel("2026-11-06"), n: num(12) }),
    ],
    "the summary lines are wrong",
  );
});

test("the vocabulary add form follows the language of the app", async () => {
  await renderInto(renderVocab);
  setLocale("en");
  try {
    const view = await renderInto(renderVocab);
    const labels = byClass(view, "field__label").map((node) => node.textContent);
    assert.ok(labels.includes("Word"), "the word label is still in Persian");
    assert.ok(labels.includes("Meaning"), "the meaning label is still in Persian");
    assert.ok(
      byClass(view, "section__title").some((node) => node.textContent === "Add a word"),
      "the add form title is still in Persian",
    );
    assert.ok(hasButton(view, "Add"), "the add button is still in Persian");
    assert.equal(
      view.textContent.includes("افزودن کلمه"),
      false,
      "the Persian add form title is still on the page",
    );
  } finally {
    setLocale("fa");
  }
});

test("the groups page shows one option card for every group", async () => {
  const view = await renderInto(renderGroups);
  const cards = byClass(view, "group-card");
  assert.equal(cards.length, 1, "the group option card is missing");
  assert.ok(cards[0].textContent.includes("کلاس اول"), "the group name is missing");
  assert.ok(
    cards[0].textContent.includes(t("groups.assignmentCount", { n: num(1) })),
    "the active assignment count is missing",
  );
  assert.equal(
    byClass(view, "meter").length,
    0,
    "the assignment details must be on the group assignments page",
  );
  assert.equal(
    byClass(view, "tag--not_submitted").length,
    0,
    "the teacher card must not say 'not submitted'",
  );
});

test("clicking a group opens its assignments on another page", async () => {
  const previousRoute = state.route;
  const previousGroupId = state.selectedGroupId;
  try {
    const groupsView = await renderInto(renderGroups);
    const groupCard = byClass(groupsView, "group-card")[0];
    groupCard.dispatch("click", {});

    assert.equal(state.route, "groupAssignments");
    assert.equal(state.selectedGroupId, 7);
    assert.equal(groupAssignmentsMeta.title(), "کلاس اول");

    const assignmentsView = await renderInto(renderGroupAssignments);
    const assignmentCards = buttons(assignmentsView).filter((node) =>
      node.className.includes("card"),
    );
    assert.equal(assignmentCards.length, 1, "the assignment card is missing");
    assert.ok(
      assignmentsView.textContent.includes("صفحهٔ سوم کتاب"),
      "the assignment description is missing",
    );
    assert.equal(byClass(assignmentsView, "meter").length, 1, "the progress meter is missing");
    assert.ok(hasButton(assignmentsView, t("groups.back")), "the back button is missing");
    assert.equal(
      byClass(assignmentsView, "tag--not_submitted").length,
      0,
      "the teacher card must not say 'not submitted'",
    );
  } finally {
    state.route = previousRoute;
    state.selectedGroupId = previousGroupId;
  }
});

test("the new assignment page keeps the publish button", async () => {
  const view = await renderInto(renderCreate);
  const publish = buttons(view).find((node) => node.className.includes("btn--publish"));
  assert.ok(publish, "the publish button is missing");
  assert.equal(publish.textContent, t("create.publish"));
  assert.ok(hasButton(view, t("create.attach")), "the attach button is missing");
  assert.ok(byClass(view, "cal__day").length > 20, "the calendar is missing");
  assert.ok(byClass(view, "chip").length > 0, "the group chips are missing");
});

test("the new assignment page does not repeat its title", async () => {
  const view = await renderInto(renderCreate);
  const titles = byClass(view, "section__title").map((node) => node.textContent);
  assert.equal(
    titles.includes(t("create.title")),
    false,
    "the page title is repeated in the body",
  );
});

test("the review page shows one card for every group and no filter chips", async () => {
  const view = await renderInto(renderReview);
  const cards = byClass(view, "group-card");
  assert.equal(cards.length, 2, "the review group cards are missing");
  assert.ok(cards[0].textContent.includes("کلاس اول"), "the first group name is missing");
  assert.ok(cards[1].textContent.includes("کلاس دوم"), "the second group name is missing");
  assert.ok(
    cards[0].textContent.includes(t("review.groupPending", { n: num(1) })),
    "the pending count is missing",
  );
  assert.equal(byClass(view, "chip").length, 0, "the review filter chips are still there");
  assert.equal(
    buttons(view).filter((node) => node.className === "card").length,
    0,
    "the mixed-group queue must not be shown on the group list",
  );
});

test("clicking a review group opens only that group's queue", async () => {
  const previousRoute = state.route;
  const previousGroupId = state.reviewGroupId;
  const previousQueue = state.reviewQueue;
  const previousScope = state.reviewQueueGroupId;
  reviewRequests.length = 0;
  try {
    const groupsView = await renderInto(renderReview);
    const groupCard = byClass(groupsView, "group-card")[0];
    groupCard.dispatch("click", {});

    assert.equal(state.route, "reviewGroup");
    assert.equal(state.reviewGroupId, 7);
    assert.equal(reviewGroupMeta.title(), "کلاس اول");

    const queueView = await renderInto(renderReviewGroup);
    assert.ok(hasButton(queueView, t("review.back")), "the back button is missing");
    assert.ok(
      queueView.textContent.includes(t("review.count", { n: num(1) })),
      "the exact pending count is missing",
    );
    assert.ok(reviewRequests.includes("/api/review?group_id=7"), "the group filter is missing");
    assert.equal(queueView.textContent.includes("تمرین کلاس دوم"), false, "another group leaked in");
    assert.equal(
      buttons(queueView).filter((node) => node.className.includes("card")).length,
      1,
      "the group queue card is missing",
    );
  } finally {
    state.route = previousRoute;
    state.reviewGroupId = previousGroupId;
    state.reviewQueue = previousQueue;
    state.reviewQueueGroupId = previousScope;
  }
});

test("the review group page keeps the queue and the decision buttons", async () => {
  const previousRoute = state.route;
  const previousGroupId = state.reviewGroupId;
  try {
    state.route = "reviewGroup";
    state.reviewGroupId = 7;
    const view = await renderInto(renderReviewGroup);
    const card = buttons(view).find((node) => node.className.includes("card"));
    assert.ok(card, "the queue card is missing");

    card.dispatch("click", {});
    const sheet = document.getElementById("sheet-body");
    assert.ok(hasButton(sheet, t("review.approve")), "the approve button is missing");
    assert.ok(hasButton(sheet, t("review.return")), "the return button is missing");
    assert.equal(findAll(sheet, "textarea").length, 1, "the teacher note field is missing");
  } finally {
    state.route = previousRoute;
    state.reviewGroupId = previousGroupId;
  }
});

test("the students page keeps the ranges, the groups, the summary and the student cards", async () => {
  const view = await renderInto(renderReport);

  const chips = byClass(view, "chip");
  const labels = chips.map((node) => node.textContent);
  assert.ok(labels.includes(t("report.range.7")), "the 7 day range is missing");
  assert.ok(labels.includes(t("report.range.90")), "the 90 day range is missing");
  assert.ok(labels.includes(t("report.allGroups")), "the all groups choice is missing");
  assert.ok(labels.includes("کلاس اول"), "the group choice is missing");
  const sortOptions = chips.map((node) => node.textContent);
  assert.ok(sortOptions.includes(t("report.sort.activity")), "the sort choices are missing");

  assert.equal(byClass(view, "summary").length, 1, "the class summary is missing");
  assert.equal(byClass(view, "student").length, 1, "the student card is missing");
  assert.equal(byClass(view, "avatar").length, 0, "the avatar must not be there");
  assert.equal(byClass(view, "metric").length, 6, "the student metrics are missing");
  assert.ok(view.textContent.includes("Student One"), "the student name is missing");
  assert.equal(view.textContent.includes("200"), false, "the telegram id must not be shown");
});

test("the settings page keeps the delete row and drops the restore row", async () => {
  const view = await renderInto(renderSettings);
  const labels = byClass(view, "row__label").map((node) => node.textContent);
  assert.ok(labels.includes(t("delete.title")), "the delete row is missing");
  assert.equal(labels.includes("برگرداندن حذف‌شده‌ها"), false, "the restore row must be gone");
  assert.ok(view.textContent.includes(t("delete.allNote")), "the delete note is missing");
});

test("a student never sees the delete row in the settings", async () => {
  const wasTeacher = state.user.is_teacher;
  state.user.is_teacher = false;
  const view = await renderInto(renderSettings);
  const labels = byClass(view, "row__label").map((node) => node.textContent);
  assert.equal(labels.includes(t("delete.title")), false, "a student must not see delete");
  state.user.is_teacher = wasTeacher;
});

test("the assignment sheet keeps the submit button and the teacher note", async () => {
  const wasTeacher = state.user.is_teacher;
  state.user.is_teacher = false;
  await openDetail(assignment.id);
  const sheet = document.getElementById("sheet-body");
  assert.ok(hasButton(sheet, t("detail.submit")), "the submit button is missing");
  assert.ok(sheet.textContent.includes("خلاصه‌ی هوش مصنوعی"), "the summary is missing");
  assert.ok(sheet.textContent.includes("بازخورد معلم"), "the teacher note is missing");
  state.user.is_teacher = wasTeacher;
});

test("the assignment attachment opens its assignment-specific bot deep link", async () => {
  assignmentHasAttachment = true;
  const previousConfig = state.config;
  state.config = { bot_username: "real_teacher_bot" };
  const opened = [];
  const previousOpen = globalThis.window.Telegram.WebApp.openTelegramLink;
  globalThis.window.Telegram.WebApp.openTelegramLink = (url) => {
    opened.push(url);
    return true;
  };
  requestedUrls.length = 0;

  try {
    await openDetail(assignment.id);
    const sheet = document.getElementById("sheet-body");
    const button = buttons(sheet).find((node) => node.textContent === t("file.openAssignmentInTelegram"));
    assert.ok(button, "the assignment deep-link button is missing");
    button.dispatch("click", {});

    assert.deepEqual(opened, ["https://t.me/real_teacher_bot?start=hw_1"]);
    assert.equal(
      requestedUrls.some((url) => url.includes("/api/files/assignment/")),
      false,
      "the assignment used the direct backend file path",
    );
    assert.equal(
      requestedUrls.some((url) => url.includes("/send")),
      false,
      "the assignment used the direct backend send path",
    );
  } finally {
    assignmentHasAttachment = false;
    state.config = previousConfig;
    globalThis.window.Telegram.WebApp.openTelegramLink = previousOpen;
  }
});

test("the assignment attachment has no backend fallback when the bot identity is missing", async () => {
  assignmentHasAttachment = true;
  const previousConfig = state.config;
  state.config = { bot_username: null };
  const opened = [];
  const previousOpen = globalThis.window.Telegram.WebApp.openTelegramLink;
  globalThis.window.Telegram.WebApp.openTelegramLink = (url) => {
    opened.push(url);
    return true;
  };
  requestedUrls.length = 0;

  try {
    await openDetail(assignment.id);
    const sheet = document.getElementById("sheet-body");
    const button = buttons(sheet).find((node) => node.textContent === t("file.openAssignmentInTelegram"));
    assert.ok(button, "the assignment deep-link button is missing");
    button.dispatch("click", {});

    assert.deepEqual(opened, [], "an invalid bot link was opened");
    assert.equal(
      requestedUrls.some((url) => url.includes("/api/files/assignment/")),
      false,
      "the assignment used the direct backend file path",
    );
    assert.equal(
      requestedUrls.some((url) => url.includes("/send")),
      false,
      "the assignment used the direct backend send path",
    );
  } finally {
    assignmentHasAttachment = false;
    state.config = previousConfig;
    globalThis.window.Telegram.WebApp.openTelegramLink = previousOpen;
  }
});

test("a submitted photo uses the direct Telegram action and never loads a browser preview", async () => {
  assignmentSubmission = {
    id: 5,
    submitted_at: "2026-10-30T08:00:00.000Z",
    has_file: true,
    file_type: "photo",
  };
  const wasTeacher = state.user?.is_teacher;
  state.user.is_teacher = false;
  requestedUrls.length = 0;

  try {
    await openDetail(assignment.id);
    const sheet = document.getElementById("sheet-body");
    const button = buttons(sheet).find((node) => node.textContent === t("file.openInTelegram"));
    assert.ok(button, "the direct Telegram file button is missing");
    button.dispatch("click", {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(
      requestedUrls.some((url) => url.includes("/api/files/submission/5?auth=")),
      false,
      "the photo was loaded through the in-app preview endpoint",
    );
    assert.equal(
      requestedUrls.some((url) => url.includes("/api/files/submission/5/send")),
      true,
      "the photo was not sent through the direct Telegram endpoint",
    );
  } finally {
    assignmentSubmission = null;
    state.user.is_teacher = wasTeacher;
  }
});

test("a teacher never sees the submit button, the hint or the 'not submitted' tag", async () => {
  state.user.is_teacher = true;
  await openDetail(assignment.id);
  const sheet = document.getElementById("sheet-body");
  assert.equal(hasButton(sheet, t("detail.submit")), false, "a teacher should not see submit");
  assert.equal(
    sheet.textContent.includes("این تکلیف برای تحویل شما نیست"),
    false,
    "the teacher hint must be gone",
  );
  assert.equal(
    byClass(sheet, "tag--not_submitted").length,
    0,
    "the teacher must not see the 'not submitted' tag",
  );
  assert.equal(
    sheet.textContent.includes(t("detail.status")),
    false,
    "the teacher must not see the status row",
  );
});

test("the delete sheet keeps the run button and drops the scope choices", async () => {
  await openDelete();
  const sheet = document.getElementById("sheet-body");
  assert.equal(hasButton(sheet, "فقط برای من"), false, "the personal mode must be gone");
  assert.equal(hasButton(sheet, "برای همه اعضا"), false, "the all-members mode button must be gone");
  assert.ok(hasButton(sheet, t("delete.selectAll")), "the select all button is missing");
  assert.ok(hasButton(sheet, t("delete.clear")), "the clear button is missing");
  assert.ok(hasButton(sheet, t("delete.execute")), "the run button is missing");
  assert.ok(sheet.textContent.includes(t("delete.allNote")), "the for-everyone note is missing");
  const row = byClass(sheet, "choices--tight");
  assert.equal(row.length, 1, "the select buttons are not in a tight row");
});

test("the submit sheet keeps the send button and the file picker", async () => {
  openSubmit(assignment.id);
  const sheet = document.getElementById("sheet-body");
  assert.ok(hasButton(sheet, t("submit.send")), "the send button is missing");
  assert.equal(byClass(sheet, "drop").length, 1, "the file picker is missing");
  assert.equal(findAll(sheet, "textarea").length, 1, "the note field is missing");
  assert.ok(
    sheet.textContent.includes(t("submit.pickHint", { mb: 5 })),
    "the student file limit is not five megabytes",
  );
  assert.equal(
    sheet.textContent.includes(t("submit.pickHint", { mb: 20 })),
    false,
    "the old twenty-megabyte student limit is still visible",
  );
});

test("the exam sheet keeps the answer buttons and their key hints", async () => {
  await openExam(5, {
    current: {
      total: 1,
      order_index: 0,
      question: "What is 1 + 1?",
      options: ["1", "2", "3", "4"],
    },
    scorecard: null,
  });
  const sheet = document.getElementById("sheet-body");
  const answers = byClass(sheet, "answer");
  assert.equal(answers.length, 4, "the answer buttons are missing");
  assert.equal(answers[1].getAttribute("aria-keyshortcuts"), "B", "the key hint is missing");
});
