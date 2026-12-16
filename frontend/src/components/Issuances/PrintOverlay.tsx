import { Fragment, useMemo } from "react"
import { createPortal } from "react-dom"
import type { PrintData } from "@/lib/print/buildPrintData"
import {
  DEFAULT_FONT_PT,
  type FieldOffsets,
  LINE_HEIGHT_RATIO,
  layoutOverlay,
  type Offset,
} from "@/lib/print/overlayLayout"
import { FORM_FONT, LABEL_FONT, overlayCss, STAMP_FONT, VALUE_FONT } from "@/lib/print/overlayStyles"
import { paperDimensions } from "@/lib/print/paperSizes"
import { onlySheets } from "@/lib/print/sheets"
import { printTemplates } from "@/lib/print/templates"

let canvas: HTMLCanvasElement | undefined
function measureText(text: string, sizePt: number, font?: string): number {
  canvas ??= document.createElement("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) return text.length * sizePt * 0.55 // rough fallback
  ctx.font = `${font === "formRegular" ? "" : "bold "}${sizePt}pt ${font === "form" || font === "formRegular" ? FORM_FONT : VALUE_FONT}` // canvas px == CSS px, so convert the result back to pt
  return ctx.measureText(text).width * 0.75
}

type Props = {
  data: PrintData
  offset?: Offset // calibration offset in pt (step 4)
  fieldOffsets?: FieldOffsets // per-line calibration offsets in pt (patch 358)
  backgrounds?: string[] // the barangay's own blank form, one image per sheet, printed behind the values ("form and data")
  paperPages?: number[] // sheets that go on the pre-printed paper (no image, "paper" positions, calibration offsets), the rest print on their form image (patch 373)
  onlyPages?: number[] // print just these sheets (0-based); left out = all of them (patch 373)
  formFit?: boolean // the sheets are drawn on the barangay's blank form image ("form and data"): use the positions measured on that image, not the pre-printed paper's (patch 494)
  stampOnly?: boolean // print only the Documentary Stamp box, at its usual place, with nothing else on the sheet (patch 389)
  preview?: boolean // show on screen for calibration/verification; never used for real printing
}

/** Renders the overlay for `data` into document.body. Call `window.print()` while it is mounted. */
export function PrintOverlay({
  data,
  offset,
  fieldOffsets,
  backgrounds,
  paperPages,
  onlyPages,
  formFit = false,
  stampOnly = false,
  preview = false,
}: Props) {
  const pages = useMemo(() => {
    const laid = layoutOverlay(
      data,
      measureText,
      offset,
      fieldOffsets,
      paperPages,
      formFit,
    )
    // A sheet the person did not choose is left out completely (patch 373).
    const chosen = <T extends { page: number }>(list: T[]): T[] =>
      onlySheets(list, onlyPages)
    if (stampOnly)
      return laid
        .filter((p) => p.stamp)
        .map((p) => ({ ...p, texts: [], marks: [], photo: undefined }))
    if (!backgrounds?.length) return chosen(laid)
    // Every sheet that has a form image prints, also one without a typed value. An empty entry means "not part of this form".
    const sheets = new Set([
      ...laid.map((p) => p.page),
      ...backgrounds.flatMap((url, page) => (url ? [page] : [])),
    ])
    return chosen(
      [...sheets]
        .sort((x, y) => x - y)
        .map(
          (page) =>
            laid.find((p) => p.page === page) ?? {
              page,
              texts: [],
              marks: [],
              photo: undefined,
              stamp: undefined,
            },
        ),
    )
  }, [
    data,
    offset,
    fieldOffsets,
    backgrounds,
    paperPages,
    onlyPages,
    formFit,
    stampOnly,
  ])
  const size = printTemplates[data.templateId].paperSize
  const { widthPt, heightPt } = paperDimensions[size]
  return createPortal(
    <div className="print-overlay-root" data-preview={preview}>
      <style>{overlayCss(size)}</style>
      {pages.map((page) => (
        <div
          className="print-overlay-page"
          key={page.page}
          data-page={page.page}
        >
          {data.referenceNo && !stampOnly && (
            <span className="print-header-id" data-testid="print-header-id">
              {data.referenceNo}
            </span>
          )}
          {backgrounds?.[page.page] && (
            <img
              className="print-overlay-bg"
              src={backgrounds[page.page]}
              alt=""
              style={{
                left: 0,
                top: 0,
                width: `${widthPt}pt`,
                height: `${heightPt}pt`,
              }}
            />
          )}
          {page.photo && (
            <img
              src={page.photo.url}
              alt=""
              style={{
                left: `${page.photo.x}pt`,
                top: `${page.photo.y}pt`,
                width: `${page.photo.w}pt`,
                height: `${page.photo.h}pt`,
                objectFit: "cover",
              }}
            />
          )}
          {page.stamp && (
            <>
              <div
                style={{
                  left: `${page.stamp.x}pt`,
                  top: `${page.stamp.y}pt`,
                  width: `${page.stamp.w}pt`,
                  height: `${page.stamp.h}pt`,
                  boxSizing: "border-box",
                  border: "0.75pt solid #000",
                }}
              />
              {[{ label: page.stamp.title, value: "" }, ...page.stamp.rows].map(
                (row, index) => {
                  const stamp = page.stamp!
                  const top = stamp.y + stamp.padPt + index * stamp.linePt
                  return (
                    <Fragment key={row.label}>
                      <span
                        style={{
                          left: `${stamp.x + stamp.padXPt}pt`,
                          top: `${top}pt`,
                          fontFamily: STAMP_FONT,
                          fontWeight: 400,
                          fontSize: `${stamp.fontPt}pt`,
                          lineHeight: `${stamp.linePt}pt`,
                        }}
                      >
                        {row.label}
                      </span>
                      {row.value && (
                        <span
                          style={{
                            left: `${stamp.x + stamp.valueDx}pt`,
                            top: `${top}pt`,
                            fontFamily: STAMP_FONT,
                            fontWeight: stamp.valueBold ? 700 : 400,
                            fontSize: `${stamp.fontPt}pt`,
                            lineHeight: `${stamp.linePt}pt`,
                          }}
                        >
                          {row.value}
                        </span>
                      )}
                      {stamp.rules && index > 0 && (
                        <div
                          style={{
                            left: `${stamp.x + stamp.valueDx}pt`,
                            top: `${top + stamp.linePt * 0.83}pt`,
                            width: `${stamp.w - stamp.valueDx - 16}pt`,
                            borderTop: "0.5pt solid #000",
                          }}
                        />
                      )}
                    </Fragment>
                  )
                },
              )}
            </>
          )}
          {page.texts.map((item, index) => (
            <span
              key={`${item.key}-${index}`}
              style={{
                left: `${item.x}pt`,
                top: `${item.y}pt`,
                fontSize: `${item.size}pt`,
                fontFamily: item.font === "label" ? LABEL_FONT : item.font === "note" ? STAMP_FONT : item.font === "form" || item.font === "formRegular" ? FORM_FONT : undefined,
                fontWeight: item.font === "note" || item.font === "formRegular" ? 400 : undefined,
                color: item.color,
                lineHeight: `${DEFAULT_FONT_PT * LINE_HEIGHT_RATIO}pt`,
                wordSpacing:
                  item.wordSpacing === undefined
                    ? undefined
                    : `${item.wordSpacing}pt`,
                transform:
                  item.align === "center" ? "translateX(-50%)" : undefined,
              }}
            >
              {item.runs
                ? item.runs.map((run, runIndex) => (
                    <span
                      key={runIndex}
                      style={run.bold ? { fontWeight: 700 } : undefined}
                    >
                      {run.text}
                    </span>
                  ))
                : item.text}
            </span>
          ))}
          {page.marks.map((mark, index) => (
            <span
              key={`${mark.key}-m${index}`}
              style={{
                left: `${mark.x}pt`,
                top: `${mark.y}pt`,
                fontSize: `${DEFAULT_FONT_PT}pt`,
                fontWeight: 700,
                lineHeight: 1,
                transform: "translate(-50%, -50%)",
              }}
            >
              X
            </span>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  )
}
