import type { KeyboardEvent } from "react"

const FOCUSABLE = "input, select, textarea, button, [tabindex]"
// Pop-up lists and calendars sit inside the form but are not the next box.
const POPUP = '[role="listbox"], [role="dialog"]'
// Boxes where Enter has its own meaning (new line, activate, pick).
const KEEPS_ENTER = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
])

function usable(element: HTMLElement, scope: HTMLElement): boolean {
  if (element.tabIndex < 0) return false
  if ((element as HTMLInputElement).disabled) return false
  if (element instanceof HTMLInputElement && element.type === "hidden")
    return false
  if (element.closest("fieldset:disabled")) return false
  const popup = element.closest(POPUP)
  if (popup && scope.contains(popup)) return false
  return element.getClientRects().length > 0
}

/** Move the cursor to the next box in `scope`, the same place Tab would go. */
export function focusNextField(
  from: HTMLElement,
  scope: HTMLElement,
): HTMLElement | null {
  const all = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE))
  const start = all.indexOf(from)
  if (start < 0) return null
  const next = all.slice(start + 1).find((element) => usable(element, scope))
  if (!next) return null
  next.focus()
  if (next instanceof HTMLInputElement && next.type === "text") next.select()
  return next
}

/**
 * Enter in a one-line box goes to the next box instead of submitting the form.
 * Ctrl/Cmd + Enter, a pop-up that already used the key, text areas, buttons,
 * checkboxes and `data-enter="keep"` boxes are left alone.
 * Returns true when it moved the cursor.
 */
export function enterMovesToNext(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.key !== "Enter" || event.defaultPrevented) return false
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return false
  if (event.nativeEvent.isComposing) return false
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return false
  if (KEEPS_ENTER.has(target.type) || target.dataset.enter === "keep")
    return false
  event.preventDefault()
  focusNextField(target, event.currentTarget)
  return true
}
