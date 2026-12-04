// Release notes (patch 421): releases.json agrees with package.json, and the What's new
// window shows them by role, with search and older releases collapsed. The API is mocked
// (synthetic data), so run with --no-deps.
import { readFileSync } from "node:fs"
import { expect, type Page, test } from "@playwright/test"

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf-8"))
const notes = read("../src/config/releases.json")
const pkg = read("../package.json")
const [latest] = notes.releases

const KINDS = ["new", "improved", "fixed"]
const AREAS = [
  "issuances",
  "records",
  "printing",
  "reports",
  "accounts",
  "updates",
  "backup",
  "activity",
  "screens",
]

const user = (role: "admin" | "staff") => ({
  id: "22222222-0000-0000-0000-000000000001",
  email: "person@example.com",
  is_active: true,
  is_superuser: role === "admin",
  role,
  full_name: "Test Person",
})

async function open(page: Page, role: "admin" | "staff", language = "en") {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        route.request().url().includes("/users/me")
          ? user(role)
          : { data: [], count: 0 },
      ),
    }),
  )
  await page.addInitScript((lang) => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", lang)
    localStorage.setItem("vite-ui-theme", "light")
  }, language)
  await page.goto("/")
  await page.getByTestId("footer-whats-new").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId("whats-new-current")).toBeVisible()
  return dialog
}

test("the newest release is the version in package.json", () => {
  expect(latest.version).toBe(pkg.version)
})

test("releases run newest first and every note is complete", () => {
  const number = (v: string) =>
    v.split(".").reduce((sum, part) => sum * 1000 + Number(part), 0)
  for (const [index, release] of notes.releases.entries()) {
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(release.headline.trim()).not.toBe("")
    expect(release.changes.length).toBeGreaterThan(0)
    const older = notes.releases[index + 1]
    if (older) {
      expect(number(release.version)).toBeGreaterThan(number(older.version))
      expect(release.date >= older.date).toBe(true)
    }
  }
  const all = [
    ...notes.unreleased,
    ...notes.releases.flatMap((r: { changes: unknown[] }) => r.changes),
  ]
  for (const change of all) {
    expect(KINDS).toContain(change.kind)
    expect(AREAS).toContain(change.area)
    expect(["all", "admin"]).toContain(change.audience)
    expect(change.text.trim()).not.toBe("")
    // The family privilege is not advertised, and patch numbers mean nothing to staff.
    expect(change.text).not.toMatch(/privilege|patch\s*\d/i)
  }
})

test("an administrator sees the current release first and can open an older one", async ({
  page,
}) => {
  const dialog = await open(page, "admin")
  const current = dialog.getByTestId("whats-new-current")
  await expect(current).toContainText("You are on this version")
  await expect(current).toContainText(latest.version)
  await expect(current).toContainText("Check-Mayondon")
  await expect(dialog.getByTestId("whats-new-release")).toHaveCount(
    notes.releases.length - 1,
  )
  // Nothing waiting for a release is shown.
  await expect(dialog).not.toContainText(notes.unreleased[0].text)

  const oldest = dialog.getByTestId("whats-new-release").last()
  const toggle = oldest.getByRole("button")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(oldest).not.toContainText("Deaths report")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  await expect(oldest).toContainText("Deaths report")
})

test("staff do not see administrator notes", async ({ page }) => {
  const dialog = await open(page, "staff")
  await expect(dialog.getByTestId("whats-new-current")).not.toContainText(
    "Check-Mayondon",
  )
  await dialog.getByTestId("whats-new-search").fill("Deaths report")
  await expect(dialog.getByRole("status")).toHaveText(
    "No release notes match your search.",
  )
})

test("search opens the matching releases and clearing it brings the list back", async ({
  page,
}) => {
  const dialog = await open(page, "admin")
  const box = dialog.getByTestId("whats-new-search")
  await box.fill("documentary stamp")
  await expect(dialog.getByTestId("whats-new-release")).toHaveCount(1)
  await expect(dialog.getByTestId("whats-new-release")).toContainText(
    "Documentary Stamp alone",
  )
  await expect(dialog.getByTestId("whats-new-current")).toHaveCount(0)
  await box.fill("")
  await expect(dialog.getByTestId("whats-new-current")).toBeVisible()
})

for (const language of ["en", "fil"]) {
  test(`the window fits a 390 px phone (${language})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const dialog = await open(page, "admin", language)
    await expect(dialog.getByTestId("whats-new-current")).toContainText(
      language === "fil" ? "Ito ang bersyong gamit mo" : "You are on this",
    )
    await dialog
      .getByTestId("whats-new-release")
      .first()
      .getByRole("button")
      .click()
    const overflow = await dialog
      .getByTestId("whats-new-list")
      .evaluate((el) => {
        const body = el.parentElement as HTMLElement
        return body.scrollWidth - body.clientWidth
      })
    expect(overflow).toBeLessThanOrEqual(0)
  })
}
