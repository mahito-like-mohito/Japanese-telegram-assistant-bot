
import {
  badRequest,
  currentUser,
  fieldInt,
  ownSubmission,
  timezoneForSubmission,
} from "../lib/api.js";
import { submissionDict } from "../lib/presenters.js";
import { getSubmission, updateSubmissionStatus } from "../lib/repo/submissions.js";
import { APPROVED, REVISION } from "../lib/services/submission_status.js";

export default async function revise(input, ctx) {
  const user = await currentUser(ctx);
  const submissionId = fieldInt(input, "submission_id");

  const submission = await ownSubmission(user.id, submissionId);

  if (submission.status === APPROVED) {
    badRequest("already_approved", "approved submission cannot be revised");
  }

  if (submission.status !== REVISION) {
    await updateSubmissionStatus(submission.id, REVISION);
  }

  const current = (await getSubmission(submission.id)) ?? submission;
  const tzName = await timezoneForSubmission(current, user.timezone);
  return { submission: submissionDict(current, tzName) };
}
