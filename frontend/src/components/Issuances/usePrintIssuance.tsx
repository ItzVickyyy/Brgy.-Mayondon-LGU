import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { IssuancesService } from "@/client"
import { hasTypesetForm, PrintForm } from "@/components/Issuances/PrintForm"
import { PrintOverlay } from "@/components/Issuances/PrintOverlay"
import { printMessage } from "@/lib/issuanceLabels"
import type { PrintData } from "@/lib/print/buildPrintData"
import { getFieldOffsets, getOffset } from "@/lib/print/calibration"
import { forPrintMode } from "@/lib/print/dataOnly"
import { formBackgrounds } from "@/lib/print/formBackgrounds"
import { loadPrintData } from "@/lib/print/loadPrintData"
import { getPrintMode, type PrintMode } from "@/lib/print/printMode"
import { printTemplates } from "@/lib/print/templates"

const IMAGE_WAIT_MS = 3000
const FRAME_WAIT_MS = 500

/** Resolves once every overlay image has loaded (or after a short timeout), so a photo never prints blank. */
function waitForOverlayImages(): Promise<void> {
  const images = Array.from(
    document.querySelectorAll<HTMLImageElement>(
      ".print-overlay-root img, .print-form-root img",
    ),
  )
  const pending = images
    .filter((image) => !image.complete)
    .map(
      (image) =>
        new Promise<void>((resolve) => {
          image.onload = image.onerror = () => resolve()
        }),
    )
  if (!pending.length) return Promise.resolve()
  return Promise.race([
    Promise.all(pending).then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, IMAGE_WAIT_MS)),
  ])
}

/**
 * Prints a stored issuance: the values only (pre-printed paper) or the form with the values (blank paper).
 * Without `mode` the remembered choice is used. `pages` (0-based sheets, patch 373) prints only those sheets of a multi-sheet form such as the First-Time Jobseeker packet; left out, every sheet prints. `print(id)` resolves to a short message for the screen (never throws). Render `overlay` once anywhere in the page.
 */
export function usePrintIssuance(): {
  print: (
    issuanceId: string,
    mode?: PrintMode,
    pages?: number[],
    stampOnly?: boolean,
  ) => Promise<string>
  overlay: ReactNode
} {
  const { t } = useTranslation()
  const [data, setData] = useState<PrintData | null>(null)
  const [mode, setMode] = useState<PrintMode>("data")
  const [pages, setPages] = useState<number[] | undefined>(undefined)
  const [stampOnly, setStampOnly] = useState(false)
  const busy = useRef(false)
  const done = useRef<(() => void) | null>(null)

  // Once the overlay is mounted: wait for photos, open the print dialog, then unmount the overlay.
  // `finally` guarantees the busy flag is released even if a step throws or never reports back.
  useEffect(() => {
    if (!data) return
    let cancelled = false
    // Browsers draw their own header from the page title; while printing the title is the document ID, restored afterwards.
    const previousTitle = document.title
    if (data.referenceNo) document.title = data.referenceNo
    void (async () => {
      try {
        await waitForOverlayImages()
        // requestAnimationFrame never fires in a background tab, so a timer is the fallback.
        await new Promise((resolve) => {
          requestAnimationFrame(() => resolve(null))
          window.setTimeout(() => resolve(null), FRAME_WAIT_MS)
        })
        if (!cancelled) window.print() // blocks until the print dialog closes in most browsers
      } finally {
        document.title = previousTitle
        setData(null)
        done.current?.()
        done.current = null
      }
    })()
    return () => {
      cancelled = true
      document.title = previousTitle
    }
  }, [data])

  const print = useCallback(
    async (
      issuanceId: string,
      chosen?: PrintMode,
      onlyPages?: number[],
      stamp?: boolean,
    ) => {
      if (busy.current) return t("issuances.printing.notices.busy")
      busy.current = true
      try {
        const result = await loadPrintData(issuanceId)
        if (!result.ok) return printMessage(result.message, t)
        // A form that is not pre-printed stock always prints on its own blank form image: values alone on white paper would be an unfinished page.
        const template = printTemplates[result.data.templateId]
        const wanted: PrintMode = chosen ?? getPrintMode()
        // The First-Time Jobseeker packet (patch 373) honours the choice: its first two sheets always print on their form, only the pre-printed Certification follows "Data only".
        // The stamp box alone (patch 389) never needs a form image, so it is a "data" print on every document that has one.
        const printMode: PrintMode = stamp
          ? "data"
          : template.blankStock && !template.paperSheets
            ? "form"
            : wanted
        // The Activity Log must know about every print, so a print that cannot be recorded does not start.
        try {
          await IssuancesService.recordPrint({
            path: { issuance_id: issuanceId },
            body: { mode: printMode },
          })
        } catch {
          return t("issuances.printing.notices.notRecorded")
        }
        await new Promise<void>((resolve) => {
          done.current = resolve
          setMode(printMode)
          setPages(onlyPages)
          setStampOnly(stamp === true)
          setData(forPrintMode(template, wanted, result.data))
        })
        return t("issuances.printing.notices.opened")
      } catch (error) {
        return error instanceof Error
          ? error.message
          : t("issuances.printing.notices.unable")
      } finally {
        busy.current = false
      }
    },
    [t],
  )

  const template = data ? printTemplates[data.templateId] : undefined
  const images = data ? formBackgrounds[data.templateId] : undefined
  return {
    print,
    overlay: data ? (
      stampOnly ? (
        <PrintOverlay
          data={data}
          offset={getOffset(data.templateId)}
          fieldOffsets={getFieldOffsets(data.templateId)}
          stampOnly
        />
      ) : mode === "form" ? (
        // The barangay's own form as the page, the typed values on top; the typeset copy only when that form has no image yet.
        images ? (
          <PrintOverlay
            data={data}
            backgrounds={images}
            onlyPages={pages}
            formFit
          />
        ) : hasTypesetForm(data.templateId) ? (
          <PrintForm data={data} />
        ) : (
          <PrintOverlay data={data} onlyPages={pages} />
        )
      ) : template?.paperSheets && images ? (
        // First-Time Jobseeker "Data only" (patch 373): the Application and the Oath print on their form, the Certification (already printed and signed) gets its values alone, with the calibration offsets.
        <PrintOverlay
          data={data}
          backgrounds={images.map((url, page) =>
            template.paperSheets?.includes(page) ? "" : url,
          )}
          paperPages={template.paperSheets}
          offset={getOffset(data.templateId)}
          fieldOffsets={getFieldOffsets(data.templateId)}
          onlyPages={pages}
        />
      ) : (
        <PrintOverlay
          data={data}
          offset={getOffset(data.templateId)}
          fieldOffsets={getFieldOffsets(data.templateId)}
          onlyPages={pages}
        />
      )
    ) : null,
  }
}
