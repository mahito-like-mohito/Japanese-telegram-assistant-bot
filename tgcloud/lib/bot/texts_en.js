

import { esc } from "../text.js";


export const START_GROUP_LINES = [
  "To register the group and activate member access, send this command in the group:",
  "<code>/setup</code>",
];

export const SOMETHING_WENT_WRONG = "The operation did not work. Try again in a moment.";

export function startLines(isTeacher) {
  if (isTeacher) {
    return [
      "Open the Mini App from the “Open” chat button to create and review assignments.",
      "To see what each command does:",
      "<code>/help</code>",
    ];
  }
  return [
    "Open the Mini App from the “Open” chat button to see assignments and hand in your work.",
    "To see what each command does:",
    "<code>/help</code>",
  ];
}

export const START_AGAIN_LINES = [
  "The assignment Mini App opens from the “Open” chat button.",
  "To see what each command does:",
  "<code>/help</code>",
];

export const ASSIGNMENT_START_UNAVAILABLE_LINES = [
  "This assignment is not available to you, has expired, or is hidden.",
];

export const ASSIGNMENT_START_FAILED_LINES = [
  "The assignment file could not be sent. Try again in a moment.",
];

export function helpPrivateLines(isTeacher) {
  const lines = ["<b>What each command does</b>", ""];
  if (isTeacher) {
    lines.push(
      "<code>/new_assign</code> — create and publish an assignment",
      "<code>/review</code> — review, approve, or return assignments",
      "<code>/admins</code> — manage the group's teachers",
      "<code>/sync</code> — check groups and their members",
      "<code>/del</code> — delete assignments for every member",
      "<code>/status</code> — show group status",
    );
  } else {
    lines.push(
      "<code>/today</code> — show active assignments and submission status",
      "<code>/mytasks</code> — show the status of my assignments",
    );
  }
  lines.push(
    "<code>/send_assignment</code> — pick an assignment and send your file",
    "<code>/vocab</code> — show your vocabulary list",
    "<code>/vocab_review</code> — review vocabulary with spaced repetition",
    "<code>/vocab_add</code> — add a word manually",
    "<code>/vocab_del</code> — remove a word",
    "<code>/lang</code> — change the interface language",
    "<code>/whoami</code> — show the user and chat ids",
    "<code>/cancel</code> — cancel the current action",
    "<code>/help</code> — show what each command does",
  );
  if (!isTeacher) {
    lines.push(
      "",
      "<b>Assignment submission flow</b>",
      "1. Use <code>/send_assignment</code> to choose an assignment.",
      "2. Send the practice photo or document.",
      "3. Read the AI summary, then take the quiz or skip it.",
      "4. Answer the quiz questions.",
      "5. After teacher approval, the result appears in <code>/today</code>.",
    );
  }
  lines.push("", "The “Open” chat button opens the Mini App.");
  return lines;
}

export const HELP_GROUP_LINES = [
  "<b>What each group command does</b>",
  "",
  "<code>/setup</code> — register and activate the group",
  "<code>/add_member</code> — add a member by username, user id, or reply",
  "<code>/remove_member</code> — revoke a member's access",
  "<code>/set_role</code> — change a member to teacher, student, or main admin",
  "<code>/members</code> — show registered members",
  "<code>/sync</code> — check the group's members against Telegram",
  "<code>/forget_group</code> — deactivate the group and cancel its reminders",
  "<code>/delete_group</code> — permanently delete the group and its records",
  "<code>/help</code> — show what each command does",
  "",
  "To create an assignment in the bot's private chat:",
  "<code>/new_assign</code>",
];

export function whoamiLines(userId, chatId, chatType, dbUserId, isAdmin) {
  const lines = [
    "<b>Your identifiers</b>",
    "",
    `user_id: <code>${userId === null || userId === undefined ? "—" : esc(userId)}</code>`,
  ];
  if (String(userId) !== String(chatId)) {
    lines.push(`chat_id: <code>${esc(chatId)}</code>`);
  }
  lines.push(
    `chat_type: ${esc(chatType)}`,
    `db_user_id: ${esc(dbUserId)}`,
    `Global bot admin: ${isAdmin ? "yes" : "no"}`,
  );
  return lines;
}

export const CANCEL_NOTHING_LINES = ["There is no active operation to cancel."];
export const CANCELLED_LINES = ["The active operation was cancelled."];

export const NO_TODAY_ASSIGNMENTS_LINES = [
  "You have no active assignment to submit right now.",
];

export const NO_GROUP_MEMBERSHIP_LINES = [
  "You must be a member of a group to see assignments.",
  "Ask your teacher to send this command in the group so they can add you:",
  "<code>/add_member</code>",
];

export const TODAY_HEADER = "<b>Active assignments and submission status</b>";
export const TODAY_FOOTER = "To choose an assignment and send your file:\n<code>/send_assignment</code>";
export const MYTASKS_HEADER = "<b>My assignment status</b>";
export const GROUP_STATUS_HEADER = "<b>Group status</b>";
export const GROUP_NO_ACTIVE_ASSIGNMENT = "Active assignment: none";


export function groupRegisteredLines(title) {
  return [
    `Group “${esc(title || "unnamed")}” is registered.`,
    "To add a new member, send this command in the group:",
    "<code>/add_member</code>",
    "To create an assignment in the bot's private chat:",
    "<code>/new_assign</code>",
  ];
}

export const ADD_MEMBER_USAGE_LINES = [
  "To add a member, use one of these methods:",
  "<code>/add_member @username</code>",
  "<code>/add_member user id</code>",
  "Or reply to the member's message and send:",
  "<code>/add_member</code>",
];

export const ADD_MEMBER_CANDIDATES_HEADER = [
  "These people posted in the group recently.",
  "Choose the person to add:",
];

export const ADD_MEMBER_NO_CANDIDATES_LINES = [
  "Nobody has posted in this group recently.",
  "To add a member, use one of these methods:",
  "<code>/add_member @username</code>",
  "<code>/add_member user id</code>",
  "Or reply to the member's message and send:",
  "<code>/add_member</code>",
];

export const ADD_MEMBER_UNKNOWN_TARGET_LINES = [
  "No user with that username or user id was found.",
  ...ADD_MEMBER_USAGE_LINES,
];

export const INVALID_USER_LINES = ["That is not a valid user."];
export const GROUP_NOT_REGISTERED_LINES =
  "To register the group, send this command in the group:\n/setup";

export function memberAlreadyAddedLines(fullName, telegramId, roleLabel) {
  return [
    `“${esc(fullName)}” is already a member of this group.`,
    `Id: <code>${esc(telegramId)}</code>`,
    `Role: ${esc(roleLabel)}`,
  ];
}

export function memberAddedLines(fullName, telegramId) {
  return [
    `“${esc(fullName)}” was added.`,
    `Id: <code>${esc(telegramId)}</code>`,
    "To receive assignments, the member must send this command in private chat:",
    "<code>/start</code>",
  ];
}

export const SET_ROLE_USAGE_LINES = [
  "To change a member's role, send one of these commands:",
  "<code>/set_role admin</code> — teacher role",
  "<code>/set_role student</code> — student role",
  "<code>/set_role owner</code> — full access",
  "To choose the member, put the username or user id after the role.",
  "Or reply to the member's message and send only the role.",
  "Only the group's main admin can change roles.",
];

export const SET_ROLE_INVALID_LINES = ["The role is invalid.", ...SET_ROLE_USAGE_LINES];

export const SET_ROLE_PICK_HEADER = ["Choose the member whose role should change:"];

export const SET_ROLE_NO_MEMBERS_LINES = [
  "No member is registered in this group to change their role.",
  "To add a member:",
  "<code>/add_member</code>",
];

export const SET_ROLE_UNKNOWN_TARGET_LINES =
  "No member with that username or user id was found.\nSend /members to see the registered members.";

export function roleUnchangedLines(fullName, roleLabel) {
  return [`“${esc(fullName)}” is already ${esc(roleLabel)}.`];
}

export function roleChangedLines(fullName, previousLabel, roleLabel, telegramId) {
  return [
    `The role of “${esc(fullName)}” changed to <b>${esc(roleLabel)}</b>.`,
    `Previous role: ${esc(previousLabel)}`,
    `Id: <code>${esc(telegramId)}</code>`,
  ];
}

export function roleFailureLines(reason, fullName) {
  const safeName = esc(fullName);
  if (reason === "not_member") {
    return [
      `“${safeName}” is not a member of this group.`,
      "To add a member:",
      "<code>/add_member</code>",
    ];
  }
  if (reason === "not_owner") return ["Only the group's main admin can change roles."];
  if (reason === "global_admin_protected") return ["The global admin's role cannot be changed."];
  if (reason === "owner_protected") return ["The main admin cannot be demoted.", "Give full access to someone else first."];
  if (reason === "last_owner") return ["This is the last main admin.", "Give full access to someone else first."];
  if (reason === "self_demote") return ["You cannot change your own role to student."];
  if (reason === "last_admin") return ["This is the last teacher in the group.", "Make someone else a teacher first."];
  return ["The role could not be changed."];
}

export const MEMBERS_GROUP_NOT_REGISTERED_LINES = [
  "To register the group, send this command in the group:",
  "<code>/setup</code>",
];
export const MEMBERS_EMPTY_LINES = [
  "No member is registered in this group.",
  "To add a member:",
  "<code>/add_member</code>",
];
export const MEMBERS_HEADER = "<b>Registered members ({count})</b>";

export const REMOVE_MEMBER_USAGE_LINES = [
  "To revoke a user's access, use one of these methods:",
  "<code>/remove_member @username</code>",
  "<code>/remove_member user id</code>",
  "Or reply to the user's message and send:",
  "<code>/remove_member</code>",
];

export const REMOVE_MEMBER_UNKNOWN_TARGET_LINES = [
  "No member with that username or user id was found.",
  "To see the registered members:",
  "<code>/members</code>",
];

export const REMOVE_MEMBER_NOT_IN_GROUP_LINES = ["This user is not a member of this group."];

export function removeMemberDoneLines(fullName, telegramId) {
  return [
    `Access of “${esc(fullName)}” to this group was revoked.`,
    `Id: <code>${esc(telegramId)}</code>`,
  ];
}

export const GROUP_INACTIVE_LINES = [
  "This group is inactive and its assignments are not available to members.",
  "To activate the group again, send this command in the group:",
  "<code>/setup</code>",
];

export function forgetGroupDoneLines(title) {
  return [
    `The group “${esc(title)}” was deactivated.`,
    "Members lost access and the group's reminders were cancelled.",
    "To activate the group again, send this command in the group:",
    "<code>/setup</code>",
  ];
}

export function groupReactivatedLines(title) {
  return [
    `The group “${esc(title)}” is active again.`,
    "To add a new member, send this command in the group:",
    "<code>/add_member</code>",
  ];
}

export const DELETE_GROUP_USAGE_LINES = [
  "To delete the group and all of its records, send this command:",
  "<code>/delete_group yes</code>",
  "This permanently erases assignments, submissions and member history and cannot be undone.",
];

export function deleteGroupDoneLines(title) {
  return [`The group “${esc(title)}” and all of its records were permanently deleted.`];
}

export function teacherLeftLines(fullName) {
  return [
    `“${esc(fullName)}”, a teacher of this group, left the group.`,
    "",
    "Their access to this group's assignments was revoked.",
  ];
}

export function teacherRemovedLines(fullName) {
  return [
    `Access of “${esc(fullName)}” to this group's assignments was revoked.`,
    "",
    "They are not a teacher of this group anymore.",
  ];
}

export function groupBotRemovedLines(title) {
  return [
    `The bot left the group “${esc(title)}”.`,
    "Member access was revoked and the group's reminders were cancelled.",
    "The group will be activated automatically when the bot is added again.",
  ];
}

export function groupForgottenLines(title) {
  return [
    `The group “${esc(title)}” was deactivated.`,
    "Member access was revoked and the group's reminders were cancelled.",
    "To activate the group again, send this command in the group:",
    "<code>/setup</code>",
  ];
}

export const ADMINS_NO_GROUPS_LINES = [
  "To manage teachers, you must be registered as a teacher in a group.",
  "If you are a group admin, send this command in that group to register as a teacher:",
  "<code>/add_member</code>",
];

export const ADMINS_NO_ACCESS_ALERT = "You must be a teacher of this group to manage it.";

export const ADMINS_OWNER_ONLY_ALERT = "Only the group's main admin can change roles.";

export function adminsMenuLines(count) {
  return [
    "<b>Group teacher management</b>",
    `You are a teacher in ${count} groups.`,
    "Pick the group you want to manage:",
  ];
}

export function adminsGroupLines(title, count) {
  return [
    `<b>${esc(title)}</b>`,
    "",
    `${count} teachers in this group.`,
  ];
}

export function adminsOwnerLine(name) {
  return `Main admin: ${esc(name)}`;
}

export function adminsTeacherLine(name) {
  return `Teacher: ${esc(name)}`;
}

export function adminsGroupReadOnlyLines(title, count) {
  return [
    ...adminsGroupLines(title, count),
    "Only the group's main admin can change roles.",
  ];
}

export const ADMINS_NO_TEACHERS_LINES = [
  "No teacher is registered in this group yet.",
  "To make one of the members a teacher, choose someone from the buttons below:",
];

export function adminsStudentsLines(title, count) {
  return [
    `<b>${esc(title)}</b>`,
    `There are ${count} other members in this group.`,
    "Tap a person to give them the teacher role:",
  ];
}

export const ADMINS_NO_STUDENTS_LINES = [
  "Every member of this group is already a teacher.",
  "There are no other members to promote.",
];

export function adminsDemoteLabel(name) {
  return `Demote ${name}`;
}

export function adminsMakeOwnerLabel(name) {
  return `Give full access: ${name}`;
}

export function adminsRemoveOwnerLabel(name) {
  return `Take full access away: ${name}`;
}

export function adminsPromoteLabel(name) {
  return `Make teacher: ${name}`;
}

export function adminsOwnerGivenLines(name) {
  return [`Full access given to “${esc(name)}”.`];
}

export const ADMINS_PROMOTE_MORE_LABEL = "Add a teacher";
export const ADMINS_BACK_LABEL = "Back to the group list";

export function groupDeletedLines(title) {
  return [`The group “${esc(title)}” and all of its records were deleted for good.`];
}

export function syncDoneLines({ checked, removed, remaining, botIsAdmin = true }) {
  const lines = ["<b>Group member check finished</b>"];
  lines.push(`Members checked: ${checked}`);
  lines.push(`Access revoked: ${removed}`);
  if (remaining > 0) {
    lines.push(`${remaining} more members will be checked next time.`);
  }
  if (!botIsAdmin) {
    lines.push("Make the bot a group admin for a complete check.");
  }
  return lines;
}

export function syncSweepLines({ checked, alive, gone, removed, membersChecked, remaining }) {
  const lines = ["<b>Group and member sweep finished</b>"];
  lines.push(`Groups checked: ${checked}`);
  lines.push(`Active groups: ${alive}`);
  lines.push(`Groups deleted from Telegram: ${gone}`);
  lines.push(`Members checked: ${membersChecked}`);
  lines.push(`Access revoked: ${removed}`);
  if (gone > 0) {
    lines.push("Deleted groups were deactivated; use the button below to erase them completely.");
  }
  if (remaining > 0) {
    lines.push(`${remaining} more groups will be checked next time.`);
  }
  return lines;
}

export function syncGroupGoneLines() {
  return [
    "This group no longer exists in Telegram and was deactivated.",
    "Member access and its reminders were cancelled.",
  ];
}

export function adminsPurgeLabel(name) {
  return `Erase for good: ${name}`;
}

export function syncPurgeConfirmLines(title) {
  return [
    `<b>Erase «${esc(title)}» for good</b>`,
    "",
    "Every assignment, submission, vocabulary and record of this group will be erased.",
    "",
    "This cannot be undone. Confirm the erasure to continue.",
  ];
}

export function syncPurgeDoneLines(title) {
  return [`The records of the group «${esc(title)}» were erased for good.`];
}

export const SYNC_PURGE_CANCELED_LINES = ["The erase operation was cancelled and no data was removed."];

export const SYNC_PURGE_NOT_ALLOWED_ALERT = "You are not allowed to erase this group.";

export const SYNC_PURGE_CONFIRM_LABEL = "Yes, erase it";
export const SYNC_PURGE_CANCEL_LABEL = "No, keep it";


export const TITLE_PROMPT_LINES = ["To create the assignment, enter its title:"];

export const NO_ADMIN_GROUP_LINES = [
  "To create an assignment, you must be registered as a teacher in a group.",
  "Add the bot to the group, make it an admin, then send this command in the group:",
  "<code>/setup</code>",
];

export const NEW_ASSIGN_DENIED_LINES = [
  "Only teachers can create assignments.",
  "To see your own assignments, use:",
  "<code>/today</code>",
];

export const CHOOSE_GROUP_LINES = ["To create the assignment, choose the target group:"];

export function groupChosenLines(title) {
  return [`Target group: <b>${esc(title || "unnamed")}</b>`, ...TITLE_PROMPT_LINES];
}

export const ASK_DESCRIPTION_LINES = [
  "Enter the assignment description. To leave it empty:",
  "<code>/skip</code>",
];

export const TITLE_IS_COMMAND_LINES = [
  "The assignment title must be text, not a command.",
  "Enter a title.",
  "To cancel creating the assignment:",
  "<code>/cancel</code>",
];

export const ASK_FILE_LINES = [
  "To add a practice file, send a photo or document. To continue without one:",
  "<code>/skip</code>",
];

export const DESCRIPTION_IS_COMMAND_LINES = [
  "The assignment description must be text, not a command.",
  "Enter the description, or leave it empty with:",
  "<code>/skip</code>",
  "To cancel creating the assignment:",
  "<code>/cancel</code>",
];

export const ASK_MONTH_LINES = ["To set the assignment range, choose the month:"];

export const REMIND_FILE_STEP_LINES = [
  "To add a practice file, send a photo or document.",
  "To continue without one:",
  "<code>/skip</code>",
];

export function monthChosenLines(monthLabel, year) {
  return [`Month: <b>${esc(monthLabel)} ${esc(year)}</b>`, "", "Pick the <b>start</b> day:"];
}

export function startDayChosenLines(monthLabel, year, startDay) {
  return [
    `Month: <b>${esc(monthLabel)} ${esc(year)}</b>`,
    `Start: day ${esc(startDay)}`,
    "",
    "Pick the <b>end</b> day:",
  ];
}

export function rangeChosenLines(rangeLabel) {
  return [
    `<b>Assignment range:</b> ${esc(rangeLabel)}`,
    "Choose one or more times for the reminders.",
    "After selecting the times, press “Confirm times”.",
  ];
}

export function assignmentPreviewLines({ title, description, attachment, rangeLabel, slotsLabel, days }) {
  return [
    "<b>Assignment preview</b>",
    `• Title: ${esc(title || "—")}`,
    `• Description: ${esc(description || "—")}`,
    `• Attachment: ${esc(attachment)}`,
    `• Range: ${esc(rangeLabel)}`,
    `• Reminders: ${esc(slotsLabel)}`,
    `• Days: ${esc(days)}`,
    "After confirmation, the assignment will be announced in the group.",
  ];
}

export const PUBLISHING_LINES = ["The assignment is being published in the group..."];

export function fileAttachmentLabel(fileType) {
  if (fileType === "photo") return "photo";
  if (fileType === "document") return "file";
  return "no file";
}

export function assignmentPublishedLines({ groupLabel, title, rangeLabel, slotsLabel, reminderCount }) {
  return [
    "<b>The assignment was published successfully</b>",
    `Group: ${esc(groupLabel)}`,
    `Title: ${esc(title)}`,
    `Range: ${esc(rangeLabel)}`,
    `Reminders: ${esc(slotsLabel)}`,
    `Scheduled reminders: ${esc(reminderCount)}`,
  ];
}

export function assignmentNotPublishedLines(title) {
  return [
    "<b>The assignment was created, but it was not announced in the group</b>",
    `Title: ${esc(title)}`,
    "Check that the bot is in the group and allowed to send messages.",
  ];
}

export const ASSIGN_CANCELLED_LINES = ["Creating the assignment was cancelled."];

export const WIZARD_EXPIRED =
  "The assignment session has expired. Send /new_assign to start again.";
export const SESSION_EXPIRED = "This session has expired. Start the operation again.";
export const INVALID_CALLBACK_DATA = "This button or request is not valid.";
export const GROUP_NOT_FOUND = "The selected group was not found.";
export const INVALID_RANGE = "The selected range is not valid.";
export const INVALID_RANGE_RETRY =
  "The selected range is not valid. Send /new_assign to create the assignment again.";
export const PICK_AT_LEAST_ONE_SLOT = "Choose at least one reminder time to continue.";

export function maxQuestionsNote(max) {
  return `I can make at most ${max} questions.`;
}

export function selectedSlotsNote(labels) {
  return `Selected: ${esc(labels)}`;
}

export function selectedCountNote(count) {
  return `Selected: ${count}`;
}


export const NO_ASSIGNMENT_TO_SEND_LINES = [
  "To submit an assignment, you must first have an active assignment.",
  "To see active assignments:",
  "<code>/today</code>",
];

export function sendPickHeaderLines() {
  return ["<b>Choose the assignment you want to submit</b>"];
}

export const ALL_ASSIGNMENTS_BUSY_LINES = [
  "All active assignments were already submitted or are under review.",
  "To see the assignment status:",
  "<code>/today</code>",
];

export const PICK_ASSIGNMENT_HINT_LINES = ["To continue, choose an assignment from the buttons below."];

export const SEND_CANCELLED_LINES = ["The assignment selection and submission were cancelled."];
export const ASSIGNMENT_NOT_FOUND = "The selected assignment was not found.";
export const SUBMISSION_NOT_FOUND = "The selected submission was not found.";

export function assignmentOccupiedLines(statusLabel) {
  return [
    `This assignment is in the “${esc(statusLabel)}” state and cannot be submitted again.`,
    "To see the assignment status:",
    "<code>/today</code>",
  ];
}

export function assignmentChosenLines(title) {
  return [
    `<b>Selected assignment:</b> ${esc(title)}`,
    "Now send the photo or document of your work here.",
    "To cancel the submission:",
    "<code>/cancel</code>",
  ];
}

export const PICK_ASSIGNMENT_FIRST_LINES = [
  "To submit a file, first choose an assignment from the buttons.",
];
export const REMIND_SEND_FILE_LINES = [
  "To complete the submission, send the photo or document of your work.",
  "To cancel the submission:",
  "<code>/cancel</code>",
];

export const NO_ASSIGNMENT_TO_SUBMIT_LINES = [
  "To submit a file, you must first have an active assignment.",
  "To see active assignments:",
  "<code>/today</code>",
];

export const ALL_ASSIGNMENTS_BUSY_TODAY_LINES = [
  "All active assignments were already submitted or are under review.",
  "To see the assignment status:",
  "<code>/today</code>",
];

export const MULTIPLE_OPEN_ASSIGNMENTS_LINES = [
  "You have several active assignments. To choose the one you want, use:",
  "<code>/send_assignment</code>",
];

export const DEADLINE_PASSED_LINES = ["The submission deadline for this assignment has passed."];
export const DUPLICATE_SUBMISSION_LINES = [
  "This assignment was already submitted, so the duplicate was not recorded.",
  "To see the assignment status:",
  "<code>/today</code>",
];

export function submissionSentToTeacherLines(title) {
  return [`The file for “<b>${esc(title)}</b>” was recorded and sent to your teacher for review.`];
}

export const FILE_UNAVAILABLE_LINES = [
  "The submitted file could not be retrieved from Telegram, but your submission was recorded.",
  "To send the file again:",
  "<code>/send_assignment</code>",
];

export const AI_UNAVAILABLE_LINES = [
  "The automatic review could not be completed right now, but your file was recorded.",
  "To send it again for a new review:",
  "<code>/send_assignment</code>",
];

export function submissionReviewedLines(summary) {
  return [
    "<b>Initial assignment review completed</b>",
    "",
    "<b>Summary:</b>",
    esc(summary),
    "",
    "To check your understanding, take the quiz or skip it.",
  ];
}

export function examSkippedLines() {
  return [
    "The quiz was skipped.",
    "Your assignment file was recorded for teacher review.",
  ];
}

export function examIntroLines(maxQuestions) {
  return [
    "<b>Short quiz</b>",
    "To check your understanding, choose the number of questions:",
    `Up to ${maxQuestions} questions.`,
  ];
}

export function examCountChosenLines(count) {
  return [`<b>${count} questions</b>`, "To set the difficulty, choose the question level:"];
}

export const BUILDING_QUESTIONS_LINES = ["The quiz questions are being built from your file..."];

export const BUILD_QUESTIONS_FAILED_LINES = [
  "The quiz questions could not be built.",
  "Try again a little later.",
];

export const HOMEWORK_FILE_REJECTED_LINES = [
  "The practice file could not be read correctly.",
  "Send a clearer photo or PDF so the quiz can be built.",
];

export const HOMEWORK_FILE_MISSING_LINES = [
  "The practice file was not found.",
  "Send the file again so the quiz can be built.",
];

export const QUESTION_NOT_FOUND = "The selected question was not found.";


export const APPROVED_CANNOT_RETURN = "This assignment is approved and cannot be returned anymore.";
export const ALREADY_RETURNED = "This submission was already returned for changes.";

export const FEEDBACK_REJECTED_LINES = [
  "Your submission was returned for changes.",
  "To send the corrected version:",
  "<code>/send_assignment</code>",
];

export const INVALID_CHOICE = "The selected option is not valid.";
export const ANSWER_RECORDED = "Your answer was recorded.";
export const ALREADY_ANSWERED = "An answer for this question was already recorded.";

export const AUTO_APPROVED_SUFFIX = "This assignment was approved automatically.";
export const AWAITING_TEACHER_SUFFIX =
  "After your teacher approves it, its status will appear in <code>/today</code>.";


export const NO_REVIEW_ACCESS_LINES = ["You must be a teacher of a group to review assignments."];
export const NO_PENDING_REVIEW_LINES = ["There are no assignments waiting for review right now."];
export const NO_PENDING_REVIEW_ALERT = "There are no assignments waiting for review.";

export function pendingReviewHeaderLines(count) {
  return [`<b>${count} assignments waiting for review</b>`];
}

export function reviewGroupMenuLines(count) {
  return [
    `<b>${count} assignments waiting for review</b>`,
    "Choose the group you want to review:",
  ];
}

export function reviewGroupHeaderLines(title, count) {
  return [`<b>${esc(title)}</b>`, "", ...pendingReviewHeaderLines(count)];
}

export function reviewGroupButtonLabel(title, pending) {
  return `${title} (${pending})`;
}

export function reviewMorePendingLines(remaining) {
  return [`and ${remaining} more submissions are waiting.`];
}

export const NO_REVIEW_ACCESS_ALERT = "You do not have access to review this assignment.";
export const SAME_REVIEW_STATUS = "This submission already has that status.";
export const REVIEW_APPROVED_NOTE = "The assignment was approved.";
export const REVIEW_REVISION_NOTE = "The assignment was returned for changes.";

export const STUDENT_APPROVED_LINES = [
  "Your assignment was approved.",
  "Its approved status will appear in <code>/today</code>.",
];

export const STUDENT_REVISION_LINES = [
  "Your assignment needs changes.",
  "To send the corrected version:",
  "<code>/send_assignment</code>",
];


export const DELETE_TITLE_ALL = "Delete assignments for every member";

export function deleteMenuLines({ itemCount, approvedCount }) {
  const lines = [`<b>${DELETE_TITLE_ALL}</b>`, `Items: ${itemCount}`];
  if (approvedCount > 0) lines.push(`Approved: ${approvedCount}`);
  lines.push("This deletion applies to every member and cannot be undone.");
  lines.push("Choose a deletion method:");
  return lines;
}

export const NOTHING_TO_DELETE = "There are no assignments or submissions to delete.";
export const DELETE_CANCELLED_LINES = ["The deletion operation was cancelled."];
export const DELETE_ALL_ONLY_TEACHERS =
  "Only teachers can delete assignments for every member.";
export const NOTHING_TO_DELETE_ITEMS = "There are no items to delete.";
export const NOTHING_SELECTED = "Select at least one item to delete.";
export const NO_APPROVED_ITEMS = "There are no approved assignments to delete.";

export function deleteManualHeaderLines(title) {
  return [
    `<b>Manual selection — ${esc(title)}</b>`,
    "Select the items you want, then press “Delete selected assignments”.",
  ];
}

export const DELETE_SCOPE_ALL_NOTE = "This deletion applies to every member and cannot be undone.";

export function deleteConfirmLines(count, scopeNote) {
  return [`<b>${count} items</b> will be deleted.`, scopeNote, "Confirm to continue."];
}

export function deleteApprovedConfirmLines(count) {
  return [
    `<b>${count} approved items</b> will be deleted.`,
    "They will no longer appear in <code>/today</code>.",
    "Confirm to continue.",
  ];
}

export function deleteAllConfirmLines(count, scopeNote) {
  return [`<b>All ${count} items</b> will be deleted.`, scopeNote, "Confirm to continue."];
}

export const NOTHING_DELETED = "No items were deleted.";

export function deleteAllDoneLines(count) {
  return [
    `<b>${count} assignments</b> were deleted for every member.`,
    "To see the current status:",
    "<code>/today</code>",
  ];
}


export function vocabListItemLines(word, translation, cardId) {
  return [`• <b>${esc(word)}</b> — ${esc(translation)}  /del_vocab_${cardId}`];
}

export function vocabCardLines(word, translation, exampleEn, exampleFa) {
  const text = `<b>${esc(word)}</b>\n${esc(translation)}`;
  if (exampleEn) {
    return [`${text}\n\n${esc(exampleEn)}` + (exampleFa ? `\n${esc(exampleFa)}` : "")];
  }
  if (exampleFa) return [`${text}\n${esc(exampleFa)}`];
  return [text];
}

export function vocabShowItemLines(word, translation) {
  return `• <b>${esc(word)}</b> — ${esc(translation)}`;
}


export const BTN_OPEN_APP = "Open";
export const BTN_PUBLISH_ALL = "Publish in group";
export const BTN_CANCEL = "Cancel";
export const BTN_DELETE_CONFIRM = "Yes, delete it";
export const BTN_CONFIRM_SLOTS = "Confirm times";
export const BTN_SKIP_EXAM = "Skip quiz";
export const BTN_FIX = "Needs changes";
export const BTN_PICK_MANUAL = "Select assignments";
export const BTN_DELETE_APPROVED = "Delete approved assignments";
export const BTN_DELETE_ALL = "Delete all assignments";
export const BTN_DELETE_SELECTED = "Delete selected assignments";
export const BTN_GOT_IT = "Understood";
export const BTN_APPROVE = "Approve";
export const BTN_NEEDS_FIX = "Needs changes";
export const BTN_REVIEW_BACK = "Back to groups";
export const BTN_TEACHER = "Teacher";
export const BTN_STUDENT = "Student";
export const BTN_PERSIAN = "Persian";
export const BTN_ENGLISH = "English";

export function btnQuestionCount(count) {
  return `${count} questions`;
}


export const LIST_SEPARATOR = ", ";

export function roleLabel(role) {
  if (role === "owner") return "Main admin";
  if (role === "admin") return "Teacher";
  if (role === "member") return "Student";
  return role;
}

export function statusLabel(status) {
  if (status === null || status === undefined) return "Not submitted";
  if (status === "pending") return "AI review in progress";
  if (status === "in_review") return "Under review";
  if (status === "approved") return "Approved";
  if (status === "revision") return "Needs changes";
  if (status === "failed") return "Review failed";
  return status;
}

export function slotLabel(key) {
  if (key === "morning") return "Morning";
  if (key === "noon") return "Noon";
  if (key === "afternoon") return "Afternoon";
  if (key === "evening") return "Evening";
  return key;
}

export function levelLabel(level) {
  if (level === "n5") return "Basic (N5)";
  if (level === "n4") return "Elementary (N4)";
  if (level === "n3") return "Intermediate (N3)";
  if (level === "n2") return "Advanced (N2)";
  if (level === "n1") return "Highest (N1)";
  return level;
}

const GREGORIAN_MONTHS_EN = {
  1: "January",
  2: "February",
  3: "March",
  4: "April",
  5: "May",
  6: "June",
  7: "July",
  8: "August",
  9: "September",
  10: "October",
  11: "November",
  12: "December",
};

export function monthName(month) {
  return GREGORIAN_MONTHS_EN[Number(month)] ?? String(month);
}

export function rangeOneDayLabel(month, day) {
  return `${month} — day ${day}`;
}

export function rangeDaysLabel(month, startDay, endDay) {
  return `${month} — day ${startDay} to day ${endDay}`;
}


export function examQuestionHeader(number, total) {
  return `<b>Question ${number} of ${total}</b>`;
}

export const EXAM_CHOOSE_OPTION = "Pick the right option:";
export const EXAM_FINISHED = "<b>The quiz is finished.</b>";

export function examScoreLine(correct, total) {
  return `Your score: ${correct} of ${total}`;
}

export const EXAM_PERFECT = "You answered everything correctly. Great job!";
export const EXAM_REVIEW_TITLE = "<b>Questions you should review:</b>";

export function examReviewHeading(number) {
  return `<b>Question ${number}:</b>`;
}

export function examYourAnswer(answer) {
  return `Your answer: ${answer}`;
}

export function examCorrectAnswer(answer) {
  return `Correct answer: ${answer}`;
}

export function examHint(hint) {
  return `Hint: ${hint}`;
}


export function reminderHeader(slotKey) {
  if (slotKey === "morning") return "<b>Good morning</b>";
  if (slotKey === "noon") return "<b>Midday reminder</b>";
  if (slotKey === "afternoon") return "<b>Afternoon reminder</b>";
  if (slotKey === "evening") return "<b>Evening reminder</b>";
  return "<b>Assignment reminder</b>";
}

export function reminderBody(slotKey) {
  if (slotKey === "morning") return ["Today takes you one step closer to your goal."];
  if (slotKey === "noon") return ["You still have time for today's assignment."];
  if (slotKey === "afternoon") return ["The day is almost over and your assignment is still waiting."];
  if (slotKey === "evening") return ["This is the last reminder today. Please finish it tonight."];
  return ["Do not forget your assignment."];
}

export const REMINDER_TITLE = "<b>Title:</b>";
export const REMINDER_DESCRIPTION = "<b>Description:</b>";
export const REMINDER_RANGE = "<b>Range:</b>";
export const REMINDER_SEND_FILE = "Send the photo or file of your work right here.";
export const REMINDER_GROUP_NO_MEMBERS = "Nobody is registered in this group yet.";
export const REMINDER_GROUP_ALL_DONE = "All members handed in the assignment. Great job!";

export function reminderGroupPending(pending, total) {
  return `${pending} of ${total} members have not handed it in yet.`;
}


export const TODAY_RANGE_LINE = "   Range: {range}";
export const TODAY_SLOTS_LINE = "   Reminders: {slots}";
export const TODAY_STATUS_LINE = "   Status: {status}";
export const GROUP_MEMBERS_LINE = "   Members: {count}";
export const GROUP_SUBMITTED_LINE = "   • {title}: {done}/{expected} submitted";
export const NO_USERNAME = "no username";
export const ROLE_ADMIN_SUFFIX = "      (teacher)";
export const ROLE_OWNER_SUFFIX = "      (main admin)";
export const MEMBER_AFTER_ADD_NOTE = "After you are added, the group's active assignments will appear here.";
export const EXAM_STATUS_LINE = "Assignment status: {status}";
export const DELETE_ITEM_APPROVED_SUFFIX = " — approved";
export const TEACHER_NOTE_LINE = "Teacher's note: {note}";
export const ATTACHMENT_CAPTION = "<b>Assignment file:</b> {title}";
export const ATTACHMENT_GROUP_LINE = "<b>Group:</b> {group}";

export function groupFallbackTitle(groupId) {
  return `Group ${groupId}`;
}

export function setRolePickLine(name) {
  return `Pick the role of “${esc(name)}”:`;
}
