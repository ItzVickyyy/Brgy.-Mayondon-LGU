// Unit tests for the Certification of Residency wording (patch 366). Invented names only.
import { expect, test } from "@playwright/test"
import { issuanceInputSchema } from "../src/components/Issuances/NewIssuance/schemas"
import { layoutOverlay } from "../src/lib/print/overlayLayout"
import {
  buildResidencyBody,
  emptyBodyInput,
  issuedThisLine,
  joinNames,
  RESIDENCY_BODY_LINES,
  RESIDENCY_BODY_MAX,
  residencyBodyLineCount,
  wrapResidencyBody,
} from "../src/lib/print/residencyBody"
import { printTemplates } from "../src/lib/print/templates"

const base = {
  ...emptyBodyInput(),
  name: "JUAN S. DELA CRUZ",
  address: "12 Rizal Street, Purok 2",
  purpose: "Educational Assistance",
}
const flat = (text: string) => text.replace(/\s+/g, " ")

test.describe("Residency wording", () => {
  test("standard: registered resident since birth up to present, purpose sentence", () => {
    const text = flat(buildResidencyBody("standard", base))
    expect(text).toBe(
      "This is to certify that JUAN S. DELA CRUZ is a registered resident of 12 Rizal Street, Purok 2, Barangay Mayondon, Los Baños, Laguna since birth up to present. This certification is issued upon request of the above-named person to be used as one of the requirement for Educational Assistance.",
    )
  })

  test("options: not registered, a year, month and year, until death, up to a year", () => {
    const year = flat(
      buildResidencyBody("standard", {
        ...base,
        registered: false,
        since: { kind: "year", year: "2012" },
      }),
    )
    expect(year).toContain("is a resident of")
    expect(year).toContain("since 2012 up to present")
    expect(
      flat(
        buildResidencyBody("standard", {
          ...base,
          since: { kind: "monthYear", month: "March", year: "2015" },
          until: { kind: "year", year: "2024" },
        }),
      ),
    ).toContain("since March 2015 up to year 2024")
    expect(flat(buildResidencyBody("deceased", base))).toContain(
      "since birth until the time of death",
    )
  })

  test("requester, whatever purpose and the loan sentence", () => {
    const text = flat(
      buildResidencyBody("standard", {
        ...base,
        purpose: "",
        requester: "Maria Dela Cruz",
        requesterTitle: "Mrs.",
        notForLoan: true,
      }),
    )
    expect(text).toContain("upon the request of Mrs. Maria Dela Cruz")
    expect(text).toContain("for whatever legal purpose it may serve.")
    expect(text).toContain("NOT APPLICABLE FOR ANY LOAN PURPOSES.")
  })

  test("several residents use 'are'; names join with commas and 'and'", () => {
    expect(joinNames(["A One", "B Two", "C Three"])).toBe(
      "A One, B Two and C Three",
    )
    const text = flat(
      buildResidencyBody("several", {
        ...base,
        names: ["JUAN S. DELA CRUZ", "ANA DELA CRUZ"],
      }),
    )
    expect(text).toContain(
      "JUAN S. DELA CRUZ and ANA DELA CRUZ are a registered resident",
    )
  })

  test("statement, indigent and calamity presets add their sentence", () => {
    expect(
      buildResidencyBody("withStatement", {
        ...base,
        statement: "He lives with his parents.",
      }),
    ).toContain("\n\nHe lives with his parents.\n\n")
    const indigent = flat(
      buildResidencyBody("indigent", {
        ...base,
        age: "67",
        income: "PHP 4,000 a month",
      }),
    )
    expect(indigent).toContain(
      "is 67 years old with an income of PHP 4,000 a month and considered indigent",
    )
    const calamity = flat(
      buildResidencyBody("calamity", {
        ...base,
        incidentDate: "2026-09-27",
        blotterNumber: "2026-114",
      }),
    )
    expect(calamity).toContain(
      "was damaged on September 27, 2026 by a calamity, as recorded in Barangay Blotter No. 2026-114.",
    )
  })

  test("wrapping keeps paragraphs apart, never breaks a word, and fits 1200 characters", () => {
    const one = "word ".repeat(120).trim() // 599 characters
    const text = `${one}\n\n${one}`
    expect(text.length).toBeGreaterThan(1190)
    const lines = wrapResidencyBody(text)
    expect(lines.length).toBeLessThanOrEqual(RESIDENCY_BODY_LINES)
    expect(lines.filter((line) => line === "")).toHaveLength(1)
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(
      72,
    )
    expect(flat(lines.join(" "))).toBe(flat(text))
    expect(residencyBodyLineCount(text)).toBe(lines.length)
  })

  test("a body that is too long keeps its words on the last line", () => {
    const text = "word ".repeat(400).trim()
    const lines = wrapResidencyBody(text)
    expect(lines).toHaveLength(RESIDENCY_BODY_LINES)
    expect(flat(lines.join(" "))).toBe(flat(text))
  })

  test("the issued line", () => {
    expect(issuedThisLine("2nd", "October", "2026")).toBe(
      "Issued this 2nd day of October, 2026.",
    )
    expect(issuedThisLine("", "October", "2026")).toBe("")
  })

  test("the layout moves the lines under the body with its length", () => {
    const measure = (text: string, size: number) => text.length * size * 0.5
    const run = (shift: string) =>
      layoutOverlay(
        {
          templateId: "residency",
          values: {
            bodyLine1: "A",
            issuedLine: "Issued",
            signatoryName: "HON. X",
            signatoryPosition: "Punong Barangay",
            bodyShift: shift,
          },
        },
        measure,
      )[0].texts
    const y = (texts: ReturnType<typeof run>, key: string) =>
      texts.find((text) => text.key === key)?.y ?? Number.NaN
    const none = run("0")
    const six = run(String(6 * 14.6))
    expect(y(six, "issuedLine") - y(none, "issuedLine")).toBeCloseTo(
      6 * 14.6,
      5,
    )
    expect(y(six, "signatoryName") - y(none, "signatoryName")).toBeCloseTo(
      6 * 14.6,
      5,
    )
    expect(y(six, "bodyLine1")).toBe(y(none, "bodyLine1")) // the body itself does not move
    expect(
      none.every((text) => text.font === "form" || text.font === "formRegular"),
    ).toBe(true)
  })

  test("the template keeps every body line, the footer rows and the last line above the labels", () => {
    const keys = printTemplates.residency.fields.map((field) => field.key)
    for (let line = 1; line <= RESIDENCY_BODY_LINES; line++)
      expect(keys).toContain(`bodyLine${line}`)
    for (const key of [
      "issuedLine",
      "signatoryName",
      "signatoryPosition",
      "idPresented",
      "orNumber",
      "footerDate",
    ])
      expect(keys).toContain(key)
    // The widest body (22 lines) plus the issued line and the signatory still ends above the first footer label (y 619).
    const position = printTemplates.residency.fields.find(
      (f) => f.key === "signatoryPosition",
    )
    expect((position?.y ?? 0) + RESIDENCY_BODY_LINES * 14.6 + 12).toBeLessThan(
      619,
    )
  })

  test("the saved text may be 1500 characters, not more", () => {
    const parse = (text: string) =>
      issuanceInputSchema.safeParse({
        residentId: "r1",
        status: "issued",
        issueDate: "2026-11-04",
        documentTypeId: 1,
        details: { type: "RESIDENCY", additionalStatement: text },
      })
    const tooLong = parse("a".repeat(RESIDENCY_BODY_MAX + 1))
    expect(tooLong.success).toBe(false)
    if (!tooLong.success)
      expect(
        tooLong.error.issues.some((issue) =>
          issue.path.join(".").includes("additionalStatement"),
        ),
      ).toBe(true)
    const fine = parse("a".repeat(RESIDENCY_BODY_MAX))
    if (!fine.success)
      expect(
        fine.error.issues.some((issue) =>
          issue.path.join(".").includes("additionalStatement"),
        ),
      ).toBe(false)
  })
})
