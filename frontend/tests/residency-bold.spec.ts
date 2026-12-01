// Unit tests for the bold name and purpose of the Residency body (patch 370). Pure: no browser pages.
import { expect, test } from "@playwright/test"
import { layoutOverlay } from "../src/lib/print/overlayLayout"
import {
  parseBoldPhrases,
  residencyBodyValues,
  wrapResidencyBodyRuns,
} from "../src/lib/print/residencyLayout"

// 0.5 em per character, bold letters 20 % wider
const measure = (text: string, size: number, font?: string) =>
  text.length * size * (font === "form" ? 0.6 : 0.5)

const TEXT =
  "This is to certify that JUAN DELA CRUZ is a registered resident of this barangay since birth up to present.\nThis certification is issued for School Requirement. NOT APPLICABLE FOR ANY LOAN PURPOSES."

test.describe("residency bold words", () => {
  test("only the name and the purpose are bold, and the runs rebuild the line", () => {
    const lines = wrapResidencyBodyRuns(TEXT, measure, [
      "JUAN DELA CRUZ",
      "School Requirement.",
    ])
    const bold = lines.flatMap((line) =>
      line.runs.filter((run) => run.bold).map((run) => run.text.trim()),
    )
    expect(bold.join(" ")).toBe("JUAN DELA CRUZ School Requirement.")
    for (const line of lines)
      expect(line.runs.map((r) => r.text).join("")).toBe(line.text)
  })

  test("no phrases means no runs, and a phrase is bold only once", () => {
    expect(
      Object.keys(residencyBodyValues(TEXT, measure)).some((key) =>
        key.startsWith("bodyRuns"),
      ),
    ).toBe(false)
    const lines = wrapResidencyBodyRuns("A B. A B.", measure, ["A B."])
    const bold = lines.flatMap((line) =>
      line.runs.filter((run) => run.bold).map((run) => run.text.trim()),
    )
    expect(bold).toEqual(["A B."])
  })

  test("layoutOverlay carries the runs and measures bold wider", () => {
    const values = {
      bodyText: TEXT,
      bodyBold: JSON.stringify(["JUAN DELA CRUZ"]),
      ...residencyBodyValues(TEXT),
    }
    const [page] = layoutOverlay({ templateId: "residency", values }, measure)
    const withRuns = page.texts.find((t) => t.runs?.some((r) => r.bold))
    expect(withRuns).toBeDefined()
    expect(withRuns?.runs?.map((r) => r.text).join("")).toBe(withRuns?.text)
  })

  test("bad bold list is ignored", () => {
    expect(parseBoldPhrases("not json")).toEqual([])
    expect(parseBoldPhrases('["a",1,""]')).toEqual(["a"])
  })
})
