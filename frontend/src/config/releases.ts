// The release notes shown by What's new. The text lives in releases.json (newest
// release first). When a change is something staff will notice, add one line to
// "unreleased" in plain words (no patch numbers, no names of people); a release
// moves those lines into a new version entry and sets the same number in
// package.json. Notes are English only. The updater never reads these numbers.
import data from "./releases.json"

export const CHANGE_KINDS = ["new", "improved", "fixed"] as const
export const CHANGE_AREAS = [
  "issuances",
  "records",
  "printing",
  "reports",
  "accounts",
  "updates",
  "backup",
  "activity",
  "screens",
  "system",
] as const

export type ChangeKind = (typeof CHANGE_KINDS)[number]
export type ChangeArea = (typeof CHANGE_AREAS)[number]

export type ReleaseChange = {
  kind: ChangeKind
  area: ChangeArea
  text: string
  audience: "all" | "admin"
}

export type Release = {
  version: string
  /** YYYY-MM-DD */
  date: string
  headline: string
  /** Opens What's new by itself, once for each person on each computer. */
  important?: boolean
  changes: ReleaseChange[]
}

// JSON imports are typed as plain strings; tests/whats-new.spec.ts checks the values.
export const RELEASES = data.releases as Release[]

/** Releases as this person may see them: administrator notes are left out for staff. */
export function releasesFor(isAdmin: boolean): Release[] {
  if (isAdmin) return RELEASES
  return RELEASES.map((release) => ({
    ...release,
    changes: release.changes.filter((change) => change.audience === "all"),
  }))
}
