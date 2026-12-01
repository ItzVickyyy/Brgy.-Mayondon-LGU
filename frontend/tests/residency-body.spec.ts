// Unit tests for the Certification of Residency wording (patches 366 and 368). Invented names only.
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
  RESIDENCY_FIRST_LINE_CHARS,
  RESIDENCY_LINE_CHARS,
  residencyBodyLineCount,
  startsParagraph,
  wrapResidencyBody,
} from "../src/lib/print/residencyBody"
import {
  printTemplates,
  RESIDENCY_BODY_PITCH,
  RESIDENCY_BODY_TOP,
} from "../src/lib/print/templates"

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
      "This is to certify that JUAN S. DELA CRUZ is a registered resident of this barangay with postal address at 12 Rizal Street, Purok 2, Mayondon, Los Baños, Laguna since birth up to present. This certification is issued upon request of the above-named person to be used as one of the requirement for Educational Assistance.",
    )
  })

  test("no address: 'of this barangay'; an address that names Mayondon is not doubled", () => {
    expect(
      flat(buildResidencyBody("standard", { ...base, address: "" })),
    ).toContain("is a registered resident of this barangay since birth")
    expect(
      flat(
        buildResidencyBody("standard", {
          ...base,
          address: "Purok 2, Mayondon, Los Baños, Laguna",
        }),
      ),
    ).toContain("address at Purok 2, Mayondon, Los Baños, Laguna since birth")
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

  test("wrapping keeps paragraphs apart, never breaks a word, and fits a 700 character text", () => {
    const one = "word ".repeat(70).trim() // 349 characters
    const text = `${one}\n\n${one}`
    expect(text.length).toBeGreaterThan(690)
    const lines = wrapResidencyBody(text)
    expect(lines.length).toBeLessThanOrEqual(RESIDENCY_BODY_LINES)
    expect(lines.filter((line) => line === "")).toHaveLength(1)
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(
      RESIDENCY_LINE_CHARS,
    )
    // The first line of a paragraph is indented, so it holds fewer characters.
    lines.forEach((line, index) => {
      if (startsParagraph(lines, index))
        expect(line.length).toBeLessThanOrEqual(RESIDENCY_FIRST_LINE_CHARS)
    })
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
      "Issued this 2nd day of October 2026.",
    )
    expect(issuedThisLine("", "October", "2026")).toBe("")
  })

  test("the layout follows the Word print: line pitch, indent, shifts", () => {
    const measure = (text: string, size: number) => text.length * size * 0.5
    const run = (values: Record<string, string>) =>
      layoutOverlay({ templateId: "residency", values }, measure)[0].texts
    const find = (texts: ReturnType<typeof run>, key: string) =>
      texts.find((text) => text.key === key)
    const texts = run({
      bodyLine1: "A",
      bodyDx1: "36",
      bodyLine2: "B",
      bodyLine3: "C",
      issuedLine: "Issued",
      bodyShift: String(4 * RESIDENCY_BODY_PITCH),
      signatoryName: "X",
      signatoryPosition: "Punong Barangay",
      signatoryShift: String(11 * RESIDENCY_BODY_PITCH),
    })
    // Line 0 centre 275.2 (template y + 6.6), pitch 16.77, first line indented 36 pt from x 72.
    expect(find(texts, "bodyLine1")?.x).toBe(108)
    expect(find(texts, "bodyLine2")?.x).toBe(72)
    expect(find(texts, "bodyLine1")?.y).toBeCloseTo(268.6, 5)
    expect(
      (find(texts, "bodyLine3")?.y ?? 0) - (find(texts, "bodyLine1")?.y ?? 0),
    ).toBeCloseTo(2 * 16.77, 5)
    expect(find(texts, "bodyLine1")?.size).toBe(12)
    // "Issued this" starts at x 108 on line 4; the signature name on line 11, the position 17.5 pt under it, centred on x 450.
    expect(find(texts, "issuedLine")?.x).toBe(108)
    expect(find(texts, "issuedLine")?.y).toBeCloseTo(
      RESIDENCY_BODY_TOP + 4 * 16.77,
      5,
    )
    expect(find(texts, "signatoryName")?.y).toBeCloseTo(
      RESIDENCY_BODY_TOP + 11 * 16.77,
      5,
    )
    expect(
      (find(texts, "signatoryPosition")?.y ?? 0) -
        (find(texts, "signatoryName")?.y ?? 0),
    ).toBeCloseTo(17.5, 5)
    expect(find(texts, "signatoryName")?.x).toBe(450)
    expect(find(texts, "signatoryName")?.align).toBe("center")
    expect(find(texts, "signatoryName")?.font).toBe("form")
    expect(find(texts, "signatoryPosition")?.font).toBe("form")
    expect(find(texts, "signatoryPosition")?.size).toBe(12)
    // The footer rows: Verdana 9 pt, value at x 223.5, row centres 605.3, 617.6, 630.9 (template y = centre - 6.6, 598.7 / 611.0 / 624.3).
    const rows = run({ idPresented: "I", orNumber: "O", footerDate: "D" })
    expect(rows.map((row) => [row.x, row.y, row.size])).toEqual([
      [223.5, 598.7, 9],
      [223.5, 611, 9],
      [223.5, 624.3, 9],
    ])
  })

  test("the template keeps every body line, the footer rows and the signature name above the labels", () => {
    const keys = printTemplates.residency.fields.map((field) => field.key)
    for (let line = 1; line <= RESIDENCY_BODY_LINES; line++)
      expect(keys).toContain(`bodyLine${line}`)
    expect(keys).not.toContain(`bodyLine${RESIDENCY_BODY_LINES + 1}`)
    for (const key of [
      "issuedLine",
      "signatoryName",
      "signatoryPosition",
      "idPresented",
      "orNumber",
      "footerDate",
    ])
      expect(keys).toContain(key)
    // The last body line (15) leaves "Issued this" on line 16, and the signature name stops at line 18: its position line (+17.5) ends above the first footer label (top 601.3).
    const lastLine =
      RESIDENCY_BODY_TOP + (RESIDENCY_BODY_LINES - 1) * RESIDENCY_BODY_PITCH
    expect(lastLine + 6.6 + RESIDENCY_BODY_PITCH).toBeLessThan(
      RESIDENCY_BODY_TOP + 18 * RESIDENCY_BODY_PITCH + 6.6,
    )
    expect(
      RESIDENCY_BODY_TOP + 18 * RESIDENCY_BODY_PITCH + 17.5 + 6.6 + 6,
    ).toBeLessThan(601.3)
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
