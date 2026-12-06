import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * The message under an input box ("Invalid email address", "Fill this in").
 * The line is ALWAYS in the page, with a fixed height, and only its text comes
 * and goes. Adding and removing the element used to push every field below it
 * down and up while the person typed.
 */
export function FieldError({
  id,
  className,
  children,
}: {
  id?: string
  className?: string
  children?: ReactNode
}) {
  const has = Boolean(children)
  return (
    <span
      id={has ? id : undefined}
      role={has ? "alert" : undefined}
      className={cn(
        "block min-h-4 text-xs font-normal leading-4 text-destructive",
        className,
      )}
    >
      {children}
    </span>
  )
}

/**
 * The label line of a form field with the message at its right end ("Fill
 * this in" at the top right of the box). The line has a fixed height, so
 * nothing below it moves when the message comes and goes, and no empty line
 * is kept under the box. Put the label (or label text) as the child and a
 * `<FieldError className="min-h-0 text-right">` as `error`.
 */
export function FieldLabelRow({
  children,
  error,
  className,
}: {
  children: ReactNode
  error?: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "flex min-h-5 flex-wrap items-baseline justify-between gap-x-2",
        className,
      )}
    >
      <span className="min-w-0">{children}</span>
      {error}
    </span>
  )
}
