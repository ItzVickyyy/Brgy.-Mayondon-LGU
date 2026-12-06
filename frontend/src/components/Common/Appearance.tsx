import { Moon, Sun } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"

export const Appearance = () => {
  const { t } = useTranslation()
  const { setTheme, resolvedTheme } = useTheme()
  // `theme` is "system" on a first visit, so read the theme actually showing.
  const isDark = resolvedTheme === "dark"

  return (
    <Button
      type="button"
      data-testid="theme-button"
      variant="outline"
      size="icon"
      className="border-border bg-background/80 shadow-sm backdrop-blur"
      aria-label={isDark ? t("common.ui.lightMode") : t("common.ui.darkMode")}
      title={isDark ? t("common.ui.lightMode") : t("common.ui.darkMode")}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      <span className="sr-only">
        {isDark ? t("common.ui.lightMode") : t("common.ui.darkMode")}
      </span>
    </Button>
  )
}
