// =============================================================
// DEPRECATED — static allowlist kept for compatibility only.
//
// The real access gate now lives in Firestore:
//   allowedUsers/{normalizedEmail}
// and is checked asynchronously and fail-closed by js/app.js via
// checkEmailAllowed() (js/admin/allowlistRepository.js).
//
// Nothing uses this file as the gate anymore. Do not add new
// emails here: manage them from the admin dialog instead. These
// exports are frozen during the transition (D-L02) so old imports
// and documentation references keep working.
// See openspec/changes/admin-allowlist-and-docs/.
// =============================================================

export const ALLOWED_EMAILS = [
  "admin@admin.es",
  "djoserralozanopinilla@gmail.com",
];

// Normaliza un correo para comparación: sin espacios y en
// minúsculas. Devuelve "" para null/undefined/valores no string.
export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

// ¿Está el correo en la lista de autorizados? Comparación exacta
// sobre el correo normalizado (trim + minúsculas). Email vacío o
// lista vacía → false.
export function isEmailAllowed(email, list = ALLOWED_EMAILS) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return (list || []).some((entry) => normalizeEmail(entry) === normalized);
}
