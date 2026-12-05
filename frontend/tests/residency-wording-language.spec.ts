// Patch 446. The Certificate wording panel follows the chosen language; the certificate text stays English.
// Mocked API, needs only the frontend. Invented names only.
import { expect, test } from "@playwright/test"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

const id = "aaaaaaaa-0000-0000-0000-000000000001"
const ana = {
  id,
  first_name: "Ana",
  middle_name: null,
  last_name: "Sample",
  suffix: null,
  full_name: "Ana Sample",
  birthdate: "1990-05-04",
  birth_place: "Los Baños",
  sex: "Female",
  civil_status: "Single",
  house_number: "12",
  street_id: 1,
  purok: 2,
  resident_since_year: 2000,
  resident_since_birth: false,
  voter_registration: "unregistered",
  residency_type: "regular",
  age: 36,
  sector_ids: [],
  has_photo: false,
  id_status: "none",
  id_validity_months: 12,
}

for (const [language, type, title, startFrom, standard] of [
  [
    "en",
    "Residency",
    "Certificate wording",
    "Start from",
    "Standard residency",
  ],
  [
    "fil",
    "Paninirahan",
    "Teksto ng sertipikasyon",
    "Magsimula sa",
    "Karaniwang paninirahan",
  ],
]) {
  test(`Residency wording panel in ${language}`, async ({ page }) => {
    await page.route("**/api/v1/**", async (route) => {
      const url = route.request().url()
      const body = url.includes("/users/me/preferences")
        ? null
        : url.includes("/users/me")
          ? admin
          : url.includes("/lookups/") || url.includes("/officials")
            ? []
            : url.includes("/dashboard")
              ? { total_issued: 0, by_document_type: [] }
              : url.includes(`/residents/${id}`)
                ? ana
                : url.includes("/residents/?") || url.endsWith("/residents/")
                  ? { data: [ana], count: 1 }
                  : { data: [], count: 0 }
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(body),
      })
    })
    await page.addInitScript((lang) => {
      localStorage.setItem("access_token", "test-token")
      localStorage.setItem("app-language", lang)
    }, language)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/issuances")
    await page
      .getByRole("button", { name: /New Issuance|Bagong/ })
      .first()
      .click()
    const dialog = page.getByRole("dialog")
    await dialog.getByText(type, { exact: true }).first().click()
    await dialog.locator("#issuance-resident-search").fill("ana")
    await dialog.getByText("Ana Sample").first().click()
    await expect(dialog.getByText(title, { exact: true })).toBeVisible()
    await expect(dialog.getByText(startFrom)).toBeVisible()
    await expect(dialog.getByText(standard)).toBeVisible()
    // The certificate itself stays English in both languages.
    await expect(dialog.locator("#residency-body")).toHaveValue(
      /^This is to certify that/,
    )
    await expect(dialog).not.toContainText("residencyWording")
    await dialog.getByText(title, { exact: true }).evaluate((element) => {
      element.scrollIntoView({ block: "start" })
    })
    await page.screenshot({ path: `/tmp/residency-${language}.png` })
  })
}
