import type { PrintData } from "./buildPrintData"
import type { PrintMode } from "./printMode"
import type { PrintTemplate } from "./templates"

/** The mode a template really prints in: blank stock always prints its form image, unless the template also runs on pre-printed paper (Residency, patch 371). */
export function effectivePrintMode(
  template: Pick<PrintTemplate, "blankStock" | "dataOnlyPaper">,
  wanted: PrintMode,
): PrintMode {
  return template.blankStock && !template.dataOnlyPaper ? "form" : wanted
}

const SIGNATORY_KEYS = ["signatoryName", "signatoryPosition"]

/** Data only on pre-printed paper: the signatory is already on the paper, so it is not printed again. Other templates and the form mode are unchanged. */
export function forPrintMode(
  template: Pick<PrintTemplate, "dataOnlyPaper">,
  mode: PrintMode,
  data: PrintData,
): PrintData {
  if (mode !== "data" || !template.dataOnlyPaper) return data
  return {
    ...data,
    values: Object.fromEntries(
      Object.entries(data.values).filter(
        ([key]) => !SIGNATORY_KEYS.includes(key),
      ),
    ),
  }
}
