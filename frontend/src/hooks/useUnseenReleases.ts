import { useSyncExternalStore } from "react"

import { type Release, releasesFor } from "@/config/releases"
import useAuth from "@/hooks/useAuth"
import { isSystemAdministrator } from "@/lib/access"
import {
  readReleaseSeen,
  subscribeReleaseSeen,
  unseenReleases,
} from "@/lib/releaseSeen"

/** The release notes the signed-in person has not looked at yet, newest first. */
export function useUnseenReleases(): Release[] {
  const { user } = useAuth()
  const seen = useSyncExternalStore(subscribeReleaseSeen, () =>
    user ? readReleaseSeen(user.id) : null,
  )
  if (!user) return []
  return unseenReleases(
    releasesFor(isSystemAdministrator(user)),
    seen,
    __APP_VERSION__,
  )
}
