import { FileText, Printer, ScrollText, Stamp } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  modalBody,
  modalFooter,
  modalHeader,
  modalShell,
} from "@/components/Common/ModalLayout"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { PrintMode } from "@/lib/print/printMode"
import { printTemplates } from "@/lib/print/templates"

const choices = [
  { mode: "data", icon: ScrollText },
  { mode: "form", icon: FileText },
] as const satisfies readonly { mode: PrintMode; icon: unknown }[]

/**
 * Asks how to print an issued document: values only (pre-printed paper) or the form with the values (blank paper). Choosing one prints straight away.
 * A document with a Documentary Stamp box also offers printing that box alone (patch 389).
 * A document with several sheets (the First-Time Jobseeker packet, patch 373) also lists them, so the office can print just the Oath of Undertaking, say; every sheet is ticked each time the dialog opens.
 */
export function PrintModeDialog({
  open,
  onOpenChange,
  onChoose,
  documentCode,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onChoose: (mode: PrintMode, pages?: number[], stampOnly?: boolean) => void
  documentCode?: string
}) {
  const { t } = useTranslation()
  const groupId = useId()
  const template = Object.values(printTemplates).find(
    (item) => item.documentCode === documentCode,
  )
  // Only the First-Time Jobseeker packet has sheets to choose from (3); a new multi-sheet form needs its own sheet names in both language files.
  const sheetCount =
    template?.id === "jobseeker" ? (template.sheetCount ?? 0) : 0
  const [selected, setSelected] = useState<boolean[]>([])
  useEffect(() => {
    if (open) setSelected(Array.from({ length: sheetCount }, () => true))
  }, [open, sheetCount])
  const chosenPages = selected.flatMap((on, page) => (on ? [page] : []))
  const nothingChosen = sheetCount > 0 && chosenPages.length === 0
  const allChosen = chosenPages.length === sheetCount
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${modalShell} sm:max-w-md`}>
        <DialogHeader className={modalHeader}>
          <div className="flex items-center gap-3 text-left">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
            >
              <Printer className="size-5" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <DialogTitle className="text-lg leading-tight">
                {t("issuances.history.printDialog.title")}
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm">
                {t("issuances.history.printDialog.description")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className={`${modalBody} grid gap-3`}>
          {sheetCount > 0 && (
            <fieldset
              data-testid="print-pages"
              aria-describedby={`${groupId}-hint`}
              className="grid gap-1 rounded-lg border p-3"
            >
              <legend className="px-1 text-sm font-semibold">
                {t("issuances.history.printDialog.pages.title")}
              </legend>
              <p
                id={`${groupId}-hint`}
                className="text-xs text-muted-foreground"
              >
                {t("issuances.history.printDialog.pages.hint")}
              </p>
              {Array.from({ length: sheetCount }, (_, page) => (
                <label
                  key={page}
                  htmlFor={`${groupId}-page-${page}`}
                  className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"
                >
                  <Checkbox
                    id={`${groupId}-page-${page}`}
                    data-testid={`print-page-${page}`}
                    checked={selected[page] ?? true}
                    onCheckedChange={(on) =>
                      setSelected((current) =>
                        current.map((value, index) =>
                          index === page ? on === true : value,
                        ),
                      )
                    }
                  />
                  <span>
                    {t(
                      `issuances.history.printDialog.pages.sheets.jobseeker.${page as 0 | 1 | 2}`,
                    )}
                  </span>
                </label>
              ))}
              {nothingChosen && (
                <p role="alert" className="text-xs text-destructive">
                  {t("issuances.history.printDialog.pages.none")}
                </p>
              )}
            </fieldset>
          )}
          {choices.map(({ mode, icon: Icon }) => (
            <Button
              key={mode}
              type="button"
              variant="outline"
              data-testid={`print-mode-${mode}`}
              disabled={nothingChosen}
              onClick={() =>
                onChoose(
                  mode,
                  sheetCount > 0 && !allChosen ? chosenPages : undefined,
                )
              }
              className="h-auto justify-start gap-4 px-4 py-3 text-left whitespace-normal"
            >
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
              >
                <Icon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-semibold">
                  {t(`issuances.history.printDialog.modes.${mode}.name`)}
                </span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {t(
                    sheetCount > 0 && mode === "data"
                      ? `issuances.history.printDialog.modes.data.hintSheets`
                      : `issuances.history.printDialog.modes.${mode}.hint`,
                  )}
                </span>
              </span>
            </Button>
          ))}
          {template?.stamp && (
            <Button
              type="button"
              variant="outline"
              data-testid="print-mode-stamp"
              onClick={() => onChoose("data", undefined, true)}
              className="h-auto justify-start gap-4 px-4 py-3 text-left whitespace-normal"
            >
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
              >
                <Stamp className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-semibold">
                  {t("issuances.history.printDialog.modes.stamp.name")}
                </span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {t("issuances.history.printDialog.modes.stamp.hint")}
                </span>
              </span>
            </Button>
          )}
        </div>
        <div className={`${modalFooter} flex justify-end`}>
          <Button
            type="button"
            variant="outline"
            data-testid="print-mode-cancel"
            onClick={() => onOpenChange(false)}
          >
            {t("issuances.history.printDialog.cancel")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
