/**
 * Zoom and position of a photo inside its square frame, shared by the camera and the crop pop-up.
 * `x` and `y` are the shift of the picture as a fraction of the frame, as seen on screen.
 */
export type PhotoView = { zoom: number; x: number; y: number }

export const PHOTO_VIEW_START: PhotoView = { zoom: 1, x: 0, y: 0 }
export const PHOTO_MAX_ZOOM = 4
export const PHOTO_ZOOM_STEP = 0.25

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

/** The picture always covers the frame, so the shift is limited by the zoom. */
export function fitView(view: PhotoView, maxZoom = PHOTO_MAX_ZOOM): PhotoView {
  const zoom = clamp(view.zoom, 1, maxZoom)
  const room = (zoom - 1) / 2
  return {
    zoom,
    x: clamp(view.x, -room, room) + 0, // + 0 turns -0 into 0
    y: clamp(view.y, -room, room) + 0,
  }
}
