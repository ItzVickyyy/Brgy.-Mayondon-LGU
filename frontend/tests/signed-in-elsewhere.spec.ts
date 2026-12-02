// Sign-out notices as a toast (patches 259, 263 and 383).
// The API is mocked (synthetic data), so this spec needs only the running frontend.
// The address stays plain /login; the reason is a toast that does not close by itself.
import { expect, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

const ELSEWHERE_EN =
  "You were signed out because this account was signed in on another computer. Only one computer can use an account at a time. Sign in again to continue here."
const IDLE_EN =
  "You were signed out because the screen was left idle. Sign in again to continue."

test("a refused token sends the person to plain /login with a toast that stays", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1")
      localStorage.setItem("access_token", "test-token")
    }
    localStorage.setItem("app-language", "en")
  })
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ detail: { code: "signed_in_elsewhere" } }),
    }),
  )

  await page.goto("/")

  await expect(page).toHaveURL(/\/login$/)
  const toast = page.locator("[data-sonner-toast]")
  await expect(toast).toHaveCount(1)
  await expect(toast).toContainText(ELSEWHERE_EN)
  expect(await page.evaluate(() => localStorage.getItem("access_token"))).toBe(
    null,
  )

  // It does not close on its own (the default is 5 seconds).
  await page.waitForTimeout(7000)
  await expect(toast).toContainText(ELSEWHERE_EN)

  // A reload does not repeat it.
  await page.reload()
  await expect(page.getByTestId("email-input")).toBeVisible()
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
})

test("the toast closes with its X, and shows in Filipino", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("app-language", "fil")
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1")
      sessionStorage.setItem("sign_out_notice", "elsewhere")
    }
  })
  await page.goto("/login")
  const toast = page.locator("[data-sonner-toast]")
  await expect(toast).toContainText("ibang computer")
  await expect(page).toHaveURL(/\/login$/)

  await toast.locator("[data-close-button]").click()
  await expect(toast).toHaveCount(0)
})

test("the idle notice shows its own text, and there is no toast without a notice", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("app-language", "en")
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1")
      sessionStorage.setItem("sign_out_notice", "idle")
    }
  })
  await page.goto("/login")
  await expect(page.locator("[data-sonner-toast]")).toContainText(IDLE_EN)

  await page.evaluate(() => sessionStorage.removeItem("sign_out_notice"))
  await page.goto("/login")
  await expect(page.getByTestId("email-input")).toBeVisible()
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
})
