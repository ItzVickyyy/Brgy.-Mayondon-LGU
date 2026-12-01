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

/** A stretch of one line printed in one weight (the subject's name and the purpose are bold in the Word file, patch 370). */
export type Run = { text: string; bold: boolean }
type Token = { word: string; bold: boolean }
export type BodyLine = { text: string; runs: Run[] }

/** Words of `paragraph` that sit inside the first not yet used occurrence of one of the `phrases` are bold. */
function tokensOf(
  paragraph: string,
  phrases: string[],
  used: Set<string>,
): Token[] {
  const ranges: [number, number][] = []
  for (const phrase of phrases) {
    if (used.has(phrase)) continue
    const at = paragraph.indexOf(phrase)
    if (at < 0) continue
    used.add(phrase)
    ranges.push([at, at + phrase.length])
  }
  return [...paragraph.matchAll(/\S+/g)].map((match) => ({
    word: match[0],
    bold: ranges.some(([from, to]) => match.index >= from && match.index < to),
  }))
}

/** Joins the words into runs of one weight; the space between two words stays with the word before it. */
export function runsOfTokens(tokens: Token[]): Run[] {
  const runs: Run[] = []
  tokens.forEach((token, index) => {
    const text = index < tokens.length - 1 ? `${token.word} ` : token.word
    const last = runs[runs.length - 1]
    if (last && last.bold === token.bold) last.text += text
    else runs.push({ text, bold: token.bold })
  })
  return runs
}

/** Width of runs: bold ones in the bold form font, the rest in the regular one. */
export function measureRuns(
  runs: Run[],
  size: number,
  measure: Measure,
): number {
  return runs.reduce(
    (sum, run) =>
      sum + measure(run.text, size, run.bold ? "form" : "formRegular"),
    0,
  )
}

/** Same rules as `wrapResidencyBody` (paragraphs apart, a blank line between them, words never broken, the overflow stays on the last line), cut by measured width. `bold` lists the phrases printed bold. */
export function wrapResidencyBodyRuns(
  text: string,
  measure: Measure,
  bold: string[] = [],
  maxLines = RESIDENCY_BODY_LINES,
): BodyLine[] {
  const fits = (tokens: Token[], first: boolean): boolean =>
    measureRuns(runsOfTokens(tokens), RESIDENCY_BODY_FONT_PT, measure) <=
    (RESIDENCY_BODY_WIDTH_PT - (first ? RESIDENCY_INDENT_PT : 0)) * FILL
  const paragraphs = text
    .split(/\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const used = new Set<string>()
  const lines: Token[][] = []
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) lines.push([])
    let line: Token[] = []
    let first = true
    for (const token of tokensOf(paragraph, bold, used)) {
      const next = [...line, token]
      if (line.length && !fits(next, first)) {
        lines.push(line)
        first = false
        line = [token]
      } else line = next
    }
    if (line.length) lines.push(line)
  })
  const kept =
    lines.length <= maxLines
      ? lines
      : [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).flat()]
  return kept.map((tokens) => ({
    text: tokens.map((token) => token.word).join(" "),
    runs: runsOfTokens(tokens),
  }))
}

/** Plain-text version of `wrapResidencyBodyRuns`. */
export function wrapResidencyBodyByWidth(
  text: string,
  measure: Measure,
  maxLines = RESIDENCY_BODY_LINES,
): string[] {
  return wrapResidencyBodyRuns(text, measure, [], maxLines).map(
    (line) => line.text,
  )
}

/** `bodyLine<k>`, `bodyDx<k>` (indent of a paragraph's first line), `bodyJustify<k>` (a line with more of its paragraph after it), `bodyShift` and `signatoryShift` for the template. */
export function residencyBodyValues(
  text: string,
  measure?: Measure,
  bold: string[] = [],
): Record<string, string> {
  const measured = measure
    ? wrapResidencyBodyRuns(text, measure, bold)
    : undefined
  const lines = measured
    ? measured.map((line) => line.text)
    : wrapResidencyBody(text)
  const values: Record<string, string> = {}
  lines.forEach((line, index) => {
    values[`bodyLine${index + 1}`] = line
    const runs = measured?.[index]?.runs
    if (runs?.some((run) => run.bold))
      values[`bodyRuns${index + 1}`] = JSON.stringify(runs)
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

/** `bodyBold` holds a JSON list of the phrases printed bold (the name and the purpose). */
export function parseBoldPhrases(raw: string | undefined): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]")
    return Array.isArray(list)
      ? list.filter(
          (item): item is string => typeof item === "string" && !!item,
        )
      : []
  } catch {
    return []
  }
}

/** Reads the runs `residencyBodyValues` stored for a line. */
export function parseRuns(raw: string | undefined): Run[] | undefined {
  try {
    const list: unknown = JSON.parse(raw ?? "null")
    return Array.isArray(list) && list.length ? (list as Run[]) : undefined
  } catch {
    return undefined
  }
}

const BODY_KEY = /^body(Line|Dx|Justify|Runs)\d+$/

/** The values with the body lines cut by measured width (only when `bodyText` is there, i.e. a Residency made by `buildPrintData`). */
export function withMeasuredBody(
  values: Record<string, string>,
  measure: Measure,
): Record<string, string> {
  if (!values.bodyText) return values
  const kept = Object.fromEntries(
    Object.entries(values).filter(([key]) => !BODY_KEY.test(key)),
  )
  return {
    ...kept,
    ...residencyBodyValues(
      values.bodyText,
      measure,
      parseBoldPhrases(values.bodyBold),
    ),
  }
}
