import { Eye, Search, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  PageCheckbox,
  RowCheckbox,
  selectCol,
} from "@/components/Common/SelectionControls"
import { SortLabel } from "@/components/Common/SortLabel"
import {
  TablePagination,
  usePagination,
} from "@/components/Common/TablePagination"
import { Button } from "@/components/ui/button"
import { civilStatusLabel, sexLabel } from "@/lib/residentLabels"
import { formatBusinessDate } from "@/lib/residents"
import { rowOpen } from "@/lib/rowOpen"
import { useRowSelection } from "@/lib/useRowSelection"
import { useSort } from "@/lib/useSort"
import {
  fullName,
  SAMPLE_RESIDENTS,
  type SampleResident,
  sampleAddress,
  sampleAge,
} from "./auth-records-sample"

const COLUMNS = ["resident", "address", "birthdate", "sex", "actions"] as const

/* Same look and behaviour as Records Management > Resident List (same heading buttons,
   checkboxes, pagination, labels and strings), but on made-up rows and with no server.
   The table, a short table and a list of cards are chosen by the width of this box,
   as in the real page. */
export function AuthRecordsTable() {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState<SampleResident | null>(null)

  const found = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return SAMPLE_RESIDENTS
    return SAMPLE_RESIDENTS.filter((r) =>
      [fullName(r), r.idNumber, sampleAddress(r)]
        .join(" ")
        .toLowerCase()
        .includes(q),
    )
  }, [search])

  const sort = useSort(found, {
    resident: fullName,
    address: sampleAddress,
    birthdate: (r) => r.birthdate,
    sex: (r) => r.sex,
  })
  const pager = usePagination(sort.sorted, 4, `${sort.key}|${search}`)
  const pick = useRowSelection(
    pager.paginatedItems,
    (r: SampleResident) => String(r.id),
    found.map((r) => String(r.id)),
  )

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const label = (column: (typeof COLUMNS)[number]) =>
    t(`records.list.columns.${column}`)

  return (
    <section
      data-testid="showcase-records"
      className="showcase-win @container/rec relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl"
    >
      <div className="flex flex-col gap-2.5 border-b p-3.5 @[30rem]/rec:p-4">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">
            {t("records.list.title")}
          </h3>
          <p className="showcase-win-desc mt-0.5 text-xs text-muted-foreground">
            {t("records.list.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">{t("records.list.searchLabel")}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              data-testid="showcase-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("records.list.searchPlaceholder")}
              className="h-11 w-full min-w-0 rounded-md border border-input bg-transparent pl-9 pr-3 text-sm outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </label>
          {/* The row for the selection tools keeps its height, so ticking never moves the table. */}
          <div
            className="flex min-h-11 items-center gap-2 text-xs"
            aria-live="polite"
          >
            {pick.count > 0 ? (
              <>
                <span
                  data-testid="showcase-selected"
                  className="font-medium text-brand"
                >
                  {t("common.selection.count", { count: pick.count })}
                </span>
                <button
                  type="button"
                  data-testid="showcase-clear"
                  onClick={pick.clear}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 font-medium text-brand outline-none hover:bg-brand/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  {t("common.selection.clear")}
                </button>
              </>
            ) : (
              <span className="hidden text-muted-foreground @[30rem]/rec:inline">
                {t("common.selection.hint")}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="showcase-table">
        <table className="w-full text-left text-xs">
          <thead className="showcase-head-row bg-muted/50 uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className={selectCol}>
                <PageCheckbox
                  all={pick.allOnPage}
                  some={pick.someOnPage}
                  onChange={pick.togglePage}
                />
              </th>
              {COLUMNS.map((column) => (
                <th
                  key={column}
                  aria-sort={sort.ariaSort(column)}
                  data-col={column}
                  className="px-2 py-3 align-middle font-medium"
                >
                  <SortLabel
                    sort={sort}
                    column={column}
                    label={label(column)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {pager.paginatedItems.map((r) => (
              <tr
                key={r.id}
                {...rowOpen(() => setOpen(r))}
                className="showcase-row transition-colors hover:bg-muted/30"
              >
                <td className={`${selectCol} showcase-cell-pick`}>
                  <RowCheckbox
                    label={fullName(r)}
                    checked={pick.isSelected(String(r.id))}
                    onChange={() => pick.toggle(String(r.id))}
                  />
                </td>
                <td className="px-2 py-2.5 align-middle" data-col="resident">
                  <p className="text-[0.8rem] font-semibold">{fullName(r)}</p>
                  <p className="mt-0.5 font-mono text-[0.7rem] text-muted-foreground">
                    {r.idNumber}
                  </p>
                </td>
                <td className="px-2 py-2.5 align-middle" data-col="address">
                  <div className="line-clamp-2 max-w-[9rem] break-words showcase-flat">
                    {sampleAddress(r)}
                  </div>
                </td>
                <td className="px-2 py-2.5 align-middle" data-col="birthdate">
                  <span className="whitespace-nowrap">
                    {formatBusinessDate(r.birthdate)}
                  </span>
                  {" · "}
                  <span className="whitespace-nowrap">
                    {t("records.ageYears", { age: sampleAge(r.birthdate) })}
                  </span>
                </td>
                <td className="px-2 py-2.5 align-middle" data-col="sex">
                  {sexLabel(r.sex, t)}
                </td>
                <td
                  className="px-2 py-2.5 align-middle showcase-cell-act"
                  data-col="actions"
                >
                  <Button
                    type="button"
                    variant="tintTeal"
                    size="sm"
                    data-testid={`showcase-view-${r.id}`}
                    aria-label={`${t("records.actions.viewProfile")}: ${fullName(r)}`}
                    onClick={() => setOpen(r)}
                  >
                    <Eye aria-hidden="true" />
                    {t("records.actions.viewProfile")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {pager.total === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-semibold">
              {t("records.list.empty.title")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("records.list.empty.description")}
            </p>
          </div>
        ) : null}
      </div>

      <div className="showcase-pager">
        <TablePagination
          start={pager.start}
          end={pager.end}
          total={pager.total}
          pageIndex={pager.pageIndex}
          pageCount={pager.pageCount}
          onPageChange={pager.setPageIndex}
          pageSizeOptions={[]}
        />
      </div>

      {open ? (
        <div
          role="dialog"
          aria-label={t("records.profile.title")}
          data-testid="showcase-profile"
          className="absolute inset-0 z-10 flex flex-col overflow-y-auto bg-card"
        >
          <div className="flex items-start justify-between gap-3 border-b p-4">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              >
                {open.first[0]}
                {open.last[0]}
              </span>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">
                  {fullName(open)}
                </h3>
                <p className="font-mono text-xs text-muted-foreground">
                  {open.idNumber}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="showcase-profile-close"
              onClick={() => setOpen(null)}
            >
              <X aria-hidden="true" />
              {t("login.showcase.records.back")}
            </Button>
          </div>
          <dl className="grid gap-x-4 gap-y-3 p-4 text-xs @[26rem]/rec:grid-cols-2">
            {[
              [label("address"), sampleAddress(open)],
              [
                label("birthdate"),
                `${formatBusinessDate(open.birthdate)} · ${t("records.ageYears", { age: sampleAge(open.birthdate) })}`,
              ],
              [label("sex"), sexLabel(open.sex, t)],
              [
                t("records.list.columns.civilStatus"),
                civilStatusLabel(open.civilStatus, t),
              ],
              [t("records.list.columns.occupation"), open.occupation],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="uppercase tracking-wide text-muted-foreground">
                  {term}
                </dt>
                <dd className="mt-0.5 text-[0.8rem] font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-auto px-4 pb-4 text-[0.7rem] text-muted-foreground">
            {t("login.showcase.samplesNote")}
          </p>
        </div>
      ) : null}
    </section>
  )
}
