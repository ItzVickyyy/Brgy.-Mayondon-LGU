// "Remember my password for today" (decision 155): the sign-in page is filled again for the rest of
// the same calendar day and starts empty from the next day. The server is mocked (the password step
// answers "two-factor needed", so no token is stored and /login can be reopened).
import { expect, type Page, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

const EMAIL = "staff@example.com"
const PASSWORD = "Sup3r-secret-pw"
const STORAGE_KEY = "remembered_login"

async function mockLogin(page: Page, status = 200) {
  await page.route("**/api/v1/login/access-token", (route) =>
    status === 200
      ? route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ mfa_required: true, mfa_token: "mfa-test" }),
        })
      : route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Incorrect email or password" }),
        }),
  )
}

async function signIn(page: Page, remember: boolean) {
  await page.goto("/login")
  await page.getByTestId("email-input").fill(EMAIL)
  await page.getByTestId("password-input").fill(PASSWORD)
  if (remember) await page.getByTestId("remember-today").click()
  await page.getByRole("button", { name: "Sign in" }).click()
  // The two-factor step replaces the form.
  await expect(page.getByTestId("password-input")).toHaveCount(0)
}

const stored = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)

test("ticked: the form is filled again the same day, and no readable password is stored", async ({
  page,
}) => {
  await mockLogin(page)
  await signIn(page, true)

  const raw = await stored(page)
  expect(raw).not.toBeNull()
  expect(raw).not.toContain(PASSWORD)
  expect(raw).not.toContain(EMAIL)

  await page.goto("/login")
  await expect(page.getByTestId("email-input")).toHaveValue(EMAIL)
  await expect(page.getByTestId("password-input")).toHaveValue(PASSWORD)
  await expect(page.getByTestId("remember-today")).toBeChecked()
})

test("a saved copy from an earlier day is deleted and the form is empty", async ({
  page,
}) => {
  await mockLogin(page)
  await signIn(page, true)

  await page.evaluate((key) => {
    const value = JSON.parse(localStorage.getItem(key) as string)
    value.day = "2000-01-01"
    localStorage.setItem(key, JSON.stringify(value))
  }, STORAGE_KEY)

  await page.goto("/login")
  await expect(page.getByTestId("email-input")).toHaveValue("")
  await expect(page.getByTestId("password-input")).toHaveValue("")
  await expect(page.getByTestId("remember-today")).not.toBeChecked()
  expect(await stored(page)).toBeNull()
})

test("not ticked: nothing is remembered", async ({ page }) => {
  await mockLogin(page)
  await signIn(page, false)
  expect(await stored(page)).toBeNull()

  await page.goto("/login")
  await expect(page.getByTestId("email-input")).toHaveValue("")
})

test("unticking forgets it, and a refused saved password is not offered again", async ({
  page,
}) => {
  await mockLogin(page)
  await signIn(page, true)
  await page.goto("/login")
  await expect(page.getByTestId("remember-today")).toBeChecked()

  await page.getByTestId("remember-today").click()
  expect(await stored(page)).toBeNull()

  // Tick again, then the server refuses the password: the copy is removed.
  await page.getByTestId("remember-today").click()
  await page.unroute("**/api/v1/login/access-token")
  await mockLogin(page, 401)
  await page.getByRole("button", { name: "Sign in" }).click()
  // The app reloads /login after a refused sign-in: the form must come back empty.
  await expect(page.getByTestId("remember-today")).not.toBeChecked()
  await expect(page.getByTestId("password-input")).toHaveValue("")
  expect(await stored(page)).toBeNull()
})
