import { useTranslation } from "react-i18next"

import { type PasswordStrength, passwordStrength } from "@/lib/passwordStrength"
import { cn } from "@/lib/utils"

const LOOK: Record<
  PasswordStrength,
  { bars: number; bar: string; text: string }
> = {
  weak: { bars: 1, bar: "bg-destructive", text: "text-destructive" },
  medium: {
    bars: 2,
    bar: "bg-amber-500",
    text: "text-amber-700 dark:text-amber-400",
  },
  strong: {
    bars: 3,
    bar: "bg-green-600",
    text: "text-green-700 dark:text-green-400",
  },
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const { t } = useTranslation()
  if (!password) return null
  const level = passwordStrength(password)
  const look = LOOK[level]
  return (
    <div data-testid="password-strength" className="space-y-1">
      <div aria-hidden="true" className="flex gap-1">
        {[1, 2, 3].map((bar) => (
          <span
            key={bar}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              bar <= look.bars ? look.bar : "bg-muted",
            )}
          />
        ))}
      </div>
      <p aria-live="polite" className={cn("text-sm font-medium", look.text)}>
        {t(`password.strength.${level}`)}
      </p>
      {level !== "strong" && (
        <p className="text-xs text-muted-foreground">
          {t("password.strength.tip")}
        </p>
      )}
    </div>
  )
}
