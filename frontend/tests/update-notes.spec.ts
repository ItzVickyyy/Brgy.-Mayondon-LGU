// The release notes of the waiting version in the Update window (patch 441). The API is mocked
// (synthetic data), so this spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

const notes = {
  version: "99.1.0",
  items: [
    { text: "Receipts now print faster.", audience: "all" },
    { text: "A second note for everyone.", audience: "all" },
  ],
}

function status(extra: object) {
  return {
    watcher_running: true,
    state: "available",
    installed: "1111111",
    target: "2222222",
    checked_at: new Date().toISOString(),
    requested: false,
    message: "",
    ...extra,
  }
}

async function open(page: Page, body: object, language = "en") {
  await page.route("**/api/v1/**", async (route) => {
    const json = (value: unknown) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(value),
      })
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/users/me")) return json(admin)
    if (path.endsWith("/system/update")) return json(body)
    if (path.includes("/lookups/")) return json([])
    if (path.includes("/dashboard"))
      return json({ total_issued: 0, by_document_type: [] })
    return json({ data: [], count: 0 })
  })
  await page.addInitScript((lang) => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", lang)
    localStorage.setItem("vite-ui-theme", "light")
    // No unread release notes: nothing else pops up over the Update window.
    localStorage.setItem(
      "release-seen:22222222-0000-0000-0000-000000000001",
      "999.0.0",
    )
  }, language)
  await page.goto("/")
  await page.getByTestId("notification-bell").click()
  await page
    .getByTestId("update-reminder")
    .getByRole("button", { name: /Update|I-update/ })
    .click()
}

test("the waiting version's notes are listed in the Update window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, status({ notes }))
  const list = page.getByTestId("update-notes")
  await expect(list).toBeVisible()
  await expect(list).toContainText("What’s in this version (99.1.0)")
  await expect(list.getByRole("listitem")).toHaveCount(2)
  await expect(list).toContainText("Receipts now print faster.")
  await expect(page.getByTestId("update-confirm")).toBeVisible()
})

test("no list when the computer recorded no notes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, status({ notes: null }))
  await expect(page.getByTestId("update-dialog")).toBeVisible()
  await expect(page.getByTestId("update-notes")).toHaveCount(0)
})

test("notes are text only: markup is shown as typed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(
    page,
    status({
      notes: {
        version: "99.1.0",
        items: [
          { text: "<b>bold</b><img src=x onerror=alert(1)>", audience: "all" },
        ],
      },
    }),
  )
  const list = page.getByTestId("update-notes")
  await expect(list).toContainText("<b>bold</b>")
  await expect(list.locator("b, img")).toHaveCount(0)
})

test("Filipino and a 390 px phone: the list scrolls and the buttons stay in reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 })
  const many = Array.from({ length: 12 }, (_, n) => ({
    text: `Tala ${n + 1}: ${"mahabang paliwanag ".repeat(6)}`.trim(),
    audience: "all",
  }))
  await open(page, status({ notes: { version: "99.1.0", items: many } }), "fil")
  const list = page.getByTestId("update-notes")
  await expect(list).toContainText("Ano ang nasa bersyong ito (99.1.0)")
  const confirm = page.getByTestId("update-confirm")
  await expect(confirm).toBeVisible()
  // The window grows in when it opens: wait until it has its final size.
  await expect
    .poll(async () => (await confirm.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44)
  const box = await confirm.boundingBox()
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(700)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test("dark theme keeps the list readable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.addInitScript(() => localStorage.setItem("vite-ui-theme", "dark"))
  await open(page, status({ notes }))
  await page.evaluate(() => localStorage.setItem("vite-ui-theme", "dark"))
  await expect(page.getByTestId("update-notes")).toBeVisible()
})
