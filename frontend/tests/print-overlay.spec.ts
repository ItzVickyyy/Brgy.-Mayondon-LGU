// Unit tests for the pure print overlay layout (no browser pages).
import { expect, test } from "@playwright/test"
import type { PrintData } from "../src/lib/print/buildPrintData"
import { fitFontSize, layoutOverlay } from "../src/lib/print/overlayLayout"
import {
  printTemplates,
  type PrintTemplateId,
} from "../src/lib/print/templates"

const measure = (text: string, size: number) => text.length * size * 0.5 // fake 0.5 em per character

test.describe("print overlay layout", () => {
  test("fitFontSize keeps the size when it fits and shrinks to the width otherwise", () => {
    expect(fitFontSize("abcd", 100, 11, measure)).toBe(11)
    expect(fitFontSize("abcd", undefined, 11, measure)).toBe(11)
    expect(fitFontSize("a".repeat(40), 110, 11, measure)).toBe(7) // would need 5.5 pt, clamped to the 7 pt minimum
    expect(fitFontSize("a".repeat(30), 120, 11, measure)).toBe(8)
  })

  test("skips empty values, applies the offset and centres the date", () => {
    const data: PrintData = {
      templateId: "indigency",
      values: {
        date: "November 4, 2026",
        name: "JUAN DELA CRUZ",
        address: "  ",
      },
    }
    const [page] = layoutOverlay(data, measure, { x: 2, y: -3 })
    expect(page.texts.map((t) => t.key)).toEqual(["date", "name"])
    expect(page.texts[0]).toMatchObject({ x: 493, y: 207.8, align: "center" })
    expect(page.texts[1]).toMatchObject({ x: 141.8, y: 311.5, align: "left" })
  })

  test("a per-line offset moves only that line, on top of the template offset", () => {
    const data: PrintData = {
      templateId: "indigency",
      values: { date: "November 4, 2026", name: "JUAN DELA CRUZ" },
    }
    const [plain] = layoutOverlay(data, measure, { x: 2, y: -3 })
    const [moved] = layoutOverlay(
      data,
      measure,
      { x: 2, y: -3 },
      { "0:name": { x: 1.5, y: 4 } },
    )
    expect(moved.texts[0]).toEqual(plain.texts[0]) // the date did not move
    expect(moved.texts[1]).toMatchObject({
      x: plain.texts[1].x + 1.5,
      y: plain.texts[1].y + 4,
    })
  })

  test("a per-line offset follows its own sheet only", () => {
    const values = { witnessName: "JUAN DELA CRUZ", date: "November 4, 2026" }
    const base = layoutOverlay({ templateId: "jobseeker", values }, measure)
    const moved = layoutOverlay(
      { templateId: "jobseeker", values },
      measure,
      undefined,
      { "1:date": { x: 0, y: 10 } },
    )
    const dateOf = (pages: typeof base, sheet: number) =>
      pages.find((p) => p.page === sheet)?.texts.find((t) => t.key === "date")
    expect(dateOf(moved, 1)?.y).toBe((dateOf(base, 1)?.y ?? 0) + 10)
    expect(dateOf(moved, 2)?.y).toBe(dateOf(base, 2)?.y) // the Certification date stays put
  })

  test("a field with a prefix prints the words before the value, and nothing when the value is empty", () => {
    const [filled] = layoutOverlay(
      { templateId: "indigency", values: { addressedTo: "CHED" } },
      measure,
    )
    expect(filled.texts[0]).toMatchObject({
      key: "addressedTo",
      text: "Addressed to the office of CHED",
      font: "note",
      size: 10.2,
    })
    const [empty] = layoutOverlay(
      { templateId: "indigency", values: { addressedTo: "  ", name: "X" } },
      measure,
    )
    expect(empty.texts.map((t) => t.key)).toEqual(["name"])
  })

  test("prints a mark only in the matching box", () => {
    const data: PrintData = {
      templateId: "utility",
      values: {
        electric: "yes",
        water: "",
        connectionType: "Reconnection",
        classification: "Residential",
      },
    }
    const [page] = layoutOverlay(data, measure)
    expect(page.marks).toEqual([
      { key: "electric", x: 219.1, y: 357.8 },
      { key: "connectionType", x: 328, y: 430.6 },
      { key: "classification", x: 219.1, y: 447.7 },
    ])
  })

  test("renders only the sheet that has content and places the photo", () => {
    const assistance = layoutOverlay(
      { templateId: "assistance", values: { name: "JUAN", for: "Myself" } },
      measure,
    )
    expect(assistance.map((p) => p.page)).toEqual([1])
    expect(assistance[0].marks).toEqual([{ key: "for", x: 395.5, y: 374.2 }])
    const clearance = layoutOverlay(
      {
        templateId: "clearance",
        values: { name: "X" },
        photoUrl: "data:image/png;base64,AAA",
      },
      measure,
      { x: 1, y: 1 },
    )
    expect(clearance[0].photo).toEqual({
      url: "data:image/png;base64,AAA",
      x: 402.6,
      y: 315.2,
      w: 79.8,
      h: 76.8,
    })
    // Jobseeker (patch 341): the photo goes on the Applicant sheet only, under the signature.
    const jobseeker = layoutOverlay(
      {
        templateId: "jobseeker",
        values: { name: "X", witnessName: "Y" },
        photoUrl: "data:x",
      },
      measure,
    )
    expect(jobseeker.map((p) => p.photo !== undefined)).toEqual([
      true,
      false,
      false,
    ])
    expect(jobseeker[0].photo).toMatchObject({ x: 107.6, y: 692.6 })
    expect(
      layoutOverlay(
        { templateId: "indigency", values: { name: "X" }, photoUrl: "data:x" },
        measure,
      )[0].photo,
    ).toBeUndefined()
  })

  test("clearance, franchise and utility print the stamp box; the others do not", () => {
    const values = {
      stampOr: "0359328",
      stampDate: "09/15/2026",
      stampBy: "KRGV",
    }
    for (const templateId of ["clearance", "franchise", "utility"] as const) {
      const [page] = layoutOverlay({ templateId, values }, measure)
      expect(page.stamp?.title).toBe('"DOCUMENTARY STAMP TAX PAID"')
      expect(page.stamp?.rows.map((row) => row.value)).toEqual([
        "0359328",
        "09/15/2026",
        "KRGV",
      ])
    }
    const [other] = layoutOverlay({ templateId: "indigency", values }, measure)
    expect(other.stamp).toBeUndefined()
  })

  test("Residency: the stamp box sits under the footer rows with the Word look", () => {
    const [page] = layoutOverlay(
      {
        templateId: "residency",
        values: { stampOr: "0352587", stampDate: "11/9/2024", stampBy: "BTE" },
      },
      measure,
    )
    expect(page.stamp).toMatchObject({
      x: 72,
      y: 645,
      rules: true,
      valueBold: false,
      valueDx: 114,
    })
    expect(page.stamp?.rows.map((row) => row.label)).toEqual([
      "Official Receipt No. :",
      "Date of Payment :",
      "Certified by :",
    ])
    expect(page.stamp?.rows.map((row) => row.value)).toEqual([
      "0352587",
      "11/9/2024",
      "BTE",
    ])
    // The box ends above the note at the foot of the form (centre y 714) and starts under the Date issued row (centre 630.9).
    expect(page.stamp!.y).toBeGreaterThan(636)
    expect(page.stamp!.y + page.stamp!.h).toBeLessThan(710)
    // The Clearance box keeps its look.
    const [clearance] = layoutOverlay(
      { templateId: "clearance", values: {} },
      measure,
    )
    expect(clearance.stamp).toMatchObject({
      fontPt: 8,
      linePt: 11.5,
      padPt: 4,
      valueDx: 84,
      rules: false,
      valueBold: true,
    })
    expect(clearance.stamp?.rows[0].label).toBe("Official Receipt No.:")
  })

  test("Residency: a justified line is stretched to the width left of its indent; others stay left aligned", () => {
    const text =
      "This is to certify that JUAN is a registered resident of this barangay" // 70 characters = 420 pt at 12 pt in the fake font
    const widthOf = (size: number) => text.length * size * 0.5
    const [page] = layoutOverlay(
      {
        templateId: "residency",
        values: {
          bodyLine1: text,
          bodyDx1: "36",
          bodyJustify1: "1",
          bodyLine2: text,
        },
      },
      measure,
    )
    const [first, second] = page.texts
    expect(first.x).toBe(72 + 36)
    expect(first.size).toBe(12)
    const gaps = text.split(" ").length - 1
    // 468 - 36 = 432 pt of room: the spaces share what the words leave over.
    expect(first.wordSpacing).toBeCloseTo((432 - widthOf(12)) / gaps, 5)
    expect(second.wordSpacing).toBeUndefined()
    // A line that needs far too much extra space (a short line) is left aligned, not stretched.
    const [short] = layoutOverlay(
      {
        templateId: "residency",
        values: { bodyLine1: "a b c", bodyJustify1: "1" },
      },
      measure,
    )
    expect(short.texts[0].wordSpacing).toBeUndefined()
    // A line a little too wide squeezes its spaces up to 1 pt before the font shrinks.
    const tight = "x ".repeat(38).trim() // 75 chars = 450 pt at 12 pt in the fake font
    const [snug] = layoutOverlay(
      {
        templateId: "residency",
        values: {
          bodyLine1: tight + " xxxxxxxx",
          bodyDx1: "36",
          bodyJustify1: "1",
        },
      },
      measure,
    )
    expect(snug.texts[0].size).toBeLessThanOrEqual(12)
    expect(snug.texts[0].wordSpacing).toBeGreaterThanOrEqual(-1.0001)
  })

  test("Residency: the body is cut again by measured width, so a line holds as many words as fit", () => {
    const body =
      "This is to certify that JUAN is a registered resident of this barangay with postal address at 12 Rizal St., Mayondon.\n\nThis certification is issued for whatever legal purposes it may serve."
    const [page] = layoutOverlay(
      {
        templateId: "residency",
        values: {
          bodyText: body,
          // a stale cut by character count, which must be replaced
          bodyLine1: "stale",
          bodyLine9: "stale",
          bodyDx9: "36",
        },
      },
      measure,
    )
    const line = (key: string) => page.texts.find((t) => t.key === key)
    // Fake font: 6 pt per character at 12 pt, so 432 x 0.995 pt for the indented first line = 71 characters, 468 x 0.995 = 77 for the others.
    expect(line("bodyLine1")?.text).toBe(
      "This is to certify that JUAN is a registered resident of this barangay",
    )
    expect(line("bodyLine1")).toMatchObject({ x: 72 + 36 })
    expect(line("bodyLine1")?.wordSpacing).toBeDefined()
    expect(line("bodyLine2")?.text).toBe(
      "with postal address at 12 Rizal St., Mayondon.",
    )
    expect(line("bodyLine2")?.wordSpacing).toBeUndefined() // last line of its paragraph
    expect(line("bodyLine9")).toBeUndefined()
    expect(line("bodyLine4")?.text).toContain("This certification")
    expect(line("bodyLine4")).toMatchObject({ x: 72 + 36 })
    expect(line("bodyLine5")).toBeUndefined() // four printed lines: two, a blank one, one
  })

  test("the stamp box prints even before a receipt is typed, and follows the calibration offset", () => {
    const [page] = layoutOverlay(
      { templateId: "clearance", values: {} },
      measure,
      { x: 2, y: -3 },
    )
    expect(page.stamp).toMatchObject({ x: 362.8 + 2, y: 625.8 - 3 })
    expect(page.stamp?.rows.every((row) => row.value === "")).toBe(true)
  })

  test("every First-Time Jobseeker value is in the form font (Verdana), the others in the value font", () => {
    const jobseeker = layoutOverlay(
      {
        templateId: "jobseeker",
        values: { name: "A", witnessName: "B", date: "C" },
      },
      measure,
    )
    const fonts = jobseeker.flatMap((p) => p.texts.map((t) => t.font))
    expect(fonts.length).toBeGreaterThan(0)
    // formRegular is the Oath and Certification date and designation (patch 349)
    expect(new Set(fonts)).toEqual(new Set(["form", "formRegular"]))
    const residency = layoutOverlay(
      { templateId: "indigency", values: { name: "X" } },
      measure,
    )
    expect(residency[0].texts[0].font).toBe("value")
  })

  test("the Indigency SECTOR line: label and colon in the label font, value in the value font", () => {
    const [page] = layoutOverlay(
      {
        templateId: "indigency",
        values: {
          sectorLabel: "SECTOR",
          sectorColon: ":",
          sector: "Urban Poor",
        },
      },
      measure,
    )
    const by = (key: string) => page.texts.find((t) => t.key === key)
    expect(by("sectorLabel")).toMatchObject({
      x: 51.9,
      y: 387,
      font: "label",
    })
    expect(by("sectorColon")).toMatchObject({
      x: 122.9,
      y: 387,
      font: "label",
    })
    expect(by("sector")).toMatchObject({ x: 139.8, y: 388.1, font: "value" })
  })

  test("an empty sector prints no label or colon", () => {
    const [page] = layoutOverlay(
      {
        templateId: "indigency",
        values: { name: "JUAN", sectorLabel: "", sectorColon: "", sector: "" },
      },
      measure,
    )
    expect(page.texts.map((t) => t.key)).toEqual(["name"])
  })
})

// "Form and data" (patch 494): the barangay's blank form image has its own label rows, so the values use `formFit`; "Data only" must not move.
test.describe("print overlay on the form image (formFit)", () => {
  const sample = (id: PrintTemplateId): PrintData => {
    const template = printTemplates[id]
    const values: Record<string, string> = {
      stampOr: "FOC",
      stampDate: "N/A",
      stampBy: "AS",
    }
    for (const field of template.fields)
      values[field.key] = `Sample ${field.key}`
    for (const mark of template.marks ?? []) values[mark.key] = mark.when
    return { templateId: id, values, photoUrl: "/photo.png" }
  }
  const ids = Object.keys(printTemplates) as PrintTemplateId[]

  test("without formFit the layout is the Data only one, with or without the argument", () => {
    for (const id of ids)
      expect(
        layoutOverlay(
          sample(id),
          measure,
          undefined,
          undefined,
          undefined,
          false,
        ),
      ).toEqual(layoutOverlay(sample(id), measure))
  })

  test("a template without formFit (Residency, First-Time Jobseeker) is the same on the form image", () => {
    for (const id of ["residency", "jobseeker"] as const)
      expect(
        layoutOverlay(
          sample(id),
          measure,
          undefined,
          undefined,
          undefined,
          true,
        ),
      ).toEqual(layoutOverlay(sample(id), measure))
  })

  test("the Clearance values move to the image's label rows and Data only stays", () => {
    const data = sample("clearance")
    const [paper] = layoutOverlay(data, measure)
    const [form] = layoutOverlay(
      data,
      measure,
      undefined,
      undefined,
      undefined,
      true,
    )
    const at = (page: typeof paper, key: string) =>
      page.texts.find((t) => t.key === key)
    expect(at(paper, "name")).toMatchObject({ x: 153, y: 299.9 })
    expect(at(form, "name")).toMatchObject({ x: 153, y: 307.5 }) // x kept, y follows the NAME label of the image
    expect(at(form, "idPlace")?.y).toBeLessThan(at(paper, "idPlace")?.y ?? 0) // the CTC block sits higher on the image
    expect(at(form, "date")).toMatchObject({ x: 490.3, y: 206.4 })
    expect(paper.stamp?.y).toBe(625.8)
    expect(form.stamp).toMatchObject({ x: 362.8, y: 617.6, w: 153, h: 54 }) // only what formFit names moves
    expect(paper.photo).toMatchObject({ x: 401.6, y: 314.2, w: 79.8, h: 76.8 })
    expect(form.photo).toMatchObject({ x: 402.8, y: 325.4, w: 80.7, h: 77.9 })
  })

  test("marks of Utility and Assistance go to the squares and brackets of the image", () => {
    const [utility] = layoutOverlay(
      {
        templateId: "utility",
        values: {
          water: "yes",
          connectionType: "New",
          classification: "Commercial",
        },
      },
      measure,
      undefined,
      undefined,
      undefined,
      true,
    )
    expect(utility.marks).toEqual([
      { key: "water", x: 330.1, y: 344.9 },
      { key: "connectionType", x: 221.4, y: 418.5 },
      { key: "classification", x: 330.1, y: 434.9 },
    ])
    const [paperUtility] = layoutOverlay(
      { templateId: "utility", values: { water: "yes" } },
      measure,
    )
    expect(paperUtility.marks).toEqual([{ key: "water", x: 328, y: 357.8 }])
    const page = layoutOverlay(
      {
        templateId: "assistance",
        values: { assistanceType: "Burial", for: "Someone else" },
      },
      measure,
      undefined,
      undefined,
      undefined,
      true,
    ).find((p) => p.page === 1)
    expect(page?.marks).toEqual([
      { key: "assistanceType", x: 504.3, y: 357.6 },
      { key: "for", x: 470.9, y: 383.2 },
    ])
  })

  test("every formFit entry names a field, mark, stamp or photo its template has", () => {
    for (const id of ids) {
      const template = printTemplates[id]
      const fit = template.formFit
      if (!fit) continue
      const keys = new Set(template.fields.map((f) => f.key))
      for (const key of Object.keys(fit.fields ?? {}))
        expect(keys, `${id}.${key}`).toContain(key)
      const marks = new Set(
        (template.marks ?? []).map((m) => `${m.key}:${m.when}`),
      )
      for (const key of Object.keys(fit.marks ?? {}))
        expect(marks, `${id}.${key}`).toContain(key)
      if (fit.stamp) expect(template.stamp, id).toBeTruthy()
      if (fit.photo) expect(template.photo, id).toBeTruthy()
    }
  })
})
