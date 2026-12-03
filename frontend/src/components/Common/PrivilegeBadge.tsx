import { Award } from "lucide-react"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"

type PrivilegeBadgeProps = {
  className?: string
}

/** The Developers Privilege marker: a pale gold panel, a thin brass bar on the left and navy text (gold is only a marker). */
export function PrivilegeBadge({ className }: PrivilegeBadgeProps) {
  const { t } = useTranslation()
  return (
    <span
      data-testid="privilege-badge"
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-1.5 rounded-sm border border-gold/40 border-l-[3px] border-l-gold bg-gold-soft px-2 py-0.5 text-xs font-semibold text-gold-foreground",
        className,
      )}
    >
      <Award className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{t("privilege.badge")}</span>
    </span>
  )
}
