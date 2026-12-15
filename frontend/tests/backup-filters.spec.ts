// The backup list's filter row (search, type, check result) and the selection tools beside it.
import { expect, type Page, test } from "@playwright/test"

import { chooseOption } from "./utils/select"

const run = (id: string, kind: string, extra: object) => ({
  id,
  kind,
  status: "ok",
  file_name: `mayondon-db-${id}.dump.enc`,
  file_exists: true,
  size_bytes: 1024,
  started_at: "2026-12-10T01:00:00Z",
  verified_at: null,
  created_by_email: null,
  error: null,
  ...extra,
})

const runs = [
  run("alpha", "manual", { created_by_email: "clerk@example.com" }),
  run("bravo", "scheduled", { verified_at: "2026-12-11T01:00:00Z" }),
  run("charlie", "scheduled", { status: "failed", file_exists: false }),
]

async function open(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 1000 })
  await page.route("**/api/v1/**", async (route) => {
    const url = route.request().url()
    if (url.includes("/users/me")) {
      return route.fulfill({
        json: {
          id: "u1",
          email: "admin@example.com",
          full_name: "Admin",
          is_active: true,
          is_superuser: true,
        },
      })
    }
    if (new URL(url).pathname === "/api/v1/backups/") {
      return route.fulfill({
        json: {
          data: runs,
          count: runs.length,
          tool_available: true,
          keep_copies: 14,
        },
      })
    }
    return route.fulfill({ json: { data: [], count: 0 } })
  })
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
  })
  await page.goto("/backup-restore")
  await expect(page.getByTestId("row-select")).toHaveCount(3)
}

test("search and both filters narrow the backup list", async ({ page }) => {
  await open(page)
  const rows = page.getByTestId("row-select")
  const search = page.getByRole("textbox", { name: "Search backups" })

  await search.fill("clerk@")
  await expect(rows).toHaveCount(1)
  await search.fill("")

  await chooseOption(page.locator("#backup-type-filter"), "Scheduled")
  await expect(rows).toHaveCount(2)
  await chooseOption(page.locator("#backup-check-filter"), "Failed")
  await expect(rows).toHaveCount(1)

  await search.fill("nothing like this")
  await expect(page.getByText("No matching backups")).toBeVisible()
})

for (const { width, beside } of [
  { width: 1280, beside: false },
  { width: 1440, beside: true },
]) {
  test(`the selection tools sit ${beside ? "beside" : "under"} the filters at ${width} px`, async ({
    page,
  }) => {
    await open(page, width)
    await page.getByTestId("row-select").first().click()
    const bar = page.getByTestId("selection-bar")
    const filter = page.locator("#backup-check-filter")
    await expect
      .poll(async () => {
        const a = await bar.boundingBox()
        const b = await filter.boundingBox()
        if (!a || !b) return false
        const sameRow = Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 4
        return beside ? sameRow && a.x >= b.x + b.width : a.y >= b.y + b.height
      })
      .toBe(true)
  })
}
