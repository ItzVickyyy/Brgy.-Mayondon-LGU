// Issuance History: Archive and Void for the ticked rows (398). Only rows the
// action applies to are sent, one request each, with one reason.
// The API is mocked (synthetic data), so this spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"
import { waitUntilSettled } from "./utils/settled"

const staff = {
  id: "22222222-0000-0000-0000-000000000002",
  email: "staff@example.com",
  is_active: true,
  is_superuser: false,
  role: "staff",
  full_name: "Test Staff",
}
const row = (n: number, status: string) => ({
  id: `00000000-0000-0000-0000-00000000000${n}`,
  reference_no: status === "draft" ? null : `ISS-2026-00000${n}`,
  status,
  document_type_id: 1,
  document_type_code: "BARANGAY_CLEARANCE",
  resident_id: "7d6b7b8d-33b2-4766-8998-1cc14b85b5cf",
  resident_name: `Resident ${n}`,
  issue_date: "2026-11-20",
  purpose_id: null,
  expires_on: null,
  issued_at: null,
  corrects_issuance_id: null,
  created_at: "2026-11-20T01:38:44.962818Z",
  archived_at: null,
  archived_by_name: null,
  archive_reason: null,
  original_status: null,
})
// Two issued, one draft, one voided that was restored from Archived.
const rows = [
  row(1, "issued"),
  row(2, "issued"),
  row(3, "draft"),
  row(4, "voided"),
]

type Call = { path: string; reason: string }

async function open(page: Page, language: string, refuse = "") {
  const calls: Call[] = []
  await page.route("**/api/v1/**", async (route) => {
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === "POST") {
      calls.push({ path, reason: route.request().postDataJSON().reason })
      return refuse && path.includes(refuse)
        ? json({ detail: "Only an issued document can be voided" }, 409)
        : json({})
    }
    if (path.endsWith("/users/me")) return json(staff)
    if (path.includes("/lookups/")) return json([])
    if (path.includes("/dashboard"))
      return json({ total_issued: 2, by_document_type: [] })
    if (path.includes("/issuances/"))
      return json({ data: rows, count: rows.length })
    return json({ data: [], count: 0 })
  })
  await page.addInitScript((lang) => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", lang)
    localStorage.setItem("vite-ui-theme", "light")
  }, language)
  await page.goto("/issuances")
  await expect(page.getByTestId("row-select")).toHaveCount(rows.length)
  return calls
}

const ids = (calls: Call[]) =>
  calls.map((call) => call.path.split("/").slice(-2).join("/"))

test("void sends only the issued rows, with one reason", async ({ page }) => {
  const calls = await open(page, "en")
  await page.getByTestId("page-select").click()
  await expect(page.getByTestId("selection-void")).toHaveText("Void (2)")
  await expect(page.getByTestId("selection-archive")).toHaveText("Archive (3)")
  await page.getByTestId("selection-void").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("Void 2 documents?")
  await expect(dialog).toContainText("ISS-2026-000001, ISS-2026-000002")
  await expect(dialog).toContainText("2 ticked rows are not included.")
  const confirm = dialog.getByRole("button", { name: "Void 2 documents" })
  await expect(confirm).toBeDisabled()
  await dialog.getByRole("textbox").fill("Printed twice")
  await confirm.click()
  await expect(
    page.getByText("2 documents were voided and archived."),
  ).toBeVisible()
  expect(ids(calls)).toEqual([`${rows[0].id}/void`, `${rows[1].id}/void`])
  expect(calls.every((call) => call.reason === "Printed twice")).toBe(true)
  await expect(page.getByTestId("selection-bar")).toHaveCount(0)
})

test("archive skips the draft; one refusal does not stop the rest", async ({
  page,
}) => {
  const calls = await open(page, "en", rows[1].id)
  await page.getByTestId("page-select").click()
  await page.getByTestId("selection-archive").click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox").fill("Old records")
  await dialog.getByRole("button", { name: "Archive 3 documents" }).click()
  await expect(page.getByText("2 documents were archived.")).toBeVisible()
  await expect(page.getByRole("alert")).toContainText(
    "1 document could not be archived. ISS-2026-000002",
  )
  expect(ids(calls)).toEqual(
    [rows[0], rows[1], rows[3]].map((r) => `${r.id}/archive`),
  )
})

test("a draft alone can be neither archived nor voided; no bulk tools in Archived", async ({
  page,
}) => {
  await open(page, "en")
  await page.getByTestId("row-select").nth(2).click()
  await expect(page.getByTestId("selection-archive")).toBeDisabled()
  await expect(page.getByTestId("selection-void")).toBeDisabled()
  await page.getByRole("tab", { name: "Archived" }).click()
  await expect(page.getByTestId("selection-void")).toHaveCount(0)
  await expect(page.getByTestId("selection-archive")).toHaveCount(0)
})

for (const language of ["en", "fil"]) {
  for (const width of [1440, 1280, 1024, 880, 850, 768, 640, 639, 390, 360]) {
    test(`the tools fit and rows stay still at ${width} px (${language})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 })
      await open(page, language)
      const first = page.getByTestId("row-select").first()
      await waitUntilSettled(first)
      const top = () =>
        first.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
      const before = await top()
      await first.click()
      const bar = page.getByTestId("selection-bar")
      await expect(bar).toBeVisible()
      await waitUntilSettled(first)
      expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1)
      const fits = await bar.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const panel = el
          .closest("section.overflow-hidden")
          ?.getBoundingClientRect()
        return (
          !!panel &&
          box.left >= panel.left &&
          box.right <= panel.right &&
          [...el.querySelectorAll("button")].every(
            (b) => b.getBoundingClientRect().right <= panel.right,
          ) &&
          document.documentElement.scrollWidth <= window.innerWidth
        )
      })
      expect(fits).toBe(true)
    })
  }
}
