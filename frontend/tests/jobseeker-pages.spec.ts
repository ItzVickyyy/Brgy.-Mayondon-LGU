// First-Time Jobseeker packet (patch 373): the Application and the Oath print on their form, the Certification goes on the
// barangay's pre-printed, signed paper in "Data only", and any sheet can be left out. Pure: no browser pages.
import { expect, test } from "@playwright/test"
import {
  calibrationTargets,
  layoutCalibrationSheet,
} from "../src/lib/print/calibration"
import { layoutOverlay } from "../src/lib/print/overlayLayout"
import { onlySheets } from "../src/lib/print/sheets"
import { printTemplates } from "../src/lib/print/templates"

const measure = (text: string, size: number) => text.length * size * 0.5
const values = {
  name: "JUAN S. DELA CRUZ",
  ageNumber: "26",
  yearsResident: "16 years",
  yearsNumber: "16",
  dayOrdinal: "4th",
  month: "November",
  yearShort: "26",
  witnessName: "STAFF MEMBER",
  witnessDesignation: "Barangay Kagawad",
  date: "November 4, 2026",
  signatoryName: "HON. DANILO V. APOLINARIO",
  signatoryPosition: "Punong Barangay",
}
const data = { templateId: "jobseeker" as const, values }
const keysOf = (pages: ReturnType<typeof layoutOverlay>, sheet: number) =>
  pages.find((p) => p.page === sheet)?.texts.map((t) => t.key) ?? []

test.describe("First-Time Jobseeker: pre-printed Certification and page choice", () => {
  test("the Certification is the only pre-printed sheet and the form offers three sheets", () => {
    expect(printTemplates.jobseeker.paperSheets).toEqual([2])
    expect(printTemplates.jobseeker.sheetCount).toBe(3)
    expect(printTemplates.jobseeker.blankStock).toBe(true)
  })

  test("Data only: the Certification prints values alone, with no signatory, and the bare years number", () => {
    const pages = layoutOverlay(data, measure, undefined, {}, [2])
    const certification = keysOf(pages, 2)
    expect(certification).toEqual([
      "name",
      "yearsNumber",
      "dayOrdinal",
      "month",
      "yearShort",
      "witnessName",
      "witnessDesignation",
      "date",
    ])
    expect(certification).not.toContain("signatoryName")
    expect(certification).not.toContain("signatoryPosition")
    expect(certification).not.toContain("yearsResident")
  })

  test("Form and data: the Certification keeps its form positions, signatory included", () => {
    const pages = layoutOverlay(data, measure)
    const certification = keysOf(pages, 2)
    expect(certification).toContain("signatoryName")
    expect(certification).toContain("yearsResident")
    expect(certification).not.toContain("yearsNumber")
  })

  test("the Application and the Oath print the same in both modes", () => {
    const form = layoutOverlay(data, measure)
    const mixed = layoutOverlay(data, measure, undefined, {}, [2])
    for (const sheet of [0, 1])
      expect(mixed.find((p) => p.page === sheet)).toEqual(
        form.find((p) => p.page === sheet),
      )
  })

  test("calibration offsets move the pre-printed sheet only, never a sheet that prints on its form", () => {
    const base = layoutOverlay(data, measure, undefined, {}, [2])
    const moved = layoutOverlay(
      data,
      measure,
      { x: 3, y: 5 },
      { "2:date": { x: 0, y: 2 } },
      [2],
    )
    for (const sheet of [0, 1])
      expect(moved.find((p) => p.page === sheet)).toEqual(
        base.find((p) => p.page === sheet),
      )
    const nameOf = (pages: typeof base) =>
      pages.find((p) => p.page === 2)?.texts.find((t) => t.key === "name")
    const dateOf = (pages: typeof base) =>
      pages.find((p) => p.page === 2)?.texts.find((t) => t.key === "date")
    expect(nameOf(moved)?.x).toBe((nameOf(base)?.x ?? 0) + 3)
    expect(nameOf(moved)?.y).toBe((nameOf(base)?.y ?? 0) + 5)
    expect(dateOf(moved)?.y).toBe((dateOf(base)?.y ?? 0) + 7)
  })

  test("the pre-printed values sit just above the rules measured on the paper photo", () => {
    const certification = layoutOverlay(data, measure, undefined, {}, [2]).find(
      (p) => p.page === 2,
    )!
    const y = (key: string) =>
      certification.texts.find((t) => t.key === key)!.y
    // Patch 375: positions from the paper print at the right scale (text baseline about 1.5 pt above its rule), minus the 1.5 pt lift of every Jobseeker value.
    expect(y("name")).toBeCloseTo(236.6 - 1.5, 1)
    expect(y("yearsNumber")).toBeCloseTo(257.5 - 1.5, 1)
    expect(y("dayOrdinal")).toBeCloseTo(429.9 - 1.5, 1)
    expect(y("month")).toBeCloseTo(429.0 - 1.5, 1)
    expect(y("witnessName")).toBeCloseTo(692.4 - 1.5, 1)
    expect(y("date")).toBeCloseTo(757.4 - 1.5, 1)
    // The designation fits the 13 pt between the witness rule and its label (9 pt type).
    expect(
      certification.texts.find((t) => t.key === "witnessDesignation")!.size,
    ).toBe(9)
  })

  test("calibration covers the Certification only", () => {
    const targets = calibrationTargets("jobseeker").map((t) => t.id)
    expect(targets.every((id) => id.startsWith("2:"))).toBe(true)
    const sheets = layoutCalibrationSheet("jobseeker")
    expect(sheets.map((p) => p.page)).toEqual([2])
    expect(sheets[0].fields.map((f) => f.label)).not.toContain("signatoryName")
  })

  test("a chosen page list keeps just those sheets, in order", () => {
    const sheets = [{ page: 0 }, { page: 1 }, { page: 2 }]
    expect(onlySheets(sheets, [1])).toEqual([{ page: 1 }])
    expect(onlySheets(sheets, [0, 2])).toEqual([{ page: 0 }, { page: 2 }])
    expect(onlySheets(sheets)).toBe(sheets)
    expect(onlySheets(sheets, [])).toBe(sheets)
  })
})
