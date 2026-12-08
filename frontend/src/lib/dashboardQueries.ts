/**
 * The two requests the dashboard makes, shared by the dashboard page, its route loader and the
 * sign-in (`lib/signInPrefetch.ts`), so each of them asks the very same question under the very
 * same cache key and one answer serves all three (patches 237, 474).
 */
import { ActivityService, DashboardService } from "@/client"

export type DashboardPeriod =
  | "today"
  | "week"
  | "month"
  | "3months"
  | "6months"
  | "year"
  | "overall"

export const dashboardQueryOptions = (period: DashboardPeriod) => ({
  queryKey: ["dashboard", period] as const,
  queryFn: async () =>
    (await DashboardService.dashboard({ query: { period } })).data,
})

export const dashboardActivityQueryOptions = {
  queryKey: ["dashboard-activity"] as const,
  queryFn: async () =>
    (
      await ActivityService.listActivity({
        query: { limit: 5, exclude_module: "auth", hide_reads: true },
      })
    ).data,
}
