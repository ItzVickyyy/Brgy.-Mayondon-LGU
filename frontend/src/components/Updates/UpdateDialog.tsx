import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Clock,
  DatabaseBackup,
  Download,
  Loader2,
  ShieldCheck,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { SystemService } from "@/client"
import {
  modalBody,
  modalFooter,
  modalHeader,
  modalShell,
} from "@/components/Common/ModalLayout"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { LoadingButton } from "@/components/ui/loading-button"
import { RELEASES } from "@/config/releases"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"
import { UPDATE_STATUS_KEY, useUpdateStatus } from "./useUpdateStatus"

type Phase = "confirm" | "running" | "done" | "failed"

// The computer picks a request up within seconds; if the version is still only "available" after
// this long, the update never started. A whole update takes 2 to 10 minutes.
const NOT_STARTED_MS = 150_000
const GIVE_UP_MS = 20 * 60_000

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The Update window (opened from the top bar button or the bell): explains what happens, asks the computer to install
 * the approved version now, follows the update, and offers a reload when it is done. While the
 * program restarts (under a minute) the status cannot be read; that is shown as "reconnecting",
 * not as an error.
 */
export function UpdateDialog({ open, onOpenChange }: Props) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { showErrorToast } = useCustomToast()
  const status = useUpdateStatus(open, true)
  const data = status.data
  const [phase, setPhase] = useState<Phase>("confirm")
  const [failure, setFailure] = useState("")
  const startedAt = useRef(0)
  const seenUpdating = useRef(false)

  useEffect(() => {
    if (!open) {
      setPhase("confirm")
      setFailure("")
      seenUpdating.current = false
    }
  }, [open])

  // Opened while an update is already on its way (another administrator pressed it, or the
  // night run is in progress): go straight to following it.
  useEffect(() => {
    if (open && phase === "confirm" && data) {
      if (data.state === "updating" || data.requested) {
        startedAt.current = Date.now()
        seenUpdating.current = data.state === "updating"
        setPhase("running")
      }
    }
  }, [open, phase, data])

  const request = useMutation({
    mutationFn: async () => (await SystemService.requestUpdate()).data,
    onSuccess: (next) => {
      queryClient.setQueryData(UPDATE_STATUS_KEY, next)
      startedAt.current = Date.now()
      seenUpdating.current = false
      setPhase("running")
    },
    onError: handleError.bind(showErrorToast),
  })

  // Follows the update. `dataUpdatedAt` moves on every poll, so the time limits are checked
  // even when the answer has not changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per poll on purpose
  useEffect(() => {
    if (phase !== "running" || !data) return
    const elapsed = Date.now() - startedAt.current
    if (data.state === "updating") seenUpdating.current = true
    if (data.state === "up_to_date") {
      setPhase("done")
    } else if (data.state === "failed") {
      setFailure(data.message)
      setPhase("failed")
    } else if (data.state === "available" && !data.requested) {
      if (seenUpdating.current) {
        setFailure(t("update.dialog.didNotFinish"))
        setPhase("failed")
      } else if (elapsed > NOT_STARTED_MS) {
        setFailure(t("update.dialog.didNotStart"))
        setPhase("failed")
      }
    }
    if (elapsed > GIVE_UP_MS) {
      setFailure(t("update.dialog.tooLong"))
      setPhase("failed")
    }
  }, [phase, data, status.dataUpdatedAt, t])

  // The release notes of the waiting version (patch 441). Nothing is shown when there are none, or
  // when they are the notes of the version already running (a commit without its own entry yet).
  const notes =
    data?.state === "available" &&
    data.notes &&
    data.notes.items.length > 0 &&
    data.notes.version !== RELEASES[0]?.version
      ? data.notes
      : null

  // The window cannot be closed while the program is being replaced.
  const locked = phase === "running"

  // Time since the update was requested, so a long wait does not look frozen.
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (phase !== "running") return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [phase])
  const seconds =
    phase === "running" && now > 0
      ? Math.max(0, Math.floor((now - startedAt.current) / 1000))
      : 0
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`

  // Current and waiting version. A waiting commit with no release number of its own is shown by
  // its short release code.
  const newVersion =
    data?.state === "available" &&
    data.notes &&
    data.notes.version !== RELEASES[0]?.version
      ? data.notes.version
      : data?.target
        ? data.target.slice(0, 7)
        : ""

  const HeaderIcon =
    phase === "done" ? CircleCheck : phase === "failed" ? CircleAlert : Download
  const iconTone =
    phase === "done"
      ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400"
      : phase === "failed"
        ? "bg-destructive/10 text-destructive"
        : "bg-brand/10 text-brand"

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && locked) return
        onOpenChange(next)
      }}
    >
      <DialogContent
        className={`${modalShell} sm:max-w-md`}
        data-testid="update-dialog"
        data-phase={phase}
        showCloseButton={!locked}
        onInteractOutside={(event) => {
          if (locked) event.preventDefault()
        }}
        onEscapeKeyDown={(event) => {
          if (locked) event.preventDefault()
        }}
      >
        <DialogHeader className={modalHeader}>
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`flex size-10 shrink-0 items-center justify-center rounded-full ${iconTone}`}
            >
              <HeaderIcon className="size-5" />
            </span>
            <div className="grid min-w-0 gap-1.5">
              <DialogTitle>{t(`update.dialog.title.${phase}`)}</DialogTitle>
              <DialogDescription>
                {t(`update.dialog.description.${phase}`)}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className={`${modalBody} grid gap-3 text-sm`} aria-live="polite">
          {phase === "confirm" && newVersion ? (
            <div
              className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3"
              data-testid="update-versions"
            >
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t("update.dialog.currentVersion")}
                </p>
                <p className="truncate font-semibold">{__APP_VERSION__}</p>
              </div>
              <ArrowRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground">
                  {t("update.dialog.newVersion")}
                </p>
                <p className="truncate font-semibold text-brand">
                  {newVersion}
                </p>
              </div>
            </div>
          ) : null}
          {phase === "confirm" ? (
            <ul className="grid gap-3">
              <li className="flex items-start gap-3">
                <DatabaseBackup
                  className="mt-0.5 size-4 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>{t("update.dialog.points.backup")}</span>
              </li>
              <li className="flex items-start gap-3">
                <Clock
                  className="mt-0.5 size-4 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>{t("update.dialog.points.unavailable")}</span>
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck
                  className="mt-0.5 size-4 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>{t("update.dialog.points.safe")}</span>
              </li>
            </ul>
          ) : null}
          {phase === "confirm" && notes ? (
            <section
              className="grid gap-2 rounded-lg border p-3"
              data-testid="update-notes"
            >
              <h3 className="font-medium">
                {t("update.dialog.notes.title", { version: notes.version })}
              </h3>
              <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 pr-1 text-muted-foreground">
                {notes.items.map((item) => (
                  <li key={`${item.audience}:${item.text}`}>{item.text}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {phase === "running" ? (
            <div className="flex items-start gap-3" role="status">
              <Loader2
                className="mt-0.5 size-5 shrink-0 animate-spin text-brand motion-reduce:animate-none"
                aria-hidden="true"
              />
              <div className="grid gap-1">
                <p className="font-medium">
                  {status.isError
                    ? t("update.dialog.reconnecting")
                    : data?.state === "updating"
                      ? t("update.dialog.updating")
                      : t("update.dialog.starting")}
                </p>
                <p className="text-muted-foreground">
                  {t("update.dialog.keepOpen")}
                </p>
              </div>
            </div>
          ) : null}
          {phase === "running" ? (
            <div className="grid gap-1.5">
              <div
                className="h-1.5 overflow-hidden rounded-full bg-muted"
                aria-hidden="true"
              >
                <div className="h-full w-full animate-pulse rounded-full bg-brand/70 motion-reduce:animate-none" />
              </div>
              <p
                className="text-xs tabular-nums text-muted-foreground"
                data-testid="update-elapsed"
              >
                {t("update.dialog.elapsed", { time: elapsed })}
              </p>
            </div>
          ) : null}
          {phase === "done" ? (
            <div
              className="flex items-start gap-3 rounded-lg border border-green-600/30 bg-green-50 p-3 dark:bg-green-950/40"
              role="status"
            >
              <CircleCheck
                className="mt-0.5 size-5 shrink-0 text-green-700 dark:text-green-400"
                aria-hidden="true"
              />
              <p>{t("update.dialog.reload")}</p>
            </div>
          ) : null}
          {phase === "failed" ? (
            <div
              className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
              role="alert"
            >
              <CircleAlert
                className="mt-0.5 size-5 shrink-0 text-destructive"
                aria-hidden="true"
              />
              <div className="grid gap-1">
                <p>{failure || t("update.dialog.failedGeneric")}</p>
                <p className="text-muted-foreground">
                  {t("update.dialog.failedSafe")}
                </p>
              </div>
            </div>
          ) : null}
        </div>
        <div
          className={`${modalFooter} flex flex-col-reverse gap-2 sm:flex-row sm:justify-end`}
        >
          {phase === "confirm" ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                onClick={() => onOpenChange(false)}
              >
                {t("update.dialog.cancel")}
              </Button>
              <LoadingButton
                type="button"
                data-testid="update-confirm"
                className="min-h-11 sm:min-h-9"
                loading={request.isPending}
                onClick={() => request.mutate()}
              >
                {t("update.dialog.confirm")}
              </LoadingButton>
            </>
          ) : null}
          {phase === "done" ? (
            <Button
              type="button"
              data-testid="update-reload"
              className="min-h-11 sm:min-h-9"
              onClick={() => window.location.reload()}
            >
              {t("update.dialog.reloadButton")}
            </Button>
          ) : null}
          {phase === "failed" ? (
            <Button
              type="button"
              data-testid="update-close"
              className="min-h-11 sm:min-h-9"
              onClick={() => onOpenChange(false)}
            >
              {t("update.dialog.close")}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
