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

type Field = { x: number; y: number; text: string; w?: number }

/** A pre-printed form with sample text laid over it. Positions are percentages of the page, and
 * the text size follows the width of the card (container query units), so it scales with it. */
function FormMock({
  src,
  fields,
  className,
  style,
}: {
  src: string
  fields: Field[]
  className?: string
  style?: CSSProperties
}) {
  return (
    <div
      aria-hidden="true"
      className={cn("showcase-doc", className)}
      style={style}
    >
      <img src={src} alt="" draggable={false} loading="lazy" />
      {fields.map((f) => (
        <span
          key={`${f.x}-${f.y}`}
          className="showcase-field"
          style={{
            left: `${f.x}%`,
            top: `${f.y}%`,
            width: f.w ? `${f.w}%` : undefined,
          }}
        >
          {f.text}
        </span>
      ))}
    </div>
  )
}

/** `c` is the vertical center of the printed row, in percent of the page height. */
const at = (x: number, c: number, text: string): Field => ({
  x,
  y: c - 0.8,
  text,
})

const CLEARANCE: Field[] = [
  at(68, 26.9, "December 5, 2026"),
  at(22, 39.5, "MARIA CRISTINA R. DELA CRUZ"),
  at(22, 41.5, "Purok 3, Mayondon, Los Baños, Laguna"),
  at(22, 43.5, "34 years old"),
  at(22, 45.5, "March 14, 1992"),
  at(22, 47.5, "Los Baños, Laguna"),
  at(22, 49.5, "Married"),
  at(22, 53.6, "Local employment"),
  at(22, 57.6, "No derogatory record"),
]

const INDIGENCY: Field[] = [
  at(68, 29.2, "December 5, 2026"),
  at(22, 44.1, "JUAN MIGUEL B. VILLANUEVA"),
  at(22, 46.6, "Purok 5, Mayondon, Los Baños"),
  at(22, 49.1, "58 years old"),
  at(22, 61.4, "Medical assistance"),
]

const UTILITY: Field[] = [
  at(68, 30.9, "December 5, 2026"),
  at(34, 48, "ROBERTO S. MACARAEG"),
  at(34, 50.5, "Purok 1, Mayondon"),
  at(34, 57.7, "Along Brgy. Road, Purok 1"),
]

const FRANCHISE: Field[] = [
  at(68, 28.8, "December 5, 2026"),
  at(34, 42.8, "ANGELICA MAE D. BAUTISTA"),
  at(34, 45.3, "Purok 2, Mayondon"),
  at(34, 47.7, "MAYONDON TODA"),
  at(34, 52.1, "Honda TMX 155"),
  at(34, 54.6, "Sidecar"),
  at(34, 59.5, "Red"),
]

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
      id: "clearance",
      title: t("login.showcase.slides.clearance.title"),
      text: t("login.showcase.slides.clearance.text"),
      caption: t("login.showcase.slides.clearance.caption"),
      art: (
        <>
          <FormMock
            src={`${FORMS}/indigency-0.png`}
            fields={INDIGENCY}
            className="showcase-doc-back"
          />
          <FormMock
            src={`${FORMS}/clearance-0.png`}
            fields={CLEARANCE}
            className="showcase-doc-front"
          />
        </>
      ),
    },
    {
      id: "records",
      title: t("login.showcase.slides.records.title"),
      text: t("login.showcase.slides.records.text"),
      caption: t("login.showcase.slides.records.caption"),
      art: <RecordCards />,
    },
    {
      id: "certs",
      title: t("login.showcase.slides.certs.title"),
      text: t("login.showcase.slides.certs.text"),
      caption: t("login.showcase.slides.certs.caption"),
      art: (
        <>
          <FormMock
            src={`${FORMS}/residency-0.png`}
            fields={[]}
            className="showcase-fan showcase-fan-1"
          />
          <FormMock
            src={`${FORMS}/franchise-0.png`}
            fields={FRANCHISE}
            className="showcase-fan showcase-fan-2"
          />
          <FormMock
            src={`${FORMS}/utility-0.png`}
            fields={UTILITY}
            className="showcase-fan showcase-fan-3"
          />
        </>
      ),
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
            {s.art ? (
              <p className="mt-3 text-[0.7rem] text-white/55">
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

      <div aria-hidden="true" className="showcase-strip" />
    </aside>
  )
}
