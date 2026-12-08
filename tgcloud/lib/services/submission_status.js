
import { textsFor } from "../bot/texts.js";

export const PENDING = "pending";
export const IN_REVIEW = "in_review";
export const APPROVED = "approved";
export const REVISION = "revision";
export const FAILED = "failed";

export const OCCUPIED = [PENDING, IN_REVIEW, APPROVED];

export const DISPLAY_ORDER = {
  [IN_REVIEW]: 0,
  [PENDING]: 1,
  [FAILED]: 2,
  [REVISION]: 3,
};

export const NOT_SUBMITTED_ORDER = 4;

export function labelFor(status, locale = "fa") {
  return textsFor(locale).statusLabel(status);
}

export function sortKey(status) {
  if (status === null || status === undefined) return NOT_SUBMITTED_ORDER;
  return Object.prototype.hasOwnProperty.call(DISPLAY_ORDER, status)
    ? DISPLAY_ORDER[status]
    : NOT_SUBMITTED_ORDER;
}

export function isOccupied(status) {
  return OCCUPIED.includes(status);
}
