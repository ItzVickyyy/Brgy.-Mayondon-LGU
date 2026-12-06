// Sign-in page: each way signing in can fail shows its own plain sentence above the form, and no
// second toast with the server's raw English. The API is mocked, so run with --no-deps.
import { expect, type Route, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

const json = (route: Route, status: number, detail: string) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ detail }),
  })

const CASES: [string, (route: Route) => Promise<void>, string][] = [
  [
    "wrong password",
    (r) => json(r, 400, "Incorrect email or password"),
    "The email address or password is incorrect.",
  ],
  [
    "turned-off account",
    (r) => json(r, 400, "Inactive user"),
    "This account is turned off.",
  ],
  [
    "too many wrong attempts",
    (r) =>
      json(
        r,
        429,
        "Too many wrong sign-in attempts from this computer. Wait a few minutes and try again.",
      ),
    "Too many wrong attempts.",
  ],
  [
    "the system cannot be reached",
    (r) => r.abort("connectionrefused"),
    "The system could not be reached.",
  ],
  [
    "a server fault",
    (r) =>
      r.fulfill({
        status: 500,
        contentType: "text/plain",
        body: "Server error",
      }),
    "We could not sign you in.",
  ],
]

for (const [name, answer, sentence] of CASES) {
  test(`${name}: one clear sentence above the form and no extra toast`, async ({
    page,
  }) => {
    await page.route("**/api/**", (route) =>
      route.request().url().includes("login/access-token")
        ? answer(route)
        : json(route, 401, "Not authenticated"),
    )
    await page.goto("/login")
    await page.getByTestId("email-input").fill("admin@example.com")
    await page.getByTestId("password-input").fill("not-the-password-1")
    await page.getByRole("button", { name: "Sign in" }).click()
    await expect(
      page.getByRole("alert").filter({ hasText: sentence }),
    ).toBeVisible()
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
  })
}
