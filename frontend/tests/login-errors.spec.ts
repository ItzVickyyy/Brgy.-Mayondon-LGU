// Sign-in page: each way signing in can fail shows its own plain sentence in ONE toast (not in
// the form, so the form does not move), never the server's raw English. The API is mocked, so run with --no-deps.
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
  test(`${name}: one clear sentence in a single toast and the form stays put`, async ({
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
    await page.waitForTimeout(1500) // the page's entrance animation
    const before = await page.getByTestId("email-input").boundingBox()
    await page.getByRole("button", { name: "Sign in" }).click()
    const toast = page.locator("[data-sonner-toast]")
    await expect(toast).toHaveCount(1)
    await expect(toast).toContainText(sentence)
    await expect(page.getByRole("alert")).toHaveCount(0)
    expect((await page.getByTestId("email-input").boundingBox())?.y).toBe(
      before?.y,
    )
  })
}
