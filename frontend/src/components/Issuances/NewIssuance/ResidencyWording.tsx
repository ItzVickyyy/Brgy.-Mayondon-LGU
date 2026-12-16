import type { ParseKeys } from "i18next"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { formControlClass } from "@/components/Common/formStyles"
import {
  buildResidencyBody,
  emptyBodyInput,
  RESIDENCY_BODY_LINES,
  RESIDENCY_BODY_MAX,
  type ResidencyBodyInput,
  type ResidencyPresetId,
  type ResidencySince,
  type ResidencyUntil,
  residencyBodyLineCount,
} from "@/lib/print/residencyBody"
import { cn } from "@/lib/utils"
import { DateField } from "./DateField"
import { CheckField, SelectField } from "./FormControls"

/** Labels follow the chosen language. The values, and the certificate text they fill, stay English (patch 446). */
const presets = [
  {
    value: "standard",
    label: "issuances.new.residencyWording.presets.standard",
  },
  { value: "several", label: "issuances.new.residencyWording.presets.several" },
  {
    value: "withStatement",
    label: "issuances.new.residencyWording.presets.withStatement",
  },
  {
    value: "indigent",
    label: "issuances.new.residencyWording.presets.indigent",
  },
  {
    value: "calamity",
    label: "issuances.new.residencyWording.presets.calamity",
  },
  {
    value: "deceased",
    label: "issuances.new.residencyWording.presets.deceased",
  },
  { value: "custom", label: "issuances.new.residencyWording.presets.custom" },
] as const satisfies readonly {
  value: ResidencyPresetId
  label: string
}[]
const titles = ["Mr.", "Ms.", "Mrs."] as const
const sinceKinds = [
  { value: "birth", label: "issuances.new.residencyWording.sinceKinds.birth" },
  { value: "year", label: "issuances.new.residencyWording.sinceKinds.year" },
  {
    value: "monthYear",
    label: "issuances.new.residencyWording.sinceKinds.monthYear",
  },
] as const
const untilKinds = [
  {
    value: "present",
    label: "issuances.new.residencyWording.untilKinds.present",
  },
  { value: "death", label: "issuances.new.residencyWording.untilKinds.death" },
  { value: "year", label: "issuances.new.residencyWording.untilKinds.year" },
] as const
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium"

type Props = {
  /** The text that prints (saved as the additional statement). */
  value: string
  onChange: (next: string) => void
  resident: {
    id: string
    name: string
    address: string
    sinceBirth: boolean
    sinceYear?: number
  } | null
  purpose: string
  invalid?: boolean
  describedBy?: string
}

/**
 * "Certificate wording" (patch 366). The presets and options only fill the text box; the text in the box is what prints
 * and what is saved. Nothing else of this panel is stored.
 */
export function ResidencyWording({
  value,
  onChange,
  resident,
  purpose,
  invalid,
  describedBy,
}: Props) {
  const { t, i18n } = useTranslation()
  const translated = <V extends string>(
    options: readonly { value: V; label: ParseKeys }[],
  ) =>
    options.map((option) => ({
      value: option.value,
      label: String(t(option.label as never)),
    }))
  const monthName = new Intl.DateTimeFormat(
    i18n.language === "fil" ? "fil-PH" : "en-PH",
    { month: "long" },
  )
  const monthOptions = months.map((month, index) => ({
    value: month,
    label: monthName.format(new Date(2000, index, 1)),
  }))
  const [preset, setPreset] = useState<ResidencyPresetId>("standard")
  const [since, setSince] = useState<ResidencySince["kind"]>("birth")
  const [sinceYear, setSinceYear] = useState("")
  const [sinceMonth, setSinceMonth] = useState("January")
  const [until, setUntil] = useState<ResidencyUntil["kind"]>("present")
  const [untilYear, setUntilYear] = useState("")
  const [registered, setRegistered] = useState(true)
  const [requesterTitle, setRequesterTitle] = useState("")
  const [requester, setRequester] = useState("")
  const [notForLoan, setNotForLoan] = useState(false)
  const [others, setOthers] = useState("")
  const [statement, setStatement] = useState("")
  const [age, setAge] = useState("")
  const [income, setIncome] = useState("")
  const [incidentDate, setIncidentDate] = useState("")
  const [blotter, setBlotter] = useState("")
  // True once the person types in the text box: the options then stop rewriting it until "Replace the text" is pressed.
  const edited = useRef(false)
  // The person last seen (null before the first one): the first person keeps a text that was already there (a saved draft or a record being edited).
  const lastResident = useRef<string | null>(null)
  const residentId = resident?.id ?? ""

  // A new resident starts from the record: since birth, or the year on file.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of person resets the options
  useEffect(() => {
    if (!resident || lastResident.current === residentId) return
    edited.current = lastResident.current === null && Boolean(value.trim())
    lastResident.current = residentId
    if (resident.sinceBirth) setSince("birth")
    else if (resident.sinceYear) {
      setSince("year")
      setSinceYear(String(resident.sinceYear))
    }
  }, [residentId])
  // A loan purpose adds the "not applicable for any loan purposes" sentence by default.
  useEffect(() => {
    setNotForLoan(/loan/i.test(purpose))
  }, [purpose])

  const sinceValue: ResidencySince =
    since === "year"
      ? { kind: "year", year: sinceYear }
      : since === "monthYear"
        ? { kind: "monthYear", month: sinceMonth, year: sinceYear }
        : { kind: "birth" }
  const untilValue: ResidencyUntil =
    until === "year"
      ? { kind: "year", year: untilYear }
      : until === "death"
        ? { kind: "death" }
        : { kind: "present" }
  const input: ResidencyBodyInput = {
    ...emptyBodyInput(),
    name: resident?.name ?? "",
    address: resident?.address ?? "",
    since: sinceValue,
    until: untilValue,
    registered,
    requester,
    requesterTitle: requester ? requesterTitle : "",
    purpose,
    notForLoan,
    names: [
      resident?.name ?? "",
      ...others.split(/\r?\n/).map((line) => line.trim()),
    ].filter(Boolean),
    statement,
    age,
    income,
    incidentDate,
    blotterNumber: blotter,
  }
  const generated =
    preset === "custom" || !resident ? "" : buildResidencyBody(preset, input)

  // biome-ignore lint/correctness/useExhaustiveDependencies: refill only when the generated wording changes
  useEffect(() => {
    if (preset === "custom" || !resident) return
    if (edited.current && value.trim()) return
    if (generated !== value) onChange(generated)
  }, [generated])

  const used = residencyBodyLineCount(value)
  const over = used > RESIDENCY_BODY_LINES
  const select = (
    id: string,
    current: string,
    options: { value: string; label: string }[],
    set: (next: string) => void,
  ) => (
    <SelectField
      id={id}
      value={current}
      options={options}
      onChange={(next) => set(String(next))}
    />
  )
  const text = (
    id: string,
    current: string,
    set: (next: string) => void,
    max = 80,
  ) => (
    <input
      id={id}
      type="text"
      value={current}
      maxLength={max}
      onChange={(event) => set(event.target.value)}
      className={formControlClass}
      autoComplete="off"
    />
  )

  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4 sm:col-span-2">
      <div>
        <p className="text-sm font-semibold">
          {t("issuances.new.residencyWording.title")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("issuances.new.residencyWording.intro")}
        </p>
      </div>
      {!resident ? (
        <p className="text-sm text-muted-foreground">
          {t("issuances.new.residencyWording.chooseResident")}
        </p>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <label className={labelClass} htmlFor="residency-preset">
            {t("issuances.new.residencyWording.startFrom")}
            {select("residency-preset", preset, translated(presets), (next) => {
              edited.current = false
              setPreset(next as ResidencyPresetId)
            })}
          </label>
          <div className="flex min-w-0 flex-col gap-4">
            <label className={labelClass} htmlFor="residency-since">
              {t("issuances.new.residencyWording.residing")}
              {select(
                "residency-since",
                since,
                translated(sinceKinds),
                (next) => setSince(next as ResidencySince["kind"]),
              )}
            </label>
            {since === "birth" ? null : (
              <div className="grid grid-cols-2 gap-2">
                {since === "monthYear" ? (
                  <label className={labelClass} htmlFor="residency-since-month">
                    {t("issuances.new.residencyWording.month")}
                    {select(
                      "residency-since-month",
                      sinceMonth,
                      monthOptions,
                      setSinceMonth,
                    )}
                  </label>
                ) : null}
                <label className={labelClass} htmlFor="residency-since-year">
                  {t("issuances.new.residencyWording.year")}
                  {text("residency-since-year", sinceYear, setSinceYear, 4)}
                </label>
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <label className={labelClass} htmlFor="residency-until">
              {t("issuances.new.residencyWording.until")}
              {select(
                "residency-until",
                until,
                translated(untilKinds),
                (next) => setUntil(next as ResidencyUntil["kind"]),
              )}
            </label>
            {until === "year" ? (
              <label className={labelClass} htmlFor="residency-until-year">
                {t("issuances.new.residencyWording.year")}
                {text("residency-until-year", untilYear, setUntilYear, 4)}
              </label>
            ) : null}
          </div>
          <label className={labelClass} htmlFor="residency-requester-title">
            {t("issuances.new.residencyWording.requesterTitle")}
            {select(
              "residency-requester-title",
              requesterTitle,
              [
                {
                  value: "",
                  label: t("issuances.new.residencyWording.titles.none"),
                },
                ...titles.map((title) => ({ value: title, label: title })),
              ],
              setRequesterTitle,
            )}
          </label>
          <label
            className={cn(labelClass, "sm:col-span-2")}
            htmlFor="residency-requester"
          >
            {t("issuances.new.residencyWording.requesterName")}
            {text("residency-requester", requester, setRequester)}
          </label>
          <div className="flex min-h-11 flex-wrap items-center gap-x-8 gap-y-2 sm:col-span-2 xl:col-span-3">
            <CheckField
              id="residency-registered"
              checked={registered}
              onChange={setRegistered}
              label={t("issuances.new.residencyWording.registered")}
            />
            <CheckField
              id="residency-not-for-loan"
              checked={notForLoan}
              onChange={setNotForLoan}
              label={t("issuances.new.residencyWording.notForLoan")}
            />
          </div>
          {preset === "several" ? (
            <label
              className={cn(labelClass, "sm:col-span-2 xl:col-span-3")}
              htmlFor="residency-others"
            >
              {t("issuances.new.residencyWording.others")}
              <textarea
                id="residency-others"
                value={others}
                onChange={(event) => setOthers(event.target.value)}
                className={cn(formControlClass, "h-auto py-2")}
                rows={3}
              />
            </label>
          ) : null}
          {preset === "withStatement" ? (
            <label
              className={cn(labelClass, "sm:col-span-2 xl:col-span-3")}
              htmlFor="residency-statement"
            >
              {t("issuances.new.residencyWording.statement")}
              <textarea
                id="residency-statement"
                value={statement}
                onChange={(event) => setStatement(event.target.value)}
                className={cn(formControlClass, "h-auto py-2")}
                rows={2}
              />
            </label>
          ) : null}
          {preset === "indigent" ? (
            <div className="grid items-start gap-4 sm:col-span-2 sm:grid-cols-2 xl:col-span-3">
              <label className={labelClass} htmlFor="residency-age">
                {t("issuances.new.residencyWording.age")}
                {text("residency-age", age, setAge, 3)}
              </label>
              <label className={labelClass} htmlFor="residency-income">
                {t("issuances.new.residencyWording.income")}
                {text("residency-income", income, setIncome)}
              </label>
            </div>
          ) : null}
          {preset === "calamity" ? (
            <div className="grid items-start gap-4 sm:col-span-2 sm:grid-cols-2 xl:col-span-3">
              <label className={labelClass} htmlFor="residency-incident">
                {t("issuances.new.residencyWording.incidentDate")}
                <DateField
                  id="residency-incident"
                  value={incidentDate}
                  onChange={setIncidentDate}
                />
              </label>
              <label className={labelClass} htmlFor="residency-blotter">
                {t("issuances.new.residencyWording.blotter")}
                {text("residency-blotter", blotter, setBlotter, 40)}
              </label>
            </div>
          ) : null}
        </div>
      )}
      <div className={labelClass}>
        <label htmlFor="residency-body">
          {t("issuances.new.residencyWording.bodyLabel")}
        </label>
        <textarea
          id="residency-body"
          value={value}
          maxLength={RESIDENCY_BODY_MAX}
          onChange={(event) => {
            edited.current = true
            onChange(event.target.value)
          }}
          className={cn(
            formControlClass,
            invalid && "border-destructive",
            "h-auto py-2",
          )}
          rows={7}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
        <span
          className={cn(
            "text-xs font-normal",
            over ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {t("issuances.new.residencyWording.count", {
            used: value.length,
            max: RESIDENCY_BODY_MAX,
            lines: used,
            maxLines: RESIDENCY_BODY_LINES,
          })}{" "}
          {over ? `${t("issuances.new.residencyWording.tooLong")} ` : ""}
          {t("issuances.new.residencyWording.emptyHint")}
        </span>
        {resident && preset !== "custom" ? (
          <button
            type="button"
            className="self-start text-xs font-medium underline underline-offset-2"
            onClick={() => {
              edited.current = false
              onChange(generated)
            }}
          >
            {t("issuances.new.residencyWording.replace")}
          </button>
        ) : null}
      </div>
    </div>
  )
}
