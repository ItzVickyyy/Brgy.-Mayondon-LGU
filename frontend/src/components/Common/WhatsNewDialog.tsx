import { ChevronDown, Sparkles } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { InfoDialog } from "@/components/Common/InfoDialogs"
import { Input } from "@/components/ui/input"
import {
  type ChangeKind,
  type Release,
  type ReleaseChange,
  releasesFor,
} from "@/config/releases"
import { SITE } from "@/config/site"
import useAuth from "@/hooks/useAuth"
import { useUnseenReleases } from "@/hooks/useUnseenReleases"
import { isSystemAdministrator } from "@/lib/access"
import { formatLocaleDate } from "@/lib/locale"
import { markReleaseSeen } from "@/lib/releaseSeen"
import { cn } from "@/lib/utils"

const kindClass: Record<ChangeKind, string> = {
  new: "border-emerald-600/40 text-emerald-800 dark:text-emerald-300",
  improved: "border-sky-600/40 text-sky-800 dark:text-sky-300",
  fixed: "border-amber-600/40 text-amber-800 dark:text-amber-300",
}

/** A release date is a calendar day: read it as local time so it never shifts. */
const day = (date: string) => new Date(`${date}T00:00:00`)

const longDate = (date: string) =>
  formatLocaleDate(day(date), {
    year: "numeric",
    month: "long",
    day: "numeric",
  })

function Changes({ release }: { release: Release }) {
  const { t } = useTranslation()
  if (release.changes.length === 0) {
    return (
      <p className="text-muted-foreground">{t("whatsNew.nothingForYou")}</p>
    )
  }
  return (
    <ul className="space-y-3">
      {release.changes.map((change) => (
        <li
          key={change.text}
          className="grid gap-1 sm:grid-cols-[6.5rem_1fr] sm:gap-3"
        >
          <span
            className={cn(
              "h-fit w-fit rounded-full border px-2 text-xs font-medium leading-5 sm:w-full sm:text-center",
              kindClass[change.kind],
            )}
          >
            {t(`whatsNew.kinds.${change.kind}`)}
          </span>
          <p className="min-w-0">
            <span className="font-medium">
              {t(`whatsNew.areas.${change.area}`)}
              {": "}
            </span>
            <span lang="en">{change.text}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}

function UnseenLabel() {
  const { t } = useTranslation()
  return (
    <span
      data-testid="whats-new-unseen"
      className="inline-block rounded-sm bg-brand/15 px-1.5 py-0.5 text-[11px] font-semibold text-foreground"
    >
      {t("whatsNew.unseen")}
    </span>
  )
}

function OlderRelease({
  release,
  forceOpen,
  unseen,
}: {
  release: Release
  forceOpen: boolean
  unseen: boolean
}) {
  // A release that is new to this person starts open; it can still be closed.
  const [open, setOpen] = useState(unseen)
  const panel = useId()
  const shown = forceOpen || open
  return (
    <section className="rounded-lg border" data-testid="whats-new-release">
      <h4>
        <button
          type="button"
          aria-expanded={shown}
          aria-controls={shown ? panel : undefined}
          disabled={forceOpen}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-semibold" lang="en">
              {release.headline}
            </span>
            <span className="block text-xs text-muted-foreground">
              {release.version} · {longDate(release.date)}
            </span>
            {unseen ? <UnseenLabel /> : null}
          </span>
          {forceOpen ? null : (
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0 motion-safe:transition-transform",
                shown && "rotate-180",
              )}
            />
          )}
        </button>
      </h4>
      {shown ? (
        <div id={panel} className="border-t px-3 py-3">
          <Changes release={release} />
        </div>
      ) : null}
    </section>
  )
}

/** Releases matching every typed word; only the matching changes are kept unless the release itself matches. */
function search(
  releases: Release[],
  query: string,
  labels: (change: ReleaseChange) => string,
): Release[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (text: string) => {
    const lower = text.toLowerCase()
    return words.every((word) => lower.includes(word))
  }
  return releases.flatMap((release) => {
    if (release.changes.length === 0) return []
    const title = `${release.version} ${release.headline} ${longDate(release.date)}`
    if (matches(title)) return [release]
    const changes = release.changes.filter((change) =>
      matches(`${labels(change)} ${change.text}`),
    )
    return changes.length ? [{ ...release, changes }] : []
  })
}

export function WhatsNewDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [query, setQuery] = useState("")
  const releases = releasesFor(isSystemAdministrator(user))
  // Taken as the window opens: looking marks the notes as seen, but the labels stay.
  const unseen = useUnseenReleases()
  const [wasOpen, setWasOpen] = useState(false)
  const [fresh, setFresh] = useState<string[]>([])
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setFresh(unseen.map((release) => release.version))
  }
  const userId = user?.id
  useEffect(() => {
    if (open && userId) markReleaseSeen(userId, __APP_VERSION__)
  }, [open, userId])
  const searching = query.trim() !== ""
  const found = searching
    ? search(
        releases,
        query,
        (change) =>
          `${t(`whatsNew.kinds.${change.kind}`)} ${t(`whatsNew.areas.${change.area}`)}`,
      )
    : releases

  const current = searching
    ? undefined
    : found.find((release) => release.version === __APP_VERSION__)
  // Older releases with nothing for this person are not listed.
  const others = found.filter(
    (release) => release !== current && release.changes.length > 0,
  )
  const months = new Map<string, Release[]>()
  for (const release of others) {
    const month = formatLocaleDate(day(release.date), {
      year: "numeric",
      month: "long",
    })
    months.set(month, [...(months.get(month) ?? []), release])
  }

  return (
    <InfoDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("")
        onOpenChange(next)
      }}
      icon={Sparkles}
      title={t("userMenu.whatsNew")}
      description={SITE.systemName}
      headerExtra={
        <Input
          type="search"
          data-testid="whats-new-search"
          aria-label={t("whatsNew.search")}
          placeholder={t("whatsNew.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      }
    >
      <div className="space-y-5" data-testid="whats-new-list">
        {fresh.length > 0 && !searching ? (
          <p className="text-xs text-muted-foreground">
            {t("whatsNew.unseenHint")}
          </p>
        ) : null}
        {current ? (
          <section
            className="rounded-lg border border-brand/40 p-4"
            data-testid="whats-new-current"
          >
            <p className="mb-1 text-xs font-medium text-brand">
              {t("whatsNew.current")}
            </p>
            {fresh.includes(current.version) ? <UnseenLabel /> : null}
            <h3 className="text-base font-semibold" lang="en">
              {current.headline}
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              {current.version} · {longDate(current.date)}
            </p>
            <Changes release={current} />
          </section>
        ) : null}
        {[...months].map(([month, list]) => (
          <div key={month} className="space-y-2">
            <h3 className="text-sm font-semibold text-brand">{month}</h3>
            {list.map((release) => (
              <OlderRelease
                key={release.version}
                release={release}
                forceOpen={searching}
                unseen={fresh.includes(release.version)}
              />
            ))}
          </div>
        ))}
        {searching && others.length === 0 ? (
          <p role="status" className="text-muted-foreground">
            {t("whatsNew.noMatch")}
          </p>
        ) : null}
      </div>
    </InfoDialog>
  )
}
