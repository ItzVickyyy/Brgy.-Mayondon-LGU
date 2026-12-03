import { Minus, Plus, RotateCcw } from "lucide-react"
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
} from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { PHOTO_HEIGHT, PHOTO_WIDTH } from "@/lib/photo-background"
import {
  fitView,
  PHOTO_MAX_ZOOM,
  PHOTO_VIEW_START,
  PHOTO_ZOOM_STEP,
  type PhotoView,
} from "@/lib/photo-framing"

const KEY_PAN = 0.03

type Props = {
  view: PhotoView
  onViewChange: (view: PhotoView) => void
  /** Accessible name of the frame. */
  label: string
  /** The picture or the live video; it fills the frame and is moved and zoomed with it. */
  children: ReactNode
  /** Drawn over the frame and not moved (a face guide, a message). */
  overlay?: ReactNode
  /** Buttons shown after the zoom controls (for example Flip). */
  extraControls?: ReactNode
  disabled?: boolean
}

/**
 * A square frame the person can drag (or move with the arrow keys) and zoom (slider, buttons, plus
 * and minus keys). It only holds the zoom and position; `cropToPortrait` turns them into the photo.
 */
export function PhotoFramer({
  view,
  onViewChange,
  label,
  children,
  overlay,
  extraControls,
  disabled = false,
}: Props) {
  const { t } = useTranslation()
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    pointer: number
    x: number
    y: number
    start: PhotoView
  } | null>(null)
  const changed = view.zoom !== 1 || view.x !== 0 || view.y !== 0

  function zoomTo(zoom: number) {
    onViewChange(fitView({ ...view, zoom }))
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (disabled) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: view,
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    const box = frame.current?.getBoundingClientRect()
    if (!state || state.pointer !== event.pointerId || !box) return
    onViewChange(
      fitView({
        zoom: state.start.zoom,
        x: state.start.x + (event.clientX - state.x) / box.width,
        y: state.start.y + (event.clientY - state.y) / box.height,
      }),
    )
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_PAN, 0],
      ArrowRight: [KEY_PAN, 0],
      ArrowUp: [0, -KEY_PAN],
      ArrowDown: [0, KEY_PAN],
    }
    const move = moves[event.key]
    if (move) {
      event.preventDefault()
      onViewChange(
        fitView({ ...view, x: view.x + move[0], y: view.y + move[1] }),
      )
    } else if (event.key === "+" || event.key === "=")
      zoomTo(view.zoom + PHOTO_ZOOM_STEP)
    else if (event.key === "-") zoomTo(view.zoom - PHOTO_ZOOM_STEP)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="mx-auto w-full max-w-[300px]">
        <div
          ref={frame}
          role="application"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the frame moves with the arrow keys and zooms with plus and minus
          tabIndex={0}
          aria-label={label}
          data-testid="photo-framer"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onKeyDown={onKeyDown}
          className="relative w-full cursor-grab touch-none select-none overflow-hidden rounded-md border bg-neutral-900 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
          style={{ aspectRatio: `${PHOTO_WIDTH} / ${PHOTO_HEIGHT}` }}
        >
          <div
            className="pointer-events-none absolute inset-0"
            data-testid="photo-framer-content"
            style={{
              transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.zoom})`,
            }}
          >
            {children}
          </div>
          {overlay}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[300px] items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("issuances.new.photoViewer.zoomOut")}
          disabled={disabled || view.zoom <= 1}
          onClick={() => zoomTo(view.zoom - PHOTO_ZOOM_STEP)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <input
          type="range"
          min={1}
          max={PHOTO_MAX_ZOOM}
          step={0.05}
          value={view.zoom}
          disabled={disabled}
          onChange={(event) => zoomTo(Number(event.target.value))}
          aria-label={t("issuances.new.photoViewer.zoom")}
          className="h-11 min-w-0 flex-1 accent-primary"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("issuances.new.photoViewer.zoomIn")}
          disabled={disabled || view.zoom >= PHOTO_MAX_ZOOM}
          onClick={() => zoomTo(view.zoom + PHOTO_ZOOM_STEP)}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("issuances.new.photoViewer.reset")}
          disabled={disabled || !changed}
          onClick={() => onViewChange(PHOTO_VIEW_START)}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
        {extraControls}
      </div>
    </div>
  )
}
