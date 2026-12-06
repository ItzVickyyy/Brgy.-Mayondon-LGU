import { expect, type Page } from "@playwright/test"

export async function logInUser(page: Page, email: string, password: string) {
  await page.goto("/login")

  await page.getByTestId("email-input").fill(email)
  await page.getByTestId("password-input").fill(password)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL("/")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  // The sign-in animation (seal grows over the screen) is still fading out; wait until it is gone.
  await expect(page.getByTestId("seal-reveal")).toHaveCount(0, {
    timeout: 10_000,
  })
}

export async function logOutUser(page: Page) {
  await page.getByRole("button", { name: "User menu" }).click()
  await page.getByRole("menuitem", { name: "Logout" }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Log out" })
    .click()
  await page.waitForURL(/\/login$/)
}
