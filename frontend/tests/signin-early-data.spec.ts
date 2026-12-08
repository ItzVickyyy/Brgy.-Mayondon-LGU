// Patch 474: the dashboard's first answers are requested while the sign-in animation plays, so the
// app that opens under the cover is already filled in. The navigation still waits for the cover
// (the sign-in page stays visible while the seal flies), the two-factor step gets the same early
// start, and one person's cached answers are never shown to the next person. The API is mocked
// (synthetic data), so this spec needs only the running frontend.
import { expect, type Page, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

const people = {
  "token-a": {
    id: "22222222-0000-0000-0000-00000000000a",
    email: "a@example.com",
    is_active: true,
    is_superuser: true,
    role: "admin",
    full_name: "Person A",
    total: 12480,
  },
  "token-b": {
    id: "22222222-0000-0000-0000-00000000000b",
    email: "b@example.com",
    is_active: true,
    is_superuser: true,
    role: "admin",
    full_name: "Person B",
    total: 7777,
  },
} as const

const population = (total: number) => ({
  total_population: total,
  total_households: 3612,
  total_voters: 8927,
  population_growth_percent: 2.1,
  household_growth_percent: 1.4,
  voter_growth_percent: null,
  male: 100,
  female: 200,
  age_brackets: [{ bracket: "0-17", count: 10 }],
  by_purok: [{ purok: 1, count: 10 }],
  civil_status: [{ status: "Single", count: 10 }],
  sectoral: {
    pwd: 1,
    senior_citizens: 1,
    children: 1,
    solo_parents: 1,
    teens: 1,
    adults: 1,
    urban_poor: 1,
    indigenous_people: 1,
  },
})

interface Seen {
  path: string
  at: number
  url: string
  token: string
}

async function mockApi(
  page: Page,
  {
    mfa = false,
    mustChange = false,
    dashboardDelayMs = 0,
  }: { mfa?: boolean; mustChange?: boolean; dashboardDelayMs?: number } = {},
) {
  const seen: Seen[] = []
  const answered: string[] = []
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request()
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    const path = new URL(request.url()).pathname
    const token = (request.headers().authorization ?? "").replace("Bearer ", "")
    const who = people[token as keyof typeof people]
    seen.push({ path, at: Date.now(), url: page.url(), token })

    if (path.endsWith("/login/access-token")) {
      const email = new URLSearchParams(request.postData() ?? "").get(
        "username",
      )
      const issued = email === people["token-b"].email ? "token-b" : "token-a"
      return json(
        mfa
          ? { mfa_required: true, mfa_token: "mfa-token" }
          : { access_token: issued, token_type: "bearer" },
      )
    }
    if (path.endsWith("/login/mfa"))
      return json({ access_token: "token-a", token_type: "bearer" })
    if (path.endsWith("/login/logout")) return json({ message: "ok" })
    if (!who) return json({ detail: "Not authenticated" }, 401)
    if (path.endsWith("/users/me"))
      return json({
        ...who,
        must_change_password: mustChange,
        password_expired: false,
      })
    if (mustChange)
      return json({ detail: { code: "password_change_required" } }, 403)
    if (path.includes("/lookups/")) return json([])
    if (path.endsWith("/dashboard/") || path.endsWith("/dashboard")) {
      if (dashboardDelayMs)
        await new Promise((r) => setTimeout(r, dashboardDelayMs))
      answered.push(token)
      return json({
        period: { period: "year", start: null, end: "2026-12-08" },
        summary: {
          documents_issued_this_month: 3,
          clearances_expiring: 0,
          barangay_ids_expiring: 0,
          clearance_window_days: 30,
          id_window_days: 30,
          open_drafts: 0,
        },
        issuances_over_time: [{ month: "2026-11", count: 3 }],
        by_document_type: [],
        total_issued: 14,
        expiring: [],
        population: population(who.total),
      })
    }
    return json({ data: [], count: 0 })
  })
  await page.addInitScript(() => {
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
  })
  return { seen, answered }
}

// `stay`: sign in on the sign-in page already open (after a sign-out inside the app), so the
// browser keeps its in-memory data like a real second person at the same computer would; a fresh
// `goto` would reload the page and empty it, which proves nothing about what is cleared.
async function signIn(page: Page, email: string, { stay = false } = {}) {
  if (!stay) await page.goto("/login")
  await page.getByTestId("email-input").fill(email)
  await page.getByTestId("password-input").fill("a-long-password")
  await page.getByRole("button", { name: "Sign in" }).click()
}

const cover = (page: Page) => page.getByTestId("seal-reveal")

test("the first answers are requested while the seal flies and /login is still shown", async ({
  page,
}) => {
  const { seen } = await mockApi(page)
  await signIn(page, people["token-a"].email)

  await expect(cover(page)).toBeVisible()
  await expect
    .poll(() => seen.some((s) => s.path.includes("/dashboard") && s.token))
    .toBe(true)
  // The sign-in page is still the page on screen: only the data started early.
  await expect(page).toHaveURL(/\/login$/)
  const early = seen.filter((s) => s.token === "token-a")
  expect(early.some((s) => s.path.endsWith("/users/me"))).toBe(true)
  expect(early.some((s) => s.path.includes("/dashboard"))).toBe(true)
  expect(early.some((s) => s.path.includes("/activity"))).toBe(true)

  await page.waitForURL("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  await expect(page.getByText("12,480").first()).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 10_000 })
  // One shared /users/me answer for the guard and the hook, as before.
  expect(seen.filter((s) => s.path.endsWith("/users/me")).length).toBe(1)
})

test("the dashboard is already answered when the cover goes away", async ({
  page,
}) => {
  // The answer takes 1.1 s: started at the click it is back before the app opens (about 1.5 s);
  // started only after the animation it would still be on its way and show skeletons.
  const { answered } = await mockApi(page, { dashboardDelayMs: 1100 })
  await signIn(page, people["token-a"].email)

  await expect(cover(page)).toBeVisible()
  await page.waitForURL("/")
  expect(answered.length).toBeGreaterThan(0)
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  // No placeholder blocks in the first row of figures once the app is open.
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0, {
    timeout: 2000,
  })
  await expect(page.getByText("12,480").first()).toBeVisible()
})

test("the two-factor sign-in gets the same early start", async ({ page }) => {
  const { seen } = await mockApi(page, { mfa: true })
  await signIn(page, people["token-a"].email)
  await page.getByTestId("mfa-code-input").fill("123456")
  // Nothing is requested for the app before the code is accepted.
  expect(seen.some((s) => s.path.includes("/dashboard"))).toBe(false)
  await page.getByRole("button", { name: "Verify" }).click()

  await expect(cover(page)).toBeVisible()
  await expect
    .poll(() => seen.some((s) => s.path.includes("/dashboard")))
    .toBe(true)
  await expect(page).toHaveURL(/\/login$/)
  await page.waitForURL("/")
  await expect(page.getByText("12,480").first()).toBeVisible()
})

test("someone who must change a temporary password gets no dashboard requests", async ({
  page,
}) => {
  const { seen } = await mockApi(page, { mustChange: true })
  await signIn(page, people["token-a"].email)

  await page.waitForURL(/change-password/, { timeout: 15_000 })
  expect(seen.some((s) => s.path.includes("/dashboard"))).toBe(false)
  expect(seen.some((s) => s.path.includes("/activity"))).toBe(false)
})

test("the next person never sees the previous person's dashboard", async ({
  page,
}) => {
  // The answers take 1.2 s, so a figure left over from the first person would have time to be
  // drawn in full (the count-up takes 0.6 s) before the second person's own answer replaces it.
  await mockApi(page, { dashboardDelayMs: 1200 })
  // Record every moment the first person's figure is anywhere on the page.
  await page.addInitScript(() => {
    ;(window as unknown as { __sawA: string[] }).__sawA = []
    const note = (stage: string) => {
      if (document.body?.innerText.includes("12,480"))
        (window as unknown as { __sawA: string[] }).__sawA.push(stage)
    }
    new MutationObserver(() => note(location.pathname)).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    })
  })
  await signIn(page, people["token-a"].email)
  await page.waitForURL("/")
  await expect(page.getByText("12,480").first()).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 10_000 })

  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Logout" }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Log out" })
    .click()
  await page.waitForURL("/login")
  await page.evaluate(() => {
    ;(window as unknown as { __sawA: string[] }).__sawA = []
  })

  await signIn(page, people["token-b"].email, { stay: true })
  await page.waitForURL("/")
  await expect(page.getByText("7,777").first()).toBeVisible()
  await expect(cover(page)).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(1000)
  expect(
    await page.evaluate(
      () => (window as unknown as { __sawA: string[] }).__sawA,
    ),
  ).toEqual([])
  await expect(page.getByText("12,480")).toHaveCount(0)
})
