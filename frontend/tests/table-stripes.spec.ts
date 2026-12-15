// Alternating row colours (488): even rows are tinted; hover and a ticked row still win,
// and the sticky Actions cell always matches its row.
import { expect, type Locator, test } from "@playwright/test"

const run = (n: number) => ({
  id: `id-${n}`,
  kind: "manual",
  status: "ok",
  file_name: `mayondon-db-${n}.dump.enc`,
  file_exists: true,
  size_bytes: 2048,
  started_at: `2026-12-1${n}T01:00:00Z`,
  verified_at: null,
  created_by_email: null,
  error: null,
})

const colour = (cell: Locator) =>
  cell.evaluate((el) => getComputedStyle(el).backgroundColor)

for (const theme of ["light", "dark"]) {
  test(`table rows alternate in colour (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 })
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path.endsWith("/users/me")) {
        return route.fulfill({
          json: {
            id: "u1",
            email: "admin@example.com",
            is_active: true,
            is_superuser: true,
          },
        })
      }
      if (path === "/api/v1/backups/") {
        return route.fulfill({
          json: {
            data: [1, 2, 3, 4].map(run),
            count: 4,
            tool_available: true,
            keep_copies: 14,
          },
        })
      }
      return route.fulfill({ json: { data: [], count: 0 } })
    })
    await page.addInitScript((value) => {
      localStorage.setItem("access_token", "test-token")
      localStorage.setItem("app-language", "en")
      localStorage.setItem("vite-ui-theme", value)
    }, theme)
    await page.goto("/backup-restore")
    const rows = page.locator("tbody tr")
    await expect(rows).toHaveCount(4)
    const row = (n: number) => rows.nth(n)
    const actions = (n: number) => row(n).locator(".row-hover-cell")

    const plain = await colour(row(0))
    const stripe = await colour(row(1))
    expect(stripe).not.toBe(plain)
    await expect.poll(() => colour(row(2))).toBe(plain)
    await expect.poll(() => colour(row(3))).toBe(stripe)
    await expect.poll(() => colour(actions(1))).toBe(stripe)

    // Hover wins over the stripe, on the sticky cell too.
    await row(1).hover()
    await expect.poll(() => colour(row(1))).not.toBe(stripe)
    await expect.poll(() => colour(actions(1))).toBe(await colour(row(1)))

    // So does a ticked row.
    await row(3).getByTestId("row-select").click()
    await page.mouse.move(0, 0)
    await expect.poll(() => colour(row(3))).not.toBe(stripe)
    await expect.poll(() => colour(actions(3))).toBe(await colour(row(3)))
  })
}
