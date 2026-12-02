import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PHOTO_VIEW_START, type PhotoView } from "@/lib/photo-framing"
import { PhotoFramer } from "./PhotoFramer"

export type ChosenPicture = {
  image: HTMLImageElement
  /** A temporary address of the file, valid until the pop-up closes. */
  url: string
}

type Props = {
  /** The chosen picture; the pop-up is open while there is one. */
  picture: ChosenPicture | null
  onCancel: () => void
  /** Called with the zoom and position the person chose. */
  onUse: (image: HTMLImageElement, view: PhotoView) => void
}

/** After a picture file is chosen: place the face inside the frame and zoom before the photo is made. */
export function PhotoCropDialog({ picture, onCancel, onUse }: Props) {
  const image = picture?.image ?? null
  const { t } = useTranslation()
  const [view, setView] = useState<PhotoView>(PHOTO_VIEW_START)

  // Start from the centred, unzoomed crop for every new picture.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new picture restarts the framing.
  useEffect(() => {
    setView(PHOTO_VIEW_START)
  }, [image])

  return (
    <Dialog open={image !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        className="max-h-[94vh] overflow-y-auto sm:max-w-md"
        data-testid="photo-crop"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("issuances.new.photoCapture.cropTitle")}</DialogTitle>
          <DialogDescription>
            {t("issuances.new.photoCapture.cropDescription")}
          </DialogDescription>
        </DialogHeader>

        <PhotoFramer
          view={view}
          onViewChange={setView}
          label={t("issuances.new.photoCapture.cropFrameLabel")}
          overlay={
            <div
              className="pointer-events-none absolute left-1/2 top-[10%] h-[54%] w-[58%] -translate-x-1/2 rounded-[50%] border-2 border-dashed border-white/70"
              aria-hidden="true"
            />
          }
        >
          {picture ? (
            <img
              src={picture.url}
              alt={t("issuances.new.photoCapture.alt")}
              draggable={false}
              className="size-full object-cover"
            />
          ) : null}
        </PhotoFramer>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("issuances.new.photoCapture.cancel")}
          </Button>
          <Button
            type="button"
            onClick={() => image && onUse(image, view)}
            disabled={!image}
          >
            {t("issuances.new.photoCapture.cropUse")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
