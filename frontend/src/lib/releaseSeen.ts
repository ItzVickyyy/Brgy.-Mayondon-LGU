// Which release notes this person has not looked at yet. Kept per account in this
// browser only (nothing on the server), so another computer asks again.
import type { Release } from "@/config/releases"

const VERSION = /^\d+\.\d+\.\d+$/

/** Negative when `a` is older than `b`, positive when newer, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number)
  const right = b.split(".").map(Number)
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * Releases (given newest first) that are new to this person: only those with a note
 * they may see and never one above the running version. With nothing (or an invalid
 * value) stored, only the newest counts, so a new account is not told about all of them.
 */
export function unseenReleases(
  releases: Release[],
  seen: string | null,
  running: string,
): Release[] {
  const visible = releases.filter(
    (release) =>
      release.changes.length > 0 &&
      compareVersions(release.version, running) <= 0,
  )
  if (seen === null || !VERSION.test(seen)) return visible.slice(0, 1)
  return visible.filter((release) => compareVersions(release.version, seen) > 0)
}

const key = (userId: string) => `release-seen:${userId}`
const CHANGED = "release-seen-changed"
// Used when the browser refuses storage: remembered until the page is reloaded.
const memory = new Map<string, string>()

export function readReleaseSeen(userId: string): string | null {
  try {
    return localStorage.getItem(key(userId)) ?? memory.get(userId) ?? null
  } catch {
    return memory.get(userId) ?? null
  }
}

/** Remembers that this version was looked at. It is never lowered. */
export function markReleaseSeen(userId: string, version: string): void {
  const seen = readReleaseSeen(userId)
  if (seen && VERSION.test(seen) && compareVersions(seen, version) >= 0) return
  memory.set(userId, version)
  try {
    localStorage.setItem(key(userId), version)
  } catch {
    // Private browsing: the copy in memory is used.
  }
  window.dispatchEvent(new Event(CHANGED))
}

/** Calls back when the value changes here or in another tab. */
export function subscribeReleaseSeen(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(CHANGED, onChange)
    window.removeEventListener("storage", onChange)
  }
}
