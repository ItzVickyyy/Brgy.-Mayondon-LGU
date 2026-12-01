/**
 * The wording of the Certification of Residency (patch 366). Pure functions only: no DOM, no network.
 *
 * The barangay edits the sentences of this certificate for almost every person, so the whole body between
 * "To Whom It May Concern:" and "Issued this" is one text the clerk can change. The presets and options below only
 * FILL that text; the text itself is what prints and what is saved (`issuances.additional_statement`, up to 1500
 * characters). An empty text prints the standard wording built from the resident record (`standardResidencyBody`).
 *
 * The standard sentences are an assumption (the barangay's own wording was not available), so every one stays editable.
 */

import { barangayProfile } from "@/config/barangay-profile"

export const RESIDENCY_BODY_MAX = 1500
/** Characters per printed line: Verdana 11 pt on 468 pt of width. A longer line is shrunk by the printer. */
export const RESIDENCY_LINE_CHARS = 72
/** Printed lines the form has room for between "To Whom It May Concern:" and "Issued this" (a blank line between paragraphs counts as one). */
export const RESIDENCY_BODY_LINES = 22

export type ResidencySince =
  | { kind: "birth" }
  | { kind: "year"; year: string }
  | { kind: "monthYear"; month: string; year: string }
  | { kind: "none" }

export type ResidencyUntil =
  | { kind: "present" }
  | { kind: "death" }
  | { kind: "year"; year: string }

export type ResidencyPresetId =
  | "standard"
  | "several"
  | "withStatement"
  | "indigent"
  | "calamity"
  | "deceased"
  | "custom"

export type ResidencyBodyInput = {
  /** Printed name of the person the certificate is about (capitals). */
  name: string
  /** Address as it reads in the sentence, without the barangay. */
  address: string
  since: ResidencySince
  until: ResidencyUntil
  registered: boolean
  /** Name of the person who asked for the certificate when it is not the resident; empty = the resident. */
  requester: string
  /** "Mr.", "Ms." or "Mrs." before the requester's name; empty for none. */
  requesterTitle: string
  purpose: string
  /** Adds "NOT APPLICABLE FOR ANY LOAN PURPOSES". */
  notForLoan: boolean
  /** Used by the presets that need more than the standard facts. */
  names: string[]
  statement: string
  age: string
  income: string
  incidentDate: string
  blotterNumber: string
}

export const emptyBodyInput = (): ResidencyBodyInput => ({
  name: "",
  address: "",
  since: { kind: "birth" },
  until: { kind: "present" },
  registered: true,
  requester: "",
  requesterTitle: "",
  purpose: "",
  notForLoan: false,
  names: [],
  statement: "",
  age: "",
  income: "",
  incidentDate: "",
  blotterNumber: "",
})

const clean = (value: string) => value.replace(/\s+/g, " ").trim()

/** "Purok 1" -> "Purok 1, Barangay Mayondon, Los Baños, Laguna"; an address that already names the barangay is left as it is. */
export function addressWithBarangay(address: string): string {
  const base = clean(address)
  if (!base) return barangayProfile.addressLine
  return /mayondon/i.test(base)
    ? base
    : `${base}, ${barangayProfile.addressLine}`
}

/** "Juan Dela Cruz and Maria Dela Cruz", "A, B and C". */
export function joinNames(names: string[]): string {
  const list = names.map(clean).filter(Boolean)
  if (list.length <= 1) return list[0] ?? ""
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`
}

function sinceText(since: ResidencySince): string {
  if (since.kind === "birth") return "since birth"
  if (since.kind === "year")
    return since.year ? `since ${clean(since.year)}` : ""
  if (since.kind === "monthYear")
    return clean(`since ${since.month} ${since.year}`)
  return ""
}

function untilText(until: ResidencyUntil): string {
  if (until.kind === "death") return "until the time of death"
  if (until.kind === "year")
    return until.year ? `up to year ${clean(until.year)}` : "up to present"
  return "up to present"
}

/** The residency sentence: "NAME is a registered resident of ADDRESS since birth up to present." */
export function residencySentence(input: ResidencyBodyInput): string {
  const several = input.names.map(clean).filter(Boolean).length > 1
  const who = several ? joinNames(input.names) : clean(input.name)
  const verb = several ? "are" : "is"
  const kind = input.registered ? "a registered resident" : "a resident"
  const where = addressWithBarangay(input.address)
  const parts = [
    `${who} ${verb} ${kind}`,
    where ? `of ${where}` : "",
    sinceText(input.since),
    untilText(input.until),
  ].filter(Boolean)
  return `${parts.join(" ")}.`
}

/** "to be used as one of the requirement for X" or the general purpose sentence. */
export function purposeSentence(input: ResidencyBodyInput): string {
  const purpose = clean(input.purpose)
  const requester = clean(input.requester)
  const title = clean(input.requesterTitle)
  const by = requester
    ? `upon the request of ${[title, requester].filter(Boolean).join(" ")}`
    : "upon request of the above-named person"
  const use = purpose
    ? `to be used as one of the requirement for ${purpose}`
    : "for whatever legal purpose it may serve"
  const loan = input.notForLoan ? " NOT APPLICABLE FOR ANY LOAN PURPOSES." : ""
  return `This certification is issued ${by} ${use}.${loan}`
}

function opening(input: ResidencyBodyInput): string {
  return `This is to certify that ${residencySentence(input)}`
}

function dateWords(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return clean(iso)
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ]
  return `${months[Number(match[2]) - 1] ?? ""} ${Number(match[3])}, ${match[1]}`
}

/** Standard wording and the presets. Paragraphs are separated by a blank line. */
export function buildResidencyBody(
  preset: ResidencyPresetId,
  input: ResidencyBodyInput,
): string {
  const who = clean(input.name)
  const extra = clean(input.statement)
  const purposeLine = purposeSentence(input)
  switch (preset) {
    case "several":
      return [opening(input), purposeLine].join("\n\n")
    case "withStatement":
      return [opening(input), extra, purposeLine].filter(Boolean).join("\n\n")
    case "indigent": {
      const age = clean(input.age)
      const income = clean(input.income)
      const detail = [
        age ? `${age} years old` : "",
        income ? `with an income of ${income}` : "",
      ]
        .filter(Boolean)
        .join(" ")
      const second = `${who ? `${who} ` : "The said person "}is ${
        detail ? `${detail} and ` : ""
      }considered indigent in this barangay.`
      return [opening(input), second, purposeLine].join("\n\n")
    }
    case "calamity": {
      const when = dateWords(input.incidentDate)
      const blotter = clean(input.blotterNumber)
      const second = `The house of ${who || "the said person"} was damaged${
        when ? ` on ${when}` : ""
      } by a calamity${blotter ? `, as recorded in Barangay Blotter No. ${blotter}` : ""}.`
      return [opening(input), second, purposeLine].join("\n\n")
    }
    case "deceased":
      return [
        opening({ ...input, until: { kind: "death" } }),
        purposeLine,
      ].join("\n\n")
    default:
      return [opening(input), purposeLine].join("\n\n")
  }
}

/**
 * Wraps the body for the form: paragraphs are kept apart by one blank line, words are never broken.
 * Whatever does not fit in `maxLines` stays on the last line, where the printer shrinks it to the box.
 */
export function wrapResidencyBody(
  text: string,
  limit = RESIDENCY_LINE_CHARS,
  maxLines = RESIDENCY_BODY_LINES,
): string[] {
  const paragraphs = text
    .split(/\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const lines: string[] = []
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) lines.push("")
    let line = ""
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && next.length > limit) {
        lines.push(line)
        line = word
      } else line = next
    }
    if (line) lines.push(line)
  })
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines - 1)
  kept.push(
    lines
      .slice(maxLines - 1)
      .filter(Boolean)
      .join(" "),
  )
  return kept
}

/** How many printed lines the text takes (blank lines between paragraphs included). */
export const residencyBodyLineCount = (text: string): number =>
  wrapResidencyBody(text, RESIDENCY_LINE_CHARS, 1000).length

/** "Issued this 2nd day of December, 2026." */
export function issuedThisLine(
  dayOrdinal: string,
  month: string,
  year: string,
): string {
  if (!dayOrdinal || !month || !year) return ""
  return `Issued this ${dayOrdinal} day of ${month}, ${year}.`
}
