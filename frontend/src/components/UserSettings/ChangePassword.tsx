import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { useMemo } from "react"
import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { z } from "zod"

import { LoginService, type UpdatePassword, UsersService } from "@/client"
import { PasswordStrengthMeter } from "@/components/Common/PasswordStrengthMeter"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { LoadingButton } from "@/components/ui/loading-button"
import { PasswordInput } from "@/components/ui/password-input"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { formatLocaleDate } from "@/lib/locale"
import { clearRemembered } from "@/lib/rememberLogin"
import { handleError } from "@/utils"

const buildSchema = (t: TFunction, askCurrent: boolean) =>
  z
    .object({
      current_password: askCurrent
        ? z
            .string()
            .min(1, { message: t("password.validation.required") })
            .min(8, { message: t("password.validation.currentMin") })
        : z.string(),
      new_password: z
        .string()
        .min(1, { message: t("password.validation.required") })
        .min(8, { message: t("password.validation.newMin") }),
      confirm_password: z
        .string()
        .min(1, { message: t("password.validation.confirmRequired") }),
    })
    .refine((data) => data.new_password === data.confirm_password, {
      message: t("password.validation.mismatch"),
      path: ["confirm_password"],
    })

type FormData = z.infer<ReturnType<typeof buildSchema>>

const ChangePassword = ({
  forced = false,
  expired = false,
}: {
  forced?: boolean
  /** The forced change is because the password is older than 3 months, not temporary. */
  expired?: boolean
}) => {
  const { t } = useTranslation()
  const { user } = useAuth()
  // The first change of a temporary password: the person has just typed it to sign in.
  const askCurrent = !forced || expired
  const expiresOn = user?.password_expires_at
    ? formatLocaleDate(new Date(user.password_expires_at), {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "Asia/Manila",
      })
    : null
  const formSchema = useMemo(() => buildSchema(t, askCurrent), [t, askCurrent])
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onSubmit",
    criteriaMode: "all",
    defaultValues: {
      current_password: "",
      new_password: "",
      confirm_password: "",
    },
  })

  // The old token stops working with the old password, so sign in again with the
  // new one. If that is not possible (two-factor, network), use the sign-in page.
  const signInAgain = async (password: string) => {
    try {
      if (!user) return false
      const { data } = await LoginService.loginAccessToken({
        body: { username: user.email, password },
      })
      if (!data.access_token) return false
      localStorage.setItem("access_token", data.access_token)
      return true
    } catch {
      return false
    }
  }

  const newPassword = useWatch({ control: form.control, name: "new_password" })

  const mutation = useMutation({
    mutationFn: async (data: UpdatePassword) => {
      await UsersService.updatePasswordMe({ body: data })
      // The password saved by "Remember my password for today" is now wrong.
      await clearRemembered()
      return forced ? signInAgain(data.new_password) : false
    },
    onSuccess: (signedIn) => {
      if (forced) {
        if (signedIn) {
          window.location.assign("/")
          return
        }
        localStorage.removeItem("access_token")
        window.location.assign("/login?passwordChanged=1")
        return
      }
      showSuccessToast(t("common.toast.passwordUpdated"))
      form.reset()
    },
    onError: handleError.bind(showErrorToast),
  })

  const onSubmit = async (data: FormData) => {
    mutation.mutate({
      new_password: data.new_password,
      current_password: askCurrent ? data.current_password : null,
    })
  }

  return (
    <div className="max-w-md">
      {forced ? (
        <div className="mb-6 space-y-2 text-center">
          <h1 className="text-2xl font-bold tracking-tight">
            {t(
              expired
                ? "password.forced.expiredTitle"
                : "password.forced.title",
            )}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t(
              expired
                ? "password.forced.expiredDescription"
                : "password.forced.description",
            )}
          </p>
        </div>
      ) : (
        <>
          <h3 className="pt-4 text-lg font-semibold">
            {t("password.changeTitle")}
          </h3>
          <p
            data-testid="password-expiry-note"
            className="mb-4 mt-1 text-sm text-muted-foreground"
          >
            {expiresOn
              ? t("password.expiryNote", { date: expiresOn })
              : t("password.expiryRule")}
          </p>
        </>
      )}
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          {askCurrent && (
            <FormField
              control={form.control}
              name="current_password"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>{t("password.current")}</FormLabel>
                  <FormControl>
                    <PasswordInput
                      data-testid="current-password-input"
                      placeholder="••••••••"
                      aria-invalid={fieldState.invalid}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <FormField
            control={form.control}
            name="new_password"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>{t("password.new")}</FormLabel>
                <FormControl>
                  <PasswordInput
                    data-testid="new-password-input"
                    placeholder="••••••••"
                    aria-invalid={fieldState.invalid}
                    {...field}
                  />
                </FormControl>
                <PasswordStrengthMeter password={newPassword} />
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="confirm_password"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>{t("password.confirm")}</FormLabel>
                <FormControl>
                  <PasswordInput
                    data-testid="confirm-password-input"
                    placeholder="••••••••"
                    aria-invalid={fieldState.invalid}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <LoadingButton
            type="submit"
            loading={mutation.isPending}
            className={forced ? "w-full" : "self-start"}
          >
            {t("password.update")}
          </LoadingButton>
        </form>
      </Form>
    </div>
  )
}

export default ChangePassword
