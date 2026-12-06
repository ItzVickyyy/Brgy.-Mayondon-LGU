import { test as setup } from "@playwright/test"
import { firstSuperuser, firstSuperuserPassword } from "./config.ts"

const authFile = "playwright/.auth/user.json"

// Only signs in to save the session: skip the sign-in animation (it has its own spec,
// login-seal-reveal.spec.ts) so the setup is not slowed down.
setup.use({ reducedMotion: "reduce" })

setup("authenticate", async ({ page }) => {
  await page.goto("/login")
  await page.getByTestId("email-input").fill(firstSuperuser)
  await page.getByTestId("password-input").fill(firstSuperuserPassword)
  await page.getByRole("button", { name: /sign in/i }).click()
  await page.waitForURL("/")
  await page.context().storageState({ path: authFile })
})
