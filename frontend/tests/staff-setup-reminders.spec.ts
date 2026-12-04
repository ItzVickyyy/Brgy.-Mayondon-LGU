// A staff member sees the two setup reminders in the bell like an administrator (patch 402).
// The API is mocked (synthetic data), so this spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"

const staff = {
  id: "22222222-0000-0000-0000-000000000002",
  email: "staff@example.com",
  is_active: true,
  is_superuser: false,
  role: "staff",
  full_name: "Test Staff",
}

async function mockApi(
  page: Page,
  opts: { configured: boolean; mfaRequired: boolean; asAdmin?: boolean },
) {
  const user = opts.asAdmin
    ? { ...staff, role: "admin", is_superuser: true }
    : staff
  await page.route("**/api/v1/**", async (route) => {
    const json = (body: unknown) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    const path = new URL(route.request().url()).pathname
    if (path.endsWith("/users/me")) return json(user)
    if (path.endsWith("/users/me/security-questions"))
      return json({ configured: opts.configured })
    if (path.endsWith("/users/me/mfa"))
      return json({
        available: true,
        enabled: false,
        required: opts.mfaRequired,
        setup_pending: false,
        recovery_codes_remaining: 0,
        server_time: new Date().toISOString(),
      })
    if (path.endsWith("/notifications"))
      return json({ data: [], unread_count: 0 })
    if (path.includes("/lookups/")) return json([])
    if (path.includes("/dashboard"))
      return json({ total_issued: 0, by_document_type: [] })
    return json({ data: [], count: 0 })
  })
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
    // Release notes already read, so only the two setup reminders are counted.
    localStorage.setItem(
      "release-seen:22222222-0000-0000-0000-000000000002",
      "999.0.0",
    )
    // An old "Not now" from before patch 402 must not hide the reminder.
    localStorage.setItem(
      "sq-banner-dismissed:22222222-0000-0000-0000-000000000002",
      "1",
    )
  })
}

test("staff see the recovery-questions and two-factor reminders, not hidden by an old Not now", async ({
  page,
}) => {
  await mockApi(page, { configured: false, mfaRequired: false })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.getByTestId("notification-bell").click()

  const questions = page.getByTestId("security-questions-banner")
  await expect(questions).toBeVisible()
  await expect(questions).toContainText("recovery questions")
  await expect(questions.getByRole("button", { name: "Not now" })).toHaveCount(
    0,
  )
  const twoFactor = page.getByTestId("two-factor-banner")
  await expect(twoFactor).toBeVisible()
  await expect(twoFactor).toContainText(
    "Set up two-factor sign-in to protect your account",
  )
  await expect(twoFactor).toHaveAttribute("data-severity", "soon")
  await expect(page.getByTestId("notification-badge")).toHaveAttribute(
    "data-reminders",
    "2",
  )
})

test("a staff member an administrator asked sees the red reminder", async ({
  page,
}) => {
  await mockApi(page, { configured: true, mfaRequired: true })
  await page.goto("/")
  await page.getByTestId("notification-bell").click()
  const twoFactor = page.getByTestId("two-factor-banner")
  await expect(twoFactor).toContainText("An administrator asked you")
  await expect(twoFactor).toHaveAttribute("data-severity", "urgent")
  await expect(page.getByTestId("security-questions-banner")).toHaveCount(0)
})
