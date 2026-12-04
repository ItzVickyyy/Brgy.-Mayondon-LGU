// Patch 391: the Developers Privilege screens. A privileged resident gets a locked free payment (receipt FOC) in New
// Issuance, a gold badge shows in the resident card and profile, only administrators see the Grant/End dialog and the
// note, and a 409 `privilege_revoked` unlocks the payment. The API is mocked with invented people, so this spec needs
// only the running frontend.
import { expect, type Page, test } from "@playwright/test"
import { chooseOption } from "./utils/select"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}
const staff = {
  ...admin,
  is_superuser: false,
  role: "staff",
  full_name: "Staff",
}

const ZED = "aaaaaaaa-0000-0000-0000-000000000001"
const ANA = "bbbbbbbb-0000-0000-0000-000000000002"

const person = (
  id: string,
  first: string,
  last: string,
  privilege: boolean,
) => ({
  id,
  first_name: first,
  middle_name: null,
  last_name: last,
  suffix: null,
  full_name: `${first} ${last}`,
  birthdate: "1990-05-04",
  birth_place: "Los Baños",
  sex: "Female",
  civil_status: "Single",
  occupation: null,
  house_number: "12",
  street_id: 1,
  purok: 2,
  resident_since_year: 2000,
  resident_since_birth: false,
  resident_type: null,
  id_number: null,
  voter_registration: "unregistered",
  residency_type: "regular",
  emergency_contact_name: null,
  emergency_contact_address: null,
  emergency_contact_phone: null,
  age: 36,
  sector_ids: [],
  has_photo: false,
  id_status: "none",
  id_valid_until: null,
  id_validity_months: 12,
  status: "active",
  archive_reason: null,
  archived_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  developers_privilege: privilege,
})

type Opts = { user?: typeof admin; language?: string }

async function mockApi(page: Page, opts: Opts = {}) {
  const rows: Record<string, ReturnType<typeof person>> = {
    [ZED]: person(ZED, "Zed", "Testperson", true),
    [ANA]: person(ANA, "Ana", "Reyes", false),
  }
  const calls: { method: string; path: string; body: unknown }[] = []
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    if (path.includes("/users/me/preferences")) return json(null)
    if (path.endsWith("/users/me")) return json(opts.user ?? admin)
    if (path.includes("/lookups/document-types"))
      return json([{ id: 1, code: "FRANCHISE_CLEARANCE" }])
    if (path.includes("/lookups/streets"))
      return json([{ id: 1, name: "Rizal Street" }])
    if (path.includes("/lookups/id-types"))
      return json([{ id: 1, name: "Driver's License" }])
    if (path.includes("/lookups/") || path.includes("/officials"))
      return json([])
    if (path.includes("/dashboard"))
      return json({ total_issued: 0, by_document_type: [] })
    const history = path.match(/\/residents\/([0-9a-f-]{36})\/privilege$/)
    if (history && method === "GET") {
      return json(
        rows[history[1]].developers_privilege
          ? [
              {
                id: "cccccccc-0000-0000-0000-000000000001",
                resident_id: history[1],
                note: "Approved by the Captain, family of the developer",
                granted_at: "2026-12-03T01:00:00Z",
                granted_by_name: "Test Admin",
                revoked_at: null,
                revoked_by_name: null,
                revoke_reason: null,
              },
            ]
          : [],
      )
    }
    const change = path.match(
      /\/residents\/([0-9a-f-]{36})\/privilege(\/revoke)?$/,
    )
    if (change && method === "POST") {
      calls.push({ method, path, body: request.postDataJSON() })
      rows[change[1]].developers_privilege = !change[2]
      return json({
        id: "cccccccc-0000-0000-0000-000000000002",
        resident_id: change[1],
        note: "x",
        granted_at: "2026-12-03T01:00:00Z",
        granted_by_name: "Test Admin",
        revoked_at: null,
        revoked_by_name: null,
        revoke_reason: null,
      })
    }
    if (/\/residents\/[0-9a-f-]{36}$/.test(path) && method === "GET") {
      return json(rows[path.split("/").pop() as string])
    }
    if (path.endsWith("/residents/") && method === "GET") {
      const q = (
        url.searchParams.get("q") ??
        url.searchParams.get("search") ??
        ""
      ).toLowerCase()
      const data = Object.values(rows).filter(
        (r) => !q || r.full_name.toLowerCase().includes(q),
      )
      return json({ data, count: data.length })
    }
    if (/\/issuances\/[^/]+\/issue$/.test(path) && method === "POST") {
      return json(
        { detail: { code: "privilege_revoked", message: "ended" } },
        409,
      )
    }
    if (/\/issuances\/?$/.test(path) && method === "POST") {
      return json({ id: "dddddddd-0000-0000-0000-000000000001" })
    }
    return json({ data: [], count: 0 })
  })
  await page.addInitScript((lang) => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", lang)
    localStorage.setItem("vite-ui-theme", "light")
  }, opts.language ?? "en")
  return { rows, calls }
}

async function openNewIssuance(page: Page, type: string, name: string) {
  await page.setViewportSize({ width: 1280, height: 1100 })
  await page.goto("/issuances")
  await page
    .getByRole("button", { name: /New Issuance/ })
    .first()
    .click()
  const dialog = page.getByRole("dialog")
  await expect(page.getByTestId("autosave-status")).toBeVisible()
  await dialog.getByText(type, { exact: true }).first().click()
  await dialog
    .locator("#issuance-resident-search")
    .fill(name.split(" ")[0].toLowerCase())
  await dialog.getByText(name).first().click()
  return dialog
}

test("a privileged resident gets a locked free payment with receipt FOC", async ({
  page,
}) => {
  await mockApi(page)
  const dialog = await openNewIssuance(
    page,
    "Franchise Clearance",
    "Zed Testperson",
  )
  await expect(dialog.getByTestId("privilege-badge").first()).toBeVisible()
  await expect(dialog.getByTestId("privilege-payment-note")).toBeVisible()
  // A privileged payment is dated today, so the 1 PM cut-off hint would be wrong.
  await expect(
    dialog.getByText(/Wednesday and Friday from 1:00 PM/),
  ).toHaveCount(0)
  const free = dialog.locator("#issuance-isFree")
  await expect(free).toBeChecked()
  await expect(free).toBeDisabled()
  await expect(dialog.locator("#issuance-officialReceiptNo")).toHaveValue("FOC")
  await expect(dialog.locator("#issuance-officialReceiptNo")).toBeDisabled()
})

test("a 409 privilege_revoked unlocks the payment and asks for a receipt", async ({
  page,
}) => {
  await mockApi(page)
  const dialog = await openNewIssuance(
    page,
    "Franchise Clearance",
    "Zed Testperson",
  )
  const type = async (id: string, value: string) => {
    await dialog.locator(`#${id}`).fill(value)
    await dialog.locator(`#${id}`).blur()
  }
  await type("issuance-associationName", "Mayondon TODA")
  await type("issuance-make", "Honda")
  await type("issuance-motorNumber", "MN123")
  await type("issuance-color", "Red")
  await type("issuance-plateNumber", "ABC123")
  await chooseOption(dialog.locator("#issuance-idType"), 0)
  await type("issuance-idNumber", "N01-23-456789")
  await type("issuance-idPlaceOfIssue", "Manila")
  await type("issuance-idDateOfIssue", "2024-01-05")
  await expect(dialog.locator("#issuance-isFree")).toBeDisabled()
  await dialog
    .getByRole("button", { name: "Issue & print", exact: true })
    .click()
  await expect(
    dialog.getByText(/Developers Privilege of this resident has ended/),
  ).toBeVisible()
  await expect(dialog.getByTestId("privilege-payment-note")).toHaveCount(0)
  await expect(dialog.locator("#issuance-isFree")).toBeEnabled()
  await expect(dialog.locator("#issuance-officialReceiptNo")).not.toHaveValue(
    "FOC",
  )
})

test("a resident without the privilege pays as usual", async ({ page }) => {
  await mockApi(page)
  const dialog = await openNewIssuance(page, "Franchise Clearance", "Ana Reyes")
  await expect(dialog.getByTestId("privilege-badge")).toHaveCount(0)
  await expect(dialog.getByTestId("privilege-payment-note")).toHaveCount(0)
  await expect(
    dialog.getByText(/Wednesday and Friday from 1:00 PM/),
  ).toBeVisible()
  await expect(dialog.locator("#issuance-isFree")).toBeEnabled()
  await expect(dialog.locator("#issuance-officialReceiptNo")).not.toHaveValue(
    "FOC",
  )
})

test("an administrator grants the privilege from the Records menu", async ({
  page,
}) => {
  const { calls } = await mockApi(page)
  await page.goto("/records")
  await page.getByRole("button", { name: "More actions for Ana Reyes" }).click()
  await page.getByRole("menuitem", { name: "Developers Privilege" }).click()
  const dialog = page.getByTestId("privilege-dialog")
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId("privilege-state")).toContainText(
    "No Developers Privilege",
  )
  await dialog.getByTestId("privilege-note").fill("ab")
  await dialog.getByTestId("privilege-confirm").click()
  await expect(dialog.getByTestId("privilege-note")).toHaveAttribute(
    "aria-invalid",
    "true",
  )
  expect(calls).toEqual([])
  await dialog
    .getByTestId("privilege-note")
    .fill("Approved by the Captain, memo on file")
  await dialog.getByTestId("privilege-confirm").click()
  await expect(dialog).toBeHidden()
  expect(calls).toEqual([
    {
      method: "POST",
      path: `/api/v1/residents/${ANA}/privilege`,
      body: { note: "Approved by the Captain, memo on file" },
    },
  ])
})

test("an administrator sees the history and can end the privilege", async ({
  page,
}) => {
  const { calls } = await mockApi(page)
  await page.goto("/records")
  await page
    .getByRole("button", { name: "More actions for Zed Testperson" })
    .click()
  await page.getByRole("menuitem", { name: "Developers Privilege" }).click()
  const dialog = page.getByTestId("privilege-dialog")
  await expect(dialog.getByTestId("privilege-state")).toContainText("in force")
  await expect(dialog.getByTestId("privilege-history-item")).toContainText(
    "Approved by the Captain",
  )
  await dialog.getByTestId("privilege-reason").fill("No longer applies")
  await dialog.getByTestId("privilege-confirm").click()
  await expect(dialog).toBeHidden()
  expect(calls[0].path).toBe(`/api/v1/residents/${ZED}/privilege/revoke`)
  expect(calls[0].body).toEqual({ reason: "No longer applies" })
})

test("staff see the badge but no button and no note", async ({ page }) => {
  await mockApi(page, { user: staff })
  await page.goto("/records")
  await page
    .getByRole("row", { name: /Zed Testperson/ })
    .getByRole("button", { name: "View", exact: true })
    .click()
  await expect(page.getByTestId("privilege-badge")).toBeVisible()
  await expect(page.getByTestId("profile-privilege")).toHaveCount(0)
  await expect(page.getByText("Approved by the Captain")).toHaveCount(0)
})

test("an administrator opens the dialog from the profile", async ({ page }) => {
  await mockApi(page)
  await page.goto("/records")
  await page
    .getByRole("row", { name: /Zed Testperson/ })
    .getByRole("button", { name: "View", exact: true })
    .click()
  await page.getByTestId("profile-privilege").click()
  await expect(page.getByTestId("privilege-dialog")).toBeVisible()
})

// Patch 399: "To follow" sits beside "Free of charge", writes "To follow" as the receipt number and excludes FOC.
test("To follow beside Free of charge fills the receipt number and excludes FOC", async ({
  page,
}) => {
  await mockApi(page)
  const dialog = await openNewIssuance(page, "Franchise Clearance", "Ana Reyes")
  const free = dialog.locator("#issuance-isFree")
  const toFollow = dialog.locator("#issuance-toFollow")
  const receipt = dialog.locator("#issuance-officialReceiptNo")
  const freeBox = await free.boundingBox()
  const toFollowBox = await toFollow.boundingBox()
  expect(toFollowBox!.x).toBeGreaterThan(freeBox!.x)
  await toFollow.check()
  await expect(receipt).toHaveValue("To follow")
  await expect(receipt).toBeDisabled()
  await expect(free).not.toBeChecked()
  await free.check()
  await expect(receipt).toHaveValue("FOC")
  await expect(toFollow).not.toBeChecked()
  await toFollow.check()
  await expect(receipt).toHaveValue("To follow")
  await expect(free).not.toBeChecked()
  await toFollow.uncheck()
  await expect(receipt).toHaveValue("")
  await expect(receipt).toBeEnabled()
})
