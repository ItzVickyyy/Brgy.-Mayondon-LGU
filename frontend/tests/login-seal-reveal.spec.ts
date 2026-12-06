// The sign-in animation (patch 458): after a successful sign-in the seal from the top left of the
// sign-in panel moves to the middle, grows over the whole screen, the dashboard opens underneath
// and the cover fades away. It must not play (and must not delay sign-in) with reduced motion or
// when the panel is hidden (phone), and must never leave the screen covered. The API is mocked
// (synthetic data), so this spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

async function mockApi(
  page: Page,
  { mfa = false, meHangs = false, wrongPassword = false } = {},
) {
  await page.route("**/api/v1/**", async (route) => {
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/login/access-token")) {
      if (wrongPassword)
        return json({ detail: "Incorrect email or password" }, 400)
      return json(
        mfa
          ? { mfa_required: true, mfa_token: "mfa-token" }
          : { access_token: "test-token", token_type: "bearer" },
      )
    }
    if (path.endsWith("/login/mfa"))
      return json({ access_token: "test-token", token_type: "bearer" })
    // The app opens only after /users/me answers; "never answers" tests the safety limit.
    if (path.endsWith("/users/me")) return meHangs ? undefined : json(admin)
    if (path.includes("/lookups/")) return json([])
    if (path.includes("/dashboard"))
      return json({ total_issued: 0, by_document_type: [] })
    return json({ data: [], count: 0 })
  })
  await page.addInitScript(() => {
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
  })
}

async function signIn(page: Page) {
  await page.goto("/login")
  await page.getByTestId("email-input").fill(admin.email)
  await page.getByTestId("password-input").fill("a-long-password")
  await page.getByRole("button", { name: "Sign in" }).click()
}

const cover = (page: Page) => page.getByTestId("seal-reveal")

test("the seal covers the whole screen, the app opens, then the cover is gone", async ({
  page,
}) => {
  await mockApi(page)
  await signIn(page)

  await expect(cover(page)).toBeVisible()
  // At some point the seal is bigger than the screen and centred on it.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const disc = document.querySelector(".seal-reveal-disc")
          if (!disc) return false
          const r = disc.getBoundingClientRect()
          return (
            r.left <= 0 &&
            r.top <= 0 &&
            r.right >= window.innerWidth &&
            r.bottom >= window.innerHeight
          )
        }),
      { timeout: 10_000 },
    )
    .toBe(true)

  await page.waitForURL("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 10_000 })
})

test("the two-factor sign-in plays it too", async ({ page }) => {
  await mockApi(page, { mfa: true })
  await signIn(page)
  await page.getByTestId("mfa-code-input").fill("123456")
  await page.getByRole("button", { name: "Verify" }).click()

  await expect(cover(page)).toBeVisible()
  await page.waitForURL("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 10_000 })
})

test("reduced motion: no animation and no delay", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await mockApi(page)
  await signIn(page)

  await page.waitForURL("/")
  // The app is already open and no cover was ever added.
  await expect(cover(page)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
})

test("phone: the seal is not on screen, so no animation and no delay", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page)
  await signIn(page)

  await page.waitForURL("/")
  await expect(cover(page)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
})

test("a refused password plays nothing and the seal stays in place", async ({
  page,
}) => {
  await mockApi(page, { wrongPassword: true })
  await signIn(page)

  await expect(page.getByRole("alert").first()).toBeVisible()
  await expect(cover(page)).toHaveCount(0)
  await expect(page.locator("[data-auth-seal]")).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})

test("if the app never opens the cover still goes away", async ({ page }) => {
  test.setTimeout(30_000)
  await mockApi(page, { meHangs: true })
  await signIn(page)

  await expect(cover(page)).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 12_000 })
})
