import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { ParseKeys, TFunction } from "i18next"
import {
  Archive,
  ArchiveRestore,
  Ban,
  CalendarDays,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Pencil,
  Printer,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import type {
  IssuanceListItem,
  IssuancePublic,
  issuancesListIssuancesData,
} from "@/client"
import { DashboardService, IssuancesService, LookupsService } from "@/client"
import { ConfirmDialog } from "@/components/Common/ConfirmDialog"
import { DateRangeField } from "@/components/Common/DateRangeField"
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
import { RowActions } from "@/components/Common/RowActions"
import { Select } from "@/components/Common/Select"
import {
  PageCheckbox,
  RowCheckbox,
  SelectionBar,
  selectCol,
} from "@/components/Common/SelectionControls"
import { SortLabel } from "@/components/Common/SortLabel"
import { statusStyles } from "@/components/Common/statusStyles"
import { TablePagination } from "@/components/Common/TablePagination"
import { IssuanceExportDialog } from "@/components/Issuances/IssuanceExportDialog"
import { SummaryCard } from "@/components/Issuances/IssuanceLayout"
import type { DocumentCode } from "@/components/Issuances/NewIssuance/documentConfig"
import { issuanceApi } from "@/components/Issuances/NewIssuance/issuanceApi"
import { PrintModeDialog } from "@/components/Issuances/PrintModeDialog"
import { useExportIssuance } from "@/components/Issuances/useExportIssuance"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import useAuth from "@/hooks/useAuth"
import { isSystemAdministrator } from "@/lib/access"
import { cardTable } from "@/lib/cardTable"
import { documentTypeLabel } from "@/lib/issuanceLabels"
import { formatLocaleDate } from "@/lib/locale"
import { templateIdByDocumentCode } from "@/lib/print/buildPrintData"
import type { ExportFormat } from "@/lib/print/exportDocument"
import { type PrintMode, setPrintMode } from "@/lib/print/printMode"
import { formatBusinessDate, readApiError } from "@/lib/residents"
import { rowOpen } from "@/lib/rowOpen"
import { useRowSelection } from "@/lib/useRowSelection"
import { useServerSort } from "@/lib/useSort"
import { cn } from "@/lib/utils"

type StatusFilter = "all" | "issued" | "draft" | "voided"
type HistoryView = "active" | "archived"
type PendingAction = {
  item: IssuanceListItem
  action: "void" | "discard" | "correct" | "archive" | "restore"
}

type BulkAction = {
  action: "void" | "archive"
  targets: IssuanceListItem[]
  /** Ticked rows the action does not apply to (drafts, voided, archived). */
  skipped: number
}

/** How many reference numbers the bulk confirm dialog names before "and n more". */
const BULK_NAMED = 5

/** Server sort columns of `GET /issuances/` (316). */
type IssuanceSortBy = NonNullable<
  issuancesListIssuancesData["query"]
>["sort_by"]

const historyColumns = [
  "resident",
  "document",
  "purpose",
  "dateIssued",
  "validUntil",
  "status",
  "actions",
] as const
const filterLabelClass =
  "flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground"

// The API status word -> the English key `statusStyles` is looked up by, and
// the translation key for the shown label. Unknown statuses show as stored.
const statusStyleKey: Record<string, string> = {
  issued: "Issued",
  draft: "Pending",
  voided: "Voided",
}
const statusLabelKeys = {
  issued: "issuances.history.status.issued",
  draft: "issuances.history.status.draft",
  voided: "issuances.history.status.voided",
} as const satisfies Record<string, ParseKeys>

function statusLabel(status: string, t: TFunction) {
  const key = statusLabelKeys[status as keyof typeof statusLabelKeys]
  return key ? t(key) : status
}

function manilaToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })
}

function DetailRow({
  label,
  value,
  wide = false,
}: {
  label: string
  value?: string | null
  /** Long text (address, remarks, reasons) takes the full width. */
  wide?: boolean
}) {
  return (
    <div
      className={`rounded-lg border bg-card px-4 py-3 text-sm ${wide ? "sm:col-span-2" : ""}`}
    >
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 min-w-0 whitespace-pre-line break-words font-medium">
        {value || "—"}
      </dd>
    </div>
  )
}

function IssuanceDetailsDialog({
  item,
  documentName,
  purposeName,
  onClose,
}: {
  item: IssuanceListItem | null
  documentName: string
  purposeName: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const detailQuery = useQuery({
    queryKey: ["issuance", item?.id],
    enabled: item !== null,
    queryFn: async (): Promise<IssuancePublic> =>
      (
        await IssuancesService.getIssuance({
          path: { issuance_id: item?.id ?? "" },
        })
      ).data,
  })
  const detail = detailQuery.data

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={`${modalShell} sm:max-w-2xl`}>
        {item ? (
          <>
            <DialogHeader className={modalHeader}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <DialogTitle className="text-xl leading-snug">
                  {documentName}
                </DialogTitle>
                <Badge
                  variant="outline"
                  className={statusStyles[statusStyleKey[item.status] ?? ""]}
                >
                  {statusLabel(item.status, t)}
                </Badge>
              </div>
              <DialogDescription>
                {item.reference_no ??
                  t("issuances.history.details.draftNotNumbered")}{" "}
                · {item.resident_name}
              </DialogDescription>
            </DialogHeader>
            <div className={modalBody}>
            {detailQuery.isLoading ? (
              <LoadingState title={t("issuances.history.details.loading")} />
            ) : detailQuery.isError || !detail ? (
              <ErrorState
                title={t("issuances.history.details.loadError")}
                onRetry={() => detailQuery.refetch()}
              />
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2">
                <DetailRow
                  label={t("issuances.history.details.status")}
                  value={statusLabel(detail.status, t)}
                />
                <DetailRow
                  label={t("issuances.history.details.documentDate")}
                  value={formatBusinessDate(detail.issue_date)}
                />
                <DetailRow
                  label={t("issuances.history.details.validUntil")}
                  value={
                    detail.expires_on
                      ? formatBusinessDate(detail.expires_on)
                      : null
                  }
                />
                <DetailRow
                  label={t("issuances.history.details.purpose")}
                  value={purposeName}
                />
                <DetailRow
                  label={t("issuances.history.details.remarks")}
                  value={detail.remarks}
                  wide
                />
                <DetailRow
                  label={t("issuances.history.details.address")}
                  value={detail.snapshot?.address_line}
                  wide
                />
                <DetailRow
                  label={t("issuances.history.details.receiptNo")}
                  value={
                    detail.payment
                      ? detail.payment.is_free
                        ? detail.payment.free_basis === "developers_privilege"
                          ? t("issuances.history.details.freeOfChargePrivilege")
                          : t("issuances.history.details.freeOfCharge")
                        : detail.payment.official_receipt_no
                      : null
                  }
                />
                <DetailRow
                  label={t("issuances.history.details.issuedAt")}
                  value={
                    detail.issued_at
                      ? formatLocaleDate(new Date(detail.issued_at), {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: "Asia/Manila",
                        })
                      : null
                  }
                />
                {detail.correction_reason ? (
                  <DetailRow
                    label={t("issuances.history.details.correctionReason")}
                    value={detail.correction_reason}
                    wide
                  />
                ) : null}
                {detail.void_reason ? (
                  <DetailRow
                    label={t("issuances.history.details.voidReason")}
                    value={detail.void_reason}
                    wide
                  />
                ) : null}
                {detail.archived_at ? (
                  <>
                    <DetailRow
                      label={t("issuances.history.details.archivedOn")}
                      value={formatLocaleDate(new Date(detail.archived_at), {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "Asia/Manila",
                      })}
                    />
                    <DetailRow
                      label={t("issuances.history.details.archivedBy")}
                      value={detail.archived_by_name}
                    />
                    <DetailRow
                      label={t("issuances.history.details.archiveReason")}
                      value={detail.archive_reason}
                      wide
                    />
                  </>
                ) : null}
              </dl>
            )}
            </div>
            <DialogFooter className={modalFooter}>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("issuances.history.details.close")}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export function IssuanceHistory({
  onNotice,
  onContinueDraft,
  onPrint,
}: {
  onNotice: (message: string) => void
  onContinueDraft: (id: string) => void
  onPrint: (
    item: IssuanceListItem,
    mode?: PrintMode,
    pages?: number[],
    stampOnly?: boolean,
    // biome-ignore lint/suspicious/noConfusingVoidType: the print callback may return nothing
  ) => Promise<string | void> | string | void
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const isAdmin = isSystemAdministrator(user)
  const queryClient = useQueryClient()
  const { exportIssuance } = useExportIssuance()
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [view, setView] = useState<HistoryView>("active")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [pageIndex, setPageIndex] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const [viewItem, setViewItem] = useState<IssuanceListItem | null>(null)
  const [pending, setPending] = useState<PendingAction | null>(null)
  // The bulk action waiting for its reason, with the rows it will act on.
  const [bulk, setBulk] = useState<BulkAction | null>(null)
  // The row whose Print popup (data only / form and data) is open.
  const [printItem, setPrintItem] = useState<IssuanceListItem | null>(null)
  // The row whose Export popup is open.
  const [exportItem, setExportItem] = useState<{
    item: IssuanceListItem
    documentName: string
  } | null>(null)
  const [errorNotice, setErrorNotice] = useState("")
  // Heading clicks sort the whole history on the server, not one page (316).
  const sort = useServerSort({
    resident: "resident",
    document: "document",
    purpose: "purpose",
    dateIssued: "issue_date",
    validUntil: "expires_on",
    status: "status",
  })

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      300,
    )
    return () => window.clearTimeout(timer)
  }, [search])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the filters are the trigger.
  useEffect(() => {
    setPageIndex(0)
  }, [
    debouncedSearch,
    typeFilter,
    statusFilter,
    view,
    dateFrom,
    dateTo,
    sort.key,
    pageSize,
  ])

  const documentTypesQuery = useQuery({
    queryKey: ["lookups", "document-types"],
    queryFn: async () => (await LookupsService.listDocumentTypes()).data,
  })
  const purposesQuery = useQuery({
    queryKey: ["lookups", "issuance-purposes"],
    queryFn: async () => (await LookupsService.listIssuancePurposes()).data,
  })
  const documentTypes = documentTypesQuery.data ?? []
  const documentNames = new Map(
    documentTypes.map((type) => [
      type.id,
      documentTypeLabel(type.code, type.name, t),
    ]),
  )
  const purposeNames = new Map(
    (purposesQuery.data ?? []).map((purpose) => [purpose.id, purpose.name]),
  )

  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo)
  const historyQuery = useQuery({
    queryKey: [
      "issuances",
      debouncedSearch,
      typeFilter,
      statusFilter,
      view,
      dateFrom,
      dateTo,
      sort.key,
      pageIndex,
      pageSize,
    ],
    queryFn: async () =>
      (
        await IssuancesService.listIssuances({
          query: {
            q: debouncedSearch || undefined,
            document_type_id: typeFilter ? Number(typeFilter) : undefined,
            status: statusFilter,
            archived: view === "archived" ? "only" : "exclude",
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
            sort_by: sort.by as IssuanceSortBy,
            sort_dir: sort.by ? sort.dir : undefined,
            skip: pageIndex * pageSize,
            limit: pageSize,
          },
        })
      ).data,
    placeholderData: keepPreviousData,
    enabled: !dateRangeInvalid,
  })
  const items = historyQuery.data?.data ?? []
  const total = historyQuery.data?.count ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const start = total ? pageIndex * pageSize + 1 : 0
  const end = Math.min((pageIndex + 1) * pageSize, total)
  // Server pages: a selection lasts only while its rows are on screen.
  const pick = useRowSelection(items, (item) => String(item.id))
  const overallQuery = useQuery({
    queryKey: ["issuances-summary", "overall"],
    queryFn: async () =>
      (await DashboardService.dashboard({ query: { period: "overall" } })).data,
  })
  const latestQuery = useQuery({
    queryKey: ["issuances-summary", "latest"],
    queryFn: async () =>
      // null, not undefined, when nothing is issued yet: React Query treats an
      // undefined result as an error.
      (
        (
          await IssuancesService.listIssuances({
            query: { status: "issued", limit: 1 },
          })
        ).data.data[0] ?? null
      ),
  })
  const topType = [...(overallQuery.data?.by_document_type ?? [])].sort(
    (a, b) => b.count - a.count,
  )[0]

  const ticked = pick.pick(items)
  const bulkTargets = {
    archive: ticked.filter(
      (item) => !item.archived_at && item.status !== "draft",
    ),
    void: ticked.filter(
      (item) => !item.archived_at && item.status === "issued",
    ),
  }
  const askBulk = (action: BulkAction["action"]) =>
    setBulk({
      action,
      targets: bulkTargets[action],
      skipped: ticked.length - bulkTargets[action].length,
    })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["issuances"] })
    void queryClient.invalidateQueries({ queryKey: ["issuances-summary"] })
    void queryClient.invalidateQueries({ queryKey: ["issuance"] })
    void queryClient.invalidateQueries({ queryKey: ["barangay-ids"] })
    void queryClient.invalidateQueries({ queryKey: ["barangay-id-count"] })
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] })
    void queryClient.invalidateQueries({ queryKey: ["residents"] })
    void queryClient.invalidateQueries({ queryKey: ["resident-issuances"] })
  }

  const actionMutation = useMutation({
    mutationFn: async ({
      item,
      action,
      reason,
    }: PendingAction & { reason: string }) => {
      if (action === "void") {
        await IssuancesService.void({
          path: { issuance_id: item.id },
          body: { reason },
        })
        return undefined
      }
      if (action === "archive") {
        await IssuancesService.archive({
          path: { issuance_id: item.id },
          body: { reason },
        })
        return undefined
      }
      if (action === "restore") {
        await IssuancesService.restore({ path: { issuance_id: item.id } })
        return undefined
      }
      if (action === "correct")
        return await issuanceApi.correctIssuance(item.id, reason)
      await IssuancesService.discardDraft({ path: { issuance_id: item.id } })
      return undefined
    },
    onSuccess: (createdDraft, { item, action }) => {
      setErrorNotice("")
      if (action === "correct" && createdDraft) {
        onNotice(
          item.reference_no
            ? t("issuances.history.notices.correctionCreated", {
                reference: item.reference_no,
              })
            : t("issuances.history.notices.correctionCreatedDocument"),
        )
        onContinueDraft(createdDraft.id)
      } else if (action === "archive" || action === "restore") {
        onNotice(
          item.reference_no
            ? t(`issuances.history.notices.${action}d`, {
                reference: item.reference_no,
              })
            : t(`issuances.history.notices.${action}dDocument`),
        )
      } else {
        onNotice(
          action === "void"
            ? item.reference_no
              ? t("issuances.history.notices.voided", {
                  reference: item.reference_no,
                })
              : t("issuances.history.notices.voidedDocument")
            : t("issuances.history.notices.discarded"),
        )
      }
      refresh()
    },
    onError: (error) => setErrorNotice(readApiError(error).message),
  })

  // One request per document, one after the other: each is checked and audited
  // on the server like a single void or archive, and one refusal (someone else
  // changed that record meanwhile) does not stop the rest.
  const bulkMutation = useMutation({
    mutationFn: async ({
      action,
      targets,
      reason,
    }: BulkAction & { reason: string }) => {
      let done = 0
      let failure = ""
      for (const item of targets) {
        try {
          const request = { path: { issuance_id: item.id }, body: { reason } }
          if (action === "void") await IssuancesService.void(request)
          else await IssuancesService.archive(request)
          done += 1
        } catch (error) {
          failure ||= `${item.reference_no ?? item.resident_name}: ${readApiError(error).message}`
        }
      }
      return { done, failed: targets.length - done, failure }
    },
    onMutate: () => setErrorNotice(""),
    onSuccess: ({ done, failed, failure }, { action }) => {
      if (done)
        onNotice(
          t(
            action === "void"
              ? "issuances.history.bulk.voided"
              : "issuances.history.bulk.archived",
            { count: done },
          ),
        )
      if (failed)
        setErrorNotice(
          t(
            action === "void"
              ? "issuances.history.bulk.voidFailed"
              : "issuances.history.bulk.archiveFailed",
            { count: failed, message: failure },
          ),
        )
      pick.clear()
      refresh()
    },
  })
  const bulkReferences = (targets: IssuanceListItem[]) => {
    const named = targets
      .slice(0, BULK_NAMED)
      .map((item) => item.reference_no ?? item.resident_name)
      .join(", ")
    return targets.length > BULK_NAMED
      ? t("issuances.history.bulk.andMore", {
          references: named,
          count: targets.length - BULK_NAMED,
        })
      : named
  }
  const bulkDescription = (pendingBulk: BulkAction) => {
    const values = {
      count: pendingBulk.targets.length,
      references: bulkReferences(pendingBulk.targets),
    }
    const main = t(
      pendingBulk.action === "void"
        ? "issuances.history.bulk.voidDescription"
        : "issuances.history.bulk.archiveDescription",
      values,
    )
    return pendingBulk.skipped
      ? `${main} ${t("issuances.history.bulk.skipped", { count: pendingBulk.skipped })}`
      : main
  }

  const hasFilters =
    search.trim() !== "" ||
    typeFilter !== "" ||
    statusFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== ""
  const resetFilters = () => {
    setSearch("")
    setTypeFilter("")
    setStatusFilter("all")
    setDateFrom("")
    setDateTo("")
  }
  const today = manilaToday()

  /** Saves an issued document as a PDF or Word file; the answer goes to the page notice (good news) or the error banner. */
  async function saveCopy(
    item: IssuanceListItem,
    format: ExportFormat,
    documentName: string,
  ) {
    setErrorNotice("")
    const result = await exportIssuance(
      item.id,
      format,
      `${item.reference_no ?? ""} ${documentName} ${item.resident_name}`,
    )
    if (result.ok) onNotice(result.message)
    else setErrorNotice(result.message)
  }
  const latest = latestQuery.data

  return (
    <>
      <div className="print:hidden grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <SummaryCard
          icon={FileCheck2}
          label={t("issuances.history.summary.totalIssued")}
          value={overallQuery.isLoading || overallQuery.isError ? "—" : overallQuery.data?.total_issued ?? 0}
          hint={overallQuery.isError ? t("issuances.history.summary.loadError") : t("issuances.history.summary.totalIssuedHint")}
        />
        <SummaryCard
          icon={CalendarDays}
          label={t("issuances.history.summary.latest")}
          value={
            latestQuery.isLoading || latestQuery.isError
              ? "—"
              : latest
                ? formatBusinessDate(latest.issue_date)
                : t("issuances.history.summary.latestNone")
          }
          hint={latestQuery.isError ? t("issuances.history.summary.loadError") : t("issuances.history.summary.latestHint")}
        />
        <SummaryCard
          icon={FileText}
          label={t("issuances.history.summary.mostIssued")}
          value={overallQuery.isLoading || overallQuery.isError ? "—" : topType && topType.count > 0 ? topType.count : 0}
          hint={
            overallQuery.isError
              ? t("issuances.history.summary.loadError")
              : overallQuery.isLoading
                ? t("issuances.history.summary.loading")
                : topType && topType.count > 0
                ? documentTypeLabel(topType.code, topType.name, t)
                : t("issuances.history.summary.mostIssuedNone")
          }
        />
      </div>

      {errorNotice ? (
        <div
          role="alert"
          className="print:hidden flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
        >
          <p className="flex-1">{errorNotice}</p>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => setErrorNotice("")}
            aria-label={t("issuances.history.dismissError")}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <section className="print:hidden overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col border-b">
          <div className="flex items-center justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="font-semibold tracking-tight">
                {t("issuances.history.title")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("issuances.history.description")}
              </p>
            </div>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11"
                onClick={resetFilters}
              >
                <X aria-hidden="true" />
                {t("issuances.history.resetFilters")}
              </Button>
            ) : null}
          </div>
          <div
            className="flex flex-wrap gap-2 border-t px-4 py-3 sm:px-5"
            role="tablist"
            aria-label={t("issuances.history.views.aria")}
          >
            {(["active", "archived"] as const).map((id) => (
              <Button
                key={id}
                type="button"
                role="tab"
                variant={view === id ? "default" : "ghost"}
                aria-selected={view === id}
                onClick={() => setView(id)}
                className="min-h-11 rounded-md px-3"
              >
                {t(`issuances.history.views.${id}`)}
              </Button>
            ))}
          </div>
          <div className="flex flex-col gap-3 border-t bg-muted/30 p-4 sm:px-5">
          {/* Search and the two dropdowns flex; the joined date range keeps a
              fixed width so it never wraps. The selection tools have their own
              line at every width (398): with Archive and Void they no longer
              fit beside the filters. */}
          <div className="flex flex-col gap-3">
          <div className="grid items-end gap-3 sm:grid-cols-2 min-w-0 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,1fr)_17.5rem]">
            <label
              className={`${filterLabelClass} sm:col-span-2 xl:col-span-1`}
            >
              <span>{t("issuances.history.filters.search")}</span>
              <span className="relative block">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("issuances.history.filters.searchPlaceholder")}
                  className={cn(formControlClass, "pl-9")}
                />
              </span>
            </label>
            <label htmlFor="history-document-type-filter" className={filterLabelClass}>
              <span>{t("issuances.history.filters.documentType")}</span>
              <Select id="history-document-type-filter"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
                className={formControlClass}
              >
                <option value="">
                  {t("issuances.history.filters.allDocumentTypes")}
                </option>
                {documentTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {documentTypeLabel(type.code, type.name, t)}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor="history-status-filter" className={filterLabelClass}>
              <span>{t("issuances.history.filters.status")}</span>
              <Select id="history-status-filter"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as StatusFilter)
                }
                className={formControlClass}
              >
                <option value="all">
                  {t("issuances.history.filters.allStatuses")}
                </option>
                <option value="issued">{statusLabel("issued", t)}</option>
                <option value="draft">{statusLabel("draft", t)}</option>
                <option value="voided">{statusLabel("voided", t)}</option>
              </Select>
            </label>
            <DateRangeField
              className="sm:col-span-2 xl:col-span-1"
              label={t("issuances.history.filters.dated")}
              fromLabel={t("issuances.history.filters.datedFrom")}
              toLabel={t("issuances.history.filters.datedTo")}
              from={dateFrom}
              to={dateTo}
              onFromChange={setDateFrom}
              onToChange={setDateTo}
              max={manilaToday()}
            />
          </div>
        <SelectionBar
          inline
          reserveLine="always"
          lineClassName={
            view === "active"
              ? "min-h-[148px] sm:min-h-11 md:max-[879px]:min-h-[140px]!"
              : "min-h-11"
          }
          barClassName={
            view === "active"
              ? "max-sm:grid max-sm:grid-cols-2 md:max-[879px]:grid! md:max-[879px]:w-full! md:max-[879px]:grid-cols-2"
              : ""
          }
          count={pick.count}
          onClear={pick.clear}
          csvName="issuance-history-selected.csv"
          csvRows={() => [
            historyColumns
              .filter((column) => column !== "actions")
              .map((column) => t(`issuances.history.columns.${column}`)),
            ...pick.pick(items).map((item) => [
              `${item.resident_name} (${item.reference_no ?? t("issuances.history.notNumbered")})`,
              documentNames.get(item.document_type_id) ??
                item.document_type_code,
              (item.purpose_id && purposeNames.get(item.purpose_id)) || "—",
              item.status === "draft"
                ? "—"
                : formatBusinessDate(item.issue_date),
              item.expires_on ? formatBusinessDate(item.expires_on) : "—",
              statusLabel(item.status, t),
            ]),
          ]}
        >
          {view === "active" ? (
            <>
              <Button
                type="button"
                variant="tintAmber"
                size="sm"
                data-testid="selection-archive"
                className="min-h-11"
                disabled={!bulkTargets.archive.length || bulkMutation.isPending}
                onClick={() => askBulk("archive")}
              >
                <Archive aria-hidden="true" />
                {t("issuances.history.bulk.archive", {
                  number: bulkTargets.archive.length,
                })}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                data-testid="selection-void"
                className="min-h-11"
                disabled={!bulkTargets.void.length || bulkMutation.isPending}
                onClick={() => askBulk("void")}
              >
                <Ban aria-hidden="true" />
                {t("issuances.history.bulk.void", {
                  number: bulkTargets.void.length,
                })}
              </Button>
            </>
          ) : null}
        </SelectionBar>
          </div>
          {dateRangeInvalid ? (
            <p role="alert" className="text-sm text-destructive">
              {t("issuances.history.dateRangeInvalid")}
            </p>
          ) : null}
          </div>
        </div>

        {dateRangeInvalid ? (
          <EmptyState
            title={t("issuances.history.invalidDateRangeTitle")}
            description={t("issuances.history.invalidDateRangeDescription")}
          />
        ) : historyQuery.isLoading ? (
          <LoadingState title={t("issuances.history.loading")} />
        ) : historyQuery.isError ? (
          <ErrorState
            title={t("issuances.history.loadError")}
            description={t("issuances.history.loadErrorDescription")}
            onRetry={() => historyQuery.refetch()}
          />
        ) : (
          <>
            <div className={cardTable.box}>
              <table
                className={`w-full min-w-[880px] text-left text-sm @max-[59rem]/cards:min-w-0 ${cardTable.table}`}
              >
                <thead
                  className={`bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground ${cardTable.head}`}
                >
                  <tr>
                    <th className={selectCol}>
                      <PageCheckbox
                        all={pick.allOnPage}
                        some={pick.someOnPage}
                        onChange={pick.togglePage}
                      />
                    </th>
                    {historyColumns.map((column) => (
                      <th
                        key={column}
                        aria-sort={sort.ariaSort(column)}
                        className={`px-2.5 py-3 align-middle font-medium ${column === "actions" ? "sticky right-0 bg-muted sticky-head-cell text-center" : ""}`}
                      >
                        <SortLabel
                          sort={sort}
                          column={column}
                          label={t(`issuances.history.columns.${column}`)}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className={`divide-y ${cardTable.body}`}>
                  {items.map((item) => {
                    const isDraft = item.status === "draft"
                    const isArchived = Boolean(item.archived_at)
                    const isIssued = item.status === "issued" && !isArchived
                    // Every document type that has a print template can be printed and saved; Barangay ID has none yet.
                    const canReprint = Boolean(
                      templateIdByDocumentCode[
                        item.document_type_code as DocumentCode
                      ],
                    )
                    const styleKey = statusStyleKey[item.status] ?? item.status
                    const label = statusLabel(item.status, t)
                    const expired = Boolean(
                      isIssued && item.expires_on && item.expires_on < today,
                    )
                    const documentName =
                      documentNames.get(item.document_type_id) ??
                      item.document_type_code
                    return (
                      <tr
                        key={item.id}
                        {...rowOpen(() => setViewItem(item))}
                        className={`transition-colors hover:bg-muted/30 ${cardTable.row} ${cardTable.selectRow}`}
                      >
                        <td className={`${selectCol} ${cardTable.select}`}>
                          <RowCheckbox
                            label={item.resident_name}
                            checked={pick.isSelected(String(item.id))}
                            onChange={() => pick.toggle(String(item.id))}
                          />
                        </td>
                        <td
                          className={`px-2.5 py-3 align-middle ${cardTable.full} ${cardTable.selectName}`}
                        >
                          <p className="font-semibold">{item.resident_name}</p>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">
                            {item.reference_no ??
                              t("issuances.history.notNumbered")}
                          </p>
                        </td>
                        <td
                          data-label={t("issuances.history.columns.document")}
                          className={`max-w-xs px-2.5 py-3 align-middle ${cardTable.labelled}`}
                        >
                          {documentName}
                        </td>
                        <td
                          data-label={t("issuances.history.columns.purpose")}
                          className={`px-2.5 py-3 align-middle text-muted-foreground ${cardTable.labelled}`}
                        >
                          {(item.purpose_id &&
                            purposeNames.get(item.purpose_id)) ||
                            "—"}
                        </td>
                        <td
                          data-label={t("issuances.history.columns.dateIssued")}
                          className={`whitespace-nowrap px-2.5 py-3 align-middle ${cardTable.labelled}`}
                        >
                          {isDraft ? "—" : formatBusinessDate(item.issue_date)}
                        </td>
                        <td
                          data-label={t("issuances.history.columns.validUntil")}
                          className={`whitespace-nowrap px-2.5 py-3 align-middle ${cardTable.labelled}`}
                        >
                          {item.expires_on ? (
                            <div className="flex flex-col items-start gap-1">
                              <span>{formatBusinessDate(item.expires_on)}</span>
                              {expired ? (
                                <Badge
                                  variant="outline"
                                  className={statusStyles.Expired}
                                >
                                  {t("issuances.history.expired")}
                                </Badge>
                              ) : null}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className={`px-2.5 py-3 align-middle ${cardTable.cell}`}>
                          <Badge
                            variant="outline"
                            className={statusStyles[styleKey]}
                          >
                            {label}
                          </Badge>
                          {isArchived ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {item.archived_by_name
                                ? t("issuances.history.archivedLine", {
                                    date: formatLocaleDate(
                                      new Date(item.archived_at ?? ""),
                                      {
                                        dateStyle: "medium",
                                        timeZone: "Asia/Manila",
                                      },
                                    ),
                                    name: item.archived_by_name,
                                  })
                                : t("issuances.history.archivedLineNoName", {
                                    date: formatLocaleDate(
                                      new Date(item.archived_at ?? ""),
                                      {
                                        dateStyle: "medium",
                                        timeZone: "Asia/Manila",
                                      },
                                    ),
                                  })}
                            </p>
                          ) : null}
                        </td>
                        <td
                          className={`px-2.5 py-3 align-middle sticky right-0 bg-card row-hover-cell sticky-edge ${cardTable.actions}`}
                        >
                          <RowActions
                            className="@max-[59rem]/cards:flex-wrap @max-[59rem]/cards:justify-start"
                            name={item.resident_name}
                            isAdmin={isAdmin}
                            primary={{
                              label: t("issuances.history.actions.view"),
                              variant: "tintTeal",
                              icon: <Eye aria-hidden="true" />,
                              onSelect: () => setViewItem(item),
                            }}
                            actions={[
                              // Edit and Print always stay in their place (View | Edit | Print | ⋯);
                              // when they do not apply to the row they are shown disabled, so the
                              // buttons never move from row to row.
                              {
                                label: t("issuances.history.actions.edit"),
                                variant: "tintBlue" as const,
                                icon: <Pencil aria-hidden="true" />,
                                disabled: !(isIssued || isDraft),
                                title:
                                  isIssued || isDraft
                                    ? undefined
                                    : isArchived
                                      ? t("issuances.history.actions.note.archived")
                                      : t("issuances.history.actions.note.voided"),
                                onSelect: () =>
                                  isDraft
                                    ? onContinueDraft(item.id)
                                    : setPending({
                                        item,
                                        action: "correct",
                                      }),
                              },
                              {
                                label: t("issuances.history.actions.print"),
                                variant: "tintViolet" as const,
                                icon: <Printer aria-hidden="true" />,
                                disabled: !isIssued || !canReprint,
                                ariaLabel: t(
                                  "issuances.history.actions.printFor",
                                  { name: item.resident_name },
                                ),
                                title: isArchived
                                  ? t("issuances.history.actions.note.archived")
                                  : item.status === "voided"
                                    ? t("issuances.history.actions.note.voided")
                                    : isDraft
                                      ? t("issuances.history.actions.note.draft")
                                      : !canReprint
                                        ? t(
                                            "issuances.history.actions.note.noTemplate",
                                          )
                                        : undefined,
                                onSelect: () => setPrintItem(item),
                              },
                            ]}
                            items={[
                              {
                                label: t("issuances.history.actions.export"),
                                hidden: !isIssued,
                                disabled: !canReprint,
                                title: canReprint
                                  ? undefined
                                  : t("issuances.history.actions.printUnavailable"),
                                icon: (
                                  <Download
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                ),
                                onSelect: () =>
                                  setExportItem({ item, documentName }),
                              },
                              {
                                label: t("issuances.history.actions.archive"),
                                icon: (
                                  <Archive
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                ),
                                hidden: isDraft || isArchived,
                                onSelect: () =>
                                  setPending({ item, action: "archive" }),
                              },
                              {
                                label: t("issuances.history.actions.restore"),
                                icon: (
                                  <ArchiveRestore
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                ),
                                hidden: !isArchived,
                                onSelect: () =>
                                  setPending({ item, action: "restore" }),
                              },
                              {
                                label: t("issuances.history.actions.void"),
                                icon: (
                                  <Ban
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                ),
                                hidden: !isIssued,
                                destructive: true,
                                onSelect: () =>
                                  setPending({ item, action: "void" }),
                              },
                              {
                                label: t("issuances.history.actions.discard"),
                                icon: (
                                  <Trash2
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                ),
                                hidden: !isDraft,
                                destructive: true,
                                onSelect: () =>
                                  setPending({ item, action: "discard" }),
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {items.length === 0 ? (
                <EmptyState
                  title={
                    view === "archived"
                      ? t("issuances.history.empty.archivedTitle")
                      : t("issuances.history.empty.title")
                  }
                  description={
                    view === "archived"
                      ? t("issuances.history.empty.archivedDescription")
                      : statusFilter === "voided"
                        ? t("issuances.history.empty.voidedDescription")
                        : t("issuances.history.empty.description")
                  }
                  action={
                    hasFilters ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={resetFilters}
                      >
                        <X aria-hidden="true" />
                        {t("issuances.history.resetFilters")}
                      </Button>
                    ) : undefined
                  }
                />
              ) : null}
            </div>
            <TablePagination
              start={start}
              end={end}
              total={total}
              pageIndex={pageIndex}
              pageCount={pageCount}
              onPageChange={setPageIndex}
              pageSize={pageSize}
              pageSizeLabel={t("issuances.history.pageSize")}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </section>

      <IssuanceDetailsDialog
        item={viewItem}
        documentName={
          viewItem
            ? (documentNames.get(viewItem.document_type_id) ??
              viewItem.document_type_code)
            : ""
        }
        purposeName={
          (viewItem?.purpose_id && purposeNames.get(viewItem.purpose_id)) || ""
        }
        onClose={() => setViewItem(null)}
      />

      <PrintModeDialog
        open={printItem !== null}
        onOpenChange={(open) => {
          if (!open) setPrintItem(null)
        }}
        documentCode={printItem?.document_type_code}
        onChoose={(mode, pages, stampOnly) => {
          const target = printItem
          setPrintItem(null)
          if (!target) return
          // The stamp-only print is a one-off: it does not change the remembered choice.
          if (!stampOnly) setPrintMode(mode)
          void (async () => {
            try {
              const message = await onPrint(target, mode, pages, stampOnly)
              if (message) onNotice(message)
            } catch (error) {
              setErrorNotice(readApiError(error).message)
            }
          })()
        }}
      />
      <IssuanceExportDialog
        open={exportItem !== null}
        onOpenChange={(open) => {
          if (!open) setExportItem(null)
        }}
        onChoose={(format) => {
          const target = exportItem
          setExportItem(null)
          if (target) void saveCopy(target.item, format, target.documentName)
        }}
      />
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
        title={
          pending?.action === "void"
            ? t("issuances.history.confirm.voidTitle")
            : pending?.action === "correct"
              ? t("issuances.history.confirm.correctTitle")
              : pending?.action === "archive"
                ? t("issuances.history.confirm.archiveTitle")
                : pending?.action === "restore"
                  ? t("issuances.history.confirm.restoreTitle")
                  : t("issuances.history.confirm.discardTitle")
        }
        description={
          pending
            ? pending.action === "void"
              ? t("issuances.history.confirm.voidDescription", {
                  reference: pending.item.reference_no,
                })
              : pending.action === "correct"
                ? t("issuances.history.confirm.correctDescription")
                : pending.action === "archive"
                  ? t("issuances.history.confirm.archiveDescription", {
                      reference: pending.item.reference_no ?? "",
                    })
                  : pending.action === "restore"
                    ? t("issuances.history.confirm.restoreDescription", {
                        reference: pending.item.reference_no ?? "",
                      })
                    : t("issuances.history.confirm.discardDescription")
            : ""
        }
        confirmLabel={
          pending?.action === "void"
            ? t("issuances.history.confirm.voidConfirm")
            : pending?.action === "correct"
              ? t("issuances.history.confirm.correctConfirm")
              : pending?.action === "archive"
                ? t("issuances.history.confirm.archiveConfirm")
                : pending?.action === "restore"
                  ? t("issuances.history.confirm.restoreConfirm")
                  : t("issuances.history.confirm.discardConfirm")
        }
        destructive={
          pending?.action === "void" || pending?.action === "discard"
        }
        reason={
          pending?.action === "void" ||
          pending?.action === "correct" ||
          pending?.action === "archive"
            ? "required"
            : "none"
        }
        onConfirm={(reason) => {
          if (!pending) return
          actionMutation.mutate({ ...pending, reason })
          setPending(null)
        }}
      />
      <ConfirmDialog
        open={bulk !== null}
        onOpenChange={(open) => {
          if (!open) setBulk(null)
        }}
        title={
          bulk
            ? t(
                bulk.action === "void"
                  ? "issuances.history.bulk.voidTitle"
                  : "issuances.history.bulk.archiveTitle",
                { count: bulk.targets.length },
              )
            : ""
        }
        description={bulk ? bulkDescription(bulk) : ""}
        confirmLabel={
          bulk
            ? t(
                bulk.action === "void"
                  ? "issuances.history.bulk.voidConfirm"
                  : "issuances.history.bulk.archiveConfirm",
                { count: bulk.targets.length },
              )
            : ""
        }
        destructive={bulk?.action === "void"}
        reason="required"
        onConfirm={(reason) => {
          if (!bulk) return
          bulkMutation.mutate({ ...bulk, reason })
          setBulk(null)
        }}
      />
    </>
  )
}
