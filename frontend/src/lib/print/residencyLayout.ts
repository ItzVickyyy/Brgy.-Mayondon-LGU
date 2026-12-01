/**
 * Turns the Residency body text into the per-line values the template prints (patch 369). Pure: no DOM.
 *
 * Without a `measure` the lines are cut by character count (`wrapResidencyBody`), which is what `buildPrintData` stores.
 * `layoutOverlay` calls it again WITH the measuring function of the browser, so the lines are cut by their real width
 * in Verdana 12 pt and every line but the last of a paragraph can be justified like the Word file (a character count is
 * only a guess: the same 66 characters are 380 or 470 pt wide depending on the letters).
 */
import {
  RESIDENCY_BODY_LINES,
  RESIDENCY_INDENT_PT,
  startsParagraph,
  wrapResidencyBody,
} from "./residencyBody"
import { RESIDENCY_BODY_PITCH, RESIDENCY_SIGNATORY_MAX_LINE } from "./templates"

/** Width of the text column (A4/Letter minus 1 in margins) and the type of the body, as in templates.ts. */
export const RESIDENCY_BODY_WIDTH_PT = 468
export const RESIDENCY_BODY_FONT_PT = 12
/** A line may fill this share of its room before the next word moves down; the rest keeps the printer from shrinking it. */
const FILL = 0.995

type Measure = (text: string, size: number, font?: string) => number

/** Same rules as `wrapResidencyBody` (paragraphs apart, a blank line between them, words never broken, the overflow stays on the last line), cut by measured width. */
export function wrapResidencyBodyByWidth(
  text: string,
  measure: Measure,
  maxLines = RESIDENCY_BODY_LINES,
): string[] {
  const fits = (line: string, first: boolean): boolean =>
    measure(line, RESIDENCY_BODY_FONT_PT, "formRegular") <=
    (RESIDENCY_BODY_WIDTH_PT - (first ? RESIDENCY_INDENT_PT : 0)) * FILL
  const paragraphs = text
    .split(/\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const lines: string[] = []
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) lines.push("")
    let line = ""
    let first = true
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && !fits(next, first)) {
        lines.push(line)
        first = false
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

/** `bodyLine<k>`, `bodyDx<k>` (indent of a paragraph's first line), `bodyJustify<k>` (a line with more of its paragraph after it), `bodyShift` and `signatoryShift` for the template. */
export function residencyBodyValues(
  text: string,
  measure?: Measure,
): Record<string, string> {
  const lines = measure
    ? wrapResidencyBodyByWidth(text, measure)
    : wrapResidencyBody(text)
  const values: Record<string, string> = {}
  lines.forEach((line, index) => {
    values[`bodyLine${index + 1}`] = line
    if (startsParagraph(lines, index))
      values[`bodyDx${index + 1}`] = String(RESIDENCY_INDENT_PT)
    // Justified like the Word file: every line that has a line after it in the same paragraph; the last line of a paragraph stays left aligned.
    if (line && lines[index + 1]) values[`bodyJustify${index + 1}`] = "1"
  })
  // "Issued this" is one blank line under the body; the signature name 8 lines under it, never lower than line 18 so it stays above the footer rows (patch 368).
  values.bodyShift = String((lines.length + 1) * RESIDENCY_BODY_PITCH)
  values.signatoryShift = String(
    Math.min(lines.length + 8, RESIDENCY_SIGNATORY_MAX_LINE) *
      RESIDENCY_BODY_PITCH,
  )
  return values
}

const BODY_KEY = /^body(Line|Dx|Justify)\d+$/

/** The values with the body lines cut by measured width (only when `bodyText` is there, i.e. a Residency made by `buildPrintData`). */
export function withMeasuredBody(
  values: Record<string, string>,
  measure: Measure,
): Record<string, string> {
  if (!values.bodyText) return values
  const kept = Object.fromEntries(
    Object.entries(values).filter(([key]) => !BODY_KEY.test(key)),
  )
  return { ...kept, ...residencyBodyValues(values.bodyText, measure) }
}
