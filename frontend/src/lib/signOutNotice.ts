/**
 * Why the person was signed out without asking for it (patch 383).
 *
 * The sign-in page used to learn this from its address (`?idle=1`, `?elsewhere=1`). The address now
 * stays plain `/login`: the reason is left in `sessionStorage` (it survives the full page load that
 * ends the session) and the sign-in page shows it once as a toast that does not close by itself.
 */
import { toast } from "sonner"

export type SignOutReason = "idle" | "elsewhere"

const STORAGE_KEY = "sign_out_notice"

/** Id of the toast, so it is never shown twice and can be dismissed on sign-in. */
export const SIGN_OUT_TOAST_ID = "sign-out-notice"

// React StrictMode runs an effect twice in development: the first read removes the stored value,
// so the second read needs this copy.
let pending: SignOutReason | null = null

function isReason(value: unknown): value is SignOutReason {
  return value === "idle" || value === "elsewhere"
}

export function setSignOutNotice(reason: SignOutReason): void {
  pending = reason
  try {
    sessionStorage.setItem(STORAGE_KEY, reason)
  } catch {
    // Storage can be blocked; the module copy still covers a move inside the app.
  }
}

/** The reason to show, or null. The stored copy is always removed, so a reload never repeats it. */
export function readSignOutNotice(): SignOutReason | null {
  let stored: string | null = null
  try {
    stored = sessionStorage.getItem(STORAGE_KEY)
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage can be blocked: only the module copy is left.
  }
  if (isReason(stored)) pending = stored
  return pending
}

/** Forget the reason and close the toast (the person signed in again). */
export function clearSignOutNotice(): void {
  pending = null
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to remove.
  }
  toast.dismiss(SIGN_OUT_TOAST_ID)
}
