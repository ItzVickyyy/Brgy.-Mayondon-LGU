import { useQuery } from "@tanstack/react-query"
import { CalendarClock, Clock3, CreditCard, IdCard, Users } from "lucide-react"
import { useTranslation } from "react-i18next"

import { BarangayIdsService } from "@/client"
import { StatCard } from "@/components/Common/StatCard"

type IdStatus = "all" | "valid" | "expiring_soon" | "expired"

function useIdCount(status: IdStatus) {
  return useQuery({
    queryKey: ["barangay-id-count", status],
    queryFn: async () =>
      (
        await BarangayIdsService.idsListBarangayIds({
          query: { status, limit: 1 },
        })
      ).data.count,
  })
}

const show = (count: number | undefined) =>
  count === undefined ? "—" : String(count)

/** The summary row above the Records tabs; it stays the same on every tab. */
export function RecordsSummary({
  total,
  totalReady,
}: {
  total: number
  totalReady: boolean
}) {
  const { t } = useTranslation()
  const allCount = useIdCount("all")
  const validCount = useIdCount("valid")
  const soonCount = useIdCount("expiring_soon")
  const expiredCount = useIdCount("expired")

  return (
    <section
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      aria-label={t("records.summaryAria")}
    >
      <StatCard
        icon={Users}
        label={t("records.stats.records.label")}
        value={totalReady ? String(total) : "—"}
        description={t("records.stats.records.description")}
      />
      <StatCard
        icon={IdCard}
        label={t("records.ids.stats.all.label")}
        value={show(allCount.data)}
        description={t("records.ids.stats.all.description")}
      />
      <StatCard
        icon={CreditCard}
        label={t("records.ids.stats.valid.label")}
        value={show(validCount.data)}
        description={t("records.ids.stats.valid.description")}
      />
      <StatCard
        icon={Clock3}
        label={t("records.ids.stats.expiring.label")}
        value={show(soonCount.data)}
        description={t("records.ids.stats.expiring.description")}
      />
      <StatCard
        icon={CalendarClock}
        label={t("records.ids.stats.expired.label")}
        value={show(expiredCount.data)}
        description={t("records.ids.stats.expired.description")}
      />
    </section>
  )
}
