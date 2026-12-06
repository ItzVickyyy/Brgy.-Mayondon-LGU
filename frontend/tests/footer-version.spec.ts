// Main content footer: the version is plain text (not a link) and there is no What's new link.
import { readFileSync } from "node:fs"
import { expect, test } from "@playwright/test"

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
)

test("the footer shows the real version as plain text and no What's new button", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        route.request().url().includes("/users/me")
          ? {
              id: "u1",
              email: "t@example.com",
              is_active: true,
              is_superuser: true,
              role: "admin",
              full_name: "Test Person",
            }
          : { data: [], count: 0 },
      ),
    }),
  )
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
  })
  await page.goto("/")
  const version = page.getByTestId("footer-version")
  await expect(version).toHaveText(`Version ${pkg.version}`)
  await expect(page.getByRole("button", { name: "Version" })).toHaveCount(0)
  await expect(page.getByTestId("footer-whats-new")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /What.s new/ })).toHaveCount(0)
})
