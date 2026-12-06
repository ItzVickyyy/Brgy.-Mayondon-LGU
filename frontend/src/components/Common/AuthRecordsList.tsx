import { ChevronDown } from "lucide-react"
import { type CSSProperties, useState } from "react"
import { useTranslation } from "react-i18next"
import { civilStatusLabel, sexLabel } from "@/lib/residentLabels"
import { formatBusinessDate } from "@/lib/residents"
import { cn } from "@/lib/utils"
import {
  SAMPLE_RESIDENTS,
  type SampleResident,
  sampleAddress,
  sampleAge,
} from "./auth-records-sample"

/* Drawn portraits (not photos of anyone), colours picked by row so each card differs. */
const LOOKS = [
  {
    skin: "oklch(0.72 0.07 60)",
    hair: "oklch(0.2 0.01 60)",
    shirt: "oklch(0.55 0.12 20)",
  },
  {
    skin: "oklch(0.66 0.07 55)",
    hair: "oklch(0.25 0 0)",
    shirt: "oklch(0.45 0.09 250)",
  },
  {
    skin: "oklch(0.76 0.06 65)",
    hair: "oklch(0.18 0.01 60)",
    shirt: "oklch(0.6 0.1 150)",
  },
  {
    skin: "oklch(0.62 0.07 52)",
    hair: "oklch(0.22 0 0)",
    shirt: "oklch(0.4 0.02 250)",
  },
  {
    skin: "oklch(0.7 0.06 62)",
    hair: "oklch(0.55 0 0)",
    shirt: "oklch(0.58 0.12 330)",
  },
  {
    skin: "oklch(0.68 0.07 58)",
    hair: "oklch(0.2 0 0)",
    shirt: "oklch(0.5 0.1 200)",
  },
] as const

function Avatar({ look }: { look: (typeof LOOKS)[number] }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <rect width="64" height="64" fill="oklch(0.92 0.02 250)" />
      <path d="M8 64c2-14 12-20 24-20s22 6 24 20z" fill={look.shirt} />
      <rect x="27" y="36" width="10" height="11" rx="4" fill={look.skin} />
      <ellipse cx="32" cy="27" rx="12" ry="14" fill={look.skin} />
      <path
        d="M19 26c-1-12 7-17 14-17 8 0 14 5 12 17-2-6-6-9-13-9s-11 3-13 9z"
        fill={look.hair}
      />
    </svg>
  )
}

const nameOf = (r: SampleResident) => `${r.first} ${r.middle} ${r.last}`

/** The sign-in page's Records slide: a scrollable list of resident cards on made-up rows.
 * Scroll it; click a card to open its details, click again to close. */
export function AuthRecordsList() {
  const { t } = useTranslation()
  const [open, setOpen] = useState<number | null>(null)

  return (
    <section
      data-testid="showcase-records"
      aria-label={t("records.list.title")}
      className="showcase-records"
    >
      <ul
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable list must be reachable by keyboard
        tabIndex={0}
        aria-label={t("login.showcase.records.listLabel")}
        className="showcase-records-scroll"
      >
        {SAMPLE_RESIDENTS.map((r, i) => {
          const isOpen = open === r.id
          return (
            <li
              key={r.id}
              className="showcase-record"
              data-open={isOpen}
              style={{ "--i": Math.min(i, 6) } as CSSProperties}
            >
              <button
                type="button"
                data-testid={`showcase-record-${r.id}`}
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : r.id)}
                className="showcase-record-btn"
              >
                <span className="size-11 shrink-0 overflow-hidden rounded-full ring-2 ring-white/40">
                  <Avatar look={LOOKS[i % LOOKS.length]} />
                </span>
                <span className="min-w-0 flex-1 text-left leading-tight">
                  <span className="block truncate text-[0.8rem] font-semibold">
                    {nameOf(r)}
                  </span>
                  <span className="block text-[0.7rem] text-white/65">
                    {t("records.ageYears", { age: sampleAge(r.birthdate) })} ·
                    Purok {r.purok}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-white/70 transition-transform",
                    isOpen && "rotate-180",
                  )}
                />
              </button>
              {isOpen ? (
                <dl className="showcase-record-more">
                  {[
                    [t("records.ids.columns.idNumber"), r.idNumber],
                    [t("records.list.columns.address"), sampleAddress(r)],
                    [
                      t("records.list.columns.birthdate"),
                      formatBusinessDate(r.birthdate),
                    ],
                    [t("records.list.columns.sex"), sexLabel(r.sex, t)],
                    [
                      t("records.list.columns.civilStatus"),
                      civilStatusLabel(r.civilStatus, t),
                    ],
                    [t("records.list.columns.occupation"), r.occupation],
                  ].map(([term, value]) => (
                    <div key={term}>
                      <dt className="text-[0.62rem] tracking-wide text-white/55 uppercase">
                        {term}
                      </dt>
                      <dd className="text-xs font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
