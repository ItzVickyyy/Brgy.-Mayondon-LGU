// The page tab rows look like browser tabs (src/browser-tabs.css): the chosen
// tab is filled and sits on a line in its own colour. The API is mocked, so this
// spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

async function open(page: Page, path: string, language: string) {
  await page.addInitScript((lang) => {
    localStorage.setItem("access_token", "test")
    localStorage.setItem("app-language", lang)
  }, language)
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url())
    const body = url.pathname.endsWith("/users/me")
      ? admin
      : url.pathname.includes("/lookups/")
        ? []
        : { data: [], count: 0 }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    })
  })
  await page.goto(path)
}

for (const path of ["/records", "/issuances"]) {
  for (const [width, language] of [390, 800, 1024, 1440].flatMap((w) =>
    ["en", "fil"].map((l) => [w, l] as const),
  )) {
    test(`${path} browser tabs at ${width}px (${language})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 })
      await open(page, path, language)
      const list = page.locator("main").getByRole("tablist")
      const chosen = list.getByRole("tab", { selected: true })
      await expect(chosen).toBeVisible()

      const fill = await chosen.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      )
      await expect(list).toHaveCSS("border-bottom-width", "2px")
      await expect(list).toHaveCSS("border-bottom-color", fill)
      await expect(chosen).toHaveCSS("border-bottom-left-radius", "0px")

      // On the page itself, not inside a card, and touching the card below.
      const joined = await list.evaluate((el) => ({
        inCard: el.closest("section") !== null,
        gap:
          (el.nextElementSibling?.getBoundingClientRect().top ?? -99) -
          el.getBoundingClientRect().bottom,
      }))
      expect(joined.inCard).toBe(false)
      expect(Math.abs(joined.gap)).toBeLessThanOrEqual(1)

      // One row, and no label wider than its tab.
      const tabs = await list.getByRole("tab").evaluateAll((els) =>
        els.map((el) => ({
          top: el.getBoundingClientRect().top,
          spills:
            el.getAttribute("aria-selected") !== "true" &&
            el.scrollWidth > el.clientWidth,
        })),
      )
      expect(new Set(tabs.map((tab) => Math.round(tab.top))).size).toBe(1)
      expect(tabs.filter((tab) => tab.spills)).toHaveLength(0)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true)
    })
  }
}
