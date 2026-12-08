/**
 * Starts the app's first answers while the sign-in animation is still playing (patch 474).
 *
 * After a successful sign-in the seal flies for about 1.5 s before the app opens, and the dashboard's
 * requests used to start only then, so the cover faded onto skeletons. Now `/users/me`, the
 * dashboard ("year") and the five-row activity list are requested at once and the dashboard's page
 * code is loaded, so the app that opens under the cover is already filled in.
 *
 * Rules this file keeps:
 * - It only fills the shared query cache; the sign-in page stays on screen and the navigation
 *   still waits for the cover (`enterApp()` in `hooks/useAuth.ts`).
 * - It never fails and never signs anyone out: a refused request is left for the route guard,
 *   which reads the same answers and decides.
 * - Someone who still has to change a temporary password gets nothing but `/users/me` (the
 *   server refuses everything else for them).
 * - The answers are thrown away on sign-in and sign-out (`clearCurrentUser()` in
 *   `lib/queryClient.ts`), so one person never sees another's.
 */
import {
  dashboardActivityQueryOptions,
  dashboardQueryOptions,
} from "@/lib/dashboardQueries"
import { loadCurrentUser, queryClient } from "@/lib/queryClient"

export async function startAppEarly(
  preloadRoute: () => Promise<unknown>,
): Promise<void> {
  try {
    const me = await loadCurrentUser()
    if (me.must_change_password || me.password_expired) return
  } catch {
    return
  }
  // `prefetchQuery` never throws; the route preload may, and is only a head start.
  await Promise.allSettled([
    queryClient.prefetchQuery(dashboardQueryOptions("year")),
    queryClient.prefetchQuery(dashboardActivityQueryOptions),
    preloadRoute(),
  ])
}
