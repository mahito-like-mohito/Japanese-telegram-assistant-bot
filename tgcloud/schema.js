// UTC timestamps use fixed text so SQLite comparison preserves chronological order

import { table, integer, text, real, boolean, json, index, unique } from "sdk/db";

export const users = table(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    telegramId: integer("telegram_id").notNull().unique(),
    username: text("username"),
    firstName: text("first_name"),
    locale: text("locale"),
    theme: text("theme"),
    level: text("level"),
    seenGuide: boolean("seen_guide").notNull().default(false),
    timezone: text("timezone").notNull().default("Asia/Tehran"),
    lastVocabReminderAt: text("last_vocab_reminder_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    telegramIdx: index("ix_users_telegram_id").on(t.telegramId),
  }),
);

export const groups = table(
  "groups",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: integer("chat_id").notNull().unique(),
    title: text("title"),
    timezone: text("timezone").notNull().default("Asia/Tehran"),
    isActive: boolean("is_active").notNull().default(true),
    deactivatedAt: text("deactivated_at"),
    deactivateReason: text("deactivate_reason"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    chatIdx: index("ix_groups_chat_id").on(t.chatId),
  }),
);

export const groupMembers = table(
  "group_members",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id").notNull(),
    userId: integer("user_id").notNull(),
    role: text("role").notNull().default("member"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    groupUserUq: unique("uq_group_user").on(t.groupId, t.userId),
    groupIdx: index("ix_group_members_group_id").on(t.groupId),
    userIdx: index("ix_group_members_user_id").on(t.userId),
  }),
);

// Membership history grants no access and only rows closed by deactivation can be restored
export const groupMemberHistory = table(
  "group_member_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id").notNull(),
    userId: integer("user_id").notNull(),
    role: text("role").notNull().default("member"),
    joinedAt: text("joined_at").notNull(),
    leftAt: text("left_at"),
    leftReason: text("left_reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    groupUserIdx: index("ix_member_history_group_user").on(t.groupId, t.userId),
    groupIdx: index("ix_member_history_group_id").on(t.groupId),
    userIdx: index("ix_member_history_user_id").on(t.userId),
  }),
);

// Audit rows are append only and expire after ninety days
export const auditLog = table(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: text("at").notNull(),
    chatId: integer("chat_id"),
    groupId: integer("group_id"),
    action: text("action").notNull(),
    targetTelegramId: integer("target_telegram_id"),
    targetUsername: text("target_username"),
    actorTelegramId: integer("actor_telegram_id"),
    actorUsername: text("actor_username"),
    source: text("source").notNull().default("command"),
    meta: text("meta"),
  },
  (t) => ({
    atIdx: index("ix_audit_log_at").on(t.at),
    groupIdx: index("ix_audit_log_group_id").on(t.groupId),
  }),
);

// Recent speakers are stored because the platform does not deliver reply metadata
export const groupMessages = table(
  "group_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: integer("chat_id").notNull(),
    messageId: integer("message_id").notNull(),
    threadId: integer("thread_id"),
    userId: integer("user_id").notNull(),
    username: text("username"),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    chatMessageUq: unique("uq_group_message").on(t.chatId, t.messageId),
    chatIdx: index("ix_group_messages_chat_id").on(t.chatId),
    userIdx: index("ix_group_messages_user_id").on(t.userId),
  }),
);

export const assignments = table(
  "assignments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    fileId: text("file_id"),
    fileType: text("file_type"),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    dueAt: text("due_at").notNull(),
    reminderSlots: text("reminder_slots").notNull().default(""),
    isRecurring: boolean("is_recurring").notNull().default(false),
    recurrenceRule: text("recurrence_rule"),
    createdBy: integer("created_by").notNull(),
    // The source upload enforces idempotent assignment creation after a lost response
    sourceUploadId: text("source_upload_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    groupIdx: index("ix_assignments_group_id").on(t.groupId),
    startsIdx: index("ix_assignments_starts_on").on(t.startsOn),
    endsIdx: index("ix_assignments_ends_on").on(t.endsOn),
    dueIdx: index("ix_assignments_due_at").on(t.dueAt),
    sourceUploadUq: unique("uq_assignment_source_upload").on(t.sourceUploadId),
  }),
);

export const assignmentHides = table(
  "assignment_hides",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    assignmentId: integer("assignment_id").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    userAssignmentUq: unique("uq_hide_user_assignment").on(t.userId, t.assignmentId),
    userIdx: index("ix_assignment_hides_user_id").on(t.userId),
    assignmentIdx: index("ix_assignment_hides_assignment_id").on(t.assignmentId),
  }),
);

export const submissions = table(
  "submissions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    assignmentId: integer("assignment_id").notNull(),
    userId: integer("user_id").notNull(),
    messageId: integer("message_id"),
    fileId: text("file_id"),
    fileType: text("file_type"),
    fileSize: integer("file_size"),
    transcript: text("transcript"),
    submittedAt: text("submitted_at").notNull(),
    status: text("status").notNull().default("pending"),
    // The source upload prevents duplicate delivery of the same content
    sourceUploadId: text("source_upload_id"),
    // The pending upload reserves replacement delivery before Telegram is called
    pendingUploadId: text("pending_upload_id"),
    deliveryState: text("delivery_state").notNull().default("accepted"),
    // Teacher message data supports later caption repair when report storage fails
    teacherChatId: integer("teacher_chat_id"),
    // The content version prevents stale AI work from changing a replacement
    contentVersion: integer("content_version").notNull().default(1),
    // Report captions are updated in place so quiz results do not create extra messages
    reportMessages: json("report_messages"),
    // Report message ids belong to one content version so replacements never edit old captions
    reportMessagesVersion: integer("report_messages_version"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    assignmentUserUq: unique("uq_assignment_user").on(t.assignmentId, t.userId),
    assignmentIdx: index("ix_submissions_assignment_id").on(t.assignmentId),
    userIdx: index("ix_submissions_user_id").on(t.userId),
  }),
);

// Chunked uploads stay within endpoint input limits and temporary chunks are removed after acceptance
export const submissionUploads = table(
  "submission_uploads",
  {
    uploadId: text("upload_id").primaryKey(),
    userId: integer("user_id").notNull(),
    // Assignment uploads use zero until their assignment exists
    assignmentId: integer("assignment_id").notNull(),
    kind: text("kind").notNull().default("submission"),
    payloadJson: json("payload_json"),
    fileName: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    fileSize: integer("file_size").notNull(),
    totalChunks: integer("total_chunks").notNull(),
    receivedChunks: integer("received_chunks").notNull().default(0),
    // The completion token chooses one owner during concurrent completion
    state: text("state").notNull().default("uploading"),
    completionToken: text("completion_token"),
    // Telegram receipts are stored before submission state so retries avoid duplicate sends
    deliveryState: text("delivery_state").notNull().default("pending"),
    telegramReceipt: json("telegram_receipt"),
    reportMessages: json("report_messages"),
    reportsState: text("reports_state").notNull().default("pending"),
    studentConfirmed: boolean("student_confirmed").notNull().default(false),
    submissionId: integer("submission_id"),
    submissionVersion: integer("submission_version"),
    aiState: text("ai_state").notNull().default("not_required"),
    aiFileUri: text("ai_file_uri"),
    aiFileName: text("ai_file_name"),
    // Gemini upload state supports resumable staged analysis
    aiUploadUrl: text("ai_upload_url"),
    aiUploadOffset: integer("ai_upload_offset").notNull().default(0),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    userIdx: index("ix_submission_uploads_user_id").on(t.userId),
    assignmentIdx: index("ix_submission_uploads_assignment_id").on(t.assignmentId),
  }),
);

export const submissionUploadChunks = table(
  "submission_upload_chunks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    uploadId: text("upload_id").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    data: text("data").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => ({
    uploadChunkUq: unique("uq_submission_upload_chunk").on(t.uploadId, t.chunkIndex),
    uploadIdx: index("ix_submission_upload_chunks_upload_id").on(t.uploadId),
  }),
);

export const reviews = table(
  "reviews",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    submissionId: integer("submission_id").notNull(),
    aiSummary: text("ai_summary"),
    topic: text("topic"),
    // Reviews are tied to one content version so stale summaries cannot replace newer work
    sourceVersion: integer("source_version").notNull().default(1),
    status: text("status").notNull().default("pending"),
    reviewedBy: integer("reviewed_by"),
    reviewedAt: text("reviewed_at"),
    feedbackFa: text("feedback_fa"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    submissionIdx: index("ix_reviews_submission_id").on(t.submissionId),
    submissionUq: unique("uq_reviews_submission").on(t.submissionId),
  }),
);

export const quizzes = table(
  "quizzes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    submissionId: integer("submission_id").notNull(),
    question: text("question").notNull(),
    optionsJson: text("options_json").notNull(),
    correctIndex: integer("correct_index").notNull(),
    explanationFa: text("explanation_fa"),
    userAnswer: integer("user_answer"),
    isCorrect: boolean("is_correct"),
    attempts: integer("attempts").notNull().default(0),
    orderIndex: integer("order_index").notNull().default(0),
    level: text("level"),
    requestedCount: integer("requested_count"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    submissionOrderUq: unique("uq_quizzes_submission_order").on(t.submissionId, t.orderIndex),
    submissionIdx: index("ix_quizzes_submission_id").on(t.submissionId),
  }),
);

export const reminders = table(
  "reminders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    assignmentId: integer("assignment_id").notNull(),
    groupId: integer("group_id").notNull(),
    runAt: text("run_at").notNull(),
    reminderType: text("reminder_type").notNull().default("morning"),
    uniqueKey: text("unique_key").notNull(),
    sentAt: text("sent_at"),
    status: text("status").notNull().default("pending"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    keyUq: unique("uq_reminder_key").on(t.uniqueKey),
    assignmentIdx: index("ix_reminders_assignment_id").on(t.assignmentId),
    runIdx: index("ix_reminders_run_at").on(t.runAt),
    statusRunIdx: index("ix_reminders_status_run_at").on(t.status, t.runAt),
  }),
);

export const vocabCards = table(
  "vocab_cards",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    wordEn: text("word_en").notNull(),
    wordEnNorm: text("word_en_norm").notNull(),
    translationFa: text("translation_fa").notNull(),
    exampleEn: text("example_en"),
    exampleFa: text("example_fa"),
    pos: text("pos"),
    source: text("source").notNull().default("manual"),
    assignmentId: integer("assignment_id"),
    easeFactor: real("ease_factor").notNull().default(2.5),
    intervalDays: integer("interval_days").notNull().default(0),
    repetitions: integer("repetitions").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    dueAt: text("due_at").notNull(),
    lastReviewedAt: text("last_reviewed_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    userWordUq: unique("uq_vocab_user_word").on(t.userId, t.wordEnNorm),
    userIdx: index("ix_vocab_cards_user_id").on(t.userId),
    dueIdx: index("ix_vocab_cards_due_at").on(t.dueAt),
  }),
);

export const vocabReviews = table(
  "vocab_reviews",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    cardId: integer("card_id").notNull(),
    grade: integer("grade").notNull(),
    reviewedAt: text("reviewed_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    userIdx: index("ix_vocab_reviews_user_id").on(t.userId),
    cardIdx: index("ix_vocab_reviews_card_id").on(t.cardId),
    reviewedIdx: index("ix_vocab_reviews_reviewed_at").on(t.reviewedAt),
  }),
);

// This deprecated table remains marked so migration removes obsolete analytics
export const dailyStats = table(
  "daily_stats",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    day: text("day").notNull(),
    groupId: integer("group_id").notNull(),
    assignmentsCreated: integer("assignments_created").notNull().default(0),
    assignmentsDue: integer("assignments_due").notNull().default(0),
    submissions: integer("submissions").notNull().default(0),
    approved: integer("approved").notNull().default(0),
    rejected: integer("rejected").notNull().default(0),
    remindersSent: integer("reminders_sent").notNull().default(0),
    quizAnswered: integer("quiz_answered").notNull().default(0),
    quizCorrect: integer("quiz_correct").notNull().default(0),
    vocabReviews: integer("vocab_reviews").notNull().default(0),
    vocabSuccess: integer("vocab_success").notNull().default(0),
    membersJoined: integer("members_joined").notNull().default(0),
    membersLeft: integer("members_left").notNull().default(0),
    members: integer("members").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    dayGroupUq: unique("uq_daily_stats_day_group").on(t.day, t.groupId),
    groupIdx: index("ix_daily_stats_group_id").on(t.groupId),
    dayIdx: index("ix_daily_stats_day").on(t.day),
  }),
).deprecated();

// Serverless settings live in the database because environment files are unavailable
export const appSettings = table(
  "app_settings",
  {
    key: text("key").primaryKey(),
    value: text("value"),
  },
);
// Conversation state persists because serverless invocations have no durable memory
export const botStates = table(
  "bot_states",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: integer("chat_id").notNull(),
    userId: integer("user_id").notNull(),
    state: text("state").notNull(),
    payload: json("payload"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => ({
    chatUserUq: unique("uq_bot_state_chat_user").on(t.chatId, t.userId),
    chatIdx: index("ix_bot_states_chat_id").on(t.chatId),
  }),
);
