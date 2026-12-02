// Receipt cut-off: Wednesday and Friday at 1:00 PM (Philippine time). From then on the
// date of payment is the next working day. Keep equal to receipt_date() in
// backend/app/core/dates.py.
const CUT_OFF_HOUR = 13
// getUTCDay() -> days moved forward
const DAYS_TO_NEXT_RECEIPT_DAY: Record<number, number> = { 3: 1, 5: 3 }

export function receiptDate(now = new Date()) {
  // Shifted by +8 so the UTC getters read Philippine time on any computer.
  const manila = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  if (manila.getUTCHours() >= CUT_OFF_HOUR) {
    const days = DAYS_TO_NEXT_RECEIPT_DAY[manila.getUTCDay()] ?? 0
    manila.setUTCDate(manila.getUTCDate() + days)
  }
  return manila.toISOString().slice(0, 10)
}
