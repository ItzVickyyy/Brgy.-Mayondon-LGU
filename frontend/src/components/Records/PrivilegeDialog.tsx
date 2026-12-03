import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  type ResidentPrivilegePublic,
  type ResidentPublic,
  ResidentsService,
} from "@/client"
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/Common/FeedbackState"
import { formControlClass } from "@/components/Common/formStyles"
import {
  modalBody,
  modalFooter,
  modalHeader,
  modalShell,
} from "@/components/Common/ModalLayout"
import { PrivilegeBadge } from "@/components/Common/PrivilegeBadge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatLocaleDate } from "@/lib/locale"
import { readApiError } from "@/lib/residents"

export type PrivilegeDialogMode = "grant" | "end"

type PrivilegeDialogProps = {
  /** The resident to grant or end the privilege for; null closes the pop-up. */
  resident: ResidentPublic | null
  onOpenChange: (open: boolean) => void
  onSaved: (resident: ResidentPublic, mode: PrivilegeDialogMode) => void
}

const MIN_TEXT = 3
const MAX_TEXT = 500
const MARKUP = /[<>]/

const dateText = (value: string) =>
  formatLocaleDate(new Date(value), {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  })

/**
 * Grant or end the Developers Privilege (administrators only, decision 146).
 * Granting needs a note and ending needs a reason (3 to 500 characters); both
 * stay in the history below and in the Activity Log. Staff never see the text.
 */
export function PrivilegeDialog({
  resident,
  onOpenChange,
  onSaved,
}: PrivilegeDialogProps) {
  const { t } = useTranslation()
  return (
    <Dialog open={resident !== null} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="privilege-dialog"
        className={`${modalShell} sm:max-w-xl`}
      >
        <DialogHeader className={modalHeader}>
          <DialogTitle className="text-xl">
            {t("privilege.dialog.title")}
          </DialogTitle>
          <DialogDescription>
            {resident
              ? t("privilege.dialog.description", { name: resident.full_name })
              : ""}
          </DialogDescription>
        </DialogHeader>
        {resident ? (
          <PrivilegeForm
            key={resident.id}
            resident={resident}
            onCancel={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function PrivilegeForm({
  resident,
  onCancel,
  onSaved,
}: {
  resident: ResidentPublic
  onCancel: () => void
  onSaved: (resident: ResidentPublic, mode: PrivilegeDialogMode) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const mode: PrivilegeDialogMode = resident.developers_privilege
    ? "end"
    : "grant"
  const [text, setText] = useState("")
  const [touched, setTouched] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const trimmed = text.trim()
  const textError = MARKUP.test(text)
    ? "markup"
    : trimmed.length < MIN_TEXT
      ? "short"
      : null
  const blocked = mode === "grant" && resident.status !== "active"

  const historyQuery = useQuery({
    queryKey: ["resident-privilege-history", resident.id],
    queryFn: async () =>
      (
        await ResidentsService.privilegeHistory({
          path: { resident_id: resident.id },
        })
      ).data,
  })

  const mutation = useMutation({
    mutationFn: async () =>
      (mode === "grant"
        ? await ResidentsService.grantPrivilege({
            path: { resident_id: resident.id },
            body: { note: trimmed },
          })
        : await ResidentsService.revokePrivilege({
            path: { resident_id: resident.id },
            body: { reason: trimmed },
          })
      ).data,
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({
        queryKey: ["resident-privilege-history", resident.id],
      })
      onSaved(saved, mode)
    },
    onError: (error) => setServerError(readApiError(error).message),
  })

  const fieldKey = mode === "grant" ? "note" : "reason"
  const fieldId = `privilege-${fieldKey}`

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        setTouched(true)
        if (textError || blocked || mutation.isPending) return
        setServerError(null)
        mutation.mutate()
      }}
    >
      <div className={`${modalBody} flex flex-col gap-4`}>
        <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3">
          {resident.developers_privilege ? <PrivilegeBadge /> : null}
          <p data-testid="privilege-state" className="text-sm font-medium">
            {resident.developers_privilege
              ? t("privilege.dialog.stateOn")
              : t("privilege.dialog.stateOff")}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("privilege.dialog.explain")}
          </p>
        </div>

        {blocked ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t("privilege.dialog.notActive")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <label htmlFor={fieldId} className="text-sm font-medium">
              {mode === "grant"
                ? t("privilege.dialog.noteLabel")
                : t("privilege.dialog.reasonLabel")}{" "}
              <span className="text-destructive">*</span>
            </label>
            <textarea
              id={fieldId}
              data-testid={fieldId}
              rows={3}
              maxLength={MAX_TEXT}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onBlur={() => {
                if (text) setTouched(true)
              }}
              placeholder={
                mode === "grant"
                  ? t("privilege.dialog.notePlaceholder")
                  : t("privilege.dialog.reasonPlaceholder")
              }
              aria-invalid={touched && textError ? true : undefined}
              aria-describedby={`${fieldId}-help`}
              className={`${formControlClass} h-auto py-2`}
            />
            <p
              id={`${fieldId}-help`}
              className={
                touched && textError
                  ? "text-xs text-destructive"
                  : "text-xs text-muted-foreground"
              }
            >
              {touched && textError
                ? t("privilege.dialog.tooShort")
                : t("privilege.dialog.textHelp")}
            </p>
          </div>
        )}

        {serverError ? (
          <p
            role="alert"
            data-testid="privilege-error"
            className="rounded-md border border-destructive/40 bg-background p-3 text-sm text-destructive"
          >
            {serverError}
          </p>
        ) : null}

        <section
          aria-labelledby="privilege-history-title"
          className="flex flex-col gap-2"
        >
          <h3 id="privilege-history-title" className="text-sm font-semibold">
            {t("privilege.history.title")}
          </h3>
          {historyQuery.isPending ? (
            <LoadingState title={t("privilege.history.loading")} lines={2} />
          ) : historyQuery.isError ? (
            <ErrorState
              title={t("privilege.history.loadError")}
              onRetry={() => void historyQuery.refetch()}
            />
          ) : historyQuery.data.length === 0 ? (
            <EmptyState
              title={t("privilege.history.empty.title")}
              description={t("privilege.history.empty.description")}
            />
          ) : (
            <ul data-testid="privilege-history" className="flex flex-col gap-2">
              {historyQuery.data.map((item) => (
                <HistoryItem key={item.id} item={item} />
              ))}
            </ul>
          )}
        </section>
      </div>
      <DialogFooter className={modalFooter}>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 px-4"
          onClick={onCancel}
        >
          {t("common.confirm.cancel")}
        </Button>
        <Button
          type="submit"
          data-testid="privilege-confirm"
          className="min-h-11 px-6 font-semibold"
          disabled={blocked || mutation.isPending}
        >
          {mode === "grant"
            ? t("privilege.dialog.grantConfirm")
            : t("privilege.dialog.endConfirm")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function HistoryItem({ item }: { item: ResidentPrivilegePublic }) {
  const { t } = useTranslation()
  const inForce = !item.revoked_at
  return (
    <li
      data-testid="privilege-history-item"
      className="flex flex-col gap-1 rounded-md border bg-background p-3 text-sm"
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
        <span>
          {t("privilege.history.granted", {
            date: dateText(item.granted_at),
            name: item.granted_by_name ?? t("privilege.history.unknownPerson"),
          })}
        </span>
        <span
          className={
            inForce
              ? "rounded-sm border border-l-[3px] border-gold/40 border-l-gold bg-gold-soft px-1.5 text-xs font-semibold text-gold-foreground"
              : "rounded-sm border px-1.5 text-xs font-medium text-muted-foreground"
          }
        >
          {inForce
            ? t("privilege.history.inForce")
            : t("privilege.history.ended")}
        </span>
      </p>
      <p className="break-words text-muted-foreground">
        <span className="font-medium text-foreground">
          {t("privilege.history.note")}:
        </span>{" "}
        {item.note}
      </p>
      {item.revoked_at ? (
        <p className="break-words text-muted-foreground">
          <span className="font-medium text-foreground">
            {t("privilege.history.endedOn", {
              date: dateText(item.revoked_at),
              name:
                item.revoked_by_name ?? t("privilege.history.unknownPerson"),
            })}
            :
          </span>{" "}
          {item.revoke_reason}
        </p>
      ) : null}
    </li>
  )
}
