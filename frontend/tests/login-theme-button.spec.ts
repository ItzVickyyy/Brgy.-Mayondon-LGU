// Sign-in page: the light/dark button shows the theme that is really on screen, also on a
// first visit (nothing saved) when the computer itself is dark, and the four feature cards
// on the photo side are the same height. The API is mocked, so run with --no-deps.
import { expect, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

for (const scheme of ["dark", "light"] as const) {
  test(`first visit on a ${scheme} computer: the button offers the other theme`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 1440, height: 900 },
    })
    const page = await context.newPage()
    await page.route("**/api/**", (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: "{}",
      }),
    )
    await page.goto("/login")
    await expect(page.locator("html")).toHaveClass(new RegExp(scheme))
    const label =
      scheme === "dark" ? "Switch to light mode" : "Switch to dark mode"
    await expect(page.getByTestId("theme-button")).toHaveAttribute(
      "aria-label",
      label,
    )
    await context.close()
  })
}

test("the four feature cards are the same height", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: "{}" }),
  )
  await page.goto("/login")
  await page.getByRole("button", { name: /go to slide 2/i }).click()
  const heights = await page
    .locator(".showcase-about-card")
    .evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().height)),
    )
  expect(heights).toHaveLength(4)
  expect(new Set(heights).size).toBe(1)
})

test("the Documents slide offers all seven documents, the Assistance Certification included", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: "{}" }),
  )
  await page.goto("/login")
  await page.getByRole("button", { name: /go to slide 3/i }).click()
  await expect(page.locator("[data-testid^='showcase-doc-']")).toHaveCount(7)
  await expect(page.getByTestId("showcase-doc-assistance")).toBeAttached()
  await expect(page.locator(".showcase-doc-hint")).toContainText("1 / 7")
})
