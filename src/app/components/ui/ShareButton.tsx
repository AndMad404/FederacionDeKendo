import { Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { absoluteUrl } from "../../config/seo";
import { useLanguage } from "../../config/i18n";
import {
  actionControlSurfaceClass,
  focusRingClass,
  textButtonInteractionClass,
} from "../../styles/shared";

const optionClass = `inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold hover:bg-site-media ${focusRingClass}`;

interface ShareButtonProps {
  path: string;
  title: string;
  photoSrc?: string;
  iconOnly?: boolean;
  className?: string;
}

export function ShareButton({
  path,
  title,
  photoSrc,
  iconOnly = false,
  className = "",
}: ShareButtonProps) {
  const { copy } = useLanguage();
  const labels = copy.common;
  const label = photoSrc ? labels.sharePhoto : labels.shareEvent;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const url = absoluteUrl(path);
  const [status, setStatus] = useState("");
  const [file, setFile] = useState<File>();

  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);

  function openOptions() {
    setOpen(true);
    setStatus("");
    if (
      !photoSrc ||
      file ||
      typeof navigator.share !== "function" ||
      typeof navigator.canShare !== "function"
    )
      return;

    // Fetch before the file action so navigator.share keeps the user's activation.
    const name = photoSrc.split("/").pop() ?? "photo.jpg";
    void fetch(photoSrc)
      .then(async (response) => {
        if (!response.ok) return;
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) return;
        const image = new File([blob], name, { type: blob.type });
        if (navigator.canShare({ files: [image] })) setFile(image);
      })
      .catch(() => undefined);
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
        title={iconOnly ? label : undefined}
        onClick={openOptions}
        className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-bold hover:bg-site-action hover:text-site-on-dark ${iconOnly ? "min-w-11 shrink-0 desktop-fine:min-h-8 desktop-fine:min-w-8" : "px-3"} ${actionControlSurfaceClass} ${textButtonInteractionClass} ${focusRingClass} ${className}`}
      >
        <Share2 className="size-4 shrink-0" aria-hidden="true" />
        {iconOnly ? null : label}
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
                {file ? (
                  <button
                    type="button"
                    className={optionClass}
                    onClick={() => void share({ files: [file] })}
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
