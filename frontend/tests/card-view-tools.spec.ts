// Patch 447: in card view (narrow screen) the table header row stays as a bar, so sorting and
// "select page" still work. Mocked API.
import { expect, test } from "@playwright/test"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

const people = ["Cruz", "Abad", "Reyes"].map((last, i) => ({
  id: `11111111-0000-0000-0000-00000000000${i + 1}`,
  id_number: `ID-${i + 1}`,
  full_name: `Juan ${last}`,
  first_name: "Juan",
  last_name: last,
  sex: "male",
  birthdate: "1990-01-01",
  civil_status: "single",
  occupation: "Farmer",
  purok: 1,
  is_archived: false,
}))

async function open(page: import("@playwright/test").Page, width: number) {
  await page.route("**/api/v1/**", async (route) => {
    const json = (body: unknown) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(body) })
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "")
    if (path.startsWith("/users/me/preferences")) return json(null)
    if (path.startsWith("/users/me")) return json(admin)
    if (path.startsWith("/residents/") || path === "/residents")
      return json({ data: people, count: people.length })
    if (path.startsWith("/lookups/")) return json([])
    return json({ data: [], count: 0 })
  })
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
  })
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/records")
}

for (const width of [390, 1000]) {
  test(`Records list: sort and select page work at ${width} px`, async ({
    page,
  }) => {
    await open(page, width)
    await expect(page.getByTestId("page-select")).toBeVisible()
    await expect(page.getByTestId("sort-resident")).toBeVisible()
    const h = await page.getByTestId("sort-resident").boundingBox()
    if (width === 390) expect(h?.height ?? 0).toBeGreaterThanOrEqual(43)
    await page.getByTestId("sort-resident").click()
    await expect(page.getByTestId("sort-resident")).toHaveAttribute(
      "data-sort",
      /asc|desc/,
    )
    await page.getByTestId("page-select").click()
    await expect(page.getByTestId("row-select").first()).toBeChecked()
  })
}

test("Records list: card view shows the page-select text and no sideways scroll at 390 px", async ({
  page,
}) => {
  await open(page, 390)
  await expect(page.locator("[data-page-text]").first()).toBeVisible()
  const page_ = await page.evaluate(() => ({
    s: document.documentElement.scrollWidth,
    c: document.documentElement.clientWidth,
  }))
  expect(page_.s).toBeLessThanOrEqual(page_.c)
})

test("Records list: the page-select text is hidden in table view", async ({
  page,
}) => {
  await open(page, 1400)
  await expect(page.locator("[data-page-text]").first()).toBeHidden()
})
