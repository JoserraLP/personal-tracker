// =============================================================
// Pure state helpers for the authorized-users allowlist.
//
// No DOM, no network and no Firestore here: this module can be
// imported from anywhere (including node --test) without side
// effects. The Firestore gate lives in allowlistRepository.js.
// =============================================================

// Embedded main administrator (mirrors isAdmin() in firestore.rules).
export const ADMIN_EMAIL = "djoserralozanopinilla@gmail.com";

// Single email shape shared by the client (ALG-L02) and the rules
// validation (DB-L02). Keep both in sync if it ever changes.
export const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const ADDED_AT_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Normalize an email for comparison and document ids: trim and
 * lowercase. Anything that is not a string becomes "".
 *
 * @param {unknown} email
 * @returns {string}
 */
export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

/**
 * Whether the email has a valid shape after normalization.
 *
 * @param {unknown} email
 * @returns {boolean}
 */
export function isValidEmail(email) {
  return EMAIL_PATTERN.test(normalizeEmail(email));
}

/**
 * Whether the email is the embedded main administrator.
 *
 * @param {unknown} email
 * @returns {boolean}
 */
export function isAdminEmail(email) {
  return normalizeEmail(email) === ADMIN_EMAIL;
}

/**
 * Only the main administrator can remove entries, and never their
 * own (the admin has no document in allowedUsers anyway).
 *
 * @param {unknown} actorEmail Email of the signed-in user.
 * @param {unknown} targetEmail Email to remove.
 * @returns {boolean}
 */
export function canRemoveAllowedEmail(actorEmail, targetEmail) {
  return (
    isAdminEmail(actorEmail) && normalizeEmail(targetEmail) !== ADMIN_EMAIL
  );
}

/**
 * Format a real ISO timestamp for the list in Spanish (es-ES).
 * The synthetic admin row and the failed read-back fallback use the
 * literal "—" and must not be passed through this function.
 *
 * @param {string} iso ISO 8601 timestamp from a Firestore document.
 * @returns {string}
 */
export function formatAddedAt(iso) {
  const date = new Date(iso);
  // Contract 4.1/ALG-L08: callers never pass the literal "—" here (the
  // synthetic admin row and the failed read-back fallback paint it
  // directly). The guard also makes that input idempotent, so a stray
  // literal can never surface as "Invalid Date".
  if (Number.isNaN(date.getTime())) return "—";
  return ADDED_AT_FORMATTER.format(date);
}
