import { useQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { Trans, useTranslation } from "react-i18next"

import { BackupsService } from "@/client"
import { useDataProtection } from "@/components/Security/useDataProtection"
import { useSecurityQuestionsStatus } from "@/components/SecurityQuestions/useSecurityQuestionsStatus"
import { useMfaStatus } from "@/components/TwoFactor/useMfaStatus"
import { useUpdateStatus } from "@/components/Updates/useUpdateStatus"
import useAuth from "@/hooks/useAuth"
import { useDeferredStart } from "@/hooks/useDeferredStart"
import { useUnseenReleases } from "@/hooks/useUnseenReleases"
import { isSystemAdministrator } from "@/lib/access"

/**
 * How soon it needs doing. The dot on the bell takes the colour of the most
 * urgent open reminder: urgent = red, soon = amber, optional = blue.
 */
export type ReminderSeverity = "urgent" | "soon" | "optional"

export const SEVERITY_ORDER: ReminderSeverity[] = ["urgent", "soon", "optional"]

export type SetupReminder = {
  id:
    | "securityQuestions"
    | "twoFactor"
    | "backupTool"
    | "update"
    | "plainHttp"
    | "dataKey"
    | "secondAdmin"
    | "backupStale"
    | "whatsNew"
  testId: string
  severity: ReminderSeverity
  /** A short heading (only when the text below is a longer instruction). */
  title?: string
  /** The full text shown in the notification list. */
  text: ReactNode
  /** A few words, shown in the looping bubble next to the bell. */
  teaser: string
  action: string
  /** Where the button goes, for a reminder that has no dialog. */
  to?: string
  dismissLabel?: string
  onDismiss?: () => void
}

/** A backup older than this many days is reported in the bell. */
export const BACKUP_STALE_DAYS = 3
/** Older than this (or none at all) is urgent. */
export const BACKUP_URGENT_DAYS = 7

/**
 * Whole days since the newest successful backup, or null when there is none. `runs` is the
 * Backup page's list; failed and still-running attempts do not count.
 */
export function daysSinceGoodBackup(
  runs: { status: string; started_at: string; file_exists?: boolean }[],
  now = Date.now(),
): number | null {
  let newest = Number.NEGATIVE_INFINITY
  for (const run of runs) {
    if (run.status !== "ok" || run.file_exists === false) continue
    const time = Date.parse(run.started_at)
    if (Number.isFinite(time) && time > newest) newest = time
  }
  if (!Number.isFinite(newest)) return null
  return Math.max(0, Math.floor((now - newest) / 86_400_000))
}

const httpSnoozeKey = (userId: string) => `https-reminder-snoozed:${userId}`
/** "Remind me later" on the plain-HTTP reminder hides it this long. */
export const HTTP_SNOOZE_DAYS = 14
export const HTTP_SNOOZE_EVENT = "https-reminder-snoozed"

/**
 * True when the program was opened over plain http:// from another computer. On the server
 * computer itself (localhost) nothing crosses the network, so it is not a risk there.
 */
export function isPlainHttpOnNetwork(
  loc: { protocol: string; hostname: string } = window.location,
): boolean {
  if (loc.protocol !== "http:") return false
  return !["localhost", "127.0.0.1", "[::1]", "::1"].includes(loc.hostname)
}

export function isHttpReminderSnoozed(
  userId: string,
  now = Date.now(),
): boolean {
  try {
    const until = Number(localStorage.getItem(httpSnoozeKey(userId)))
    return Number.isFinite(until) && until > now
  } catch {
    return false
  }
}

export function snoozeHttpReminder(userId: string, now = Date.now()): void {
  try {
    localStorage.setItem(
      httpSnoozeKey(userId),
      String(now + HTTP_SNOOZE_DAYS * 24 * 60 * 60 * 1000),
    )
  } catch {
    // Private browsing: it simply comes back on the next page view.
  }
  window.dispatchEvent(new Event(HTTP_SNOOZE_EVENT))
}

/**
 * The two "finish setting up your account" reminders that used to be banners
 * above every page: recovery questions, and two-factor sign-in. They now live
 * in the notification bell, and an administrator and a staff member see them the
 * same way (patch 402):
 * - Recovery questions: shown until they are set. Nobody can dismiss it.
 * - Two-factor: shown while it is off. No "Not now". Red for an administrator and for a
 *   staff member an administrator asked (`required`); amber for other staff.
 * - Backup tool missing: System Administrator only (moved here from the top of
 *   the Backup and Restore page).
 * - New version ready (patch 206): System Administrator only, and only on a computer whose
 *   update service is running. The computer installs it by itself at night; the button
 *   (an `UpdateDialog`) installs it now.
 * - Plain HTTP (patch 212): System Administrator only, while the page was opened over
 *   `http://` from another computer (not `localhost`). "Remind me later" hides it for 14 days.
 * - Health-condition key (patch 214): System Administrator only. Red when saved values cannot be
 *   opened with the key on this computer, amber when no key is set (they are stored as plain
 *   text). No "remind me later": it is fixed once, on the server computer.
 * - New release notes (patch 422): everyone, blue, until What's new is opened.
 * Severity: the missing backup tool, and two-factor for someone asked, are urgent (red);
 * recovery questions and optional two-factor are soon (amber).
 */
export function useSetupReminders(): SetupReminder[] {
  const { t } = useTranslation()
  const { user } = useAuth()
  // Their requests wait for the first second so the first screen draws first (patch 237).
  const ready = useDeferredStart()
  const questions = useSecurityQuestionsStatus(Boolean(user) && ready)
  const mfa = useMfaStatus(Boolean(user) && ready)
  const isAdmin = Boolean(user) && isSystemAdministrator(user)
  const adminReady = isAdmin && ready
  // Same query as the Backup and Restore page, so it is fetched once.
  const backups = useQuery({
    queryKey: ["backups"],
    queryFn: async () => (await BackupsService.listBackups()).data,
    enabled: adminReady,
    staleTime: 60_000,
  })

  // Staff may press Update too (patch 400, permission `system.update`), so everyone signed in reads the update status.
  const update = useUpdateStatus(Boolean(user) && ready)
  const protection = useDataProtection(adminReady)
  const unseen = useUnseenReleases()
  // Re-read the "remind me later" time when the dialog sets it.
  const [, setSnoozeTick] = useState(0)
  useEffect(() => {
    const bump = () => setSnoozeTick((n) => n + 1)
    window.addEventListener(HTTP_SNOOZE_EVENT, bump)
    return () => window.removeEventListener(HTTP_SNOOZE_EVENT, bump)
  }, [])

  if (!user) return []
  const reminders: SetupReminder[] = []

  // Staff are shown it exactly like an administrator, until it is set (patch 402). No "Not now".
  const questionsData = questions.data
  if (questionsData && !questionsData.configured) {
    reminders.push({
      id: "securityQuestions",
      testId: "security-questions-banner",
      severity: "soon",
      text: isAdmin
        ? t("securityQuestions.banner.admin")
        : t("securityQuestions.banner.staff"),
      teaser: t("notifications.teaser.securityQuestions"),
      action: t("securityQuestions.banner.action"),
    })
  }

  // Staff are shown it while it is off, like an administrator (patch 402). It stays red for an
  // administrator and for a staff member an administrator asked; amber for other staff.
  const mfaData = mfa.data
  if (mfaData?.available === true && mfaData.enabled === false) {
    const asked = isAdmin || mfaData.required === true
    reminders.push({
      id: "twoFactor",
      testId: "two-factor-banner",
      severity: asked ? "urgent" : "soon",
      text: isAdmin
        ? t("twoFactor.banner.admin")
        : mfaData.required === true
          ? t("twoFactor.banner.staff")
          : t("twoFactor.banner.staffOptional"),
      teaser: t("notifications.teaser.twoFactor"),
      action: t("twoFactor.banner.action"),
    })
  }

  if (isAdmin && backups.data && backups.data.tool_available === false) {
    reminders.push({
      id: "backupTool",
      testId: "backup-tool-reminder",
      severity: "urgent",
      title: t("admin.backup.unavailable.title"),
      text: (
        <Trans
          i18nKey="admin.backup.unavailable.howTo"
          values={{ command: ".\\scripts\\backup-db.ps1", folder: "backups" }}
          components={{ code: <code className="font-mono" /> }}
        />
      ),
      teaser: t("notifications.teaser.backupTool"),
      action: t("notifications.openBackup"),
      to: "/backup-restore",
    })
  }

  if (isAdmin && backups.data?.tool_available === true) {
    const days = daysSinceGoodBackup(backups.data.data)
    if (days === null || days >= BACKUP_STALE_DAYS) {
      const kind = days === null ? "none" : "old"
      reminders.push({
        id: "backupStale",
        testId: "backup-stale-reminder",
        severity:
          days === null || days >= BACKUP_URGENT_DAYS ? "urgent" : "soon",
        title: t(`security.backupStale.${kind}.title`),
        text: t(`security.backupStale.${kind}.text`, { count: days ?? 0 }),
        teaser: t("notifications.teaser.backupStale"),
        action: t("notifications.openBackup"),
        to: "/backup-restore",
      })
    }
  }

  const updateData = update.data
  if (
    user &&
    updateData?.watcher_running &&
    (updateData.state === "available" ||
      updateData.state === "updating" ||
      updateData.requested)
  ) {
    const running = updateData.state === "updating" || updateData.requested
    reminders.push({
      id: "update",
      testId: "update-reminder",
      severity: "soon",
      title: running
        ? t("update.reminder.runningTitle")
        : t("update.reminder.title"),
      text: running
        ? t("update.reminder.runningText")
        : t("update.reminder.text"),
      teaser: t("notifications.teaser.update"),
      action: running
        ? t("update.reminder.viewProgress")
        : t("update.reminder.action"),
    })
  }

  if (isAdmin && isPlainHttpOnNetwork() && !isHttpReminderSnoozed(user.id)) {
    reminders.push({
      id: "plainHttp",
      testId: "plain-http-reminder",
      severity: "soon",
      title: t("security.plainHttp.title"),
      text: t("security.plainHttp.text"),
      teaser: t("notifications.teaser.plainHttp"),
      action: t("security.plainHttp.action"),
    })
  }

  const protectionData = protection.data
  if (isAdmin && protectionData) {
    const unreadable = protectionData.unreadable_count > 0
    if (unreadable || !protectionData.key_configured) {
      const kind = unreadable ? "unreadable" : "missing"
      reminders.push({
        id: "dataKey",
        testId: "data-key-reminder",
        severity: unreadable ? "urgent" : "soon",
        title: t(`security.dataKey.${kind}.title`),
        text: t(`security.dataKey.${kind}.text`, {
          count: protectionData.unreadable_count,
        }),
        teaser: t(`security.dataKey.${kind}.teaser`),
        action: t("security.dataKey.action"),
      })
    }
  }

  if (isAdmin && protectionData?.active_admin_count === 1) {
    reminders.push({
      id: "secondAdmin",
      testId: "second-admin-reminder",
      severity: "soon",
      title: t("security.secondAdmin.title"),
      text: t("security.secondAdmin.text"),
      teaser: t("notifications.teaser.secondAdmin"),
      action: t("security.secondAdmin.action"),
      to: "/admin",
    })
  }

  // Everyone, until What's new is opened (from here, the footer or Get help).
  if (ready && unseen.length > 0) {
    reminders.push({
      id: "whatsNew",
      testId: "whats-new-reminder",
      severity: "optional",
      title: t("whatsNew.reminder.title"),
      text: t("whatsNew.reminder.text"),
      teaser: t("notifications.teaser.whatsNew"),
      action: t("whatsNew.reminder.action"),
    })
  }

  return reminders.sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  )
}
