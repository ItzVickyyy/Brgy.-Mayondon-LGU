import { useQuery } from "@tanstack/react-query"

import { SystemService } from "@/client"

export const UPDATE_STATUS_KEY = ["system-update"] as const

/**
 * What the office computer's update service reports (staff and administrators, patch 400).
 * The program cannot update itself: the computer looks for a new approved version, installs it
 * at night, and installs it at once when an administrator presses Update (see
 * `scripts/update-watcher.ps1`). `fast` is for the open Update dialog, which follows the update
 * every few seconds; otherwise the notice is refreshed every two minutes while the page is visible.
 */
export function useUpdateStatus(enabled: boolean, fast = false) {
  return useQuery({
    queryKey: UPDATE_STATUS_KEY,
    queryFn: async () => (await SystemService.readUpdateStatus()).data,
    enabled,
    retry: false,
    staleTime: 30_000,
    refetchInterval: fast ? 4_000 : 120_000,
    refetchIntervalInBackground: false,
  })
}

/**
 * Whether the Update button of the top bar is showing (patch 420). The button and the notification
 * bell both read this, so the bell bubble can move below the bell only while the button is there.
 * It is the same query as `useUpdateStatus`, so nothing more is fetched.
 */
export function useUpdateButtonState(enabled: boolean) {
  const data = useUpdateStatus(enabled).data
  const running = data?.state === "updating" || Boolean(data?.requested)
  const show =
    enabled &&
    Boolean(data?.watcher_running) &&
    (data?.state === "available" || running)
  return { show, running }
}
