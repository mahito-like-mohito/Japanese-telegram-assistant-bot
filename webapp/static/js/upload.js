
export const SUBMISSION_MAX_MB = 5;
export const ASSIGNMENT_MAX_MB = 20;
export const SUBMISSION_CHUNK_BYTES = 320 * 1024;
export const ASSIGNMENT_CHUNK_BYTES = 320 * 1024;

// Teacher attachments keep the larger historical limit
export const ACCEPT = "image/*,.pdf,.doc,.docx,.txt,.md,.rtf,.odt,.ppt,.pptx,.xls,.xlsx";

export function tooLarge(file, maxMb = SUBMISSION_MAX_MB) {
  return Boolean(file) && file.size > maxMb * 1024 * 1024;
}
