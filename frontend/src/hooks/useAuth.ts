import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"

import {
  type Body_login_login_access_token as AccessToken,
  type LoginResult,
  LoginService,
  type UserPublic,
  type UserRegister,
  UsersService,
} from "@/client"
import { endSession } from "@/lib/endSession"
import { clearCurrentUser, currentUserQueryOptions } from "@/lib/queryClient"
import { clearRemembered, saveRemembered } from "@/lib/rememberLogin"
import { holdWhileOpening, startSealReveal } from "@/lib/sealReveal"
import { startAppEarly } from "@/lib/signInPrefetch"
import { clearSignOutNotice } from "@/lib/signOutNotice"
import { handleError } from "@/utils"
import useCustomToast from "./useCustomToast"

const isLoggedIn = () => {
  return localStorage.getItem("access_token") !== null
}

const useAuth = () => {
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  // One shared answer (see lib/queryClient.ts): the route guard and every component that asks
  // "who is signed in" read the same cached /users/me for a minute.
  const { data: user, error: userError } = useQuery<UserPublic, Error>({
    ...currentUserQueryOptions,
    enabled: isLoggedIn(),
  })

  useEffect(() => {
    if (!userError || !("status" in userError)) return

    const status = userError.status
    if (status === 401 || status === 403) {
      localStorage.removeItem("access_token")
      clearCurrentUser()
      navigate({ to: "/login", replace: true })
    }
  }, [userError, navigate])

  const signUpMutation = useMutation({
    mutationFn: (data: UserRegister) =>
      UsersService.registerUser({ body: data }),
    onSuccess: () => {
      navigate({ to: "/login" })
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
  })

  // A person with two-factor on gets only a short ``mfa_token`` here; the
  // access token comes from the second step (``verifyMfaMutation``).
  const finishSignIn = (result: LoginResult) => {
    if (!result.access_token) return false
    // A new sign-in must never show the previous person's cached details.
    clearCurrentUser()
    localStorage.setItem("access_token", result.access_token)
    clearSignOutNotice()
    return true
  }

  // After a successful sign-in (password only, or the two-factor step): the seal flies to the middle
  // and grows over the screen (lib/sealReveal.ts), the app opens underneath, then the cover fades.
  // The data the app opens with is requested at once, not after the seal (lib/signInPrefetch.ts);
  // only the navigation waits for the cover, because the sign-in page must stay visible meanwhile.
  // With reduced motion, a hidden seal (phone) or any drawing problem there is no animation and no
  // delay: the app opens at once. The cover is always removed, whatever happens while it is held.
  const enterApp = async () => {
    const open = () => {
      showSuccessToast(t("common.toast.signedIn"))
      return navigate({ to: "/" })
    }
    // Start the app's first answers and its page code now, while the seal flies (patch 474).
    void startAppEarly(() => router.preloadRoute({ to: "/" }))
    const reveal = startSealReveal()
    if (!reveal) {
      void open()
      return
    }
    try {
      await reveal.covered
      await holdWhileOpening(open())
    } finally {
      reveal.finish()
    }
  }

  // `remember` is the sign-in page's "Remember my password for today" box (decision 155). It is
  // acted on only after the server accepted the password, and never sent to the server.
  const login = async ({
    remember,
    ...data
  }: AccessToken & { remember?: boolean }) => {
    let response: Awaited<ReturnType<typeof LoginService.loginAccessToken>>
    try {
      response = await LoginService.loginAccessToken({ body: data })
    } catch (error) {
      // Refused (for example the password was changed elsewhere): forget the saved copy BEFORE
      // the app-wide 401 handler reloads /login, so it is not offered again.
      if (
        (error as { response?: { status?: number } })?.response?.status === 401
      )
        await clearRemembered()
      throw error
    }
    const result = response.data
    if (remember) {
      await saveRemembered({ email: data.username, password: data.password })
    } else {
      await clearRemembered()
    }
    return {
      signedIn: finishSignIn(result),
      mfaToken: result.mfa_required ? (result.mfa_token ?? null) : null,
    }
  }

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: async ({ signedIn }) => {
      if (signedIn) await enterApp()
    },
    // No toast here: the sign-in page shows its own (translated) one, see routes/login.tsx.
  })

  const verifyMfaMutation = useMutation({
    mutationFn: async (data: { mfaToken: string; code: string }) => {
      const response = await LoginService.loginMfa({
        body: { mfa_token: data.mfaToken, code: data.code },
      })
      return finishSignIn(response.data)
    },
    onSuccess: async (signedIn) => {
      if (signedIn) await enterApp()
    },
  })

  const logout = () => {
    endSession()
    clearCurrentUser()
    queryClient.removeQueries({ queryKey: ["notifications"] })
    navigate({ to: "/login" })
    showSuccessToast(t("common.toast.signedOut"))
  }

  return {
    signUpMutation,
    loginMutation,
    verifyMfaMutation,
    logout,
    user,
  }
}

export { isLoggedIn }
export default useAuth
