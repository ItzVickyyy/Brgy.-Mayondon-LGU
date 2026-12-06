import { zodResolver } from "@hookform/resolvers/zod"
import {
  createFileRoute,
  Link as RouterLink,
  redirect,
} from "@tanstack/react-router"
import type { TFunction } from "i18next"
import { Lock, Mail, ShieldCheck } from "lucide-react"
import { type CSSProperties, useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { z } from "zod"

import type { Body_login_login_access_token as AccessToken } from "@/client"
import { AuthLayout } from "@/components/Common/AuthLayout"
import { MfaStep } from "@/components/TwoFactor/MfaStep"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingButton } from "@/components/ui/loading-button"
import { PasswordInput } from "@/components/ui/password-input"
import { pageTitle } from "@/config/site"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { clearRemembered, loadRemembered } from "@/lib/rememberLogin"
import { readSignOutNotice, SIGN_OUT_TOAST_ID } from "@/lib/signOutNotice"

type FormData = { username: string; password: string }

/** Staggers the entrance of each block (see auth-layout.css). */
const delay = (ms: number) => ({ "--rise-delay": `${ms}ms` }) as CSSProperties

const iconClass =
  "pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-hover:text-foreground group-focus-within:text-brand"

/**
 * The sentence shown above the form when signing in failed. It reads what the server really
 * answered (an Axios error: `response.status` and `response.data.detail`); the plain English
 * detail is never shown as it is.
 */
function getLoginErrorMessage(error: unknown, t: TFunction): string {
  const candidate = error as {
    response?: { status?: unknown; data?: { detail?: unknown } }
    body?: { detail?: unknown }
    status?: unknown
  } | null
  const status = candidate?.response?.status ?? candidate?.status
  const detail = candidate?.response?.data?.detail ?? candidate?.body?.detail
  const normalized = typeof detail === "string" ? detail.toLowerCase() : ""

  // No answer at all: the office computer is off, still starting, or not reachable.
  if (!candidate?.response && status === undefined) {
    return t("login.errorNetwork")
  }
  if (status === 429 || normalized.includes("too many")) {
    return t("login.errorThrottled")
  }
  if (normalized.includes("inactive")) {
    return t("login.errorInactive")
  }
  if (
    status === 401 ||
    normalized.includes("incorrect") ||
    normalized.includes("invalid credentials") ||
    normalized.includes("wrong password")
  ) {
    return t("login.errorIncorrect")
  }
  return t("login.errorGeneric")
}

export const Route = createFileRoute("/login")({
  component: Login,
  beforeLoad: async () => {
    if (isLoggedIn()) {
      throw redirect({
        to: "/",
      })
    }
  },
  head: () => ({
    meta: [
      {
        title: pageTitle("Log In"),
      },
    ],
  }),
})

function Login() {
  const { t } = useTranslation()
  const { loginMutation } = useAuth()
  const [mfaToken, setMfaToken] = useState<string | null>(null)
  // "Remember my password for today": ticked again automatically when a copy saved earlier today
  // was found (decision 155).
  const [remember, setRemember] = useState(false)
  const formSchema = useMemo(
    () =>
      z.object({
        username: z.email({ message: t("login.invalidEmail") }),
        password: z
          .string()
          .min(1, { message: t("login.passwordRequired") })
          .min(8, { message: t("login.passwordTooShort") }),
      }) satisfies z.ZodType<AccessToken>,
    [t],
  )
  const loginErrorMessage = loginMutation.error
    ? getLoginErrorMessage(loginMutation.error, t)
    : null
  const passwordChangedNotice =
    new URLSearchParams(window.location.search).get("passwordChanged") === "1"
  // Why the person was signed out (idle, or the same account elsewhere): a toast that stays until
  // it is closed or they sign in again. The address stays plain /login.
  useEffect(() => {
    const reason = readSignOutNotice()
    if (!reason) return
    toast.info(
      t(reason === "idle" ? "login.idleSignedOut" : "login.signedInElsewhere"),
      {
        id: SIGN_OUT_TOAST_ID,
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      },
    )
  }, [t])
  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onSubmit",
    criteriaMode: "all",
    defaultValues: {
      username: "",
      password: "",
    },
  })

  // Fill the form from today's saved copy. A copy from an earlier day is deleted by the loader, so
  // the next day starts with an empty form and an unticked box.
  useEffect(() => {
    let cancelled = false
    void loadRemembered().then((saved) => {
      if (cancelled || !saved) return
      form.reset({ username: saved.email, password: saved.password })
      setRemember(true)
    })
    return () => {
      cancelled = true
    }
  }, [form])

  const onSubmit = (data: FormData) => {
    if (loginMutation.isPending) return
    loginMutation.mutate(
      { ...data, remember },
      {
        onSuccess: (result) => setMfaToken(result.mfaToken),
      },
    )
  }

  if (mfaToken) {
    return (
      <AuthLayout plain>
        <MfaStep
          mfaToken={mfaToken}
          onExpired={() => {
            setMfaToken(null)
            loginMutation.reset()
          }}
        />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout plain>
      <Form {...form}>
        <form
          noValidate
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-6"
        >
          <div
            className="auth-rise relative flex flex-col gap-1 text-center"
            style={delay(60)}
          >
            {/* Above the title, out of the layout (absolute) so the form keeps its place; the small
                screens already show the brand header here. */}
            <span
              aria-hidden="true"
              className="absolute bottom-full left-1/2 mb-4 hidden size-12 -translate-x-1/2 items-center justify-center rounded-2xl bg-brand/10 text-brand ring-1 ring-brand/20 lg:flex"
            >
              <ShieldCheck className="size-6" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("login.title")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("login.subtitle")}
            </p>
          </div>

          {passwordChangedNotice ? (
            <p
              role="status"
              className="animate-in fade-in-0 rounded-md border border-brand/20 bg-brand/10 px-3 py-2 text-sm text-foreground duration-200"
            >
              {t("login.passwordChanged")}
            </p>
          ) : null}

          {loginErrorMessage ? (
            <p
              role="alert"
              className="animate-in fade-in-0 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive duration-200"
            >
              {loginErrorMessage}
            </p>
          ) : null}

          <div className="grid gap-5">
            <FormField
              control={form.control}
              name="username"
              render={({ field }) => (
                <FormItem className="auth-rise relative" style={delay(120)}>
                  <FormLabel>{t("login.emailLabel")}</FormLabel>
                  <div className="group relative">
                    <Mail aria-hidden="true" className={iconClass} />
                    <FormControl>
                      <Input
                        data-testid="email-input"
                        placeholder={t("login.emailPlaceholder")}
                        type="email"
                        autoComplete="username"
                        className="h-11 bg-background pl-10 hover:border-ring/50"
                        {...field}
                      />
                    </FormControl>
                  </div>
                  <FormMessage className="absolute top-full left-0 mt-0.5 min-h-0 text-xs leading-4" />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem className="auth-rise relative" style={delay(180)}>
                  <FormLabel>{t("login.passwordLabel")}</FormLabel>
                  <div className="group relative">
                    <Lock aria-hidden="true" className={iconClass} />
                    <FormControl>
                      <PasswordInput
                        data-testid="password-input"
                        placeholder={t("login.passwordPlaceholder")}
                        autoComplete="current-password"
                        className="h-11 bg-background pl-10"
                        {...field}
                      />
                    </FormControl>
                  </div>
                  <FormMessage className="absolute top-full left-0 mt-0.5 min-h-0 text-xs leading-4" />
                </FormItem>
              )}
            />

            {/* Under the password box: "Remember password" on the left, "Forgot password?" on the right. */}
            <div
              className="auth-rise flex items-center justify-between gap-3"
              style={delay(210)}
            >
              <div className="flex items-center gap-2">
                <Checkbox
                  id="remember-today"
                  data-testid="remember-today"
                  checked={remember}
                  onCheckedChange={(value) => {
                    const next = value === true
                    setRemember(next)
                    if (!next) void clearRemembered()
                  }}
                />
                <Label
                  htmlFor="remember-today"
                  className="cursor-pointer text-sm font-normal"
                >
                  {t("login.rememberToday")}
                </Label>
              </div>
              <RouterLink
                to="/recover-password"
                className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
              >
                {t("login.forgotPassword")}
              </RouterLink>
            </div>

            <LoadingButton
              type="submit"
              className="auth-rise auth-cta h-11 w-full hover:shadow-md"
              style={delay(240)}
              loading={loginMutation.isPending}
            >
              {t("login.submit")}
            </LoadingButton>
          </div>
        </form>
      </Form>
    </AuthLayout>
  )
}
