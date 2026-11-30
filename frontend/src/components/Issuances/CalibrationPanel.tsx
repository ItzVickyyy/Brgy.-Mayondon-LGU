import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Select } from "@/components/Common/Select"
import { CalibrationSheet } from "@/components/Issuances/CalibrationSheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { blockNumberBoxJunk } from "@/lib/inputRules"
import { notify } from "@/lib/notifications"
import {
  type CalibrationTarget,
  calibrationTargets,
  clampOffset,
  cleanFieldOffsets,
  getFieldOffsets,
  getOffset,
  MAX_OFFSET_PT,
  PHOTO_TARGET,
  STAMP_TARGET,
  saveFieldOffsets,
  saveOffset,
} from "@/lib/print/calibration"
import type { FieldOffsets } from "@/lib/print/overlayLayout"
import { type PrintTemplateId, printTemplates } from "@/lib/print/templates"

/** Offset editor + calibration sheet button. Mounted by step 5 (e.g. in a "Printing" settings dialog). */
export function CalibrationPanel() {
  const { t } = useTranslation()
  const [templateId, setTemplateId] = useState<PrintTemplateId>("clearance")
  const [offset, setOffset] = useState(() => getOffset("clearance"))
  const [fieldOffsets, setFieldOffsets] = useState<FieldOffsets>(() =>
    getFieldOffsets("clearance"),
  )
  const [printing, setPrinting] = useState(false)
  const [saved, setSaved] = useState<boolean | null>(null)

  const choose = (id: PrintTemplateId) => {
    setTemplateId(id)
    setOffset(getOffset(id))
    setFieldOffsets(getFieldOffsets(id))
    setSaved(null)
  }
  const change = (axis: "x" | "y", value: string) => {
    setOffset((current) => ({ ...current, [axis]: Number(value) || 0 }))
    setSaved(null)
  }
  const changeLine = (id: string, axis: "x" | "y", value: string) => {
    setFieldOffsets((current) => ({
      ...current,
      [id]: {
        x: current[id]?.x ?? 0,
        y: current[id]?.y ?? 0,
        [axis]: Number(value) || 0,
      },
    }))
    setSaved(null)
  }
  const targets = calibrationTargets(templateId)
  const manySheets = new Set(targets.map((target) => target.page)).size > 1
  const lineLabel = (target: CalibrationTarget) => {
    if (target.id === PHOTO_TARGET)
      return t("issuances.printing.calibration.photoBox")
    if (target.id === STAMP_TARGET)
      return t("issuances.printing.calibration.stampBox")
    return manySheets
      ? t("issuances.printing.calibration.lineOnSheet", {
          key: target.key,
          sheet: target.page + 1,
        })
      : target.key
  }
  const save = () => {
    const clean = clampOffset(offset)
    const cleanLines = cleanFieldOffsets(templateId, fieldOffsets)
    setOffset(clean)
    setFieldOffsets(cleanLines)
    if (
      saveOffset(templateId, clean) &&
      saveFieldOffsets(templateId, cleanLines)
    ) {
      setSaved(null)
      notify({ key: "issuances.printing.calibration.saved" })
    } else {
      setSaved(false)
    }
  }
  const printSheet = () => {
    setPrinting(true)
    // Wait for the sheet to mount, print, then unmount it.
    window.setTimeout(() => {
      window.print()
      setPrinting(false)
    }, 100)
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("issuances.printing.calibration.intro")}
      </p>
      <div className="space-y-2">
        <Label htmlFor="calibration-template">
          {t("issuances.printing.calibration.form")}
        </Label>
        <Select
          id="calibration-template"
          value={templateId}
          onChange={(e) => choose(e.target.value as PrintTemplateId)}
        >
          {(Object.keys(printTemplates) as PrintTemplateId[]).map((id) => (
            <option key={id} value={id}>
              {t(`issuances.printing.calibration.templates.${id}`)}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="calibration-x">
            {t("issuances.printing.calibration.shiftRight")}
          </Label>
          <Input
            id="calibration-x"
            type="number"
            step="0.5"
            min={-MAX_OFFSET_PT}
            max={MAX_OFFSET_PT}
            value={offset.x}
            onKeyDown={blockNumberBoxJunk}
            onChange={(e) => change("x", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="calibration-y">
            {t("issuances.printing.calibration.shiftDown")}
          </Label>
          <Input
            id="calibration-y"
            type="number"
            step="0.5"
            min={-MAX_OFFSET_PT}
            max={MAX_OFFSET_PT}
            value={offset.y}
            onKeyDown={blockNumberBoxJunk}
            onChange={(e) => change("y", e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("issuances.printing.calibration.units", { max: MAX_OFFSET_PT })}
      </p>
      <details className="rounded-md border p-3">
        <summary className="min-h-11 cursor-pointer text-sm font-medium">
          {t("issuances.printing.calibration.fineTune")}
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("issuances.printing.calibration.fineTuneHint")}
        </p>
        <div className="mt-3 space-y-2">
          {targets.map((target) => (
            <div
              key={target.id}
              className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-2"
            >
              <span className="truncate text-sm" title={lineLabel(target)}>
                {lineLabel(target)}
              </span>
              <Input
                type="number"
                step="0.5"
                min={-MAX_OFFSET_PT}
                max={MAX_OFFSET_PT}
                aria-label={`${lineLabel(target)}: ${t("issuances.printing.calibration.shiftRight")}`}
                value={fieldOffsets[target.id]?.x ?? 0}
                onKeyDown={blockNumberBoxJunk}
                onChange={(e) => changeLine(target.id, "x", e.target.value)}
              />
              <Input
                type="number"
                step="0.5"
                min={-MAX_OFFSET_PT}
                max={MAX_OFFSET_PT}
                aria-label={`${lineLabel(target)}: ${t("issuances.printing.calibration.shiftDown")}`}
                value={fieldOffsets[target.id]?.y ?? 0}
                onKeyDown={blockNumberBoxJunk}
                onChange={(e) => changeLine(target.id, "y", e.target.value)}
              />
            </div>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={save}>
          {t("issuances.printing.calibration.save")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={printSheet}
          disabled={printing}
        >
          {t("issuances.printing.calibration.printSheet")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setOffset({ x: 0, y: 0 })
            setFieldOffsets({})
            setSaved(null)
          }}
        >
          {t("issuances.printing.calibration.reset")}
        </Button>
      </div>
      {saved === false && (
        <p className="text-sm text-destructive">
          {t("issuances.printing.calibration.saveFailed")}
        </p>
      )}
      {printing && (
        <CalibrationSheet
          templateId={templateId}
          offset={clampOffset(offset)}
          fieldOffsets={cleanFieldOffsets(templateId, fieldOffsets)}
        />
      )}
    </div>
  )
}
