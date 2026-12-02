/**
 * Resident photo helpers: crop a camera frame to an ID-style portrait and remove the background
 * on this computer.
 *
 * Privacy rule (docs/07 D-18): resident photos are never sent to an online service. The model and
 * its WebAssembly runtime come from our own server (see `selfieSegmentationAssets` in vite.config.ts).
 */

import { clamp, PHOTO_VIEW_START, type PhotoView } from "@/lib/photo-framing"
import { refineCutout } from "@/lib/photo-matting"

export const PHOTO_WIDTH = 600
export const PHOTO_HEIGHT = 800 // 3:4 portrait, the shape of the photo boxes on the clearance and the ID

const ASSET_PATH = "/vision/selfie-segmentation/"

type SegmentationResults = {
  image: CanvasImageSource
  segmentationMask: CanvasImageSource
}
type Segmenter = {
  setOptions(options: { modelSelection: number }): void
  onResults(listener: (results: SegmentationResults) => void): void
  initialize(): Promise<void>
  send(inputs: { image: HTMLCanvasElement }): Promise<void>
}
type SegmenterConstructor = new (config: {
  locateFile: (file: string) => string
}) => Segmenter

declare global {
  interface Window {
    SelfieSegmentation?: SegmenterConstructor
  }
}

let segmenterPromise: Promise<Segmenter> | null = null
let queue: Promise<unknown> = Promise.resolve()

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () =>
      reject(new Error("The background remover could not be loaded."))
    document.head.appendChild(script)
  })
}

/** Loads the model once (about 12 MB, from our own server) and keeps it for later photos. */
export function loadBackgroundRemover(): Promise<Segmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      if (!window.SelfieSegmentation)
        await loadScript(`${ASSET_PATH}selfie_segmentation.js`)
      const Segmentation = window.SelfieSegmentation
      if (!Segmentation)
        throw new Error("The background remover could not be loaded.")
      const segmenter = new Segmentation({
        locateFile: (file) => `${ASSET_PATH}${file}`,
      })
      segmenter.setOptions({ modelSelection: 0 })
      await segmenter.initialize()
      return segmenter
    })().catch((error) => {
      segmenterPromise = null // allow a retry
      throw error
    })
  }
  return segmenterPromise
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

export type CropOptions = {
  /** The preview the person framed the photo in was mirrored (the live camera view is). */
  previewMirrored?: boolean
  /** Turn the saved picture left to right. */
  flipOutput?: boolean
}

/**
 * Crops any image or video frame to the 3:4 portrait used for photos. Without a view it is the
 * centred crop; with one it is the part the person framed (zoom and drag, as shown on screen).
 */
export function cropToPortrait(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  view: PhotoView = PHOTO_VIEW_START,
  { previewMirrored = false, flipOutput = false }: CropOptions = {},
): HTMLCanvasElement {
  const sourceWidth =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width
  const sourceHeight =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height
  const targetRatio = PHOTO_WIDTH / PHOTO_HEIGHT
  let baseWidth = sourceHeight * targetRatio
  let baseHeight = sourceHeight
  if (baseWidth > sourceWidth) {
    baseWidth = sourceWidth
    baseHeight = sourceWidth / targetRatio
  }
  // At zoom 1 the frame shows the whole base crop; zooming shows a smaller part of it.
  const cropWidth = baseWidth / view.zoom
  const cropHeight = baseHeight / view.zoom
  // A drag to the right on screen moves the picture right, so the window moves left in the source
  // (the other way round when the preview was mirrored).
  const centreX =
    sourceWidth / 2 + (previewMirrored ? 1 : -1) * view.x * cropWidth
  const centreY = sourceHeight / 2 - view.y * cropHeight
  const left = clamp(centreX - cropWidth / 2, 0, sourceWidth - cropWidth)
  const top = clamp(centreY - cropHeight / 2, 0, sourceHeight - cropHeight)
  const canvas = createCanvas(PHOTO_WIDTH, PHOTO_HEIGHT)
  const context = canvas.getContext("2d")
  if (!context) throw new Error("This browser cannot process photos.")
  if (flipOutput) {
    context.translate(PHOTO_WIDTH, 0)
    context.scale(-1, 1)
  }
  context.drawImage(
    source,
    left,
    top,
    cropWidth,
    cropHeight,
    0,
    0,
    PHOTO_WIDTH,
    PHOTO_HEIGHT,
  )
  return canvas
}

/**
 * Returns a copy of the photo with everything except the person made transparent.
 * The model gives a soft 0..1 "how much is the person" mask at low resolution. It is refined
 * against the photo's own edges so the outline is clean and has no background colour in it.
 */
export async function removeBackground(
  photo: HTMLCanvasElement,
): Promise<HTMLCanvasElement> {
  const segmenter = await loadBackgroundRemover()
  const run = queue.then(
    () =>
      new Promise<CanvasImageSource>((resolve, reject) => {
        segmenter.onResults((results) => resolve(results.segmentationMask))
        segmenter.send({ image: photo }).catch(reject)
      }),
  )
  queue = run.catch(() => undefined)
  const rawMask = await run

  const { width, height } = photo
  const maskCanvas = createCanvas(width, height)
  const maskContext = maskCanvas.getContext("2d", { willReadFrequently: true })
  if (!maskContext) throw new Error("This browser cannot process photos.")
  maskContext.drawImage(rawMask, 0, 0, width, height)
  const maskPixels = maskContext.getImageData(0, 0, width, height).data
  const mask = new Float32Array(width * height)
  // The confidence is stored in the red channel; the alpha channel is always opaque.
  for (let index = 0; index < mask.length; index++)
    mask[index] = maskPixels[index * 4] / 255

  const photoContext = photo.getContext("2d", { willReadFrequently: true })
  if (!photoContext) throw new Error("This browser cannot process photos.")
  const photoPixels = photoContext.getImageData(0, 0, width, height).data

  // Edge refinement (see photo-matting.ts): follows the real edge, pulls it in a little and
  // replaces the background colour left in the outline.
  const refined = refineCutout(photoPixels, mask, width, height)

  const result = createCanvas(width, height)
  const context = result.getContext("2d")
  if (!context) throw new Error("This browser cannot process photos.")
  context.putImageData(new ImageData(refined, width, height), 0, 0)
  return result
}

export function canvasToPhotoUrl(
  canvas: HTMLCanvasElement,
  transparent: boolean,
) {
  return transparent
    ? canvas.toDataURL("image/png")
    : canvas.toDataURL("image/jpeg", 0.92)
}
