import type { CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import { AboutButton } from "@/components/Common/AboutButton"
import { AppBackdrop } from "@/components/Common/AppBackdrop"
import { Appearance } from "@/components/Common/Appearance"
import { AuthShowcase } from "@/components/Common/AuthShowcase"
import { FullscreenButton } from "@/components/Common/FullscreenButton"
import { Logo } from "@/components/Common/Logo"
import { SITE } from "@/config/site"
import "./auth-layout.css"
import { Footer } from "./Footer"

interface AuthLayoutProps {
  children: React.ReactNode
  /** No white card around the content (the sign-in page); the other auth pages keep it. */
  plain?: boolean
}

const BRAND_NAME = "Barangay Mayondon"

const delay = (ms: number) => ({ "--rise-delay": `${ms}ms` }) as CSSProperties

export function AuthLayout({ children, plain = false }: AuthLayoutProps) {
  const { t } = useTranslation()
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[5fr_4fr]">
      {/* Left panel: photo slideshow with sample forms and records (desktop only). */}
      <AuthShowcase />

      {/* Form panel: a tinted background with the same quiet shapes as the main pages; the form
          sits in a soft card, or straight on the background when `plain`. */}
      <div className="relative flex min-h-svh flex-col overflow-hidden bg-muted/50 dark:bg-background">
        <AppBackdrop />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-primary/10 blur-3xl dark:bg-sky-400/10"
        />

        <div className="absolute right-4 top-4 z-10 flex items-center gap-2 sm:right-6 sm:top-6">
          <Appearance />
          <FullscreenButton />
        </div>

        <main
          className={`relative flex flex-1 items-center justify-center px-5 pb-8 pt-20 sm:px-10 lg:pt-10 ${plain ? "min-h-[60rem] lg:min-h-[48rem]" : ""}`}
        >
          <div className="page-enter relative w-full max-w-md">
            {/* Compact brand header for small screens, where the panel is hidden */}
            <div
              className="auth-rise mb-6 flex items-center gap-3 lg:hidden"
              style={delay(0)}
            >
              <Logo variant="icon" className="size-14" asLink={false} />
              <div className="leading-tight">
                <p className="text-lg font-semibold">{BRAND_NAME}</p>
                <p className="text-sm text-muted-foreground">{SITE.location}</p>
              </div>
            </div>

            <div className="auth-rise -mt-3 mb-4 lg:hidden" style={delay(40)}>
              <AboutButton className="-ml-4 text-brand hover:bg-brand/10" />
            </div>

            {plain ? (
              <>
                {children}
                {/* Under the sign-in form but outside the centring (absolute), so the form keeps its
                    place. <main> has a minimum height (above) so these fit before the footer. */}
                <div
                  className="auth-rise absolute inset-x-0 top-full mt-8 flex flex-col items-center gap-4"
                  style={delay(300)}
                  data-testid="auth-notes"
                >
                  <div className="h-px w-full bg-border" />
                  <p className="text-center text-xs leading-relaxed text-muted-foreground">
                    {t("login.accessNote")}
                  </p>
                  <p
                    data-testid="auth-credit"
                    className="w-full rounded-xl border bg-card px-4 py-3 text-center text-[11px] leading-relaxed text-muted-foreground shadow-sm"
                  >
                    {t("login.developedBy")}
                  </p>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border bg-card p-7 shadow-xl shadow-primary/5 transition-shadow duration-300 hover:shadow-2xl hover:shadow-primary/15 sm:p-9">
                {children}
              </div>
            )}
          </div>
        </main>

        <div className="relative px-4 pb-2 sm:px-6">
          <Footer variant="auth" />
        </div>
      </div>
    </div>
  )
}
