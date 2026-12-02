export type PasswordStrength = "weak" | "medium" | "strong"

// Words and runs people reach for first; a password built on one is easy to guess.
const COMMON =
  /password|changethis|mayondon|barangay|qwerty|admin|letmein|iloveyou|12345|abcde/i

/** Advice shown while typing. It never blocks saving: only the 8-character rule does. */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < 8) return "weak"
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) =>
    kind.test(password),
  ).length
  if (COMMON.test(password) || new Set(password).size < 5) return "weak"
  if ((password.length >= 10 && kinds >= 3) || password.length >= 16) {
    return "strong"
  }
  return kinds >= 2 ? "medium" : "weak"
}
