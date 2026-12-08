// Release notes (patch 421): releases.json agrees with package.json, and the What's new
// window shows them by role, with search and older releases collapsed. The API is mocked
// (synthetic data), so run with --no-deps.
import { readFileSync } from "node:fs"
import { expect, type Page, test } from "@playwright/test"
import { compareVersions, unseenReleases } from "../src/lib/releaseSeen"

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf-8"))
const notes = read("../src/config/releases.json")
const pkg = read("../package.json")
const [latest] = notes.releases
// Notes only administrators may read. A small release may have none of its own.
const adminOnly = (change: { audience: string }) => change.audience === "admin"
const latestAdminNotes = latest.changes.filter(adminOnly)
const anyAdminNote = notes.releases
  .flatMap((r: { changes: { audience: string }[] }) => r.changes)
  .find(adminOnly)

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
  "system",
]

const user = (role: "admin" | "staff") => ({
  id: "22222222-0000-0000-0000-000000000001",
  email: "person@example.com",
  is_active: true,
  is_superuser: role === "admin",
  role,
  full_name: "Test Person",
})

// What's new is in the Get help menu at the bottom of the side menu; on a phone the side
// menu is opened first.
async function openFromHelpMenu(page: Page) {
  const help = page.getByTestId("sidebar-get-help")
  if (!(await help.isVisible())) {
    await page.locator('[data-sidebar="trigger"]').first().click()
  }
  await help.click()
  await page.getByRole("menuitem", { name: /What.s new|Ano ang bago/ }).click()
}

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
  await openFromHelpMenu(page)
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
  for (const note of latestAdminNotes) {
    await expect(current).toContainText(note.text)
  }
  await expect(dialog.getByTestId("whats-new-release")).toHaveCount(
    notes.releases.length - 1,
  )
  // Nothing waiting for a release is shown.
  for (const waiting of notes.unreleased) {
    await expect(dialog).not.toContainText(waiting.text)
  }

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
  for (const note of latestAdminNotes) {
    await expect(dialog.getByTestId("whats-new-current")).not.toContainText(
      note.text,
    )
  }
  for (const hidden of ["Deaths report", anyAdminNote.text]) {
    await dialog.getByTestId("whats-new-search").fill(hidden)
    await expect(dialog.getByRole("status")).toHaveText(
      "No release notes match your search.",
    )
  }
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

const release = (version: string, notes = 1) => ({
  version,
  date: "2026-01-01",
  headline: `Release ${version}`,
  changes: Array.from({ length: notes }, () => ({
    kind: "new" as const,
    area: "screens" as const,
    text: `Note ${version}`,
    audience: "all" as const,
  })),
})
const versions = (list: { version: string }[]) => list.map((r) => r.version)

test("unseen releases: newer than seen, visible and not above the running one", () => {
  const list = [
    release("1.10.0"),
    release("1.3.0"),
    release("1.2.0", 0),
    release("1.1.0"),
    release("1.0.0"),
  ]
  expect(compareVersions("1.10.0", "1.9.0")).toBeGreaterThan(0)
  expect(versions(unseenReleases(list, "1.0.0", "1.3.0"))).toEqual([
    "1.3.0",
    "1.1.0",
  ])
  expect(versions(unseenReleases(list, null, "1.3.0"))).toEqual(["1.3.0"])
  expect(versions(unseenReleases(list, "junk", "1.10.0"))).toEqual(["1.10.0"])
  expect(unseenReleases(list, "1.10.0", "1.3.0")).toEqual([])
})

async function visit(page: Page, role: "admin" | "staff", seen?: string) {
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
  await page.addInitScript(
    ([id, value]) => {
      localStorage.setItem("access_token", "test-token")
      localStorage.setItem("app-language", "en")
      localStorage.setItem("vite-ui-theme", "light")
      const key = `release-seen:${id}`
      if (value && !localStorage.getItem(key)) localStorage.setItem(key, value)
    },
    [user(role).id, seen ?? ""],
  )
  await page.goto("/")
}

for (const role of ["admin", "staff"] as const) {
  test(`${role}: the bell and Get help point to unread notes until opened`, async ({
    page,
  }) => {
    await visit(page, role)
    await expect(page.getByTestId("get-help-dot")).toBeVisible()
    await page.getByTestId("notification-bell").click()
    const reminder = page.getByTestId("whats-new-reminder")
    await expect(reminder).toHaveAttribute("data-severity", "optional")
    await reminder.getByRole("button", { name: "See what's new" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByTestId("whats-new-unseen")).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("get-help-dot")).toHaveCount(0)
    await page.reload()
    await page.getByTestId("notification-bell").click()
    await expect(page.getByRole("menu")).toBeVisible()
    await expect(page.getByTestId("whats-new-reminder")).toHaveCount(0)
  })
}

test("releases skipped since the last look start open and are labelled", async ({
  page,
}) => {
  const seen = notes.releases[2].version
  await visit(page, "admin", seen)
  await openFromHelpMenu(page)
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId("whats-new-unseen")).toHaveCount(2)
  const skipped = dialog.getByTestId("whats-new-release").first()
  const toggle = skipped.getByRole("button")
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
})

test("an important release opens by itself, once", async ({ page }) => {
  const changed = structuredClone(notes)
  changed.releases[0].important = true
  await page.route("**/src/config/releases.json*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `export default ${JSON.stringify(changed)}`,
    }),
  )
  await visit(page, "staff")
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId("whats-new-current")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId("notification-bell")).toBeVisible()
  await page.waitForTimeout(2500)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
