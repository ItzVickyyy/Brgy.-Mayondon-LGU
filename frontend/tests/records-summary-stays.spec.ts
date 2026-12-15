// Records Management: one row of summary cards sits above the tabs and stays put on every tab.
// The API is mocked (synthetic data), so this spec needs only the running frontend.
import { expect, test } from "@playwright/test"

const admin = {
  id: "22222222-0000-0000-0000-000000000001",
  email: "admin@example.com",
  is_active: true,
  is_superuser: true,
  role: "admin",
  full_name: "Test Admin",
}

test("the Records summary row is above the tabs and does not move between tabs", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "test-token")
    localStorage.setItem("app-language", "en")
    localStorage.setItem("vite-ui-theme", "light")
  })
  await page.route("**/api/v1/**", async (route) => {
    const url = route.request().url()
    const json = (body: unknown) => route.fulfill({ json: body })
    if (url.includes("/users/me")) return json(admin)
    if (url.includes("/lookups/")) return json([])
    if (url.includes("/ids/")) return json({ data: [], count: 7 })
    return json({ data: [], count: 0 })
  })
  await page.goto("/records")
  const summary = page.getByRole("region", { name: "Records summary" })
  await expect(summary).toBeVisible()
  await expect(summary.getByRole("article")).toHaveCount(5)
  for (const label of [
    "Resident Records",
    "Residents with an ID",
    "Valid IDs",
    "Expiring IDs",
    "Expired IDs",
  ]) {
    await expect(summary.getByText(label, { exact: true })).toBeVisible()
  }
  // On a wide screen the five cards share one row.
  const tops = await summary
    .getByRole("article")
    .evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)),
    )
  expect(new Set(tops).size).toBe(1)
  const tabs = page.getByRole("tablist")
  const above = async () =>
    (await summary.boundingBox())!.y + (await summary.boundingBox())!.height
  expect(await above()).toBeLessThanOrEqual((await tabs.boundingBox())!.y)
  const summaryY = (await summary.boundingBox())!.y
  const tabsY = (await tabs.boundingBox())!.y
  for (const name of ["Barangay IDs", "Archived", "Deceased", "Residents"]) {
    await tabs.getByRole("tab", { name }).click()
    await expect(summary).toBeVisible()
    expect((await summary.boundingBox())!.y).toBe(summaryY)
    expect((await tabs.boundingBox())!.y).toBe(tabsY)
  }
  // The Barangay IDs tab no longer repeats the ID cards.
  await tabs.getByRole("tab", { name: "Barangay IDs" }).click()
  await expect(
    page.getByText("Residents with an ID", { exact: true }),
  ).toHaveCount(1)
})
