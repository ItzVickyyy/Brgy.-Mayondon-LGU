import type { PrintData } from "./buildPrintData"
import type { PrintMode } from "./printMode"
import type { PrintTemplate } from "./templates"

const SIGNATORY_KEYS = ["signatoryName", "signatoryPosition"]

/** "Data only" on a template with `unsignedDataOnly` (Residency, patch 372): the form image still prints, but without the signatory. `wanted` is the mode the person chose, not the mode the template is forced to. Other templates and "Form and data" are unchanged. */
export function forPrintMode(
  template: Pick<PrintTemplate, "unsignedDataOnly">,
  wanted: PrintMode,
  data: PrintData,
): PrintData {
  if (wanted !== "data" || !template.unsignedDataOnly) return data
  return {
    ...data,
    values: Object.fromEntries(
      Object.entries(data.values).filter(
        ([key]) => !SIGNATORY_KEYS.includes(key),
      ),
    ),
  }
}
