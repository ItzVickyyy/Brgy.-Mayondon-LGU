// When the receipt number is already used, New Issuance names the document that has it and asks whether one receipt pays for both; confirming sends confirm_shared_receipt. The API is mocked with an
// invented person, so this spec needs only the running frontend.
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

async function mockApi(
  page: Page,
  archived: boolean,
  issueBodies: string[] = [],
) {
  const ana = person(ANA, "Ana", "Reyes", false)
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    if (path.includes("/users/me/preferences")) return json(null)
    if (path.endsWith("/users/me")) return json(admin)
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
    if (path.endsWith(`/residents/${ANA}`)) return json(ana)
    if (path.endsWith("/residents/")) return json({ data: [ana], count: 1 })
    if (/\/issuances\/[^/]+\/issue$/.test(path) && method === "POST") {
      issueBodies.push(request.postData() ?? "")
      return json(
        {
          detail: {
            code: "receipt_in_use",
            message: "used",
            reference_no: "ISS-2026-000123",
            document_type: "BARANGAY_CLEARANCE",
            issue_date: "2026-12-07",
            archived,
          },
        },
        409,
      )
    }
    if (/\/issuances\/?$/.test(path) && method === "POST")
      return json({ id: "dddddddd-0000-0000-0000-000000000001" })
    return json({ data: [], count: 0 })
  })
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
  })
}

async function issueWithReceipt(page: Page) {
  await page.setViewportSize({ width: 1280, height: 1100 })
  await page.goto("/issuances")
  await page
    .getByRole("button", { name: /New Issuance/ })
    .first()
    .click()
  const dialog = page.getByRole("dialog")
  await expect(page.getByTestId("autosave-status")).toBeVisible()
  await dialog.getByText("Franchise Clearance", { exact: true }).first().click()
  await dialog.locator("#issuance-resident-search").fill("ana")
  await dialog.getByText("Ana Reyes").first().click()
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
  await type("issuance-officialReceiptNo", "1234567")
  await dialog
    .getByRole("button", { name: "Issue & print", exact: true })
    .click()
  return dialog
}

test("the clerk is told which document has the receipt number", async ({
  page,
}) => {
  await mockApi(page, false)
  await issueWithReceipt(page)
  const ask = page.getByRole("dialog", {
    name: "Use the same receipt number again?",
  })
  await expect(ask).toContainText("Use the same receipt number again?")
  await expect(ask).toContainText(
    "already on ISS-2026-000123 (Barangay Clearance, dated 2026-12-07)",
  )
})

test("an archived holder is pointed to the Archived view", async ({ page }) => {
  await mockApi(page, true)
  await issueWithReceipt(page)
  await expect(
    page.getByRole("dialog", { name: "Use the same receipt number again?" }),
  ).toContainText(/ISS-2026-000123 .* which is archived\..*Archived view/)
})

test("confirming sends the shared-receipt flag; cancelling does not", async ({
  page,
}) => {
  const bodies: string[] = []
  await mockApi(page, false, bodies)
  await issueWithReceipt(page)
  const ask = page.getByRole("dialog", {
    name: "Use the same receipt number again?",
  })
  await ask.getByRole("button", { name: "Cancel" }).click()
  await expect(ask).toBeHidden()
  expect(bodies).toHaveLength(1)
  expect(bodies[0]).not.toContain("confirm_shared_receipt")

  await page.getByRole("button", { name: "Issue & print", exact: true }).click()
  await page
    .getByRole("dialog", { name: "Use the same receipt number again?" })
    .getByRole("button", { name: "Same receipt, issue" })
    .click()
  await expect.poll(() => bodies.length).toBe(3)
  expect(bodies[2]).toContain('"confirm_shared_receipt":true')
})
