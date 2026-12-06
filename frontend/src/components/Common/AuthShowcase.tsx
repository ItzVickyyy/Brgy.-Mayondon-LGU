import {
  ChevronLeft,
  ChevronRight,
  DatabaseBackup,
  FileText,
  IdCard,
  type LucideIcon,
  Pause,
  Play,
  Users,
} from "lucide-react"
import { type CSSProperties, useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { AboutButton } from "@/components/Common/AboutButton"
import { AuthRecordsTable } from "@/components/Common/AuthRecordsTable"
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
  { id: "jobseeker", src: `${FORMS}/jobseeker-0.png` },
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
    jobseeker: t("login.showcase.docs.jobseeker"),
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

const ABOUT_ITEMS: {
  id: "records" | "issuance" | "ids" | "office"
  icon: LucideIcon
}[] = [
  { id: "records", icon: Users },
  { id: "issuance", icon: FileText },
  { id: "ids", icon: IdCard },
  { id: "office", icon: DatabaseBackup },
]

/** What the system does, in four short cards. */
function AboutCards() {
  const { t } = useTranslation()
  const words = {
    records: {
      title: t("login.showcase.about.records.title"),
      text: t("login.showcase.about.records.text"),
    },
    issuance: {
      title: t("login.showcase.about.issuance.title"),
      text: t("login.showcase.about.issuance.text"),
    },
    ids: {
      title: t("login.showcase.about.ids.title"),
      text: t("login.showcase.about.ids.text"),
    },
    office: {
      title: t("login.showcase.about.office.title"),
      text: t("login.showcase.about.office.text"),
    },
  }
  return (
    <div className="showcase-about">
      {ABOUT_ITEMS.map(({ id, icon: Icon }, i) => (
        <div
          key={id}
          className="showcase-about-card"
          style={{ "--i": i } as CSSProperties}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15">
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{words[id].title}</p>
            <p className="showcase-about-text mt-0.5 text-xs leading-snug text-white/70">
              {words[id].text}
            </p>
          </div>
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
  const [focused, setFocused] = useState(false)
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
      id: "about",
      title: t("login.showcase.slides.about.title"),
      text: t("login.showcase.slides.about.text"),
      caption: t("login.showcase.slides.about.caption"),
      art: <AboutCards />,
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
      art: (
        <div className="showcase-win-wrap">
          <AuthRecordsTable />
        </div>
      ),
    },
  ]
  const count = slides.length

  const go = useCallback(
    (to: number) => setIndex(((to % count) + count) % count),
    [count],
  )

  useEffect(() => {
    if (paused || hovering || focused || reduceMotion) return
    const id = window.setTimeout(() => go(index + 1), SLIDE_MS)
    return () => window.clearTimeout(id)
  }, [index, paused, hovering, focused, reduceMotion, go])

  const current = slides[index]

  return (
    <aside
      aria-label={t("login.showcase.region")}
      className="showcase relative hidden overflow-hidden text-white lg:block"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFocused(false)
      }}
    >
      {slides.map((s, i) => (
        <div
          key={s.id}
          aria-hidden={i !== index}
          data-slide={s.id}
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
            <h2
              className={cn(
                "showcase-title",
                s.id === "about" && "showcase-title-long",
              )}
            >
              {s.title}
            </h2>
            <p className="showcase-text">{s.text}</p>
            {s.id === "records" ? (
              <p className="absolute top-full left-0 mt-3 text-[0.7rem] text-white/55">
                {t("login.showcase.samplesNote")}
              </p>
            ) : null}
            <AboutButton className="mt-6 bg-white text-[var(--sc-ink)] shadow-lg hover:bg-white/90" />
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
