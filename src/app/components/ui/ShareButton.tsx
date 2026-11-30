import { Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { absoluteUrl } from "../../config/seo";
import { useLanguage } from "../../config/i18n";
import {
  actionControlSurfaceClass,
  focusRingClass,
  iconButtonInteractionClass,
} from "../../styles/shared";

const optionClass = `inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold hover:bg-site-media ${focusRingClass}`;

interface ShareButtonProps {
  path: string;
  title: string;
  photoSrc?: string;
  buttonClassName?: string;
}

async function preparePhoto(src: string) {
  const response = await fetch(src);
  if (!response.ok) return;
  const blob = await response.blob();
  if (!blob.type.startsWith("image/")) return;
  const filename =
    new URL(src, location.href).pathname.split("/").pop() || "photo";
  const name = filename.replace(/\.[^.]+$/, "") + ".jpg";
  if (blob.type === "image/jpeg")
    return new File([blob], name, { type: blob.type });

  const image = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
  }
  image.close();
  if (!context) return;

  const jpeg = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92),
  );
  if (jpeg?.type === "image/jpeg") {
    return new File([jpeg], name, { type: jpeg.type });
  }
}

export function ShareButton({
  path,
  title,
  photoSrc,
  buttonClassName,
}: ShareButtonProps) {
  const { copy } = useLanguage();
  const labels = copy.common;
  const label = photoSrc ? labels.sharePhoto : labels.shareEvent;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const url = absoluteUrl(path);
  const [status, setStatus] = useState("");
  const [photo, setPhoto] = useState<{ file: File; downloadUrl: string }>();
  const [photoError, setPhotoError] = useState(false);
  const shareablePhoto =
    photo &&
    typeof navigator.share === "function" &&
    navigator.canShare?.({ files: [photo.file] })
      ? photo.file
      : undefined;

  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);

  useEffect(() => {
    if (!open || !photoSrc) return;
    let active = true;
    let downloadUrl: string | undefined;

    // Prepare the file before the share action so the click can open the picker.
    void preparePhoto(photoSrc)
      .then((file) => {
        if (!active) return;
        if (!file) {
          setPhotoError(true);
          return;
        }
        downloadUrl = URL.createObjectURL(file);
        setPhoto({ file, downloadUrl });
      })
      .catch(() => {
        if (active) setPhotoError(true);
      });

    return () => {
      active = false;
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [open, photoSrc]);

  function openOptions() {
    setPhoto(undefined);
    setPhotoError(false);
    setStatus("");
    setOpen(true);
  }

  async function share(data: ShareData) {
    try {
      await navigator.share(data);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setStatus(labels.shareError);
      }
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus(labels.linkCopied);
    } catch {
      setStatus(labels.shareError);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        title={label}
        onClick={openOptions}
        className={
          buttonClassName ??
          `inline-flex size-11 shrink-0 cursor-pointer items-center justify-center self-center rounded-full hover:bg-site-action hover:text-site-on-dark desktop-fine:size-8 ${actionControlSurfaceClass} ${iconButtonInteractionClass} ${focusRingClass}`
        }
      >
        <Share2
          className={`size-4 shrink-0${buttonClassName ? " mr-2" : ""}`}
          aria-hidden="true"
        />
        {buttonClassName ? label : null}
      </button>
      {open
        ? createPortal(
            <dialog
              ref={dialogRef}
              aria-label={label}
              className="fixed inset-0 m-auto w-[min(calc(100%_-_2rem),22rem)] max-h-[calc(100dvh_-_2rem)] rounded-xl border border-site-border bg-site-surface p-4 text-left text-site-text shadow-lg backdrop:bg-site-navy/70"
              onClose={() => setOpen(false)}
              onKeyDown={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  if (
                    event.clientX < bounds.left ||
                    event.clientX > bounds.right ||
                    event.clientY < bounds.top ||
                    event.clientY > bounds.bottom
                  )
                    event.currentTarget.close();
                }
              }}
            >
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-bold">{label}</h2>
                <button
                  type="button"
                  aria-label={labels.closeShare}
                  className={optionClass}
                  onClick={() => dialogRef.current?.close()}
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid gap-1">
                <a
                  className={optionClass}
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Facebook
                </a>
                <a
                  className={optionClass}
                  href={`https://wa.me/?text=${encodeURIComponent(url)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  WhatsApp
                </a>
                <details>
                  <summary
                    className={`min-h-11 cursor-pointer rounded-lg px-3 py-3 text-sm font-semibold hover:bg-site-media ${focusRingClass}`}
                  >
                    Instagram
                  </summary>
                  <div className="grid gap-1 px-3 pb-2">
                    {photoSrc ? (
                      <>
                        {shareablePhoto ? (
                          <button
                            type="button"
                            className={optionClass}
                            onClick={() =>
                              void share({ files: [shareablePhoto] })
                            }
                          >
                            {labels.chooseInstagram}
                          </button>
                        ) : null}
                        {photo ? (
                          <a
                            className={optionClass}
                            href={photo.downloadUrl}
                            download={photo.file.name}
                          >
                            {labels.downloadInstagramPhoto}
                          </a>
                        ) : (
                          <p role="status" className="text-sm">
                            {photoError
                              ? labels.shareError
                              : labels.preparingPhoto}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-sm">
                          {labels.instagramLinkInstructions}
                        </p>
                        <button
                          type="button"
                          className={optionClass}
                          onClick={() => void copyLink()}
                        >
                          {labels.copyLink}
                        </button>
                      </>
                    )}
                    <a
                      className={optionClass}
                      href="https://www.instagram.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {labels.openInstagram}
                    </a>
                  </div>
                </details>
                {typeof navigator.share === "function" ? (
                  <button
                    type="button"
                    className={optionClass}
                    onClick={() => void share({ title, url })}
                  >
                    {labels.shareOnDevice}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={optionClass}
                  onClick={() => void copyLink()}
                >
                  {labels.copyLink}
                </button>
                {shareablePhoto ? (
                  <button
                    type="button"
                    className={optionClass}
                    onClick={() => void share({ files: [shareablePhoto] })}
                  >
                    {labels.shareFile}
                  </button>
                ) : null}
                {photoSrc ? (
                  <a className={optionClass} href={photoSrc} download>
                    {labels.downloadPhoto}
                  </a>
                ) : null}
              </div>
              <p role="status" className={status ? "mt-2 text-sm" : "sr-only"}>
                {status}
              </p>
            </dialog>,
            document.body,
          )
        : null}
    </>
  );
}
