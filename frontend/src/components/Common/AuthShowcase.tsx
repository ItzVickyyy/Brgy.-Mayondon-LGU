import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"
import { type CSSProperties, useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { AboutButton } from "@/components/Common/AboutButton"
import { SITE } from "@/config/site"
import { cn } from "@/lib/utils"
import "./auth-showcase.css"

const SLIDE_MS = 7000
const HALL = "/assets/images/barangay-hall.png"
const FORMS = "/assets/print-forms"

/* Everything shown below is made up for illustration. No real resident. */

const DOCS = [
  { id: "clearance", src: `${FORMS}/clearance-0.png` },
  { id: "indigency", src: `${FORMS}/indigency-0.png` },
  { id: "residency", src: `${FORMS}/residency-0.png` },
  { id: "utility", src: `${FORMS}/utility-0.png` },
  { id: "franchise", src: `${FORMS}/franchise-0.png` },
] as const

/** The blank pre-printed forms, stacked. Clicking any form brings the next one (or the one
 * clicked) to the front, and after the last one it starts again. */
function DocStack() {
  const { t } = useTranslation()
  const [front, setFront] = useState(0)
  const n = DOCS.length
  const names = {
    clearance: t("login.showcase.docs.clearance"),
    indigency: t("login.showcase.docs.indigency"),
    residency: t("login.showcase.docs.residency"),
    utility: t("login.showcase.docs.utility"),
    franchise: t("login.showcase.docs.franchise"),
  }
  return (
    <div className="showcase-stack">
      {DOCS.map((d, i) => {
        const depth = (i - front + n) % n
        return (
          <button
            key={d.id}
            type="button"
            data-testid={`showcase-doc-${d.id}`}
            tabIndex={depth === 0 ? 0 : -1}
            aria-label={
              depth === 0
                ? t("login.showcase.nextDoc", { name: names[d.id] })
                : t("login.showcase.showDoc", { name: names[d.id] })
            }
            onClick={() => setFront(depth === 0 ? (front + 1) % n : i)}
            className="showcase-doc"
            style={{ "--d": depth, zIndex: n - depth } as CSSProperties}
          >
            <img src={d.src} alt="" draggable={false} loading="lazy" />
          </button>
        )
      })}
      <p aria-live="polite" className="showcase-doc-hint">
        {front + 1} / {n} · {names[DOCS[front].id]}
        <span className="block text-white/55">
          {t("login.showcase.clickHint")}
        </span>
      </p>
    </div>
  )
}

/** A small drawn portrait (not a photo of anyone), in warm Filipino skin tones. */
function Avatar({
  skin,
  hair,
  shirt,
}: {
  skin: string
  hair: string
  shirt: string
}) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <rect width="64" height="64" fill="oklch(0.92 0.02 250)" />
      <path d="M8 64c2-14 12-20 24-20s22 6 24 20z" fill={shirt} />
      <rect x="27" y="36" width="10" height="11" rx="4" fill={skin} />
      <ellipse cx="32" cy="27" rx="12" ry="14" fill={skin} />
      <path
        d="M19 26c-1-12 7-17 14-17 8 0 14 5 12 17-2-6-6-9-13-9s-11 3-13 9z"
        fill={hair}
      />
    </svg>
  )
}

const RESIDENTS = [
  {
    name: "Maria Cristina R. Dela Cruz",
    meta: "34 · Purok 3",
    tag: "Clearance",
    skin: "oklch(0.72 0.07 60)",
    hair: "oklch(0.2 0.01 60)",
    shirt: "oklch(0.55 0.12 20)",
  },
  {
    name: "Juan Miguel B. Villanueva",
    meta: "58 · Purok 5",
    tag: "Indigency",
    skin: "oklch(0.66 0.07 55)",
    hair: "oklch(0.25 0 0)",
    shirt: "oklch(0.45 0.09 250)",
  },
  {
    name: "Angelica Mae D. Bautista",
    meta: "27 · Purok 2",
    tag: "Franchise",
    skin: "oklch(0.76 0.06 65)",
    hair: "oklch(0.18 0.01 60)",
    shirt: "oklch(0.6 0.1 150)",
  },
  {
    name: "Roberto S. Macaraeg",
    meta: "46 · Purok 1",
    tag: "Utility",
    skin: "oklch(0.62 0.07 52)",
    hair: "oklch(0.22 0 0)",
    shirt: "oklch(0.4 0.02 250)",
  },
  {
    name: "Lorna P. Dimaculangan",
    meta: "63 · Purok 4",
    tag: "Residency",
    skin: "oklch(0.7 0.06 62)",
    hair: "oklch(0.55 0 0)",
    shirt: "oklch(0.58 0.12 330)",
  },
  {
    name: "Jose Marlon T. Magsaysay",
    meta: "21 · Purok 6",
    tag: "Jobseeker",
    skin: "oklch(0.68 0.07 58)",
    hair: "oklch(0.2 0 0)",
    shirt: "oklch(0.5 0.1 200)",
  },
]

function RecordCards() {
  return (
    <div aria-hidden="true" className="showcase-records">
      {RESIDENTS.map((r, i) => (
        <div
          key={r.name}
          className="showcase-record"
          style={{ "--i": i } as CSSProperties}
        >
          <div className="size-11 shrink-0 overflow-hidden rounded-full ring-2 ring-white/40">
            <Avatar skin={r.skin} hair={r.hair} shirt={r.shirt} />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[0.8rem] font-semibold">{r.name}</p>
            <p className="text-[0.7rem] text-white/65">{r.meta}</p>
          </div>
          <span className="ml-auto shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[0.65rem] font-medium">
            {r.tag}
          </span>
        </div>
      ))}
    </div>
  )
}

export function AuthShowcase() {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hovering, setHovering] = useState(false)
  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

  const slides = [
    {
      id: "hall",
      title: t("login.showcase.slides.hall.title"),
      text: t("login.showcase.slides.hall.text"),
      caption: t("login.showcase.slides.hall.caption"),
      art: null,
    },
    {
      id: "documents",
      title: t("login.showcase.slides.documents.title"),
      text: t("login.showcase.slides.documents.text"),
      caption: t("login.showcase.slides.documents.caption"),
      art: <DocStack />,
    },
    {
      id: "records",
      title: t("login.showcase.slides.records.title"),
      text: t("login.showcase.slides.records.text"),
      caption: t("login.showcase.slides.records.caption"),
      art: <RecordCards />,
    },
  ]
  const count = slides.length

  const go = useCallback(
    (to: number) => setIndex(((to % count) + count) % count),
    [count],
  )

  useEffect(() => {
    if (paused || hovering || reduceMotion) return
    const id = window.setTimeout(() => go(index + 1), SLIDE_MS)
    return () => window.clearTimeout(id)
  }, [index, paused, hovering, reduceMotion, go])

  const current = slides[index]

  return (
    <aside
      aria-label={t("login.showcase.region")}
      className="showcase relative hidden overflow-hidden bg-[oklch(0.2_0.06_258)] text-white lg:block"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
    >
      {slides.map((s, i) => (
        <div
          key={s.id}
          aria-hidden={i !== index}
          className={cn("showcase-slide", i === index && "is-active")}
        >
          <img
            src={HALL}
            alt=""
            draggable={false}
            className={cn(
              "showcase-photo",
              s.id !== "hall" && "showcase-photo-dim",
            )}
          />
          <div className="showcase-shade" />
          {s.art ? <div className="showcase-art">{s.art}</div> : null}
          <div className="showcase-copy">
            <p className="showcase-badge">{t("login.showcase.badge")}</p>
            <h2 className="showcase-title">{s.title}</h2>
            <p className="showcase-text">{s.text}</p>
            {s.id === "records" ? (
              <p className="absolute top-full left-0 mt-3 text-[0.7rem] text-white/55">
                {t("login.showcase.samplesNote")}
              </p>
            ) : null}
            <AboutButton className="mt-6 bg-white text-[oklch(0.25_0.07_258)] shadow-lg hover:bg-white/90" />
          </div>
        </div>
      ))}

      {/* Header: seal and office name, as on the reference. */}
      <div className="showcase-head">
        <img
          src={SITE.logo ?? undefined}
          alt=""
          className="size-14 rounded-full bg-white/95 object-contain p-0.5 shadow-lg"
        />
        <div className="leading-tight">
          <p className="text-[0.65rem] tracking-wide text-white/80 uppercase">
            {t("login.showcase.agency1")}
          </p>
          <p className="text-sm font-bold tracking-wide uppercase">
            {t("login.showcase.agency2")}
          </p>
          <p className="text-[0.65rem] tracking-wide text-white/80 uppercase">
            {t("login.showcase.agency3")}
          </p>
        </div>
      </div>

      {/* Caption bar: caption, slide dashes, previous and next. */}
      <div className="showcase-bar">
        <p aria-live="polite" className="truncate text-xs text-white/90">
          {current.caption}
        </p>
        <div className="ml-auto flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={t("login.showcase.goTo", { n: i + 1 })}
                aria-current={i === index}
                onClick={() => go(i)}
                className="group flex h-6 w-6 items-center justify-center focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "h-[3px] rounded-full bg-white/35 transition-all duration-300 group-hover:bg-white/60 group-focus-visible:ring-2 group-focus-visible:ring-white",
                    i === index ? "w-7 bg-white" : "w-4",
                  )}
                />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label={t(
              paused ? "login.showcase.play" : "login.showcase.pause",
            )}
            onClick={() => setPaused((p) => !p)}
            className="showcase-round"
          >
            {paused ? (
              <Play aria-hidden="true" className="size-3.5" />
            ) : (
              <Pause aria-hidden="true" className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label={t("login.showcase.prev")}
            onClick={() => go(index - 1)}
            className="showcase-round"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          <button
            type="button"
            aria-label={t("login.showcase.next")}
            onClick={() => go(index + 1)}
            className="showcase-round"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
    </aside>
  )
}
