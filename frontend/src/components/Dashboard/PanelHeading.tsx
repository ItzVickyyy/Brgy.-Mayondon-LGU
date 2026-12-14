import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

// One heading look for every Dashboard card (population cards and the document
// panels), so the icon tile, the title and the line under it match everywhere.
// The icon sits beside the text and is centred on it, whether the heading has
// a description line or not.

export const panelTileClass =
  "flex shrink-0 items-center justify-center rounded-lg bg-brand/10 p-2.5 text-brand"
export const panelTitleClass = "font-semibold leading-tight tracking-tight"

export function PanelIcon({
  icon: Icon,
  className = "",
}: {
  icon: LucideIcon
  className?: string
}) {
  return (
    <span className={`${panelTileClass} ${className}`}>
      <Icon className="size-5" aria-hidden="true" />
    </span>
  )
}

export function PanelHeading({
  icon,
  title,
  description,
  as: Heading = "h2",
  iconClassName,
}: {
  icon: LucideIcon
  title: ReactNode
  description?: ReactNode
  as?: "h2" | "h3"
  iconClassName?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PanelIcon icon={icon} className={iconClassName} />
      <div className="min-w-0">
        <Heading className={panelTitleClass}>{title}</Heading>
        {description ? (
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </div>
  )
}
