// Residency "Data only" (patch 372): the form still prints, the signatory does not. Pure: no browser pages.
import { expect, test } from "@playwright/test"
import type { PrintData } from "../src/lib/print/buildPrintData"
import { forPrintMode } from "../src/lib/print/dataOnly"
import { layoutOverlay } from "../src/lib/print/overlayLayout"
import { printTemplates } from "../src/lib/print/templates"

const data: PrintData = {
  templateId: "residency",
  values: {
    bodyLine1: "Text",
    signatoryName: "DANILO V. APOLINARIO",
    signatoryPosition: "Punong Barangay",
    orNumber: "FOC",
    stampOr: "FOC",
    stampDate: "12/1/2026",
    stampBy: "VJ",
  },
}
const measure = (text: string, size: number) => text.length * size * 0.5

test.describe("Residency data only", () => {
  test("only the signatory goes, the receipt and stamp stay where they were", () => {
    const form = layoutOverlay(
      forPrintMode(printTemplates.residency, "form", data),
      measure,
    )[0]
    const only = layoutOverlay(
      forPrintMode(printTemplates.residency, "data", data),
      measure,
    )[0]
    const keys = only.texts.map((t) => t.key)
    expect(keys).not.toContain("signatoryName")
    expect(keys).not.toContain("signatoryPosition")
    expect(form.texts.map((t) => t.key)).toContain("signatoryName")
    expect(only.texts.find((t) => t.key === "orNumber")).toEqual(
      form.texts.find((t) => t.key === "orNumber"),
    )
    expect(only.stamp).toEqual(form.stamp)
  })

  test("other templates keep their signatory", () => {
    expect(forPrintMode(printTemplates.jobseeker, "data", data)).toBe(data)
  })

  test("Residency still always prints on its own form image", () => {
    expect(printTemplates.residency.blankStock).toBe(true)
  })
})
