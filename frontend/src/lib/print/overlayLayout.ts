/**
 * Pure layout step for the print overlay (see docs/02-Interface-and-Printing.md section 6): template + values -> positioned items.
 * No DOM, so it is unit tested. All positions are PostScript points from the top-left of the Letter page.
 */
import type { PrintData } from "./buildPrintData"
import {
  measureRuns,
  parseRuns,
  type Run,
  withMeasuredBody,
} from "./residencyLayout"
import { printTemplates } from "./templates"

export const DEFAULT_FONT_PT = 11 // the line box every `y` is measured against
export const VALUE_FONT_PT = 12 // typed values, like the 12 pt of Clearance Issuing.xls
export const STAMP_FONT_PT = 8
export const STAMP_PAD = 4
export const STAMP_LINE = 11.5
export const STAMP_VALUE_DX = 84 // value column, from the left edge of the box
export const MIN_FONT_PT = 7
export const LINE_HEIGHT_RATIO = 1.2 // `y` in templates.ts is the top of a line this tall
/** A justified line may squeeze its spaces by this much (pt) before the font shrinks, and is left aligned when it would need more than the maximum (a short line before a long word). */
export const JUSTIFY_SQUEEZE_PT = 1
export const JUSTIFY_MAX_SPACE_PT = 8
export type Offset = { x: number; y: number }
/** Per-line shifts from the calibration screen (patch 358): `<sheet>:<key>` for a text field, `photo`, `stamp`. */
export type FieldOffsets = Record<string, Offset>

export type OverlayText = {
  key: string
  text: string
  x: number
  y: number
  size: number
  align: "left" | "center"
  font: "value" | "label" | "note" | "form" | "formRegular"
  color?: string
  runs?: Run[] // the line in pieces of one weight, when part of it is bold (patch 370)
  wordSpacing?: number // pt added to every space of a justified line (patch 369)
}
export type OverlayStamp = {
  x: number
  y: number
  w: number
  h: number
  title: string
  rows: { label: string; value: string }[]
  fontPt: number
  linePt: number
  padPt: number
  padXPt: number
  valueDx: number
  rules: boolean
  valueBold: boolean
}
export type OverlayMark = { key: string; x: number; y: number }
export type OverlayPhoto = {
  url: string
  x: number
  y: number
  w: number
  h: number
}
export type OverlayPage = {
  page: number
  texts: OverlayText[]
  marks: OverlayMark[]
  photo?: OverlayPhoto
  stamp?: OverlayStamp
}

/** Largest font size (pt) <= `size` at which `text` fits `maxWidth`, never below `minSize`. `measure(text, size)` returns width in pt. */
export function fitFontSize(
  text: string,
  maxWidth: number | undefined,
  size: number,
  measure: (text: string, size: number, font?: string) => number,
  minSize = MIN_FONT_PT,
  font?: string,
): number {
  if (!maxWidth || !text) return size
  const width = measure(text, size, font)
  if (width <= maxWidth) return size
  return Math.max(minSize, Math.floor(((size * maxWidth) / width) * 10) / 10)
}

/** A number of points held in a value (the Residency lines under the body move with its length, a paragraph's first line moves right by its indent); anything else is 0. */
const shiftOf = (value: string | undefined): number => {
  const points = Number(value)
  return Number.isFinite(points) ? points : 0
}

const NO_OFFSET: Offset = { x: 0, y: 0 }

/**
 * Builds one entry per sheet that has content. Empty values print nothing; marks print only for the matching value.
 * `formFit` (patch 494) is true only when the sheets are drawn on the barangay's blank form image ("Form and data", Save as PDF / Word): the template's `formFit` positions then replace the "Data only" ones, which belong to the pre-printed paper. Left out or false, nothing changes.
 * `paperPages` (patch 373) names the sheets that go on the barangay's pre-printed paper: those use the `sheet: "paper"` positions and the calibration offsets, the other sheets use the `sheet: "form"` positions and no offsets (they print on their own form image). Left out, every sheet is a form sheet and the offsets apply to all, as before.
 */
export function layoutOverlay(
  data: PrintData,
  measure: (text: string, size: number, font?: string) => number,
  allOffset: Offset = NO_OFFSET,
  allFieldOffsets: FieldOffsets = {},
  paperPages?: readonly number[],
  formFit = false,
): OverlayPage[] {
  const template = printTemplates[data.templateId]
  const fit = formFit ? template.formFit : undefined
  // The Residency body is cut again by the real width of the font, so its lines can be justified (patch 369).
  const values =
    data.templateId === "residency"
      ? withMeasuredBody(data.values, measure)
      : data.values
  const pageNumbers = [
    ...new Set([
      ...template.fields.map((f) => f.page ?? 0),
      ...(template.marks ?? []).map((m) => m.page ?? 0),
      ...(template.photo ? [template.photo.page ?? 0] : []),
      ...(template.stamp ? [template.stamp.page ?? 0] : []),
    ]),
  ].sort((a, b) => a - b)

  return pageNumbers.map((page) => {
    const paper = paperPages?.includes(page) ?? false
    // Calibration is for the pre-printed paper: a sheet printed on its own form image is never shifted.
    const shifted = paperPages === undefined || paper
    const offset = shifted ? allOffset : NO_OFFSET
    const fieldOffsets = shifted ? allFieldOffsets : {}
    const texts: OverlayText[] = []
    for (const original of template.fields) {
      const field = fit?.fields?.[original.key]
        ? { ...original, ...fit.fields[original.key] }
        : original
      if ((field.page ?? 0) !== page) continue
      if (field.sheet === "form" && paper) continue
      if (field.sheet === "paper" && !paper) continue
      const value = (values[field.key] ?? "").trim()
      if (!value) continue
      const text = `${field.prefix ?? ""}${value}`
      const own = fieldOffsets[`${page}:${field.key}`]
      const indent = field.dxKey ? shiftOf(values[field.dxKey]) : 0
      const font = field.font ?? "value"
      const runs = field.runsKey ? parseRuns(values[field.runsKey]) : undefined
      // A line with bold words is measured piece by piece, so the width counts the bold letters as wider.
      const lineMeasure: typeof measure = runs
        ? (_text, runSize) => measureRuns(runs, runSize, measure)
        : measure
      let size = fitFontSize(
        text,
        field.w,
        field.size ?? VALUE_FONT_PT,
        lineMeasure,
        MIN_FONT_PT,
        font,
      )
      let wordSpacing: number | undefined
      const gaps = text.split(" ").length - 1
      if (
        field.justifyKey &&
        field.w &&
        gaps > 0 &&
        values[field.justifyKey] === "1"
      ) {
        // Stretch the line to the full width like a justified Word paragraph: fit it to the width left of the indent, then share what is left among the spaces.
        const room = field.w - indent
        const wanted = field.size ?? VALUE_FONT_PT
        size = wanted
        let spacing = (room - lineMeasure(text, size, font)) / gaps
        if (spacing < -JUSTIFY_SQUEEZE_PT) {
          size = fitFontSize(text, room, wanted, lineMeasure, MIN_FONT_PT, font)
          spacing = (room - lineMeasure(text, size, font)) / gaps
        }
        if (spacing <= JUSTIFY_MAX_SPACE_PT) wordSpacing = spacing
      }
      texts.push({
        key: field.key,
        text,
        x: field.x + offset.x + (own?.x ?? 0) + indent,
        y:
          field.y +
          offset.y +
          (own?.y ?? 0) +
          (field.dyKey ? shiftOf(values[field.dyKey]) : 0),
        align: field.align ?? "left",
        font,
        ...(field.color ? { color: field.color } : {}),
        ...(wordSpacing === undefined ? {} : { wordSpacing }),
        ...(runs ? { runs } : {}),
        size,
      })
    }
    const marks: OverlayMark[] = (template.marks ?? [])
      .filter(
        (mark) => (mark.page ?? 0) === page && values[mark.key] === mark.when,
      )
      .map((mark) => {
        const own = fit?.marks?.[`${mark.key}:${mark.when}`] ?? mark
        return { key: mark.key, x: own.x + offset.x, y: own.y + offset.y }
      })
    const box =
      template.photo && (template.photo.page ?? 0) === page
        ? { ...template.photo, ...fit?.photo }
        : undefined
    const photo =
      box && data.photoUrl
        ? {
            url: data.photoUrl,
            x: box.x + offset.x + (fieldOffsets.photo?.x ?? 0),
            y: box.y + offset.y + (fieldOffsets.photo?.y ?? 0),
            w: box.w,
            h: box.h,
          }
        : undefined
    const stampBox = template.stamp
      ? { ...template.stamp, ...fit?.stamp }
      : undefined
    const stamp =
      stampBox && (stampBox.page ?? 0) === page
        ? {
            x: stampBox.x + offset.x + (fieldOffsets.stamp?.x ?? 0),
            y: stampBox.y + offset.y + (fieldOffsets.stamp?.y ?? 0),
            w: stampBox.w,
            h: stampBox.h,
            title: '"DOCUMENTARY STAMP TAX PAID"',
            rows: [
              {
                label: `Official Receipt No.${stampBox.colonGap ? " :" : ":"}`,
                value: values.stampOr ?? "",
              },
              {
                label: `Date of Payment${stampBox.colonGap ? " :" : ":"}`,
                value: values.stampDate ?? "",
              },
              {
                label: `Certified by${stampBox.colonGap ? " :" : ":"}`,
                value: values.stampBy ?? "",
              },
            ],
            fontPt: stampBox.fontPt ?? STAMP_FONT_PT,
            linePt: stampBox.linePt ?? STAMP_LINE,
            padPt: stampBox.padPt ?? STAMP_PAD,
            padXPt: stampBox.padXPt ?? STAMP_PAD,
            valueDx: stampBox.valueDx ?? STAMP_VALUE_DX,
            rules: stampBox.rules ?? false,
            valueBold: stampBox.valueBold ?? true,
          }
        : undefined
    return { page, texts, marks, photo, stamp }
  })
}
