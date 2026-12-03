// Friendly wording for activity-log entries, shared by the Dashboard and the
// Activity Log page so both show the same titles. The text lives in the
// language files under "activity.actions".
import type { ParseKeys, TFunction } from "i18next"

const activityKeys = {
  "resident.create": "activity.actions.resident.create",
  "resident.update": "activity.actions.resident.update",
  "resident.archive": "activity.actions.resident.archive",
  "resident.restore": "activity.actions.resident.restore",
  "resident.privilege_grant": "activity.actions.resident.privilege_grant",
  "resident.privilege_revoke": "activity.actions.resident.privilege_revoke",
  "resident.death_record": "activity.actions.resident.death_record",
  "resident.death_correct": "activity.actions.resident.death_correct",
  "resident.death_void": "activity.actions.resident.death_void",
  "resident.photo_set": "activity.actions.resident.photo_set",
  "resident.photo_remove": "activity.actions.resident.photo_remove",
  "resident.voter_proof_verify": "activity.actions.resident.voter_proof_verify",
  "resident.voter_proof_clear": "activity.actions.resident.voter_proof_clear",
  "resident.view": "activity.actions.resident.view",
  "resident.list": "activity.actions.resident.list",
  "barangay_id.list": "activity.actions.barangay_id.list",
  "id_series.update": "activity.actions.id_series.update",
  "backup.create": "activity.actions.backup.create",
  "backup.verify": "activity.actions.backup.verify",
  "backup.restore_requested": "activity.actions.backup.restore_requested",
  "backup.download": "activity.actions.backup.download",
  "system.update_requested": "activity.actions.system.update_requested",
  "import.upload": "activity.actions.import.upload",
  "import.preview": "activity.actions.import.preview",
  "import.commit": "activity.actions.import.commit",
  "import.cancel": "activity.actions.import.cancel",
  "import.blocked": "activity.actions.import.blocked",
  "street.create": "activity.actions.street.create",
  "street.rename": "activity.actions.street.rename",
  "street.delete": "activity.actions.street.delete",
  "id_type.create": "activity.actions.id_type.create",
  "id_type.rename": "activity.actions.id_type.rename",
  "id_type.delete": "activity.actions.id_type.delete",
  "sector.create": "activity.actions.sector.create",
  "sector.rename": "activity.actions.sector.rename",
  "sector.delete": "activity.actions.sector.delete",
  "issuance_purpose.create": "activity.actions.issuance_purpose.create",
  "issuance_purpose.rename": "activity.actions.issuance_purpose.rename",
  "issuance_purpose.delete": "activity.actions.issuance_purpose.delete",
  "addressed_office.create": "activity.actions.addressed_office.create",
  "addressed_office.rename": "activity.actions.addressed_office.rename",
  "addressed_office.delete": "activity.actions.addressed_office.delete",
  "educational_attainment.create":
    "activity.actions.educational_attainment.create",
  "educational_attainment.rename":
    "activity.actions.educational_attainment.rename",
  "educational_attainment.delete":
    "activity.actions.educational_attainment.delete",
  "subdivision.create": "activity.actions.subdivision.create",
  "subdivision.rename": "activity.actions.subdivision.rename",
  "subdivision.delete": "activity.actions.subdivision.delete",
  "tricycle_association.create": "activity.actions.tricycle_association.create",
  "tricycle_association.rename": "activity.actions.tricycle_association.rename",
  "tricycle_association.delete": "activity.actions.tricycle_association.delete",
  "auth.account_locked": "activity.actions.auth.account_locked",
  "report.export": "activity.actions.report.export",
  "utilization.print": "activity.actions.utilization.print",
  "audit.prune": "activity.actions.audit.prune",
  "issuance.issue": "activity.actions.issuance.issue",
  "issuance.correct": "activity.actions.issuance.correct",
  "issuance.void": "activity.actions.issuance.void",
  "issuance.archive": "activity.actions.issuance.archive",
  "issuance.restore": "activity.actions.issuance.restore",
  "issuance.print": "activity.actions.issuance.print",
  "issuance.view_sensitive": "activity.actions.issuance.view_sensitive",
  "official.create": "activity.actions.official.create",
  "official.update": "activity.actions.official.update",
  "auth.login": "activity.actions.auth.login",
  "auth.login_failed": "activity.actions.auth.login_failed",
  "auth.session_replaced": "activity.actions.auth.session_replaced",
  "auth.confirm_failed": "activity.actions.auth.confirm_failed",
  "auth.secrets_rotate": "activity.actions.auth.secrets_rotate",
  "auth.recovery_questions_set": "activity.actions.auth.recovery_questions_set",
  "auth.recovery_failed": "activity.actions.auth.recovery_failed",
  "auth.recovery_success": "activity.actions.auth.recovery_success",
  "auth.recovery_reset_by_admin":
    "activity.actions.auth.recovery_reset_by_admin",
  "auth.mfa_enabled": "activity.actions.auth.mfa_enabled",
  "auth.mfa_disabled": "activity.actions.auth.mfa_disabled",
  "auth.mfa_failed": "activity.actions.auth.mfa_failed",
  "auth.mfa_recovery_code_used": "activity.actions.auth.mfa_recovery_code_used",
  "auth.mfa_codes_renewed": "activity.actions.auth.mfa_codes_renewed",
  "auth.mfa_reset_by_admin": "activity.actions.auth.mfa_reset_by_admin",
  "auth.mfa_required_set": "activity.actions.auth.mfa_required_set",
  "auth.mfa_required_cleared": "activity.actions.auth.mfa_required_cleared",
  "user.create": "activity.actions.user.create",
  "user.update": "activity.actions.user.update",
  "user.role_change": "activity.actions.user.role_change",
  "user.password_change": "activity.actions.user.password_change",
  "user.temp_password_set": "activity.actions.user.temp_password_set",
  "user.unlock": "activity.actions.user.unlock",
  "user.update_self": "activity.actions.user.update_self",
  "user.delete": "activity.actions.user.delete",
  "user.delete_self": "activity.actions.user.delete_self",
} as const satisfies Record<string, ParseKeys>

// Pass the `t` from useTranslation() so the title follows the language.
export function activityTitle(
  action: string,
  t: TFunction,
  details?: { [key: string]: unknown } | null,
) {
  // A document voided by an edit (a correction replacing it) is one event for
  // the office: it was edited, and the old copy was voided.
  if (action === "issuance.void" && details?.automatic === true) {
    return t("activity.actions.issuance.correct_void")
  }
  const key = (activityKeys as Record<string, ParseKeys>)[action]
  if (key) return t(key)
  // An action with no wording yet: show the code as plain words.
  const words = action.replace(/[._]/g, " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}
