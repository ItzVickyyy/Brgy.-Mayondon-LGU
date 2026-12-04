import { Download, RefreshCw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import useAuth from "@/hooks/useAuth"
import { useDeferredStart } from "@/hooks/useDeferredStart"
import { UpdateDialog } from "./UpdateDialog"
import { useUpdateStatus } from "./useUpdateStatus"

/**
 * The Update button of the top bar, on the left of the notification bell. It shows only on a
 * computer whose update service is running and only while a new version is ready or an update is
 * in progress; staff and administrators both see it (patch 400, permission `system.update`).
 * The pop-up is mounted outside the button: the button disappears when the update is done, but
 * the pop-up must stay open to say so. It uses the same status query as the pop-up, so the
 * status is fetched once.
 */
export function UpdateButton() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const ready = useDeferredStart()
  const [open, setOpen] = useState(false)
  const status = useUpdateStatus(Boolean(user) && ready)
  const data = status.data

  const show =
    Boolean(user) &&
    Boolean(data?.watcher_running) &&
    (data?.state === "available" ||
      data?.state === "updating" ||
      data?.requested)
  const running = data?.state === "updating" || Boolean(data?.requested)
  const Icon = running ? RefreshCw : Download
  const action = running
    ? t("update.reminder.viewProgress")
    : t("update.reminder.action")

  return (
    <>
      {show ? (
        <Button
          type="button"
          data-testid="update-button"
          data-running={running ? "true" : "false"}
          className="size-9 shrink-0 gap-1.5 p-0 sm:w-auto sm:px-3"
          aria-label={action}
          title={
            running
              ? t("update.reminder.runningTitle")
              : t("update.reminder.title")
          }
          onClick={() => setOpen(true)}
        >
          <Icon
            aria-hidden="true"
            className={`size-4 ${running ? "animate-spin motion-reduce:animate-none" : ""}`}
          />
          <span className="hidden whitespace-nowrap text-sm font-medium sm:inline">
            {action}
          </span>
        </Button>
      ) : null}
      <UpdateDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
