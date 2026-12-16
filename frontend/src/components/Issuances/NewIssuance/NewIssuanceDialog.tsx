import { useQuery } from "@tanstack/react-query"
import { CheckCircle2, ChevronDown, CircleAlert, Clock, FileDown, FileType, Keyboard, LoaderCircle, Printer, Search } from "lucide-react"
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { BarangayIdsService } from "@/client"
import { ConfirmDialog } from "@/components/Common/ConfirmDialog"
import { FieldError, FieldLabelRow } from "@/components/Common/FieldError"
import { formControlClass } from "@/components/Common/formStyles"
import { PrivilegeBadge } from "@/components/Common/PrivilegeBadge"
import { PrintSummaryPanel } from "@/components/Issuances/PrintSummaryPanel"
import { useExportIssuance } from "@/components/Issuances/useExportIssuance"
import type { ResidentRecord } from "@/components/Records/records-sample-data"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ISSUE_DATE_MAX_DAYS_BACK } from "@/config/site"
import useAuth from "@/hooks/useAuth"
import { isSystemAdministrator } from "@/lib/access"
import { enterMovesToNext } from "@/lib/focusNext"
import { defaultIdValidUntil, idValidityNoteKey } from "@/lib/idValidity"
import { ruleProps, sanitize } from "@/lib/inputRules"
import { calculateAge, formatPrintedName } from "@/lib/issuance-format"
import { documentName, documentTypeLabel, fieldHelp, fieldLabel, fieldOptionLabel, validationMessage } from "@/lib/issuanceLabels"
import { formatLocaleDate, getLocaleOr } from "@/lib/locale"
import { templateIdByDocumentCode } from "@/lib/print/buildPrintData"
import type { ExportFormat } from "@/lib/print/exportDocument"
import { civilStatusLabel, sexLabel } from "@/lib/residentLabels"
import { receiptDate } from "@/lib/receiptDate"
import { userFullName, userInitials } from "@/lib/userNames"
import { cn } from "@/lib/utils"
import { DateField } from "./DateField"
import { DocumentTypePicker } from "./DocumentTypePicker"
import { type DetailFieldConfig, type DocumentCode, documentConfig, isToFollowReceipt, residencyPurposeChoices, TO_FOLLOW_RECEIPT } from "./documentConfig"
import { CheckField, ChoiceRow, ComboField, SelectField } from "./FormControls"
import { IssuanceSection } from "./IssuanceSection"
import { getMissingResidentFields, getResidentAddress, issuanceApi, type IssueConfirmations, type MockIssuance, PHOTO_ON_FILE, type QuickResidentInput, type ResidentPatch } from "./issuanceApi"
import { PhotoCapture } from "./PhotoCapture"
import { ResidencyWording } from "./ResidencyWording"
import { popoverIsOpen } from "./popover"
import { issuanceInputSchema, signatoryRules } from "./schemas"
import { defaultDetails, localIsoDate, useNewIssuanceForm } from "./useNewIssuanceForm"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialResidentId?: string
  /** When set together with initialResidentId (or alone), the dialog opens on this document type. */
  initialDocumentType?: DocumentCode
  initialDraftId?: string
  /** Called for every save. `meta.auto` is true for the quiet automatic draft saves. */
  onSaved: (record: MockIssuance, meta?: { auto: boolean }) => void
  /** Called when a draft is deleted (discarded, or turned into an issued document). */
  onDraftRemoved?: (id: string) => void
  /** Called when the person asks to print an issued document. */
  // biome-ignore lint/suspicious/noConfusingVoidType: the print callback may return nothing
  onPrint?: (record: MockIssuance) => Promise<string | void> | string | void
}

type CurrentOfficial = { id: string; name: string; position: string; status: "Current" }
// The officials come from the server. Helpers outside the component read this copy, which the component refreshes on every render.
let currentOfficials: CurrentOfficial[] = []
const signatoryPositions = ["Punong Barangay", "Barangay Kagawad", "Barangay Clerk", "Administrative Assistant", "SK Chairperson", "OIC Kagawad"]
const printedNameType: Record<DocumentCode, string> = {
  BARANGAY_CLEARANCE: "Barangay Clearance",
  FRANCHISE_CLEARANCE: "Barangay Franchise Clearance",
  UTILITY_CLEARANCE: "Barangay Clearance, Electrical and Water Connection",
  RESIDENCY: "Certification of Residency",
  INDIGENCY: "Certificate of Indigency",
  ASSISTANCE: "Certification (assistance request)",
  FIRST_TIME_JOBSEEKER: "First-Time Jobseeker Certification",
  BARANGAY_ID: "Barangay ID",
}
const stampDocuments: DocumentCode[] = ["BARANGAY_CLEARANCE", "FRANCHISE_CLEARANCE", "UTILITY_CLEARANCE"]
// Residency prints the same "Documentary Stamp Tax Paid" box under its footer rows (patch 369), so it also starts "Certified by" from the signed-in initials (patch 370).
const certifiedDocuments: DocumentCode[] = [...stampDocuments, "RESIDENCY"]
const identityDocuments: DocumentCode[] = stampDocuments
type PaymentKey = "officialReceiptNo" | "isFree" | "toFollow" | "dateOfPayment" | "certifiedBy"
const paymentKeyOf = (fieldName: string): PaymentKey => (fieldName === "isFree" || fieldName === "toFollow" || fieldName === "dateOfPayment" || fieldName === "certifiedBy" ? fieldName : "officialReceiptNo")
const nameExtensions = ["None", "Jr.", "Sr.", "II", "III", "IV", "V"]
const civilStatusChoices = ["Single", "Married", "Legally Separated", "Widow/Widower"]
const purokNumbers = [1, 2, 3, 4, 5, 6]
const fieldLabelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium"

function normalizedOptionValue(fieldName: string, option: string) {
  if (fieldName === "services" || fieldName === "connectionType" || fieldName === "classification" || fieldName === "assistanceType" || fieldName === "transactionType") return option.toLowerCase()
  if (fieldName === "isJobstartBeneficiary") return option === "Yes" ? "true" : "false"
  return option
}

const emptyQuickAdd: QuickResidentInput = {
  lastName: "", firstName: "", middleName: "", suffix: "", birthdate: "", birthplace: "", sex: "", civilStatus: "Single",
  houseNumber: "", street: "", purok: 1, residentSinceBirth: false,
}

function earliestIssueDate() {
  const earliest = new Date()
  earliest.setDate(earliest.getDate() - ISSUE_DATE_MAX_DAYS_BACK)
  return localIsoDate(earliest)
}

function getDefaultToday(value: unknown) {
  return value === "today" ? localIsoDate() : typeof value === "string" ? value : ""
}

// Footer buttons: two per row on a phone (a long Filipino label wraps instead of
// pushing the bar taller), one row of fixed-height buttons from `sm` up.
const footerButton = "h-auto min-h-11 whitespace-normal px-3 leading-tight sm:h-11 sm:whitespace-nowrap sm:px-4"

export function NewIssuanceDialog({ open, onOpenChange, initialResidentId, initialDocumentType, initialDraftId, onSaved, onDraftRemoved, onPrint }: Props) {
  const { t } = useTranslation()
  const purokChoices = purokNumbers.map((purok) => ({ value: String(purok), label: t("issuances.new.resident.purokN", { n: purok }) }))
  const nameExtensionOptions = nameExtensions.map((extension) => ({ value: extension, label: extension === "None" ? t("issuances.new.resident.none") : extension }))
  const civilStatusOptions = civilStatusChoices.map((status) => ({ value: status, label: civilStatusLabel(status, t) }))
  const form = useNewIssuanceForm(initialResidentId ?? "")
  const lookupsQuery = useQuery({ queryKey: ["issuance-lookups"], queryFn: () => issuanceApi.getLookups(), enabled: open, staleTime: 60_000 })
  const officialsQuery = useQuery({ queryKey: ["issuance-officials"], queryFn: () => issuanceApi.getOfficials(), enabled: open, staleTime: 60_000 })
  currentOfficials = (officialsQuery.data ?? []).map((official) => ({ ...official, status: "Current" as const }))
  const availableSignatories = currentOfficials.filter((official) => signatoryPositions.includes(official.position))
  signatoryRules.available = availableSignatories.length > 0
  const knownStreets = lookupsQuery.data?.streets ?? []
  const knownAssociations = lookupsQuery.data?.associations ?? []
  const [residents, setResidents] = useState<ResidentRecord[]>([])
  const [residentQuery, setResidentQuery] = useState("")
  // Server search state: which query the list in `residents` answers, and whether a search is running or failed.
  const [searchedQuery, setSearchedQuery] = useState("")
  const [searchFailed, setSearchFailed] = useState(false)
  const [activeResidentMatch, setActiveResidentMatch] = useState(0)
  const [selectedResident, setSelectedResident] = useState<ResidentRecord | null>(null)
  const [quickAdd, setQuickAdd] = useState<QuickResidentInput>(emptyQuickAdd)
  // Set at once on a click, so a fast double click cannot start a second save.
  const actionLock = useRef(false)
  const quickLock = useRef(false)
  const [residentUpdates, setResidentUpdates] = useState<ResidentPatch>({})
  const [selectedSector, setSelectedSector] = useState<string | string[]>("")
  const [sectorManuallySelected, setSectorManuallySelected] = useState(false)
  const [pendingDocumentType, setPendingDocumentType] = useState<DocumentCode | null>(null)
  const [validUntilEdited, setValidUntilEdited] = useState(false)
  const [addressParts, setAddressParts] = useState(() => ({ houseNumber: selectedResident?.houseNumber ?? "", street: selectedResident?.street ?? "", purok: selectedResident?.purok ?? 1 }))
  const [previewOpen, setPreviewOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [successRecord, setSuccessRecord] = useState<MockIssuance | null>(null)
  const [duplicate, setDuplicate] = useState<{ referenceNo: string; issueDate: string } | null>(null)
  const [sharedReceipt, setSharedReceipt] = useState<{ referenceNo: string; document: string; issueDate: string; archived: boolean; andPrint: boolean; confirmed: IssueConfirmations } | null>(null)
  const [sameDay, setSameDay] = useState<{ referenceNo: string; issueDate: string; andPrint: boolean; confirmed: IssueConfirmations } | null>(null)
  const [formError, setFormError] = useState("")
  const [discardOpen, setDiscardOpen] = useState(false)
  const [changeResidentOpen, setChangeResidentOpen] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [quickAttempted, setQuickAttempted] = useState(false)
  const [quickSaving, setQuickSaving] = useState(false)
  const [quickDuplicateSignature, setQuickDuplicateSignature] = useState<string | null>(null)
  const [editingResident, setEditingResident] = useState(false)
  const [printNotice, setPrintNotice] = useState("")
  const [printing, setPrinting] = useState(false)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [exportNotice, setExportNotice] = useState<{ ok: boolean; message: string } | null>(null)
  const { exportIssuance } = useExportIssuance()
  const [autoSave, setAutoSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; at?: Date }>({ state: "idle" })
  const draftIdRef = useRef<string | null>(null)
  const draftTypeRef = useRef<DocumentCode | null>(null)
  const restoredDraftRef = useRef("")
  const correctionDraftRef = useRef(false)
  const [isCorrection, setIsCorrection] = useState(false)
  const lastSavedRef = useRef("")
  const saveChain = useRef<Promise<unknown>>(Promise.resolve())
  const autoSavePausedRef = useRef(false)
  const documentType = form.watch("documentType")
  const issueDate = form.watch("issueDate")
  const details = form.watch("details")
  const identification = form.watch("identification")
  const payment = form.watch("payment")
  const { user: signedInUser } = useAuth()
  // The date of payment follows the receipt cut-off only until the clerk edits it.
  const paymentDateTouched = useRef(false)
  // Developers Privilege (decision 146): the resident of the document decides. A privileged subject always gets a free
  // payment with receipt FOC dated today, so the 1 PM payment-date rule does not apply; the server enforces it anyway.
  const privileged = Boolean(selectedResident?.developersPrivilege) && selectedResident?.status === "Active" && Boolean(documentConfig[documentType]?.fields.some((field) => field.group === "payment"))
  const privilegedRef = useRef(false)
  privilegedRef.current = privileged
  const privilegeLockRef = useRef(false)
  const applyReceiptCutOff = useCallback(() => {
    if (paymentDateTouched.current || correctionDraftRef.current || privilegedRef.current) return
    const next = receiptDate()
    if (next !== localIsoDate() && form.getValues("payment.dateOfPayment") === localIsoDate()) {
      form.setValue("payment.dateOfPayment", next)
    }
  }, [form])
  // A form left open across the cut-off moves while it is on screen.
  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(applyReceiptCutOff, 15_000)
    return () => window.clearInterval(timer)
  }, [open, applyReceiptCutOff])
  // Keeps a privileged payment free (FOC, today) and undoes exactly that when another resident or document is chosen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `payment` is watched so a change of document type re-applies the lock
  useEffect(() => {
    if (!open) return
    const current = form.getValues("payment")
    if (!privileged) {
      if (privilegeLockRef.current) {
        privilegeLockRef.current = false
        if (current?.isFree && current.officialReceiptNo === "FOC") form.setValue("payment", { ...current, isFree: false, officialReceiptNo: "" } as never)
      }
      return
    }
    privilegeLockRef.current = true
    const base = current ?? { officialReceiptNo: "", isFree: false }
    const keepDate = paymentDateTouched.current || correctionDraftRef.current
    const date = keepDate && base.dateOfPayment ? base.dateOfPayment : localIsoDate()
    if (base.isFree && base.officialReceiptNo === "FOC" && base.dateOfPayment === date) return
    form.setValue("payment", { ...base, isFree: true, officialReceiptNo: "FOC", dateOfPayment: date } as never)
  }, [open, privileged, payment, documentType, form])
  const seriesQuery = useQuery({ queryKey: ["id-series-status"], queryFn: async () => (await BarangayIdsService.idsSeriesStatus()).data, enabled: open && documentType === "BARANGAY_ID", staleTime: 10_000 })
  // With automatic numbering a new card needs no typed number; only an administrator may type one.
  const seriesOn = documentType === "BARANGAY_ID" && seriesQuery.data?.enabled === true
  const canTypeIdNumber = isSystemAdministrator(signedInUser)
  const baseConfig = documentConfig[documentType]
  // The ID types come from the server so an administrator can add, rename or remove them (Issuance settings).
  const idTypeChoices = lookupsQuery.data?.idTypeChoices ?? []
  const idTypeNameOf = (id: unknown) => idTypeChoices.find((item) => item.id === Number(id))?.name ?? ""
  const idTypeIdOf = (name: string) => idTypeChoices.find((item) => item.name === name)?.id ?? 0
  // The sectors come from the server too; the form keeps each chosen sector's real id.
  const sectorChoices = lookupsQuery.data?.sectorChoices ?? []
  const sectorIdOf = (name: string) => sectorChoices.find((item) => item.name === name)?.id ?? 0
  const purposeChoices = lookupsQuery.data?.purposeChoices ?? []
  const purposeNames = purposeChoices.map((item) => item.name)
  const addressedOfficeChoices = lookupsQuery.data?.addressedOfficeChoices ?? []
  const educationalAttainmentChoices = lookupsQuery.data?.educationalAttainmentChoices ?? []
  const config = (seriesOn || idTypeChoices.length > 0 || sectorChoices.length > 0 || purposeNames.length > 0 || addressedOfficeChoices.length > 0 || educationalAttainmentChoices.length > 0
    ? { ...baseConfig, fields: baseConfig.fields.map((candidate) => (
        seriesOn && candidate.name === "idNumber"
          ? { ...candidate, required: false }
          : candidate.name === "idType" && idTypeChoices.length > 0
            ? { ...candidate, options: idTypeChoices.map((item) => item.name) }
            : candidate.name === "sector" && sectorChoices.length > 0
              ? { ...candidate, options: sectorChoices.map((item) => item.name) }
              : candidate.name === "purpose" && purposeNames.length > 0
                ? { ...candidate, options: documentType === "RESIDENCY" ? residencyPurposeChoices(purposeNames) : purposeNames }
                : candidate.name === "addressedToOffice" && addressedOfficeChoices.length > 0
                  ? { ...candidate, options: addressedOfficeChoices.map((item) => item.name) }
                  : candidate.name === "educationalAttainment" && educationalAttainmentChoices.length > 0
                    ? { ...candidate, options: educationalAttainmentChoices.map((item) => item.name) }
                    : candidate
      )) }
    : baseConfig) as typeof baseConfig
  // Read during render so react-hook-form keeps isDirty up to date for the discard prompt.
  const formDirty = form.formState.isDirty
  const allResidents = useMemo(() => residents, [residents])
  const trimmedQuery = residentQuery.trim()
  // The server does the matching; show its answer only while it still belongs to what is typed.
  const matches = useMemo(() => {
    if (!trimmedQuery || selectedResident || searchedQuery !== trimmedQuery) return []
    return allResidents.slice(0, 8)
  }, [allResidents, trimmedQuery, searchedQuery, selectedResident])
  const searching = Boolean(trimmedQuery) && !selectedResident && searchedQuery !== trimmedQuery && !searchFailed

  // "Certified by (initials)" starts as the signed-in user's initials. It stays editable; a value the clerk
  // typed, or the box of a saved draft, is never replaced.
  const certifiedByTouched = useRef(false)
  const signedInInitials = userInitials(signedInUser)
  useEffect(() => {
    if (!signedInInitials || certifiedByTouched.current) return
    if (!payment || !certifiedDocuments.includes(documentType) || (payment.certifiedBy ?? "").trim()) return
    form.setValue("payment", { ...payment, certifiedBy: signedInInitials } as never)
  }, [form, signedInInitials, documentType, payment])

  useEffect(() => {
    if (!open || selectedResident || !trimmedQuery) { setSearchFailed(false); return }
    let cancelled = false
    setSearchFailed(false)
    const timer = window.setTimeout(() => {
      issuanceApi.searchResidents(trimmedQuery).then((found) => {
        if (cancelled) return
        setResidents(found)
        setSearchedQuery(trimmedQuery)
      }).catch(() => {
        if (!cancelled) setSearchFailed(true)
      })
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [open, selectedResident, trimmedQuery])

  function prefillResidentSector(code: DocumentCode, resident: ResidentRecord) {
    const sectorField = documentConfig[code].fields.find((field) => field.name === "sector")
    if (!sectorField) {
      setSelectedSector("")
      form.setValue("sectors", [], { shouldDirty: false })
      return
    }
    const options = sectorChoices.map((item) => item.name)
    const matching = resident.sectors.filter((sector) => options.includes(sector)).slice(0, sectorField.maxSelected ?? 1)
    setSelectedSector(sectorField.type === "multiselect" ? matching : matching[0] ?? "")
    form.setValue("sectors", matching.map((sector) => ({ sectorId: sectorIdOf(sector) })), { shouldDirty: false })
  }

  function changeDocumentType(nextCode: DocumentCode) {
    const current = form.getValues()
    const detailsDirty = Object.entries(current.details as unknown as Record<string, unknown>).some(([key, value]) => {
      const defaults = defaultDetails(current.documentType) as unknown as Record<string, unknown>
      return JSON.stringify(value) !== JSON.stringify(defaults[key])
    }) || Boolean(current.purposeText?.trim()) || Boolean(current.identification?.idNumber?.trim()) || Boolean(current.payment?.officialReceiptNo?.trim()) || Boolean(current.remarks?.trim() && current.remarks !== "NO DEROGATORY RECORD ON FILE") || sectorManuallySelected
    if (detailsDirty) { setPendingDocumentType(nextCode); return }
    applyDocumentType(nextCode)
  }

  function applyDocumentType(nextCode: DocumentCode) {
    const current = form.getValues()
    form.setValue("documentType", nextCode, { shouldDirty: true })
    const nextDetails = defaultDetails(nextCode)
    if (nextCode === "BARANGAY_ID" && nextDetails.type === "BARANGAY_ID") {
      nextDetails.validUntil = defaultIdValidUntil(current.issueDate, nextDetails.transactionType, selectedResident).date
    }
    form.setValue("details", nextDetails, { shouldDirty: true })
    form.setValue("purposeText", "")
    form.setValue("remarks", nextCode === "BARANGAY_CLEARANCE" ? "NO DEROGATORY RECORD ON FILE" : "")
    form.setValue("identification", identityDocuments.includes(nextCode)
      ? { idTypeId: nextCode === "BARANGAY_CLEARANCE" ? 0 : 1, idNumber: "", placeOfIssue: "Los Baños, Laguna", dateOfIssue: localIsoDate() }
      : undefined)
    // Between two stamp documents a value the clerk typed in "Certified by" is carried over; otherwise it restarts from the signed-in user's initials.
    const carriedCertifiedBy = certifiedByTouched.current && current.payment && certifiedDocuments.includes(current.documentType as DocumentCode) ? current.payment.certifiedBy ?? "" : null
    certifiedByTouched.current = carriedCertifiedBy !== null
    paymentDateTouched.current = false
    form.setValue("payment", certifiedDocuments.includes(nextCode)
      ? { officialReceiptNo: "", isFree: false, dateOfPayment: receiptDate(), certifiedBy: carriedCertifiedBy ?? userInitials(signedInUser) }
      : identityDocuments.includes(nextCode) ? { officialReceiptNo: "", isFree: false } : undefined)
    const signatoryDefault = documentConfig[nextCode].signatoryDefault
    const signatory = signatoryDefault ? currentOfficials.find((official) => official.status === "Current" && official.position === signatoryDefault) : undefined
    form.setValue("signatoryOfficialId", signatory?.id)
    form.clearErrors()
    setSelectedSector("")
    setSectorManuallySelected(false)
    if (selectedResident) prefillResidentSector(nextCode, selectedResident)
    setValidUntilEdited(false)
    setDuplicate(null)
    setFormError("")
  }

  function selectResident(resident: ResidentRecord, code: DocumentCode = documentType) {
    if (resident.status !== "Active") return
    setSelectedResident(resident)
    setEditingResident(false)
    setResidentQuery("")
    form.setValue("residentId", resident.id, { shouldDirty: true })
    setResidentUpdates({})
    setAddressParts({ houseNumber: resident.houseNumber ?? "", street: resident.street ?? "", purok: resident.purok ?? 1 })
    prefillResidentSector(code, resident)
    setSectorManuallySelected(false)
    setDuplicate(null)
    setFormError("")
    const chosenDetails = form.getValues("details") as unknown as Record<string, unknown>
    if (chosenDetails.type === "BARANGAY_ID" && !validUntilEdited) {
      setDetail("validUntil", defaultIdValidUntil(form.getValues("issueDate"), String(chosenDetails.transactionType ?? "new"), resident).date)
    }
  }

  // One-per-resident documents: tell staff right away, before the whole form is filled in.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the resident's id matters, not the whole object
  useEffect(() => {
    if (!selectedResident || !config.onePerResident || correctionDraftRef.current || successRecord) return
    let cancelled = false
    issuanceApi
      .checkIssuance(selectedResident.id, documentType)
      .then((check) => {
        if (!cancelled && check.existingIssued) setDuplicate(check.existingIssued)
      })
      .catch(() => {
        // Pressing Issue checks again and reports any problem.
      })
    return () => {
      cancelled = true
    }
  }, [selectedResident?.id, documentType, config.onePerResident, successRecord])

  // Opened from another page (for example an ID row in Records Management): select the resident and document type once per open.
  const appliedInitialRef = useRef("")
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per open for the given resident and type
  useEffect(() => {
    if (!open) { appliedInitialRef.current = ""; return }
    const key = `${initialResidentId ?? ""}|${initialDocumentType ?? ""}`
    if (key === "|" || appliedInitialRef.current === key) return
    appliedInitialRef.current = key
    if (initialDocumentType && initialDocumentType !== form.getValues("documentType")) applyDocumentType(initialDocumentType)
    if (initialResidentId) void issuanceApi.fetchResident(initialResidentId).then((resident) => { if (resident) selectResident(resident, initialDocumentType) })
  }, [open, initialResidentId, initialDocumentType])

  // The picture is a separate request. Until it arrives the resident carries a marker so "photo on file" counts.
  const selectedResidentId = selectedResident?.id
  const residentArchived = selectedResident?.status === "Archived"
  // A deceased resident gets no document either (patch 328; the server says 409).
  const residentDeceased = selectedResident?.status === "Deceased"
  const residentBlocked = residentArchived || residentDeceased
  const selectedPhoto = selectedResident?.photoUrl
  useEffect(() => {
    if (!selectedResidentId || selectedPhoto !== PHOTO_ON_FILE) return
    let active = true
    void issuanceApi.loadResidentPhoto(selectedResidentId).then((url) => {
      if (active && url) setSelectedResident((current) => current && current.id === selectedResidentId ? { ...current, photoUrl: url } : current)
    })
    return () => { active = false }
  }, [selectedResidentId, selectedPhoto])

  function setDetail(name: string, value: unknown) {
    const current = form.getValues("details") as unknown as Record<string, unknown>
    form.setValue("details", { ...current, [name]: value } as never, { shouldDirty: true })
  }

  function setRootField(name: "purposeText" | "remarks", value: string) {
    form.setValue(name, value, { shouldDirty: true })
  }

  function setIdentity(name: "idTypeId" | "idNumber" | "placeOfIssue" | "dateOfIssue", value: string | number) {
    const current = form.getValues("identification") ?? { idTypeId: 1, idNumber: "", placeOfIssue: "Los Baños, Laguna", dateOfIssue: localIsoDate() }
    form.setValue("identification", { ...current, [name]: value } as never, { shouldDirty: true })
  }

  function setPayment(name: PaymentKey, value: string | boolean) {
    if (privileged && (name === "isFree" || name === "toFollow" || name === "officialReceiptNo")) return
    const current = form.getValues("payment") ?? { officialReceiptNo: "", isFree: false }
    if (name === "toFollow") {
      // "To follow" is not a stored flag: it is the receipt number text, and it excludes Free of charge (patch 399).
      const next = value === true ? { ...current, isFree: false, officialReceiptNo: TO_FOLLOW_RECEIPT } : { ...current, officialReceiptNo: isToFollowReceipt(current.officialReceiptNo) ? "" : current.officialReceiptNo }
      form.setValue("payment", next as never, { shouldDirty: true })
      return
    }
    if (name === "certifiedBy") certifiedByTouched.current = true
    if (name === "dateOfPayment") paymentDateTouched.current = true
    const next = { ...current, [name]: value }
    if (name === "isFree" && value === true) next.officialReceiptNo = "FOC"
    if (name === "isFree" && value === false && next.officialReceiptNo === "FOC") next.officialReceiptNo = ""
    form.setValue("payment", next as never, { shouldDirty: true })
  }

  function readErrorMessage(node: unknown): string {
    if (typeof node !== "object" || node === null || !("message" in node)) return ""
    const message = (node as { message?: unknown }).message
    return typeof message === "string" ? validationMessage(message, t) : ""
  }

  function getFieldError(field: DetailFieldConfig): string {
    const errors = form.formState.errors as unknown as Record<string, unknown>
    if (field.group === "identity") {
      const key = field.name === "idType" ? "idTypeId" : field.name === "idNumber" ? "idNumber" : field.name === "idPlaceOfIssue" ? "placeOfIssue" : "dateOfIssue"
      return readErrorMessage((errors.identification as Record<string, unknown> | undefined)?.[key])
    }
    if (field.group === "payment") {
      const key = paymentKeyOf(field.name)
      return readErrorMessage((errors.payment as Record<string, unknown> | undefined)?.[key])
    }
    if (field.name === "purpose") return readErrorMessage(errors.purposeText)
    if (field.name === "sector") return readErrorMessage(errors.sectors)
    const key = field.name === "relationship" ? "beneficiaryRelationship" : field.name
    return readErrorMessage((errors.details as Record<string, unknown> | undefined)?.[key])
  }

  function renderField(field: DetailFieldConfig) {
    const fieldId = `issuance-${field.name}`
    const fieldError = getFieldError(field)
    const fieldValue = field.group === "identity"
      ? (identification as unknown as Record<string, unknown> | undefined)?.[field.name === "idType" ? "idTypeId" : field.name === "idNumber" ? "idNumber" : field.name === "idPlaceOfIssue" ? "placeOfIssue" : "dateOfIssue"]
      : field.group === "payment"
        ? field.name === "toFollow" ? isToFollowReceipt(payment?.officialReceiptNo) : (payment as unknown as Record<string, unknown> | undefined)?.[paymentKeyOf(field.name)]
        : field.name === "purpose" ? form.watch("purposeText")
        : field.name === "remarks" ? form.watch("remarks")
        : field.name === "idNumber" && documentType === "BARANGAY_ID" ? String((details as unknown as Record<string, unknown>).idNumber ?? selectedResident?.idNumber ?? "")
        : field.name === "sector" ? selectedSector
        : field.name === "for" ? ((details as unknown as Record<string, unknown>).forSelf === false ? "Someone else" : "Myself")
        : field.name === "relationship" ? (details as unknown as Record<string, unknown>).beneficiaryRelationship
        : field.name === "sectorIdNumber" ? form.watch("sectors")?.[0]?.idNumber ?? ""
        : field.name === "witnessName" ? witnessDisplayName(details as unknown as Record<string, unknown>)
        : (details as unknown as Record<string, unknown>)[field.name]
    // idTypeId is stored as a number (lookup id) but the <select> options are ID names, so translate it back for display.
    const idTypeLabel = field.group === "identity" && field.name === "idType" ? idTypeNameOf(fieldValue) : undefined
    const value = idTypeLabel ?? fieldValue ?? getDefaultToday(field.default)
    if (field.showWhen && !field.showWhen({ ...(details as unknown as Record<string, unknown>), for: (details as unknown as Record<string, unknown>).forSelf === false ? "Someone else" : "Myself" })) return null
    const onValueChange = (nextValue: string | boolean) => {
      if (field.group === "identity") {
        if (field.name === "idType") setIdentity("idTypeId", idTypeIdOf(String(nextValue)))
        else if (field.name === "idNumber") setIdentity("idNumber", String(nextValue))
        else if (field.name === "idPlaceOfIssue") setIdentity("placeOfIssue", String(nextValue))
        else setIdentity("dateOfIssue", String(nextValue))
      } else if (field.group === "payment") {
        setPayment(paymentKeyOf(field.name), nextValue)
      } else if (field.name === "purpose") setRootField("purposeText", String(nextValue))
      else if (field.name === "remarks") setRootField("remarks", String(nextValue))
      else if (field.name === "sector" && field.type === "multiselect") { const values = Array.isArray(nextValue) ? nextValue as string[] : []; setSectorManuallySelected(true); setSelectedSector(values); form.setValue("sectors", values.map((sector) => ({ sectorId: sectorIdOf(sector) })), { shouldDirty: true }) }
      else if (field.name === "sector") { setSectorManuallySelected(true); setSelectedSector(String(nextValue)); form.setValue("sectors", [{ sectorId: sectorIdOf(String(nextValue)) }], { shouldDirty: true }) }
      else if (field.name === "for") setDetail("forSelf", nextValue === "Myself")
      else if (field.name === "relationship") setDetail("beneficiaryRelationship", String(nextValue))
      else if (field.name === "isJobstartBeneficiary") setDetail(field.name, nextValue === "true")
      else if (["services", "connectionType", "classification", "assistanceType", "transactionType"].includes(field.name)) {
        setDetail(field.name, Array.isArray(nextValue) ? nextValue : String(nextValue).toLowerCase())
        if (field.name === "transactionType" && documentType === "BARANGAY_ID" && !validUntilEdited) {
          setDetail("validUntil", defaultIdValidUntil(form.getValues("issueDate"), String(nextValue).toLowerCase(), selectedResident).date)
        }
      } else if (field.name === "sectorIdNumber") {
        form.setValue("sectors", [{ sectorId: form.getValues("sectors")?.[0]?.sectorId ?? sectorChoices[0]?.id ?? 0, idNumber: String(nextValue) }], { shouldDirty: true })
      } else if (field.name === "validUntil") { setValidUntilEdited(true); setDetail(field.name, nextValue) }
      else setDetail(field.name, nextValue)
    }
    const fieldOptions = field.name === "associationName" ? knownAssociations : field.options ?? []
    const autoIdNumber = seriesOn && field.name === "idNumber"
    const missingNow = attempted && Boolean(field.required) && !fieldHasValue(field)
    const invalid = Boolean(fieldError) || missingNow
    const describedBy = fieldError || missingNow ? `${fieldId}-error` : undefined
    const labelText = <>{fieldLabel(field.label, t)}{field.required ? <span className="text-destructive"> *</span> : null}</>
    const message = fieldError || (missingNow ? t("issuances.new.detailsStep.fillIn") : "")
    const messageNode = <FieldError id={`${fieldId}-error`} className="min-h-0 text-right">{message}</FieldError>
    if (field.type === "checkbox") {
      // In the payment row the tile sits on the same line as the receipt box: an invisible label line stands in for the receipt label above it, and the tile is exactly as tall as the box.
      // "To follow" is drawn together with "Free of charge", at its right side (patch 399), so the receipt row stays two columns wide.
      if (field.group === "payment" && field.name === "toFollow") return null
      if (field.group === "payment") {
        const toFollowField = field.name === "isFree" ? (documentConfig[documentType]?.fields ?? []).find((item) => item.name === "toFollow") : undefined
        return <div key={field.name} className={fieldLabelClass}>
          <span aria-hidden="true" className="hidden select-none sm:block">&nbsp;</span>
          <div className="flex gap-2">
            <CheckField variant="box" className="w-full" id={fieldId} checked={Boolean(value)} onChange={(checked) => onValueChange(checked)} label={fieldLabel(field.label, t)} invalid={invalid} describedBy={describedBy} disabled={field.name === "isFree" && privileged} />
            {toFollowField ? <CheckField variant="box" className="w-full" id="issuance-toFollow" checked={isToFollowReceipt(payment?.officialReceiptNo)} onChange={(checked) => setPayment("toFollow", checked)} label={fieldLabel(toFollowField.label, t)} disabled={privileged} /> : null}
          </div>
        </div>
      }
      return <div key={field.name} className="flex min-h-11 items-center">
        <CheckField id={fieldId} checked={Boolean(value)} onChange={(checked) => onValueChange(checked)} label={fieldLabel(field.label, t)} invalid={invalid} describedBy={describedBy} />
      </div>
    }
    let control: ReactNode
    if (field.type === "combobox") {
      control = <ComboField id={fieldId} value={String(value)} onChange={onValueChange as (next: string) => void} options={fieldOptions} invalid={invalid} describedBy={describedBy} />
    } else if (field.type === "radio") {
      const radioOptions = fieldOptions.map((option) => normalizedOptionValue(field.name, option))
      control = <ChoiceRow id={fieldId} label={fieldLabel(field.label, t)} value={String(value)} options={radioOptions} optionLabel={(option) => fieldOptionLabel(field.name, fieldOptions.find((candidate) => normalizedOptionValue(field.name, candidate) === option) ?? option, t)} onChange={onValueChange as (next: string) => void} invalid={invalid} describedBy={describedBy} />
    } else if (field.type === "select") {
      control = <SelectField id={fieldId} value={String(value)} onChange={onValueChange as (next: string) => void} options={fieldOptions.map((option) => ({ value: normalizedOptionValue(field.name, option), label: fieldOptionLabel(field.name, option, t) }))} invalid={invalid} describedBy={describedBy} />
    } else if (field.type === "multiselect") {
      const current = Array.isArray(value) ? value as string[] : []
      control = <fieldset aria-labelledby={`${fieldId}-label`} className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
        {(field.options ?? []).map((option) => {
          const optionKey = normalizedOptionValue(field.name, option)
          const checked = current.includes(optionKey)
          return <CheckField key={option} variant="box" id={option === field.options?.[0] ? fieldId : undefined} label={fieldOptionLabel(field.name, option, t)} checked={checked} disabled={Boolean(field.maxSelected && current.length >= field.maxSelected && !checked)} invalid={invalid} describedBy={describedBy} onChange={(next) => onValueChange(next ? [...current, optionKey] as unknown as string : current.filter((item) => item !== optionKey) as unknown as string)} />
        })}
      </fieldset>
    } else if (field.type === "textarea") {
      control = <textarea id={fieldId} value={String(value)} onChange={(event) => onValueChange(event.target.value)} className={cn(formControlClass, invalid && "border-destructive", "h-auto py-2")} aria-invalid={invalid} aria-describedby={describedBy} rows={2} />
    } else if (field.type === "date") {
      control = <DateField id={fieldId} value={String(value)} min={field.group === "identity" || field.group === "payment" ? "1900-01-01" : undefined} max={field.name === "dateOfPayment" ? receiptDate() : field.group === "identity" || field.group === "payment" ? localIsoDate() : undefined} onChange={onValueChange as (next: string) => void} invalid={invalid} describedBy={describedBy} reserveMessage={false} />
    } else {
      control = <input id={fieldId} type="text" inputMode={field.type === "number" ? "numeric" : undefined} value={String(value)} onChange={(event) => onValueChange(field.type === "number" ? sanitize("digits", event.target.value) : event.target.value)} {...(field.rule ? ruleProps(field.rule, onValueChange) : {})} className={cn(formControlClass, invalid && "border-destructive")} aria-invalid={invalid} aria-describedby={describedBy} disabled={field.name === "officialReceiptNo" && (Boolean(payment?.isFree) || isToFollowReceipt(payment?.officialReceiptNo))} readOnly={field.readOnly || (autoIdNumber && !canTypeIdNumber)} placeholder={autoIdNumber ? (canTypeIdNumber ? t("issuances.new.series.adminPlaceholder", { number: seriesQuery.data?.preview ?? "" }) : t("issuances.new.series.placeholder")) : undefined} />
    }
    return <div key={field.name} className={fieldLabelClass}>
      <FieldLabelRow error={messageNode}>
        {field.type === "multiselect" ? <span id={`${fieldId}-label`}>{labelText}</span> : <label htmlFor={fieldId}>{labelText}</label>}
      </FieldLabelRow>
      {control}
      {field.type === "multiselect" && field.maxSelected ? <span className="text-xs font-normal leading-4 text-muted-foreground">{t("issuances.new.detailsStep.chooseUpTo", { count: field.maxSelected })}</span> : null}
      {autoIdNumber ? <span className="text-xs font-normal leading-4 text-muted-foreground">{t(canTypeIdNumber ? "issuances.new.series.helpAdmin" : String(value).trim() !== "" ? "issuances.new.series.helpKept" : "issuances.new.series.helpStaff", { number: seriesQuery.data?.preview ?? "" })}</span> : field.help && !(privileged && field.name === "dateOfPayment") ? <span className="text-xs font-normal leading-4 text-muted-foreground">{fieldHelp(field.help, t)}</span> : null}
      {field.name === "validUntil" && documentType === "BARANGAY_ID" ? (() => {
        const noteKey = idValidityNoteKey(issueDate, String((details as unknown as Record<string, unknown>).transactionType ?? "new"), selectedResident)
        return noteKey ? <span className="text-xs font-normal leading-4 text-muted-foreground">{t(noteKey)}</span> : null
      })() : null}
    </div>
  }

  // Everything that goes into a draft. Resident edits are left out of the quiet
  // automatic saves, so half-typed text never overwrites the resident's record.
  function draftPayload(withResidentUpdates: boolean) {
    return {
      ...form.getValues(),
      residentId: selectedResident?.id ?? "",
      ...(withResidentUpdates ? { residentUpdates } : {}),
      status: "draft" as const,
    }
  }

  const draftSignature = JSON.stringify([form.watch(), selectedResident?.id ?? ""])

  /** A draft keeps the document type it was created under, so a draft saved under another type is deleted before saving. */
  async function dropStaleDraft() {
    const id = draftIdRef.current
    if (!id || correctionDraftRef.current || draftTypeRef.current === null) return
    if (draftTypeRef.current === form.getValues("documentType")) return
    const removed = await issuanceApi.deleteDraft(id)
    if (!removed) throw new Error(t("issuances.new.errors.deleteDraft"))
    draftIdRef.current = null
    draftTypeRef.current = null
    lastSavedRef.current = ""
    onDraftRemoved?.(id)
  }

  /** Saves the draft. Saves are queued, so two saves can never overlap. */
  function persistDraft(auto: boolean) {
    const run = async () => {
      if (!selectedResident) return null
      const signature = draftSignature
      setAutoSave((previous) => ({ ...previous, state: "saving" }))
      try {
        await dropStaleDraft()
        const payload = draftPayload(!auto)
        const record = draftIdRef.current
          ? await issuanceApi.updateDraft(draftIdRef.current, payload)
          : await issuanceApi.createIssuance(payload)
        draftIdRef.current = record.id
        draftTypeRef.current = record.documentType as DocumentCode
        lastSavedRef.current = signature
        onSaved(record, { auto })
        setAutoSave({ state: "saved", at: new Date() })
        return record
      } catch (error) {
        setAutoSave({ state: "error" })
        if (!auto) setFormError(error instanceof Error ? error.message : t("issuances.new.errors.saveDraft"))
        return null
      }
    }
    const next = saveChain.current.then(run, run)
    saveChain.current = next
    return next as Promise<MockIssuance | null>
  }

  // Restore a server-side draft selected from Issuance History.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore once when the selected draft changes.
  useEffect(() => {
    if (!open || !initialDraftId || draftIdRef.current === initialDraftId) return
    let active = true
    setSaving(true)
    setFormError("")
    void (async () => {
      const record = await issuanceApi.getIssuance(initialDraftId)
      if (!active) return
      if (record?.status !== "draft") {
        setFormError(t("issuances.new.errors.draftGone"))
        setSaving(false)
        return
      }
      const resident = await issuanceApi.fetchResident(record.residentId)
      if (!active) return
      if (!resident) {
        setFormError(t("issuances.new.errors.residentLoad"))
        setSaving(false)
        return
      }
      const positions = await issuanceApi.toFormPositions(record.payload)
      const tricycle = record.documentType === "FRANCHISE_CLEARANCE"
        ? await issuanceApi.getTricycle((record.payload.details as { tricycleId?: string }).tricycleId)
        : undefined
      if (!active) return
      const restored = {
        ...record.payload,
        identification: record.payload.identification ? { ...record.payload.identification, idTypeId: positions.idTypeId } : undefined,
        sectors: positions.sectors,
        purposeText: issuanceApi.getPurposeLabel(record.payload.purposeId) ?? "",
        residentId: record.residentId,
        status: "draft" as const,
        details: tricycle
          ? { ...record.payload.details, ...tricycle }
          : record.documentType === "FIRST_TIME_JOBSEEKER"
            ? { ...record.payload.details, parts: ["applicant_sheet", "oath", "certification"] }
            : record.payload.details,
      }
      // A saved value is kept; a draft saved with the box empty gets the initials again.
      certifiedByTouched.current = Boolean(restored.payment?.certifiedBy?.trim())
      form.reset(restored as never)
      setSelectedResident(resident)
      setAddressParts({ houseNumber: resident.houseNumber ?? "", street: resident.street ?? "", purok: resident.purok ?? 1 })
      setResidentUpdates({})
      setEditingResident(false)
      const sectorField = documentConfig[record.documentType].fields.find((field) => field.name === "sector")
      const selected = positions.sectorNames
      setSelectedSector(sectorField?.type === "multiselect" ? selected : selected[0] ?? "")
      setSectorManuallySelected(false)
      setValidUntilEdited(true)
      draftIdRef.current = record.id
      draftTypeRef.current = record.documentType as DocumentCode
      correctionDraftRef.current = Boolean(record.correctsIssuanceId)
      setIsCorrection(Boolean(record.correctsIssuanceId))
      lastSavedRef.current = ""
      setAutoSave({ state: "saved", at: new Date() })
      setSaving(false)
    })().catch((error) => {
      if (!active) return
      setFormError(error instanceof Error ? error.message : t("issuances.new.errors.draftOpen"))
      setSaving(false)
    })
    return () => { active = false }
  }, [open, initialDraftId])

  useEffect(() => {
    if (!open || !initialDraftId || !selectedResident || draftIdRef.current !== initialDraftId || restoredDraftRef.current === initialDraftId) return
    lastSavedRef.current = draftSignature
    restoredDraftRef.current = initialDraftId
  }, [open, initialDraftId, selectedResident, draftSignature])
  // Save quietly a moment after the person stops typing. persistDraft reads the latest values through draftSignature.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draftSignature already covers every form value
  useEffect(() => {
    if (!open || successRecord || saving || autoSavePausedRef.current || !selectedResident || !formDirty) return
    if (draftSignature === lastSavedRef.current) return
    const timer = window.setTimeout(() => { if (!autoSavePausedRef.current) void persistDraft(true) }, 1500)
    return () => window.clearTimeout(timer)
  }, [draftSignature, open, successRecord, saving, selectedResident, formDirty])

  async function removeDraft() {
    await saveChain.current
    const id = draftIdRef.current
    if (!id) return
    const removed = await issuanceApi.deleteDraft(id)
    if (!removed) throw new Error(t("issuances.new.errors.deleteDraft"))
    draftIdRef.current = null
    onDraftRemoved?.(id)
  }

  async function saveDraft() {
    if (!selectedResident) {
      setFormError(t("issuances.new.errors.selectResidentDraft"))
      return
    }
    if (actionLock.current) return
    actionLock.current = true
    setSaving(true)
    try {
      const record = await persistDraft(false)
      if (!record) return
      onOpenChange(false)
      resetDialog()
    } finally {
      actionLock.current = false
      setSaving(false)
    }
  }

  async function issue(andPrint = false, confirmed: IssueConfirmations = {}) {
    if (!selectedResident) {
      setFormError(t("issuances.new.errors.selectResidentIssue"))
      return
    }
    if (!andPrint && selectedResident.status !== "Active") return
    const projectedResident = { ...selectedResident, ...residentUpdates } as ResidentRecord
    const missingResidentFields = getMissingResidentFields(projectedResident, documentType)
    if (missingResidentFields.length) {
      setAttempted(true)
      const onlyPhoto = missingResidentFields.every((need) => need === "photo")
      setFormError(onlyPhoto ? t("issuances.new.errors.photoFirst") : t("issuances.new.errors.fillMissing"))
      const firstMissing = missingResidentFields[0]
      window.setTimeout(() => {
        const targetId = firstMissing === "address" ? "resident-missing-address-houseNumber" : `resident-missing-${firstMissing}`
        const target = document.getElementById(targetId)
        target?.scrollIntoView({ behavior: "smooth", block: "center" })
        target?.focus()
      }, 0)
      return
    }
    if (missingPreviewLabels.length) {
      setAttempted(true)
      setFormError(missingPreviewLabels.length === 1 ? t("issuances.new.errors.almostThereOne") : t("issuances.new.errors.almostThere", { count: missingPreviewLabels.length }))
      goToFirstMissing()
      return
    }
    // A second click before the first answer must not issue twice (patch 99).
    if (actionLock.current) return
    actionLock.current = true
    setSaving(true)
    setFormError("")
    try {
      // A correction draft may replace its linked original. The API still checks for any other issued copy.
      const check = correctionDraftRef.current
        ? { existingIssued: undefined }
        : await issuanceApi.checkIssuance(selectedResident.id, documentType)
      if (check.existingIssued) {
        setDuplicate(check.existingIssued)
        setSaving(false)
        return
      }
      applyReceiptCutOff()
      const raw = { ...form.getValues(), residentId: selectedResident.id, residentUpdates, status: "issued" as const }
      form.setValue("status", "issued", { shouldDirty: false })
      const parsed = form.trigger()
      const valid = await parsed
      if (!valid) {
        setFormError(t("issuances.new.errors.checkRequired"))
        const firstMissing = config.fields.find((field) => fieldVisible(field) && field.required && !fieldHasValue(field))
        if (firstMissing) {
          const target = document.getElementById(`issuance-${firstMissing.name}`)
          target?.scrollIntoView({ behavior: "smooth", block: "center" })
          target?.focus()
        }
        setSaving(false)
        return
      }
      await saveChain.current
      await dropStaleDraft()
      const existingDraftId = draftIdRef.current
      const record = existingDraftId
        ? await issuanceApi.issueDraft(existingDraftId, raw, confirmed)
        : await issuanceApi.createIssuance(raw, confirmed)
      // Issue an existing draft in place so a correction keeps its original-document link.
      if (existingDraftId) {
        draftIdRef.current = null
        onDraftRemoved?.(existingDraftId)
      } else {
        await removeDraft()
      }
      setSuccessRecord(record)
      setPrintNotice("")
      onSaved(record)
      if (andPrint) handlePrint(record)
    } catch (error) {
      if ((error as { code?: string }).code === "duplicate_same_day") {
        // The server asks for a confirmation: nothing was issued and the draft is kept.
        const info = (error as { detail?: Record<string, unknown> }).detail ?? {}
        setSameDay({ referenceNo: String(info.reference_no ?? ""), issueDate: String(info.issue_date ?? ""), andPrint, confirmed })
      } else if ((error as { code?: string }).code === "receipt_in_use") {
        // The receipt number is on another document: ask whether one receipt pays for both. Nothing was issued and the draft is kept.
        const info = (error as { detail?: Record<string, unknown> }).detail ?? {}
        const code = String(info.document_type ?? "")
        setSharedReceipt({ referenceNo: String(info.reference_no ?? ""), document: documentTypeLabel(code, code, t), issueDate: String(info.issue_date ?? ""), archived: Boolean(info.archived), andPrint, confirmed })
      } else if ((error as { code?: string }).code === "privilege_revoked") {
        // The privilege ended after this draft was made: nothing was issued. Unlock the payment (the effect clears it) and ask for a receipt.
        paymentDateTouched.current = false
        setSelectedResident((previous) => (previous ? { ...previous, developersPrivilege: false } : previous))
        setFormError(t("privilege.revokedError"))
        if (selectedResident) void issuanceApi.fetchResident(selectedResident.id)
      } else {
        setFormError(error instanceof Error ? error.message : t("issuances.new.errors.issue"))
      }
    } finally {
      actionLock.current = false
      setSaving(false)
    }
  }

  async function handlePrint(record: MockIssuance) {
    setPrintNotice("")
    setPrinting(true)
    try {
      const message = await onPrint?.(record)
      setPrintNotice(message || "")
    } finally {
      setPrinting(false)
    }
  }

  async function saveCopy(record: MockIssuance, format: ExportFormat) {
    setExportNotice(null)
    setExporting(format)
    try {
      const resident = selectedResident?.name ?? record.residentSnapshot?.fullName ?? ""
      setExportNotice(await exportIssuance(record.id, format, `${record.referenceNo} ${documentName(documentType, t)} ${resident}`))
    } finally {
      setExporting(null)
    }
  }

  function hasTypedValues() {
    return formDirty || Boolean(residentQuery.trim()) || Object.keys(residentUpdates).length > 0 ||
      quickAddHasValues()
  }

  function requestClose(nextOpen: boolean) {
    if (!nextOpen && !successRecord && hasTypedValues()) { setDiscardOpen(true); return }
    if (!nextOpen) resetDialog()
    onOpenChange(nextOpen)
  }

  async function discardAndClose() {
    try {
      await removeDraft()
      resetDialog()
      onOpenChange(false)
    } catch (error) {
      setDiscardOpen(false)
      setFormError(error instanceof Error ? error.message : t("issuances.new.errors.deleteDraft"))
    }
  }

  /** Close only after the latest form values are safely saved. */
  async function closeKeepingDraft() {
    setSaving(true)
    try {
      if (selectedResident && draftSignature !== lastSavedRef.current) {
        const record = await persistDraft(false)
        if (!record) return
      }
      await saveChain.current
      if (selectedResident && draftSignature !== lastSavedRef.current) {
        setFormError(t("issuances.new.errors.saveDraft"))
        return
      }
      resetDialog()
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  function resetDialog() {
    certifiedByTouched.current = false
    paymentDateTouched.current = false
    form.reset()
    setSelectedResident(null)
    setEditingResident(false)
    setResidentQuery("")
    setSearchedQuery("")
    setSearchFailed(false)
    setResidentUpdates({})
    setSelectedSector("")
    setSectorManuallySelected(false)
    setPendingDocumentType(null)
    setAddressParts({ houseNumber: "", street: "", purok: 1 })
    setValidUntilEdited(false)
    setPreviewOpen(false)
    setSuccessRecord(null)
    setDuplicate(null)
    setSameDay(null)
    setSharedReceipt(null)
    setFormError("")
    setAttempted(false)
    setQuickAttempted(false)
    setQuickDuplicateSignature(null)
    setEditingResident(false)
    setPrintNotice("")
    setPrinting(false)
    setExportNotice(null)
    setDiscardOpen(false)
    setChangeResidentOpen(false)
    setQuickAdd(emptyQuickAdd)
    draftIdRef.current = null
    draftTypeRef.current = null
    restoredDraftRef.current = ""
    correctionDraftRef.current = false
    setIsCorrection(false)
    lastSavedRef.current = ""
    saveChain.current = Promise.resolve()
    setAutoSave({ state: "idle" })
    autoSavePausedRef.current = false
  }

  // A document type without a print template (Residency, Barangay ID, Jobseeker) can only be issued; the others are issued and printed in one step.
  const printable = Boolean(templateIdByDocumentCode[documentType])

  const birthplaceRequired = config.residentNeeds.includes("birthPlace")
  const sexRequired = config.residentNeeds.includes("sex")
  function quickAddHasValues() {
    return Boolean(quickAdd.firstName.trim() || quickAdd.middleName?.trim() || quickAdd.lastName.trim() || quickAdd.suffix?.trim() || quickAdd.birthdate || (quickAdd.birthplace ?? "").trim() || quickAdd.sex || quickAdd.photoUrl || quickAdd.civilStatus !== "Single" || (quickAdd.houseNumber ?? "").trim() || quickAdd.street.trim() || quickAdd.purok !== 1 || quickAdd.residentSinceYear != null || quickAdd.residentSinceBirth)
  }
  const quickMissing = {
    firstName: !quickAdd.firstName.trim(),
    lastName: !quickAdd.lastName.trim(),
    birthdate: !quickAdd.birthdate,
    birthplace: birthplaceRequired && !(quickAdd.birthplace ?? "").trim(),
    sex: sexRequired && !quickAdd.sex,
    street: !quickAdd.street.trim(),
  }

  async function createResident(confirmDuplicate = false) {
    const firstMissing = (Object.keys(quickMissing) as (keyof typeof quickMissing)[]).find((key) => quickMissing[key])
    if (firstMissing) {
      setQuickAttempted(true)
      setFormError("")
      const target = document.getElementById(`quickadd-${firstMissing}`)
      target?.scrollIntoView?.({ behavior: "smooth", block: "center" })
      target?.focus()
      return
    }
    if (quickLock.current) return
    quickLock.current = true
    setQuickSaving(true)
    try {
      if (editingResident && selectedResident) {
        const name = [quickAdd.firstName.trim(), quickAdd.middleName?.trim(), quickAdd.lastName.trim(), quickAdd.suffix?.trim()].filter(Boolean).join(" ")
        const address = [[quickAdd.houseNumber?.trim(), quickAdd.street.trim()].filter(Boolean).join(" "), `Purok ${quickAdd.purok}`, "Mayondon"].filter(Boolean).join(", ")
        const resident = await issuanceApi.updateResident(selectedResident.id, { name, firstName: quickAdd.firstName.trim(), middleName: quickAdd.middleName?.trim() ?? "", lastName: quickAdd.lastName.trim(), suffix: quickAdd.suffix?.trim() ?? "", birthdate: quickAdd.birthdate, birthplace: quickAdd.birthplace?.trim() ?? "", sex: quickAdd.sex, civilStatus: quickAdd.civilStatus, houseNumber: quickAdd.houseNumber?.trim() ?? "", street: quickAdd.street.trim(), purok: quickAdd.purok, address, residentSince: quickAdd.residentSinceBirth ? 0 : quickAdd.residentSinceYear, residentSinceBirth: quickAdd.residentSinceBirth, photoUrl: quickAdd.photoUrl })
        setResidents((previous) => previous.map((item) => item.id === resident.id ? resident : item))
        setSelectedResident(resident)
        setResidentUpdates((previous) => {
          const next = { ...previous }
          delete next.birthdate
          delete next.birthplace
          delete next.sex
          delete next.civilStatus
          delete next.houseNumber
          delete next.street
          delete next.purok
          delete next.address
          delete next.residentSince
          delete next.residentSinceBirth
          delete next.photoUrl
          return next
        })
        setEditingResident(false)
      } else {
        const resident = await issuanceApi.createResident(quickAdd, confirmDuplicate)
        setResidents((previous) => [...previous, resident])
        selectResident(resident)
      }
      setQuickAdd(emptyQuickAdd)
      setQuickAttempted(false)
      setQuickDuplicateSignature(null)
      setFormError("")
    } catch (error) {
      const failure = error as { code?: string; message?: string }
      if (!editingResident && failure.code === "possible_duplicate") {
        setQuickDuplicateSignature(JSON.stringify(quickAdd))
        setFormError(t("issuances.new.resident.errors.duplicate"))
      } else {
        setFormError(failure.message || (editingResident ? t("issuances.new.resident.errors.updateFailed") : t("issuances.new.resident.errors.addFailed")))
      }
    } finally {
      quickLock.current = false
      setQuickSaving(false)
    }
  }

  const quickError = (key: keyof typeof quickMissing) => <FieldError id={`quickadd-${key}-error`} className="min-h-0 text-right">{quickAttempted && quickMissing[key] ? t("issuances.new.resident.errors.fillThis") : null}</FieldError>
  const quickInvalid = (key: keyof typeof quickMissing) => quickAttempted && quickMissing[key]

  const needsAddress = Boolean(selectedResident) && (!selectedResident?.street?.trim() || !selectedResident?.purok)
  // The photo has its own step (see "Photo" below), so it is never listed in the yellow "details are missing" box.
  const needsPhoto = config.residentNeeds.includes("photo")
  const neededFromRecord: string[] = selectedResident
    ? Array.from(new Set([
        ...config.residentNeeds.filter((need) => need !== "photo").filter((need) => {
          const residentValue = need === "birthDate" ? selectedResident.birthdate : need === "birthPlace" ? selectedResident.birthplace : need === "civilStatus" ? selectedResident.civilStatus : need === "sex" ? selectedResident.sex : need === "residentSince" ? selectedResident.residentSinceBirth || selectedResident.residentSince : need === "sector" ? selectedResident.sectors.length : need === "photo" ? selectedResident.photoUrl : need === "emergencyContact" ? selectedResident.emergencyContact?.name && selectedResident.emergencyContact?.address && selectedResident.emergencyContact?.phone : undefined
          return !residentValue
        }),
        ...(needsAddress ? ["address"] : []),
      ]))
    : []

  function updateAddress(patch: Partial<typeof addressParts>) {
    const next = { ...addressParts, ...patch }
    setAddressParts(next)
    setResidentUpdates((previous) => ({ ...previous, houseNumber: next.houseNumber, street: next.street, purok: next.purok, address: [[next.houseNumber.trim(), next.street.trim()].filter(Boolean).join(" "), `Purok ${next.purok}`, "Mayondon"].filter(Boolean).join(", ") } as ResidentPatch))
  }

  function renderResidentNeed(need: string) {
    if (!selectedResident) return null
    const patch = (values: Record<string, unknown>) => setResidentUpdates((previous) => ({ ...previous, ...values } as ResidentPatch))
    const updates = residentUpdates as Record<string, unknown>
    if (need === "residentSince") {
      const sinceBirth = Boolean(residentUpdates.residentSinceBirth ?? selectedResident.residentSinceBirth)
      return <div key={need} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <label className={fieldLabelClass}>{t("issuances.new.resident.fields.livingSince")}<input id="resident-missing-residentSince" placeholder={t("issuances.new.resident.yearExample")} value={sinceBirth ? "" : String(residentUpdates.residentSince ?? "")} {...ruleProps("year", (next) => patch({ residentSince: next ? Number(next) : undefined, residentSinceBirth: false }))} className={formControlClass} disabled={sinceBirth} /></label>
        <CheckField label={t("issuances.new.resident.fields.sinceBirth")} checked={sinceBirth} onChange={(checked) => patch({ residentSinceBirth: checked, residentSince: checked ? 0 : undefined })} />
      </div>
    }
    if (need === "address") {
      return <div key={need} className="space-y-2">
        <p className="text-sm font-medium">{t("issuances.new.resident.missing.homeAddress")}</p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
          <label className={fieldLabelClass}>{t("issuances.new.resident.fields.houseNumber")}<input id="resident-missing-address-houseNumber" value={addressParts.houseNumber} onChange={(event) => updateAddress({ houseNumber: event.target.value })} className={formControlClass} autoComplete="off" /></label>
          <div className={fieldLabelClass}><label htmlFor="resident-missing-address-street">{t("issuances.new.resident.fields.street")}</label><ComboField id="resident-missing-address-street" value={addressParts.street} options={knownStreets} onChange={(next) => updateAddress({ street: next })} /></div>
          <div className={fieldLabelClass}><label htmlFor="resident-missing-address-purok">{t("issuances.new.resident.fields.purok")}</label><SelectField id="resident-missing-address-purok" value={String(addressParts.purok)} options={purokChoices} onChange={(next) => updateAddress({ purok: Number(next) })} /></div>
        </div>
      </div>
    }
    if (need === "emergencyContact") {
      const current = { name: "", address: "", phone: "", ...selectedResident.emergencyContact, ...residentUpdates.emergencyContact }
      return <div key={need} className="space-y-2">
        <p className="text-sm font-medium">{t("issuances.new.resident.missing.emergencyTitle")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {(["name", "address", "phone"] as const).map((part) => <label key={part} className={fieldLabelClass}>{part === "phone" ? t("issuances.new.resident.missing.contactNumber") : part === "name" ? t("issuances.new.resident.missing.fullName") : t("issuances.new.resident.missing.address")}<input id={part === "name" ? "resident-missing-emergencyContact" : undefined} value={current[part]} {...(part === "address" ? { onChange: (event: ChangeEvent<HTMLInputElement>) => patch({ emergencyContact: { ...current, [part]: event.target.value } }) } : ruleProps(part === "phone" ? "phone" : "name", (next) => patch({ emergencyContact: { ...current, [part]: next } })))} className={formControlClass} /></label>)}
        </div>
      </div>
    }
    if (need === "birthDate") {
      return <div key={need} className={fieldLabelClass}><label htmlFor="resident-missing-birthDate">{t("issuances.new.resident.fields.birthdate")}</label><DateField id="resident-missing-birthDate" value={String(updates.birthdate ?? "")} max={localIsoDate()} startView="years" showToday={false} placeholder={t("issuances.new.resident.chooseBirthdate")} onChange={(next) => patch({ birthdate: next })} /></div>
    }
    if (need === "sex") {
      return <div key={need} className={fieldLabelClass}><span id="resident-missing-sex-label">{t("issuances.new.resident.fields.sex")}</span><ChoiceRow id="resident-missing-sex" label={t("issuances.new.resident.fields.sex")} value={String(updates.sex ?? "")} options={["Male", "Female"]} optionLabel={(option) => sexLabel(option, t)} onChange={(next) => patch({ sex: next })} /></div>
    }
    if (need === "civilStatus" || need === "sector") {
      const key = need
      const choices = need === "civilStatus" ? civilStatusOptions : sectorChoices.map((item) => item.name)
      const current = need === "sector" ? (residentUpdates.sectors?.[0] ?? "") : String(updates[key] ?? "")
      return <div key={need} className={fieldLabelClass}><label htmlFor={`resident-missing-${need}`}>{need === "civilStatus" ? t("issuances.new.resident.fields.civilStatus") : t("issuances.new.resident.fields.sector")}</label><SelectField id={`resident-missing-${need}`} value={current} options={choices} onChange={(next) => patch({ [key]: need === "sector" ? [next] : next })} /></div>
    }
    const key = need === "birthPlace" ? "birthplace" : need
    const label = need === "birthPlace" ? t("issuances.new.resident.fields.placeOfBirth") : need
    return <label key={need} className={fieldLabelClass}>{label}<input id={`resident-missing-${need}`} value={String(updates[key] ?? "")} onChange={(event) => patch({ [key]: event.target.value })} className={formControlClass} autoComplete="off" /></label>
  }

  const fieldsByGroup = (group: DetailFieldConfig["group"]) => config.fields.filter((field) => field.group === group)

  function previewValue(field: DetailFieldConfig): string {
    const detailValues = details as unknown as Record<string, unknown>
    let value: unknown
    if (field.group === "identity") {
      const identityValues = identification as unknown as Record<string, unknown> | undefined
      const key = field.name === "idType" ? "idTypeId" : field.name === "idNumber" ? "idNumber" : field.name === "idPlaceOfIssue" ? "placeOfIssue" : "dateOfIssue"
      value = identityValues?.[key]
      if (field.name === "idType") value = idTypeNameOf(value)
    } else if (field.group === "payment") {
      const paymentValues = payment as unknown as Record<string, unknown> | undefined
      value = field.name === "isFree" ? paymentValues?.isFree ? t("issuances.new.options.Yes") : t("issuances.new.options.No") : field.name === "toFollow" ? isToFollowReceipt(paymentValues?.officialReceiptNo) ? t("issuances.new.options.Yes") : t("issuances.new.options.No") : paymentValues?.[paymentKeyOf(field.name)]
    } else if (field.name === "purpose") value = form.getValues("purposeText")
    else if (field.name === "remarks") value = form.getValues("remarks")
    else if (field.name === "idNumber" && documentType === "BARANGAY_ID") value = (detailValues.idNumber as string | undefined) ?? selectedResident?.idNumber ?? ""
    else if (field.name === "sector") value = selectedSector
    else if (field.name === "sectorIdNumber") value = form.getValues("sectors")?.[0]?.idNumber
    else if (field.name === "for") value = detailValues.forSelf === false ? t("issuances.new.options.Someone else") : t("issuances.new.options.Myself")
    else if (field.name === "relationship") value = detailValues.beneficiaryRelationship
    else if (field.name === "witnessName") value = witnessDisplayName(detailValues)
    else value = detailValues[field.name]
    const previewOptionLabel = (item: unknown) => {
      const raw = String(item)
      if (!["services", "connectionType", "classification", "assistanceType", "transactionType", "educationalAttainment"].includes(field.name)) return raw
      const option = field.options?.find((candidate) => normalizedOptionValue(field.name, candidate) === raw)
      return option ? fieldOptionLabel(field.name, option, t) : raw
    }
    // Sectors are shown in the list's order, which is also the order they come back in from a saved draft.
    if (Array.isArray(value)) { const options = field.name === "sector" ? field.options : undefined; const ordered = options ? [...value].sort((a, b) => options.indexOf(String(a)) - options.indexOf(String(b))) : value; return ordered.map(previewOptionLabel).join(", ") }
    if (typeof value === "boolean") return value ? t("issuances.new.options.Yes") : t("issuances.new.options.No")
    return value == null ? "" : previewOptionLabel(value)
  }

  function fieldVisible(field: DetailFieldConfig): boolean {
    if (!field.showWhen) return true
    const values = details as unknown as Record<string, unknown>
    return field.showWhen({ ...values, for: values.forSelf === false ? "Someone else" : "Myself" })
  }

  // The witness is whoever issues the document. A saved name wins (it is what was or will be printed);
  // an older issuance may only have an official; otherwise it is the signed-in user.
  function witnessDisplayName(detailValues: Record<string, unknown>): string {
    const saved = String(detailValues.witnessName ?? "").trim()
    if (saved) return saved
    const legacyId = String(detailValues.legacyWitnessOfficialId ?? "")
    if (legacyId) return currentOfficials.find((official) => official.id === legacyId)?.name ?? ""
    return userFullName(signedInUser)
  }

  function fieldHasValue(field: DetailFieldConfig): boolean {
    const value = previewValue(field)
    if (field.name === "isJobstartBeneficiary") return true
    if (field.name === "officialReceiptNo" && payment?.isFree) return true
    return value.trim().length > 0
  }

  const previewRowsRaw = [
    { label: "Resident", value: selectedResident ? formatPrintedName(selectedResident.firstName, selectedResident.middleName, selectedResident.lastName, printedNameType[documentType], selectedResident.suffix) : "" },
    { label: "Address", value: selectedResident ? getResidentAddress(selectedResident) : "" },
    { label: "Birthdate", value: selectedResident?.birthdate ?? "" },
    { label: "Birthplace", value: selectedResident?.birthplace ?? "" },
    { label: "Sex", value: selectedResident?.sex ? sexLabel(selectedResident.sex, t) : "" },
    { label: "Civil status", value: selectedResident?.civilStatus ? civilStatusLabel(selectedResident.civilStatus, t) : "" },
    ...(needsPhoto ? [{ label: "Photo", value: selectedResident && (residentUpdates.photoUrl || selectedResident.photoUrl) ? t("issuances.new.previewRows.taken") : "" }] : []),
    { label: "Date on document", value: issueDate },
    ...(config.signatoryMode === "select" ? [{ label: "Signatory", value: currentOfficials.find((official) => official.id === form.watch("signatoryOfficialId"))?.name ?? "________________________" }] : []),
    ...config.fields.filter((field) => field.name !== "remarks" && field.name !== "healthCondition").map((field) => ({ label: field.label, value: previewValue(field) })),
    { label: "Remarks", value: form.watch("remarks") ?? "" },
    ...(config.residentNeeds.includes("residentSince") ? [{ label: documentType === "RESIDENCY" ? "Residing since" : "Years of residency", value: selectedResident ? (() => { const source = { ...selectedResident, ...residentUpdates }; if (documentType === "RESIDENCY") return source.residentSinceBirth || source.residentSince === 0 ? t("issuances.new.previewRows.sinceBirth") : source.residentSince === undefined ? "" : String(source.residentSince); if (source.residentSinceBirth) return calculateAge(source.birthdate ?? selectedResident.birthdate, issueDate); return !source.residentSince ? "" : String(Math.max(0, new Date(`${issueDate}T00:00:00`).getFullYear() - source.residentSince)) })() : "" }] : []),
  ]

  const previewLabels: Record<string, string> = {
    Resident: t("issuances.new.previewRows.resident"),
    Address: t("issuances.new.previewRows.address"),
    Birthdate: t("issuances.new.previewRows.birthdate"),
    Birthplace: t("issuances.new.previewRows.birthplace"),
    Sex: t("issuances.new.previewRows.sex"),
    "Civil status": t("issuances.new.previewRows.civilStatus"),
    Photo: t("issuances.new.previewRows.photo"),
    "Date on document": t("issuances.new.previewRows.dateOnDocument"),
    Signatory: t("issuances.new.previewRows.signatory"),
    "Years of residency": t("issuances.new.previewRows.yearsOfResidency"),
    "Resident record": t("issuances.new.previewRows.residentRecord"),
  }
  const previewLabel = (label: string) => previewLabels[label] ?? fieldLabel(label, t)
  const previewRows = Array.from(new Map(previewRowsRaw.map((row) => [row.label, row])).values()).map((row) => ({ ...row, label: previewLabel(row.label), block: row.label === "Additional statement" }))

  const residentMissingLabels: { name: string; label: string }[] = (selectedResident ? getMissingResidentFields(selectedResident, documentType).filter((need) => {
      if (need === "address") return !residentUpdates.address && (!selectedResident.street?.trim() || !selectedResident.purok)
      if (need === "birthDate") return !residentUpdates.birthdate && !selectedResident.birthdate
      if (need === "birthPlace") return !residentUpdates.birthplace && !selectedResident.birthplace
      if (need === "civilStatus") return !residentUpdates.civilStatus && !selectedResident.civilStatus
      if (need === "sex") return !residentUpdates.sex && !selectedResident.sex
      if (need === "residentSince") return !residentUpdates.residentSince && !residentUpdates.residentSinceBirth && !selectedResident.residentSince && !selectedResident.residentSinceBirth
      if (need === "sector") return !residentUpdates.sectors?.length && !selectedResident.sectors.length
      if (need === "photo") return !residentUpdates.photoUrl && !selectedResident.photoUrl
      if (need === "emergencyContact") return !residentUpdates.emergencyContact?.name || !residentUpdates.emergencyContact.address || !residentUpdates.emergencyContact.phone
      return false
    }).map((need) => ({ name: need, label: ({ address: t("issuances.new.resident.need.address"), birthDate: t("issuances.new.resident.need.birthDate"), birthPlace: t("issuances.new.resident.need.birthPlace"), civilStatus: t("issuances.new.resident.need.civilStatus"), sex: t("issuances.new.resident.need.sex"), residentSince: t("issuances.new.resident.need.residentSince"), sector: t("issuances.new.resident.need.sector"), photo: t("issuances.new.resident.need.photo"), emergencyContact: t("issuances.new.resident.need.emergencyContact") } as Record<string, string>)[need] ?? need })) : [])

  const missingPreviewLabels = [
    ...(!selectedResident ? [{ name: "resident-search", label: previewLabel("Resident record") }] : []),
    ...config.fields.filter((field) => fieldVisible(field) && field.required && !fieldHasValue(field)).map((field) => ({ name: field.name, label: fieldLabel(field.label, t) })),
    ...(!issueDate ? [{ name: "date", label: previewLabel("Date on document") }] : []),
    ...(config.signatoryMode === "select" && availableSignatories.length > 0 && !form.watch("signatoryOfficialId") ? [{ name: "signatoryOfficialId", label: previewLabel("Signatory") }] : []),
    ...residentMissingLabels,
  ]


  // "residentSince" is a resident-record value (asked under step 2 only when missing), so it is not asked a second time here.
  const detailFields = fieldsByGroup("main").filter((field) => fieldVisible(field) && field.name !== "residentSince" && field.name !== "remarks")
  const requirementFields = [...fieldsByGroup("identity"), ...fieldsByGroup("payment")].filter(fieldVisible)
  const hasRequirements = requirementFields.length > 0
  const signatoryMissing = config.signatoryMode === "select" && availableSignatories.length > 0 && !form.watch("signatoryOfficialId")
  // Step 2 is a check only when the person is chosen, the resident form is closed (nothing half-edited) and
  // nothing the document needs is missing from the record (the photo has its own step).
  const residentDone = Boolean(selectedResident) && !editingResident && residentMissingLabels.every((item) => item.name === "photo")
  // The form's own rules, run silently on the current values as if the document were being issued. Boxes show their
  // errors only after a failed Issue, so a half-typed value (a bad date, a short plate number) must be caught here too.
  const ruleIssues = (() => {
    const parsed = issuanceInputSchema.safeParse({ ...form.getValues(), residentId: selectedResident?.id ?? "", status: "issued" })
    return parsed.success ? [] : parsed.error.issues
  })()
  const fieldRulePath = (field: DetailFieldConfig): string[] => {
    if (field.group === "identity") return ["identification", field.name === "idType" ? "idTypeId" : field.name === "idNumber" ? "idNumber" : field.name === "idPlaceOfIssue" ? "placeOfIssue" : "dateOfIssue"]
    if (field.group === "payment") return ["payment", paymentKeyOf(field.name)]
    if (field.name === "purpose") return ["purposeText"]
    if (field.name === "sector") return ["sectors"]
    return ["details", field.name === "relationship" ? "beneficiaryRelationship" : field.name]
  }
  const breaksRule = (field: DetailFieldConfig) => {
    // "Official receipt" is not asked for a free-of-charge document, and the sector id number is optional.
    if (field.name === "officialReceiptNo" && payment?.isFree) return false
    const path = fieldRulePath(field)
    return ruleIssues.some((issue) => path.every((part, index) => issue.path[index] === part))
  }
  // Any rule the form would fail on, grouped by the block it belongs to. This catches what the per-box test above cannot
  // map to one box (a whole identity or payment block missing, a half-typed sector list, a signatory rule).
  const hasRuleIssue = (roots: string[]) => ruleIssues.some((issue) => roots.includes(String(issue.path[0])))
  // The date on the document must be a whole date inside the allowed window (the box can hold a half-typed or
  // out-of-range value while its error is still hidden).
  const issueDateValid = Boolean(issueDate) && !hasRuleIssue(["issueDate"]) && issueDate >= earliestIssueDate() && issueDate <= localIsoDate()
  // A block turns into a check only when it was really filled in: the resident step is complete, the date is valid,
  // every required box has a value that passes the form's rules, no box shows an error, nothing else in the block breaks
  // a rule, and the block is not just empty (a block with only optional boxes stays a number until something is typed in it).
  const blockDone = (fields: DetailFieldConfig[], roots: string[]) =>
    residentDone &&
    issueDateValid &&
    !hasRuleIssue(roots) &&
    fields.every((field) => (!field.required || (fieldHasValue(field) && !breaksRule(field))) && !getFieldError(field)) &&
    fields.some((field) => (field.required && field.name !== "isJobstartBeneficiary") || previewValue(field).trim().length > 0)
  const detailsDone = !signatoryMissing && blockDone(detailFields, ["details", "purposeText", "sectors", "signatoryOfficialId"])
  const requirementsDone = blockDone(requirementFields, ["identification", "payment"])
  const currentPhoto = String(selectedResident && !editingResident ? residentUpdates.photoUrl ?? selectedResident.photoUrl ?? "" : quickAdd.photoUrl ?? "")
  // The photo step is a check only once the person is chosen and the resident form is closed (step 2 is not half-done).
  const photoDone = Boolean(currentPhoto) && Boolean(selectedResident) && !editingResident
  const detailsStep = needsPhoto ? 4 : 3
  const requirementsStep = detailsStep + 1
  const remaining = missingPreviewLabels.length

  function goToFirstMissing() {
    const candidates: string[] = []
    if (!selectedResident) candidates.push("issuance-resident-search")
    for (const item of residentMissingLabels) candidates.push(item.name === "address" ? "resident-missing-address-houseNumber" : `resident-missing-${item.name}`)
    if (!issueDate) candidates.push("issuance-date")
    if (signatoryMissing) candidates.push("issuance-signatoryOfficialId")
    for (const field of config.fields) if (fieldVisible(field) && field.required && !fieldHasValue(field)) candidates.push(`issuance-${field.name}`)
    for (const id of candidates) {
      const target = document.getElementById(id)
      if (target) { target.scrollIntoView({ behavior: "smooth", block: "center" }); target.focus(); return }
    }
  }

  function issueAnother() {
    const keep = successRecord && selectedResident?.id === successRecord.residentId ? selectedResident : undefined
    resetDialog()
    if (!keep) return
    // After a reset the form is back on the default document, so keep only the resident (no sector prefill from the previous type).
    setSelectedResident(keep)
    form.setValue("residentId", keep.id, { shouldDirty: false })
    setAddressParts({ houseNumber: keep.houseNumber ?? "", street: keep.street ?? "", purok: keep.purok ?? 1 })
  }

  return <Dialog open={open} onOpenChange={requestClose}>
    <DialogContent
      className={cn(
        "flex max-h-[96dvh] w-[96vw] max-w-[96vw] flex-col gap-0 overflow-hidden p-0",
        // The form fills the screen; the "Document issued" step is a small window.
        successRecord ? "sm:max-w-lg" : "h-[96dvh] sm:max-w-[1400px]",
      )}
      onEscapeKeyDown={(event) => {
        // Esc closes an open dropdown, calendar or the name search first, not the whole form.
        const target = event.target as HTMLElement | null
        const searching = target?.id === "issuance-resident-search" && Boolean((target as HTMLInputElement).value)
        if (popoverIsOpen() || searching) event.preventDefault()
      }}
    >
      <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
        <DialogTitle>{t("issuances.new.title")}</DialogTitle>
        <DialogDescription className={successRecord ? "sr-only" : undefined}>{t("issuances.new.description")}</DialogDescription>
      </DialogHeader>
      {successRecord ? (() => {
        const residentName = selectedResident?.name ?? successRecord.residentSnapshot?.fullName ?? ""
        const issuedOn = formatLocaleDate(new Date(`${successRecord.issueDate}T00:00:00`), { dateStyle: "long" })
        const printOpened = printNotice === t("issuances.printing.notices.opened")
        const afterSteps = config.name === "Barangay Clearance" ? t("issuances.printing.summary.stepsClearance") : config.name === "Certification (assistance request)" ? t("issuances.printing.summary.stepsAssistance") : t("issuances.printing.summary.stepsOther")
        const rows: [string, string][] = [
          [t("issuances.new.success.rows.document"), documentName(documentType, t)],
          [t("issuances.new.success.rows.resident"), residentName],
          [t("issuances.new.success.rows.issueDate"), issuedOn],
        ]
        return <div className="flex flex-col items-center gap-4 overflow-y-auto p-5 text-center sm:p-6" data-testid="issue-success">
          <div role="status" className="flex flex-col items-center gap-2">
            <CheckCircle2 className="check-pop size-12 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <p className="text-lg font-semibold">{t("issuances.new.success.issuedTitle")}</p>
            <p className="rounded-md bg-emerald-50 px-3 py-1 font-mono text-base font-semibold tracking-wide text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" data-testid="issue-success-reference">{successRecord.referenceNo}</p>
          </div>
          <dl className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-lg border bg-muted/30 px-4 py-3 text-left text-sm">
            {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words font-medium">{value}</dd></div>)}
          </dl>
          {printable ? <div className="w-full space-y-2 text-sm" aria-live="polite">
            {printing ? <p className="flex items-center justify-center gap-2 text-muted-foreground" data-testid="issue-printing"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{t("issuances.new.success.printing")}</p>
              : printNotice ? <p className={cn("rounded-lg border px-3 py-2 text-left", printOpened ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200")}>{printNotice}</p> : null}
            <p className="rounded-lg bg-muted/50 px-3 py-2 text-left text-xs text-muted-foreground">{t("issuances.printing.summary.afterPrinting", { steps: afterSteps })}</p>
          </div> : <p className="max-w-md rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">{t("issuances.new.success.noTemplate")}</p>}
          {exportNotice ? <p role="status" className={cn("w-full max-w-md rounded-lg border px-3 py-2 text-left text-sm", exportNotice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200")}>{exportNotice.message}</p> : null}
          <div className="flex w-full flex-col gap-2">
            {printable ? <div className="grid gap-2 sm:grid-cols-3">
              <Button type="button" variant="outline" className={footerButton} disabled={printing} onClick={() => void handlePrint(successRecord)}><Printer className="size-4" aria-hidden="true" />{t("issuances.new.success.printAgain")}</Button>
              <Button type="button" variant="outline" className={footerButton} disabled={exporting !== null} onClick={() => void saveCopy(successRecord, "pdf")}>{exporting === "pdf" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileDown className="size-4" aria-hidden="true" />}{t("issuances.new.success.savePdf")}</Button>
              <Button type="button" variant="outline" className={footerButton} disabled={exporting !== null} onClick={() => void saveCopy(successRecord, "docx")}>{exporting === "docx" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileType className="size-4" aria-hidden="true" />}{t("issuances.new.success.saveWord")}</Button>
            </div> : null}
            <div className="grid gap-2 sm:grid-cols-2">
              <Button type="button" variant="outline" className={footerButton} onClick={issueAnother}>{t("issuances.new.success.issueAnother")}</Button>
              <Button type="button" className={footerButton} autoFocus onClick={() => { resetDialog(); onOpenChange(false) }}>{t("issuances.new.success.done")}</Button>
            </div>
          </div>
        </div>
      })() : <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); void issue(printable) }} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); void issue(printable); return } enterMovesToNext(event) }}>
        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_368px]">
          <div className="min-h-0 space-y-4 overflow-y-auto bg-muted/30 px-4 py-4 sm:px-5">
            <IssuanceSection id="issuance-step-document" step={1} title={t("issuances.new.documentStep.title")} done>
              {isCorrection ? <p role="status" className="mb-3 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">{t("issuances.new.correctionBanner")}</p> : null}
              <DocumentTypePicker value={documentType} onChange={changeDocumentType} disabled={isCorrection} />
              <div className="grid items-start gap-x-6 gap-y-2 border-t pt-4 sm:grid-cols-[16rem_minmax(0,1fr)]">
                <div className={fieldLabelClass}><label htmlFor="issuance-date">{t("issuances.new.documentStep.dateOnDocument")}</label>
                  <DateField id="issuance-date" reserveMessage={false} value={issueDate} min={earliestIssueDate()} max={localIsoDate()} onChange={(nextDate) => { form.setValue("issueDate", nextDate, { shouldDirty: true }); if (documentType === "BARANGAY_ID" && !validUntilEdited && nextDate) { setDetail("validUntil", defaultIdValidUntil(nextDate, String((form.getValues("details") as unknown as Record<string, unknown>).transactionType ?? "new"), selectedResident).date) } }} />
                </div>
                <p className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground sm:mt-[1.625rem]">
                  <span className="inline-flex items-center gap-1"><Printer className="size-3.5" aria-hidden="true" />{config.printMode === "overlay" ? t("issuances.new.documentStep.printsOverlay") : t("issuances.new.documentStep.printsFull")}</span>
                  {config.validityMonths ? <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden="true" />{config.validityMonths === 12 ? t("issuances.new.documentStep.validForYear") : t("issuances.new.documentStep.validForMonths", { count: config.validityMonths })}</span> : null}
                  {config.onePerResident ? <span>{t("issuances.new.documentStep.onePerResident")}</span> : null}
                </p>
              </div>
            </IssuanceSection>

            <IssuanceSection id="issuance-step-resident" step={2} title={t("issuances.new.resident.title")} description={selectedResident && !editingResident ? t("issuances.new.resident.descriptionChosen") : editingResident ? t("issuances.new.resident.descriptionEditing") : t("issuances.new.resident.descriptionSearch")} done={residentDone}>
              {selectedResident && !editingResident ? <div className="flex flex-col items-stretch gap-3 rounded-lg border border-emerald-600/40 bg-emerald-500/5 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-base font-semibold">{selectedResident.name}</p>
                    <p className="mt-0.5 text-sm">{getResidentAddress(selectedResident)}</p>
                    {selectedResident.developersPrivilege ? <PrivilegeBadge className="mt-1.5" /> : null}
                    <p className="mt-0.5 text-sm text-muted-foreground">{selectedResident.birthdate ? t("issuances.new.resident.yearsOld", { age: calculateAge(selectedResident.birthdate, issueDate) }) : t("issuances.new.resident.birthdateNotRecorded")} · {selectedResident.civilStatus ? civilStatusLabel(selectedResident.civilStatus, t) : t("issuances.new.resident.civilStatusNotRecorded")}</p>
                    {residentBlocked ? <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">{residentDeceased ? t("issuances.new.resident.deceasedWarning") : t("issuances.new.resident.archivedWarning")}</p> : null}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end"><Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => { setQuickAdd({ lastName: selectedResident.lastName, firstName: selectedResident.firstName, middleName: selectedResident.middleName ?? "", suffix: selectedResident.suffix ?? "", birthdate: selectedResident.birthdate ?? "", birthplace: selectedResident.birthplace ?? "", sex: selectedResident.sex ?? "", civilStatus: selectedResident.civilStatus || "Single", houseNumber: selectedResident.houseNumber ?? "", street: selectedResident.street ?? "", purok: selectedResident.purok ?? 1, residentSinceYear: selectedResident.residentSinceBirth ? undefined : selectedResident.residentSince, residentSinceBirth: Boolean(selectedResident.residentSinceBirth), photoUrl: residentUpdates.photoUrl ?? selectedResident.photoUrl ?? "" }); setEditingResident(true); setQuickAttempted(false) }}>{t("issuances.new.resident.editResident")}</Button><Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setChangeResidentOpen(true)}>{t("issuances.new.resident.chooseSomeoneElse")}</Button></div>
              </div> : <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-3.5 size-5 text-muted-foreground" aria-hidden="true" />
                  <input id="issuance-resident-search" data-enter="keep" value={residentQuery} onChange={(event) => { setResidentQuery(event.target.value); setActiveResidentMatch(0) }} onKeyDown={(event) => { if (event.key === "ArrowDown" && matches.length) { event.preventDefault(); setActiveResidentMatch((index) => Math.min(index + 1, matches.length - 1)) } if (event.key === "ArrowUp" && matches.length) { event.preventDefault(); setActiveResidentMatch((index) => Math.max(index - 1, 0)) } if (event.key === "Enter" && matches[activeResidentMatch]) { event.preventDefault(); selectResident(matches[activeResidentMatch]) } if (event.key === "Escape" && residentQuery) { event.preventDefault(); event.stopPropagation(); setResidentQuery("") } }} placeholder={t("issuances.new.resident.searchPlaceholder")} autoComplete="off" className={cn(formControlClass, "h-12 pl-11 text-base")} aria-label={t("issuances.new.resident.searchLabel")} role="combobox" aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls="issuance-resident-results" aria-activedescendant={matches[activeResidentMatch] ? `issuance-resident-option-${matches[activeResidentMatch].id}` : undefined} />
                </div>
                {matches.length ? <div id="issuance-resident-results" role="listbox" className="overflow-hidden rounded-lg border shadow-xs">{matches.map((resident, index) => <button type="button" key={resident.id} id={`issuance-resident-option-${resident.id}`} role="option" aria-selected={activeResidentMatch === index} disabled={resident.status === "Archived"} onMouseEnter={() => setActiveResidentMatch(index)} onClick={() => selectResident(resident)} className={cn("flex min-h-14 w-full flex-col items-start justify-center border-b px-4 py-2 text-left last:border-b-0 hover:bg-muted", activeResidentMatch === index && "bg-muted", resident.status === "Archived" && "cursor-not-allowed opacity-50")}>
                  <span className="text-base font-medium">{resident.name}{resident.status === "Archived" ? <span className="ml-2 text-xs font-normal text-muted-foreground">{t("issuances.new.resident.archived")}</span> : null}</span>
                  <span className="text-sm text-muted-foreground">{getResidentAddress(resident)}</span>
                </button>)}</div> : searching ? <p role="status" className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("issuances.new.resident.searching")}</p> : searchFailed ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{t("issuances.new.resident.searchFailed")}</p> : trimmedQuery && !selectedResident ? <p className="rounded-lg border border-dashed p-4 text-sm">{t("issuances.new.resident.noOneFound")}</p> : null}
                <fieldset disabled={quickSaving} className="min-w-0 space-y-4 rounded-lg border bg-muted/30 p-4">
                  <div className="flex items-baseline justify-between gap-2"><p className="font-semibold">{editingResident ? t("issuances.new.resident.editDetails") : t("issuances.new.resident.addNew")}</p><span className="text-xs text-muted-foreground"><span className="text-destructive">*</span> {t("issuances.new.resident.mustBeFilled")}</span></div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)_7.5rem]">
                    <label className={fieldLabelClass}><FieldLabelRow error={quickError("firstName")}>{t("issuances.new.resident.fields.firstName")} <span className="text-destructive">*</span></FieldLabelRow><input id="quickadd-firstName" value={quickAdd.firstName} onChange={(event) => setQuickAdd((previous) => ({ ...previous, firstName: event.target.value }))} className={cn(formControlClass, quickInvalid("firstName") && "border-destructive")} aria-invalid={quickInvalid("firstName") || undefined} autoComplete="off" /></label>
                    <label className={fieldLabelClass}>{t("issuances.new.resident.fields.middleName")}<input value={quickAdd.middleName ?? ""} onChange={(event) => setQuickAdd((previous) => ({ ...previous, middleName: event.target.value }))} className={formControlClass} autoComplete="off" /></label>
                    <label className={fieldLabelClass}><FieldLabelRow error={quickError("lastName")}>{t("issuances.new.resident.fields.lastName")} <span className="text-destructive">*</span></FieldLabelRow><input id="quickadd-lastName" value={quickAdd.lastName} onChange={(event) => setQuickAdd((previous) => ({ ...previous, lastName: event.target.value }))} className={cn(formControlClass, quickInvalid("lastName") && "border-destructive")} aria-invalid={quickInvalid("lastName") || undefined} autoComplete="off" /></label>
                    <div className={fieldLabelClass}><label htmlFor="quickadd-suffix">{t("issuances.new.resident.fields.extension")}</label><SelectField id="quickadd-suffix" value={quickAdd.suffix || "None"} onChange={(next) => setQuickAdd((previous) => ({ ...previous, suffix: next === "None" ? "" : next }))} options={nameExtensionOptions} /></div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
                    <div className={fieldLabelClass}><FieldLabelRow error={quickError("birthdate")}><label htmlFor="quickadd-birthdate">{t("issuances.new.resident.fields.birthdate")} <span className="text-destructive">*</span></label></FieldLabelRow><DateField id="quickadd-birthdate" value={quickAdd.birthdate} max={localIsoDate()} startView="years" showToday={false} placeholder={t("issuances.new.resident.chooseBirthdate")} invalid={quickInvalid("birthdate")} describedBy={quickInvalid("birthdate") ? "quickadd-birthdate-error" : undefined} reserveMessage={false} onChange={(next) => setQuickAdd((previous) => ({ ...previous, birthdate: next }))} /></div>
                    <label className={fieldLabelClass}><FieldLabelRow error={quickError("birthplace")}>{t("issuances.new.resident.fields.placeOfBirth")}{birthplaceRequired ? <span className="text-destructive"> *</span> : null}</FieldLabelRow><input id="quickadd-birthplace" value={quickAdd.birthplace ?? ""} placeholder={t("issuances.new.resident.birthplaceExample")} onChange={(event) => setQuickAdd((previous) => ({ ...previous, birthplace: event.target.value }))} className={cn(formControlClass, quickInvalid("birthplace") && "border-destructive")} aria-invalid={quickInvalid("birthplace") || undefined} autoComplete="off" /></label>
                    <div className={fieldLabelClass}><FieldLabelRow error={quickError("sex")}><span id="quickadd-sex-label">{t("issuances.new.resident.fields.sex")}{sexRequired ? <span className="text-destructive"> *</span> : null}</span></FieldLabelRow><ChoiceRow id="quickadd-sex" label={t("issuances.new.resident.fields.sex")} value={quickAdd.sex} options={["Male", "Female"]} optionLabel={(option) => sexLabel(option, t)} onChange={(next) => setQuickAdd((previous) => ({ ...previous, sex: next as "Male" | "Female" | "" }))} /></div>
                    <div className={fieldLabelClass}><label htmlFor="quickadd-civil">{t("issuances.new.resident.fields.civilStatus")}</label><SelectField id="quickadd-civil" value={quickAdd.civilStatus} onChange={(next) => setQuickAdd((previous) => ({ ...previous, civilStatus: next }))} options={civilStatusOptions} /></div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
                    <label className={fieldLabelClass}><span>{t("issuances.new.resident.fields.houseNumber")}</span><input id="quickadd-houseNumber" value={quickAdd.houseNumber ?? ""} onChange={(event) => setQuickAdd((previous) => ({ ...previous, houseNumber: event.target.value }))} className={formControlClass} autoComplete="off" /></label>
                    <div className={fieldLabelClass}><FieldLabelRow error={quickError("street")}><label htmlFor="quickadd-street">{t("issuances.new.resident.fields.street")} <span className="text-destructive">*</span></label></FieldLabelRow><ComboField id="quickadd-street" value={quickAdd.street} options={knownStreets} invalid={quickInvalid("street")} describedBy={quickInvalid("street") ? "quickadd-street-error" : undefined} onChange={(next) => setQuickAdd((previous) => ({ ...previous, street: next }))} /></div>
                    <div className={fieldLabelClass}><label htmlFor="quickadd-purok">{t("issuances.new.resident.fields.purok")}</label><SelectField id="quickadd-purok" value={String(quickAdd.purok)} onChange={(next) => setQuickAdd((previous) => ({ ...previous, purok: Number(next) }))} options={purokChoices} /></div>
                  </div>
                  <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <label className={fieldLabelClass}>{t("issuances.new.resident.fields.livingSince")}<input placeholder={t("issuances.new.resident.yearExample")} value={quickAdd.residentSinceYear ?? ""} disabled={quickAdd.residentSinceBirth} {...ruleProps("year", (next) => setQuickAdd((previous) => ({ ...previous, residentSinceYear: next ? Number(next) : undefined })))} className={formControlClass} /></label>
                    <CheckField label={t("issuances.new.resident.fields.sinceBirth")} checked={quickAdd.residentSinceBirth} onChange={(checked) => setQuickAdd((previous) => ({ ...previous, residentSinceBirth: checked, residentSinceYear: undefined }))} />
                  </div>
                  <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" disabled={!quickAddHasValues() || quickSaving} onClick={() => { if (editingResident && selectedResident) { setQuickAdd({ lastName: selectedResident.lastName, firstName: selectedResident.firstName, middleName: selectedResident.middleName ?? "", suffix: selectedResident.suffix ?? "", birthdate: selectedResident.birthdate ?? "", birthplace: selectedResident.birthplace ?? "", sex: selectedResident.sex ?? "", civilStatus: selectedResident.civilStatus || "Single", houseNumber: selectedResident.houseNumber ?? "", street: selectedResident.street ?? "", purok: selectedResident.purok ?? 1, residentSinceYear: selectedResident.residentSinceBirth ? undefined : selectedResident.residentSince, residentSinceBirth: Boolean(selectedResident.residentSinceBirth), photoUrl: residentUpdates.photoUrl ?? selectedResident.photoUrl ?? "" }) } else setQuickAdd(emptyQuickAdd); setQuickAttempted(false); setQuickDuplicateSignature(null) }}>{editingResident ? t("issuances.new.resident.buttons.resetChanges") : t("issuances.new.resident.buttons.clear")}</Button>{!editingResident && quickDuplicateSignature === JSON.stringify(quickAdd) ? <Button type="button" variant="outline" disabled={quickSaving} onClick={() => void createResident(true)}>{quickSaving ? t("issuances.new.resident.buttons.saving") : t("issuances.new.resident.buttons.saveAnyway")}</Button> : null}<Button type="button" disabled={quickSaving} onClick={() => void createResident()}>{quickSaving ? t("issuances.new.resident.buttons.saving") : editingResident ? t("issuances.new.resident.buttons.saveChanges") : t("issuances.new.resident.buttons.saveAndSelect")}</Button></div>
                </fieldset>
              </div>}
              {selectedResident && neededFromRecord.length ? <div className="space-y-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
                <div>
                  <p className="font-semibold">{t("issuances.new.resident.missing.title")}</p>
                  <p className="text-sm text-muted-foreground">{t("issuances.new.resident.missing.body", { name: selectedResident.firstName })}</p>
                </div>
                {neededFromRecord.map(renderResidentNeed)}
              </div> : null}
            </IssuanceSection>

            {needsPhoto ? <IssuanceSection id="issuance-step-photo" step={3} title={t("issuances.new.photoStep.title")} description={t("issuances.new.photoStep.description")} done={photoDone}>
              <div className={fieldLabelClass}>
                <span id="resident-missing-photo-label">{t("issuances.new.photoStep.label")} <span className="text-destructive">*</span></span>
                <PhotoCapture id="resident-missing-photo" value={currentPhoto} onChange={(photoUrl) => selectedResident && !editingResident ? setResidentUpdates((previous) => ({ ...previous, photoUrl } as ResidentPatch)) : setQuickAdd((previous) => ({ ...previous, photoUrl }))} />
              </div>
            </IssuanceSection> : null}

            <IssuanceSection id="issuance-step-details" step={detailsStep} title={t("issuances.new.detailsStep.title")} description={t("issuances.new.detailsStep.description")} done={detailsDone}>
              {detailFields.length ? documentType === "INDIGENCY" ? (
                <div className="grid items-start gap-x-4 gap-y-3 sm:grid-cols-2">
                  {detailFields.filter((field) => field.name === "sector").map((field) => <div key={field.name} className="sm:col-span-2">{renderField(field)}</div>)}
                  {detailFields.filter((field) => field.name === "purpose" || field.name === "addressedToOffice" || field.name === "requestedBy").map(renderField)}
                </div>
              ) : <div className="grid items-start gap-4 sm:grid-cols-2">{detailFields.map((field) => documentType === "RESIDENCY" && field.name === "additionalStatement" ? <ResidencyWording key={field.name} value={String((details as unknown as Record<string, unknown>).additionalStatement ?? "")} onChange={(next) => setDetail("additionalStatement", next)} resident={selectedResident ? (() => { const source = { ...selectedResident, ...residentUpdates }; return { id: selectedResident.id, name: formatPrintedName(source.firstName, source.middleName, source.lastName, "", source.suffix).toUpperCase(), address: getResidentAddress(source), sinceBirth: Boolean(source.residentSinceBirth), sinceYear: source.residentSince || undefined } })() : null} purpose={String(form.watch("purposeText") ?? "")} /> : documentType === "RESIDENCY" ? <div key={field.name} className="sm:col-span-2">{renderField(field)}</div> : renderField(field))}</div> : <p className="text-sm text-muted-foreground">{t("issuances.new.detailsStep.noExtra")}</p>}
              <div className={documentType === "RESIDENCY" ? "grid items-start gap-4 sm:grid-cols-2" : "space-y-4"}>
              <div className={fieldLabelClass}>
                <label htmlFor="issuance-remarks">{fieldLabel("Remarks", t)}</label>
                <input id="issuance-remarks" value={form.watch("remarks") ?? ""} onChange={(event) => form.setValue("remarks", event.target.value, { shouldDirty: true })} className={formControlClass} />
              </div>
              {config.signatoryMode === "select" ? <div className={fieldLabelClass}>
                <FieldLabelRow error={<FieldError id="issuance-signatory-error" className="min-h-0 text-right">{readErrorMessage(form.formState.errors.signatoryOfficialId) || (attempted && signatoryMissing ? t("issuances.new.detailsStep.chooseWhoSigns") : "")}</FieldError>}><label htmlFor="issuance-signatoryOfficialId">{t("issuances.new.detailsStep.signatory")} {availableSignatories.length > 0 ? <span className="text-destructive">*</span> : null}</label></FieldLabelRow>
                {availableSignatories.length > 0 ? <SelectField id="issuance-signatoryOfficialId" value={form.watch("signatoryOfficialId") ?? ""} onChange={(next) => form.setValue("signatoryOfficialId", next, { shouldDirty: true })} placeholder={t("issuances.new.detailsStep.chooseOfficial")} invalid={Boolean(readErrorMessage(form.formState.errors.signatoryOfficialId)) || (attempted && signatoryMissing)} describedBy={readErrorMessage(form.formState.errors.signatoryOfficialId) ? "issuance-signatory-error" : undefined} options={availableSignatories.map((official) => ({ value: official.id, label: `${official.name} · ${official.position}` }))} /> : <p className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">{t("issuances.new.detailsStep.noOfficials")}</p>}
              </div> : null}
              </div>
              {details.type === "FIRST_TIME_JOBSEEKER" && details.isJobstartBeneficiary ? <p className="text-sm text-muted-foreground">{t("issuances.new.detailsStep.jobstartNote")}</p> : null}
            </IssuanceSection>

            {hasRequirements ? <IssuanceSection id="issuance-step-requirements" step={requirementsStep} title={fieldsByGroup("payment").length ? t("issuances.new.requirementsStep.titleWithPayment") : t("issuances.new.requirementsStep.titleIdOnly")} description={t("issuances.new.requirementsStep.description")} done={requirementsDone}>
              {fieldsByGroup("identity").length ? <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("issuances.new.requirementsStep.proofOfIdentity")}</p><div className="grid gap-4 sm:grid-cols-2">{fieldsByGroup("identity").map(renderField)}</div></div> : null}
              {fieldsByGroup("payment").length ? <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("issuances.new.requirementsStep.payment")}</p>{privileged ? <div data-testid="privilege-payment-note" className="flex flex-col items-start gap-1.5 rounded-md border border-gold/40 border-l-[3px] border-l-gold bg-gold-soft px-3 py-2 text-sm text-gold-foreground"><PrivilegeBadge className="border-0 bg-transparent p-0" /><p>{t("privilege.paymentNote")}</p></div> : null}<div className="grid items-start gap-4 sm:grid-cols-2">{fieldsByGroup("payment").map(renderField)}</div></div> : null}
            </IssuanceSection> : null}

            {duplicate ? <p role="alert" className="rounded-md border border-destructive/40 bg-background p-3 text-sm">{t("issuances.new.duplicate", { reference: duplicate.referenceNo, date: duplicate.issueDate })}</p> : null}
            {formError ? <p role="alert" className="rounded-md border border-destructive/40 bg-background p-3 text-sm text-destructive">{validationMessage(formError, t)}</p> : null}

            <div className="lg:hidden">
              <button type="button" className="flex min-h-10 items-center gap-2 text-sm font-medium" aria-expanded={previewOpen} onClick={() => setPreviewOpen((value) => !value)}><ChevronDown className={cn("size-4 transition-transform", previewOpen && "rotate-180")} />{t("issuances.new.preview")}</button>
              {previewOpen ? <div className="mt-2 rounded-xl border bg-card"><PrintSummaryPanel type={config.name} typeLabel={documentName(documentType, t)} currentDate={issueDate} structuredRows={previewRows} missingLabels={attempted ? missingPreviewLabels : []} showMissing={attempted} printingPaused /></div> : null}
            </div>
          </div>
          <aside aria-label={t("issuances.new.preview")} className="hidden min-h-0 overflow-y-auto border-l bg-card lg:block">
            <PrintSummaryPanel type={config.name} typeLabel={documentName(documentType, t)} currentDate={issueDate} structuredRows={previewRows} missingLabels={attempted ? missingPreviewLabels : []} showMissing={attempted} printingPaused />
          </aside>
        </div>
        <DialogFooter className="shrink-0 items-stretch gap-2 border-t px-5 py-3 sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-0.5 text-sm sm:flex-1" aria-live="polite">
            {remaining ? <button type="button" onClick={goToFirstMissing} className="inline-flex min-h-9 items-center gap-1.5 self-start text-amber-700 dark:text-amber-400 underline-offset-4 hover:underline"><CircleAlert className="size-4" aria-hidden="true" />{t("issuances.new.footer.stillNeeded", { count: remaining })}</button> : <span className="inline-flex min-h-9 items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" aria-hidden="true" />{t("issuances.new.footer.ready")}</span>}
            <span className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground sm:items-center" data-testid="autosave-status">
              <span className={cn("mt-1 size-2 shrink-0 rounded-full sm:mt-0", autoSave.state === "saved" ? "bg-emerald-500" : autoSave.state === "saving" ? "animate-pulse bg-amber-500" : autoSave.state === "error" ? "bg-destructive" : "bg-muted-foreground/40")} aria-hidden="true" />
              <span className="min-w-0 sm:truncate">{autoSave.state === "saving" ? t("issuances.new.footer.saving") : autoSave.state === "saved" ? t("issuances.new.footer.saved", { time: autoSave.at?.toLocaleTimeString(getLocaleOr("en-US"), { hour: "numeric", minute: "2-digit" }) }) : autoSave.state === "error" ? t("issuances.new.footer.saveError") : selectedResident ? t("issuances.new.footer.autoWithResident") : t("issuances.new.footer.autoNoResident")}</span>
              <span className="ml-2 hidden shrink-0 items-center gap-1 xl:inline-flex"><Keyboard className="size-3.5" aria-hidden="true" />{t("issuances.new.footer.shortcut")}</span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:flex-nowrap sm:justify-end">
            <Button type="button" variant="ghost" className={footerButton} onClick={() => requestClose(false)}>{t("issuances.new.footer.cancel")}</Button>
            <Button type="button" variant="outline" className={footerButton} disabled={saving} onClick={() => void saveDraft()}>{t("issuances.new.footer.saveDraftClose")}</Button>
            <Button type="submit" className={cn(footerButton, "col-span-2 sm:col-auto")} disabled={saving || Boolean(duplicate) || residentBlocked} data-testid="issue-submit">
              {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : printable ? <Printer className="size-4" aria-hidden="true" /> : null}
              {saving ? t("issuances.new.footer.savingButton") : printable ? t("issuances.new.footer.issueAndPrint") : t("issuances.new.footer.issue")}
            </Button>
          </div>
        </DialogFooter>
      </form>}
    </DialogContent>
    <Dialog open={discardOpen} onOpenChange={setDiscardOpen}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t("issuances.new.discard.title")}</DialogTitle>
          <DialogDescription>
            {selectedResident
              ? t("issuances.new.discard.withDraft")
              : t("issuances.new.discard.withoutDraft")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setDiscardOpen(false)}>{t("issuances.new.discard.keepEditing")}</Button>
          {selectedResident ? <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => void closeKeepingDraft()}>{t("issuances.new.discard.closeKeepDraft")}</Button> : null}
          <Button type="button" variant="destructive" className="w-full sm:w-auto" onClick={() => void discardAndClose()}>{t("issuances.new.discard.discard")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={changeResidentOpen}
      onOpenChange={setChangeResidentOpen}
      title={t("issuances.new.changeResident.title")}
      description={t("issuances.new.changeResident.description")}
      confirmLabel={t("issuances.new.changeResident.confirm")}
      destructive
      onConfirm={() => {
        void (async () => {
          autoSavePausedRef.current = true
          setSaving(true)
          try {
            await removeDraft()
            setSelectedResident(null)
            setEditingResident(false)
            setResidentQuery("")
            setSearchedQuery("")
            setSearchFailed(false)
            form.setValue("residentId", "", { shouldDirty: true })
            setResidentUpdates({})
            setAddressParts({ houseNumber: "", street: "", purok: 1 })
            setSelectedSector("")
            setSectorManuallySelected(false)
            setQuickAdd(emptyQuickAdd)
            setQuickAttempted(false)
            setQuickDuplicateSignature(null)
            setDuplicate(null)
            setFormError("")
          } catch (error) {
            setFormError(error instanceof Error ? error.message : t("issuances.new.errors.deleteDraft"))
          } finally {
            autoSavePausedRef.current = false
            setSaving(false)
          }
        })()
      }}
    />
    <ConfirmDialog
      open={pendingDocumentType !== null}
      onOpenChange={(nextOpen) => { if (!nextOpen) setPendingDocumentType(null) }}
      title={t("issuances.new.changeType.title")}
      description={t("issuances.new.changeType.description")}
      confirmLabel={t("issuances.new.changeType.confirm")}
      onConfirm={() => {
        if (pendingDocumentType) applyDocumentType(pendingDocumentType)
        setPendingDocumentType(null)
      }}
    />
    <ConfirmDialog
      open={sameDay !== null}
      onOpenChange={(nextOpen) => { if (!nextOpen) setSameDay(null) }}
      title={t("issuances.new.sameDay.title")}
      description={t("issuances.new.sameDay.description", { reference: sameDay?.referenceNo ?? "", date: sameDay?.issueDate ?? "" })}
      confirmLabel={t("issuances.new.sameDay.confirm")}
      onConfirm={() => {
        const pending = sameDay
        setSameDay(null)
        if (pending) void issue(pending.andPrint, { ...pending.confirmed, duplicate: true })
      }}
    />
    <ConfirmDialog
      open={sharedReceipt !== null}
      onOpenChange={(nextOpen) => { if (!nextOpen) setSharedReceipt(null) }}
      title={t("issuances.new.sharedReceipt.title")}
      description={t(sharedReceipt?.archived ? "issuances.new.sharedReceipt.descriptionArchived" : "issuances.new.sharedReceipt.description", { reference: sharedReceipt?.referenceNo ?? "", document: sharedReceipt?.document ?? "", date: sharedReceipt?.issueDate ?? "" })}
      confirmLabel={t("issuances.new.sharedReceipt.confirm")}
      onConfirm={() => {
        const pending = sharedReceipt
        setSharedReceipt(null)
        if (pending) void issue(pending.andPrint, { ...pending.confirmed, sharedReceipt: true })
      }}
    />
  </Dialog>
}
