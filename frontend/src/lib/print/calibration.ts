/**
 * Calibration support (docs/02-Interface-and-Printing.md section 6): per-template X/Y offsets saved in
 * localStorage, and the layout of a plain-paper calibration sheet (grid, scale bar, field outlines). Pure apart from the
 * two storage helpers, which never throw.
 */
import {
  DEFAULT_FONT_PT,
  type FieldOffsets,
  LINE_HEIGHT_RATIO,
  type Offset,
} from "./overlayLayout"
import {
  dataOnlyFields,
  type PrintTemplateId,
  printTemplates,
} from "./templates"

export const CALIBRATION_STORAGE_KEY = "print-calibration-v1"
export const MAX_OFFSET_PT = 36 // half an inch either way; a bigger shift means the template, not the printer, is wrong
export const GRID_STEP_PT = 36
export const SCALE_BAR_PT = 360 // 5 in: must measure 127 mm on paper, otherwise the printer is scaling the page

export type OffsetMap = Partial<Record<PrintTemplateId, Offset>>

export function clampOffset(offset: Offset): Offset {
  const clean = (value: number) =>
    Number.isFinite(value)
      ? Math.round(
          Math.max(-MAX_OFFSET_PT, Math.min(MAX_OFFSET_PT, value)) * 10,
        ) / 10
      : 0
  return { x: clean(offset.x), y: clean(offset.y) }
}

/** Reads the saved JSON defensively: unknown templates, wrong types and bad JSON are ignored. */
export function parseOffsets(raw: string | null): OffsetMap {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return {}
    const result: OffsetMap = {}
    for (const id of Object.keys(printTemplates) as PrintTemplateId[]) {
      const value = (parsed as Record<string, unknown>)[id]
      if (
        value &&
        typeof value === "object" &&
        typeof (value as Offset).x === "number" &&
        typeof (value as Offset).y === "number"
      ) {
        result[id] = clampOffset(value as Offset)
      }
    }
    return result
  } catch {
    return {}
  }
}

export function loadOffsets(): OffsetMap {
  try {
    return parseOffsets(window.localStorage.getItem(CALIBRATION_STORAGE_KEY))
  } catch {
    return {}
  }
}

export function getOffset(
  id: PrintTemplateId,
  offsets: OffsetMap = loadOffsets(),
): Offset {
  return offsets[id] ?? { x: 0, y: 0 }
}

/** Saves one template's offset (a zero offset removes it). Returns false when storage is unavailable. */
export function saveOffset(id: PrintTemplateId, offset: Offset): boolean {
  try {
    const offsets = loadOffsets()
    const clean = clampOffset(offset)
    if (clean.x === 0 && clean.y === 0) delete offsets[id]
    else offsets[id] = clean
    window.localStorage.setItem(
      CALIBRATION_STORAGE_KEY,
      JSON.stringify(offsets),
    )
    return true
  } catch {
    return false
  }
}

/**
 * Per-line offsets (patch 358): one extra X/Y shift for a single line, on top of the template offset above.
 * A target id is `<sheet>:<key>` for a text field (the sheet is the 0-based page, so the Jobseeker `date` on the Oath and
 * on the Certification move separately), or `photo` / `stamp` for those boxes. Saved per template in its own key, so
 * the template offsets saved by earlier versions keep working untouched.
 */
export const FIELD_CALIBRATION_STORAGE_KEY = "print-calibration-fields-v1"
export type FieldOffsetMap = Partial<Record<PrintTemplateId, FieldOffsets>>
export type CalibrationTarget = { id: string; key: string; page: number }

export const PHOTO_TARGET = "photo"
export const STAMP_TARGET = "stamp"

export function fieldTargetId(key: string, page = 0): string {
  return `${page}:${key}`
}

/** Every line that can be moved on its own, in the template's order, one entry per sheet and key. */
export function calibrationTargets(id: PrintTemplateId): CalibrationTarget[] {
  const template = printTemplates[id]
  const seen = new Set<string>()
  const targets: CalibrationTarget[] = []
  // A template with `paperSheets` (First-Time Jobseeker, patch 373) is calibrated on its pre-printed sheets only; the others print on their form image.
  const onPaper = (page: number) =>
    !template.paperSheets || template.paperSheets.includes(page)
  for (const field of dataOnlyFields(template)) {
    const page = field.page ?? 0
    const targetId = fieldTargetId(field.key, page)
    if (seen.has(targetId)) continue
    seen.add(targetId)
    targets.push({ id: targetId, key: field.key, page })
  }
  if (template.photo && onPaper(template.photo.page ?? 0)) {
    targets.push({
      id: PHOTO_TARGET,
      key: PHOTO_TARGET,
      page: template.photo.page ?? 0,
    })
  }
  if (template.stamp && onPaper(template.stamp.page ?? 0)) {
    targets.push({
      id: STAMP_TARGET,
      key: STAMP_TARGET,
      page: template.stamp.page ?? 0,
    })
  }
  return targets
}

/** Clamps every offset, drops zeros and ids the template does not have. */
export function cleanFieldOffsets(
  id: PrintTemplateId,
  offsets: FieldOffsets,
): FieldOffsets {
  const known = new Set(calibrationTargets(id).map((t) => t.id))
  const result: FieldOffsets = {}
  for (const [targetId, value] of Object.entries(offsets)) {
    if (!known.has(targetId)) continue
    const clean = clampOffset(value)
    if (clean.x !== 0 || clean.y !== 0) result[targetId] = clean
  }
  return result
}

/** Reads the saved JSON defensively: unknown templates, unknown lines, wrong types and bad JSON are ignored. */
export function parseFieldOffsets(raw: string | null): FieldOffsetMap {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return {}
    const result: FieldOffsetMap = {}
    for (const id of Object.keys(printTemplates) as PrintTemplateId[]) {
      const group = (parsed as Record<string, unknown>)[id]
      if (!group || typeof group !== "object" || Array.isArray(group)) continue
      const valid: FieldOffsets = {}
      for (const [targetId, value] of Object.entries(group)) {
        if (
          value &&
          typeof value === "object" &&
          typeof (value as Offset).x === "number" &&
          typeof (value as Offset).y === "number"
        ) {
          valid[targetId] = value as Offset
        }
      }
      const clean = cleanFieldOffsets(id, valid)
      if (Object.keys(clean).length > 0) result[id] = clean
    }
    return result
  } catch {
    return {}
  }
}

export function loadFieldOffsets(): FieldOffsetMap {
  try {
    return parseFieldOffsets(
      window.localStorage.getItem(FIELD_CALIBRATION_STORAGE_KEY),
    )
  } catch {
    return {}
  }
}

export function getFieldOffsets(
  id: PrintTemplateId,
  offsets: FieldOffsetMap = loadFieldOffsets(),
): FieldOffsets {
  return offsets[id] ?? {}
}

/** Saves one template's per-line offsets (an empty set removes them). Returns false when storage is unavailable. */
export function saveFieldOffsets(
  id: PrintTemplateId,
  fieldOffsets: FieldOffsets,
): boolean {
  try {
    const all = loadFieldOffsets()
    const clean = cleanFieldOffsets(id, fieldOffsets)
    if (Object.keys(clean).length === 0) delete all[id]
    else all[id] = clean
    window.localStorage.setItem(
      FIELD_CALIBRATION_STORAGE_KEY,
      JSON.stringify(all),
    )
    return true
  } catch {
    return false
  }
}

export type CalibrationRect = {
  label: string
  x: number
  y: number
  w: number
  h: number
}
export type CalibrationSheetPage = {
  page: number
  vLines: number[] // x of vertical grid lines (pt), every GRID_STEP_PT
  hLines: number[] // y of horizontal grid lines (pt)
  fields: CalibrationRect[]
  marks: CalibrationRect[]
  photo?: CalibrationRect
  stamp?: CalibrationRect
}

const NO_WIDTH_BOX_PT = 120 // outline width for fields without `w`

/** Outlines every field, mark and photo box of a template at its current offset, over a fixed 0.5 in grid. */
export function layoutCalibrationSheet(
  id: PrintTemplateId,
  offset: Offset = { x: 0, y: 0 },
  fieldOffsets: FieldOffsets = {},
): CalibrationSheetPage[] {
  const template = printTemplates[id]
  const { widthPt, heightPt } = template.paper
  const lineHeight = DEFAULT_FONT_PT * LINE_HEIGHT_RATIO
  const onPaper = (page: number) =>
    !template.paperSheets || template.paperSheets.includes(page)
  const fieldList = dataOnlyFields(template)
  const pages = [
    ...new Set([
      ...fieldList.map((f) => f.page ?? 0),
      ...(template.marks ?? []).map((m) => m.page ?? 0).filter(onPaper),
      ...(template.photo && onPaper(template.photo.page ?? 0)
        ? [template.photo.page ?? 0]
        : []),
      ...(template.stamp && onPaper(template.stamp.page ?? 0)
        ? [template.stamp.page ?? 0]
        : []),
    ]),
  ].sort((a, b) => a - b)
  const vLines = Array.from(
    { length: Math.floor(widthPt / GRID_STEP_PT) + 1 },
    (_, i) => i * GRID_STEP_PT,
  ).filter((x) => x <= widthPt)
  const hLines = Array.from(
    { length: Math.floor(heightPt / GRID_STEP_PT) + 1 },
    (_, i) => i * GRID_STEP_PT,
  ).filter((y) => y <= heightPt)

  return pages.map((page) => ({
    page,
    vLines,
    hLines,
    fields: fieldList
      .filter((f) => (f.page ?? 0) === page)
      .map((f) => {
        const w = f.w ?? NO_WIDTH_BOX_PT
        const own = fieldOffsets[fieldTargetId(f.key, page)]
        const left =
          (f.align === "center" ? f.x - w / 2 : f.x) + offset.x + (own?.x ?? 0)
        return {
          label: f.key,
          x: left,
          y: f.y + offset.y + (own?.y ?? 0),
          w,
          h: lineHeight,
        }
      }),
    marks: (template.marks ?? [])
      .filter((m) => (m.page ?? 0) === page)
      .map((m) => ({
        label: `${m.key}=${m.when}`,
        x: m.x - 4 + offset.x,
        y: m.y - 4 + offset.y,
        w: 8,
        h: 8,
      })),
    photo:
      template.photo && (template.photo.page ?? 0) === page
        ? {
            label: "photo",
            x:
              template.photo.x +
              offset.x +
              (fieldOffsets[PHOTO_TARGET]?.x ?? 0),
            y:
              template.photo.y +
              offset.y +
              (fieldOffsets[PHOTO_TARGET]?.y ?? 0),
            w: template.photo.w,
            h: template.photo.h,
          }
        : undefined,
    stamp:
      template.stamp && (template.stamp.page ?? 0) === page
        ? {
            label: "stamp",
            x:
              template.stamp.x +
              offset.x +
              (fieldOffsets[STAMP_TARGET]?.x ?? 0),
            y:
              template.stamp.y +
              offset.y +
              (fieldOffsets[STAMP_TARGET]?.y ?? 0),
            w: template.stamp.w,
            h: template.stamp.h,
          }
        : undefined,
  }))
}
