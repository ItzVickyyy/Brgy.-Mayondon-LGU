import { useEffect, useRef, useState } from "react"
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

/** Plain English like the nearby hard-coded labels; Filipino text for this panel is pending (patch 366). */
const presets: { value: ResidencyPresetId; label: string }[] = [
  { value: "standard", label: "Standard residency" },
  { value: "several", label: "Several residents" },
  { value: "withStatement", label: "Residency plus statement" },
  { value: "indigent", label: "Indigent or low income (age and income)" },
  { value: "calamity", label: "House damaged by a calamity" },
  { value: "deceased", label: "Deceased (until the time of death)" },
  { value: "custom", label: "Custom (type everything)" },
]
const titles = [
  { value: "", label: "No title" },
  { value: "Mr.", label: "Mr." },
  { value: "Ms.", label: "Ms." },
  { value: "Mrs.", label: "Mrs." },
]
const sinceKinds = [
  { value: "birth", label: "Since birth" },
  { value: "year", label: "Since a year" },
  { value: "monthYear", label: "Since a month and year" },
]
const untilKinds = [
  { value: "present", label: "Up to present" },
  { value: "death", label: "Until the time of death" },
  { value: "year", label: "Up to a year" },
]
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
].map((month) => ({ value: month, label: month }))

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
        <p className="text-sm font-semibold">Certificate wording</p>
        <p className="text-xs text-muted-foreground">
          Choose a start and the options; they fill the box below. The text in
          the box is what prints and what is saved, so change it freely.
        </p>
      </div>
      {!resident ? (
        <p className="text-sm text-muted-foreground">
          Choose a resident first. The wording is filled from the record.
        </p>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <label className={labelClass} htmlFor="residency-preset">
            Start from
            {select("residency-preset", preset, presets, (next) => {
              edited.current = false
              setPreset(next as ResidencyPresetId)
            })}
          </label>
          <div className="flex min-h-11 items-end">
            <CheckField
              id="residency-registered"
              checked={registered}
              onChange={setRegistered}
              label='Say "registered resident"'
            />
          </div>
          <label className={labelClass} htmlFor="residency-since">
            Residing
            {select("residency-since", since, sinceKinds, (next) =>
              setSince(next as ResidencySince["kind"]),
            )}
          </label>
          {since === "birth" ? (
            <span />
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {since === "monthYear" ? (
                <label className={labelClass} htmlFor="residency-since-month">
                  Month
                  {select(
                    "residency-since-month",
                    sinceMonth,
                    months,
                    setSinceMonth,
                  )}
                </label>
              ) : null}
              <label className={labelClass} htmlFor="residency-since-year">
                Year
                {text("residency-since-year", sinceYear, setSinceYear, 4)}
              </label>
            </div>
          )}
          <label className={labelClass} htmlFor="residency-until">
            Until
            {select("residency-until", until, untilKinds, (next) =>
              setUntil(next as ResidencyUntil["kind"]),
            )}
          </label>
          {until === "year" ? (
            <label className={labelClass} htmlFor="residency-until-year">
              Year
              {text("residency-until-year", untilYear, setUntilYear, 4)}
            </label>
          ) : (
            <span />
          )}
          <label className={labelClass} htmlFor="residency-requester-title">
            Requested by (title)
            {select(
              "residency-requester-title",
              requesterTitle,
              titles,
              setRequesterTitle,
            )}
          </label>
          <label className={labelClass} htmlFor="residency-requester">
            Requester's name (empty: the resident)
            {text("residency-requester", requester, setRequester)}
          </label>
          <div className="flex min-h-11 items-center sm:col-span-2">
            <CheckField
              id="residency-not-for-loan"
              checked={notForLoan}
              onChange={setNotForLoan}
              label='Add "NOT APPLICABLE FOR ANY LOAN PURPOSES"'
            />
          </div>
          {preset === "several" ? (
            <label
              className={cn(labelClass, "sm:col-span-2")}
              htmlFor="residency-others"
            >
              Other residents, one name per line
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
              className={cn(labelClass, "sm:col-span-2")}
              htmlFor="residency-statement"
            >
              Statement to add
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
            <>
              <label className={labelClass} htmlFor="residency-age">
                Age
                {text("residency-age", age, setAge, 3)}
              </label>
              <label className={labelClass} htmlFor="residency-income">
                Income (for example "PHP 5,000 a month")
                {text("residency-income", income, setIncome)}
              </label>
            </>
          ) : null}
          {preset === "calamity" ? (
            <>
              <label className={labelClass} htmlFor="residency-incident">
                Date of the calamity
                <DateField
                  id="residency-incident"
                  value={incidentDate}
                  onChange={setIncidentDate}
                />
              </label>
              <label className={labelClass} htmlFor="residency-blotter">
                Blotter number
                {text("residency-blotter", blotter, setBlotter, 40)}
              </label>
            </>
          ) : null}
        </div>
      )}
      <div className={labelClass}>
        <label htmlFor="residency-body">The certificate text</label>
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
          rows={10}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
        <span
          className={cn(
            "text-xs font-normal",
            over ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {value.length} of {RESIDENCY_BODY_MAX} characters, about {used} of{" "}
          {RESIDENCY_BODY_LINES} printed lines.
          {over ? " Too long: the last lines will print smaller." : ""} Leave
          the box empty to print the standard wording.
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
            Replace the text with the wording from the options above
          </button>
        ) : null}
      </div>
    </div>
  )
}
