import {
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  MapPin,
  Share2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useLanguage } from "../config/i18n";
import { getLocalizedEvent } from "../utils/localizedEvents";
import {
  textButtonInteractionClass,
  focusRingClass,
  panelSurfaceClass,
  primaryButtonClass,
} from "../styles/shared";
import { formatCalendarUtcOffsetLabel } from "../utils/calendarDate.ts";
import { isExternalEvent, isPastEvent } from "../utils/calendarEvents";
import {
  formatEventTime,
  getEventDateLabel,
  getGoogleCalendarUrl,
  getEventLocationName,
  getLocationMapUrl,
} from "../utils/calendarEventPresentation";
import {
  EVENT_PATHS,
  findEventByPathname,
  getEventPath,
  getEventPhotoFromPath,
} from "../utils/eventRoutes";
import { MediaPageBanner } from "./ui/MediaPageBanner";
import { calendarBannerImage } from "../config/calendarBanner";
import { HistoricalEventGallery } from "./HistoricalEventGallery";
import { useHydratedNow } from "../hooks/useHydratedNow";
import { EventSummary } from "./EventSummary";
import { EVENT_GALLERIES } from "../data/eventGalleries";

const MIN_SIDE_THUMBNAIL_HEIGHT = 96;

const eventNavigationLinkClass = `control-navigation inline-flex min-h-11 items-center justify-center rounded-full border px-5 py-2 font-bold hover:border-site-action hover:bg-site-action hover:text-site-on-dark hover:[&_svg]:text-site-on-dark aria-[current=page]:hover:bg-site-surface aria-[current=page]:hover:text-site-action aria-[current=page]:hover:[&_svg]:text-site-action ${textButtonInteractionClass}`;

async function shareEvent(title: string, url: string) {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled";
      }
    }
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}

export function EventPage() {
  const { language, copy } = useLanguage();
  const location = useLocation();
  const sourceEvent = findEventByPathname(location.pathname);
  const selectedPhoto = getEventPhotoFromPath(location.pathname);
  const [copied, setCopied] = useState(false);
  const now = useHydratedNow();
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    const contentWrapper = content?.parentElement;
    const article = content?.querySelector("article");
    const actions = article?.querySelector("aside");
    const gallery = content?.querySelector("figure")?.parentElement;
    const thumbnails = gallery?.querySelector("[data-event-thumbnails]");
    const footer = document.querySelector("footer");
    if (
      !content ||
      !contentWrapper ||
      !article ||
      !actions ||
      !gallery ||
      !footer
    )
      return;

    // Keep short text compact while the gallery fills available space or grows with content.
    const measure = () => {
      const bottomPadding = parseFloat(
        getComputedStyle(contentWrapper).paddingBottom,
      );
      const galleryRowGap = parseFloat(getComputedStyle(gallery).rowGap);
      const contentTop = content.getBoundingClientRect().top + window.scrollY;
      const availableHeight =
        window.innerHeight -
        footer.getBoundingClientRect().height -
        contentTop -
        bottomPadding;
      const articleBox = article.getBoundingClientRect();
      const actionsBox = actions.getBoundingClientRect();
      const galleryHeight = Math.max(articleBox.height, availableHeight);
      const hasTwoColumns =
        getComputedStyle(content).gridTemplateColumns.split(" ").length > 1;
      const thumbnailTop = articleBox.height + galleryRowGap;
      const sideSpace = availableHeight - thumbnailTop;
      const thumbnailsOnSide =
        Boolean(thumbnails) &&
        hasTwoColumns &&
        sideSpace >= MIN_SIDE_THUMBNAIL_HEIGHT;
      const thumbnailHeight = thumbnailsOnSide
        ? Math.min(
            sideSpace,
            Math.max(MIN_SIDE_THUMBNAIL_HEIGHT, actionsBox.height),
          )
        : actionsBox.height;
      const heightBelowPhoto = thumbnailsOnSide
        ? 0
        : thumbnailHeight + galleryRowGap;

      content.dataset.thumbnailsPlacement = thumbnailsOnSide ? "side" : "below";
      content.style.setProperty("--event-thumbnail-top", `${thumbnailTop}px`);
      content.style.setProperty(
        "--event-thumbnail-width",
        `${articleBox.width}px`,
      );
      content.style.setProperty(
        "--event-thumbnail-height",
        `${thumbnailHeight}px`,
      );
      content.style.setProperty("--event-poster-height", `${galleryHeight}px`);
      content.style.setProperty(
        "--event-featured-height",
        `${Math.max(1, galleryHeight - heightBelowPhoto)}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(article);
    observer.observe(actions);
    observer.observe(footer);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [language, location.pathname, now]);

  if (!sourceEvent) return null;
  const event = getLocalizedEvent(sourceEvent, language);
  if (!event) return null;

  const isPast = now ? isPastEvent(event, now) : false;
  const hasGallery = Boolean(EVENT_GALLERIES[event.id]?.images.length);
  const locationUrl = event.location
    ? getLocationMapUrl(event.location)
    : undefined;
  const canonicalPath = getEventPath(event, language, now);
  const eventTitle = event.title;

  async function handleShare() {
    const shareUrl = new URL(canonicalPath, window.location.origin);
    const result = await shareEvent(eventTitle, shareUrl.toString());
    if (result === "copied") {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  }

  return (
    <section
      aria-labelledby="event-page-title"
      className="relative mb-0 mt-2 flex w-full flex-col overflow-hidden rounded-xl bg-site-canvas"
    >
      <MediaPageBanner
        className="relative z-10 min-h-28 shrink-0 overflow-hidden land-compact:min-h-20"
        titleId="event-page-title"
        title={event.title}
        titleCasing="normal"
        allowTitleWrap
        adaptiveHeight
        centerTitle
        description={null}
        image={calendarBannerImage}
      />

      <div
        className={`relative z-20 -mt-11 grid w-full justify-items-stretch gap-3 px-3 pb-(--event-page-bottom-padding) pt-3 [--event-page-bottom-padding:calc(var(--spacing)*2.5)] sm:-mt-13 sm:px-4 sm:pt-4 tall-md:pt-4 ${hasGallery ? "lg:px-4" : "lg:px-0"} land-sm:gap-2 land-sm:px-3 land-sm:pt-3 land-compact:-mt-8`}
      >
        <div
          ref={contentRef}
          className={`group/event-layout relative mx-auto grid w-full items-start gap-3 land-sm:gap-2 ${hasGallery ? "event-columns:grid-cols-2 event-columns:gap-8" : "max-w-5xl"}`}
        >
          <article
            className={`grid min-w-0 gap-3 px-5 py-3 md:px-5 md:py-3 land-sm:gap-2 land-sm:p-3 ${panelSurfaceClass}`}
          >
            <div className="flex min-w-0 flex-col gap-2.5 land-sm:gap-2">
              <div className="grid min-w-0 content-start gap-3 land-sm:gap-2">
                <p className="text-sm font-bold uppercase tracking-wider text-site-accent">
                  {isPast ? copy.event.completed : copy.event.scheduled}
                  {event.external ? (
                    <>
                      {" · "}
                      <span>{copy.event.external}</span>
                    </>
                  ) : null}
                </p>
                <dl className="grid gap-x-2 gap-y-3 text-base md:grid-cols-2 land-sm:grid-cols-2 land-sm:gap-y-2 land-tall:grid-cols-2">
                  <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2">
                    <CalendarDays
                      className="row-span-2 size-5 shrink-0 text-site-accent-soft"
                      aria-hidden="true"
                    />
                    <dt className="font-bold">{copy.event.date}</dt>
                    <dd>{getEventDateLabel(event, language)}</dd>
                  </div>
                  <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2">
                    <Clock
                      className="row-span-2 size-5 shrink-0 text-site-accent-soft"
                      aria-hidden="true"
                    />
                    <dt className="font-bold">{copy.event.time}</dt>
                    <dd>
                      {formatEventTime(event, language)}
                      {event.startTime ? (
                        <span className="whitespace-nowrap text-site-muted">
                          {" ("}
                          {formatCalendarUtcOffsetLabel(
                            event.date,
                            event.startTime,
                            event.timeZone,
                          )}
                          {")"}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2">
                    <MapPin
                      className="row-span-2 size-5 shrink-0 text-site-accent-soft"
                      aria-hidden="true"
                    />
                    <dt className="font-bold">{copy.event.location}</dt>
                    <dd className="min-w-0">
                      {event.location && locationUrl ? (
                        <a
                          href={locationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`underline underline-offset-4 ${focusRingClass}`}
                        >
                          {getEventLocationName(event.location)}
                          <span className="sr-only">
                            . {copy.common.opensMaps}
                          </span>
                        </a>
                      ) : (
                        copy.common.toBeConfirmed
                      )}
                    </dd>
                  </div>
                  {!isPast ? (
                    <div>
                      <dt className="sr-only">{copy.event.addToCalendar}</dt>
                      <dd className="my-2.5 flex items-center justify-start md:my-0 land-sm:my-0">
                        <a
                          href={getGoogleCalendarUrl(event)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${primaryButtonClass} ${focusRingClass}`}
                        >
                          <CalendarPlus
                            className="mr-2 size-4"
                            aria-hidden="true"
                          />
                          {copy.event.addToCalendar}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="grid gap-1">
                  <h2 className="text-sm font-bold">
                    {copy.event.description}:
                  </h2>
                  <EventSummary
                    summary={event.summary ?? copy.common.informationPending}
                  />
                </div>
              </div>

              <aside className="grid gap-3 rounded-xl bg-site-media p-4 land-sm:gap-2">
                {!isPast ? (
                  <p className="text-center text-sm leading-relaxed">
                    {isExternalEvent(event) ? (
                      <>
                        <strong>
                          {copy.event.externalAudienceNoticeLabel}
                        </strong>
                        <br />
                        {copy.event.externalAudienceNotice}
                      </>
                    ) : (
                      <>
                        <strong>{copy.event.publicAccessLabel}</strong>{" "}
                        {copy.event.publicAccess}
                        <br />
                        <strong>{copy.event.participantNoticeLabel}</strong>
                        <br />
                        {copy.event.participantNotice}
                      </>
                    )}
                  </p>
                ) : null}
                <div className="grid gap-2">
                  {isPast ? (
                    <>
                      <Link
                        to={EVENT_PATHS.es.archived}
                        className={`${eventNavigationLinkClass} border-site-action bg-site-surface text-site-action ${focusRingClass}`}
                      >
                        {copy.event.viewArchive}
                      </Link>
                      <Link
                        to={EVENT_PATHS.es.current}
                        className={`${eventNavigationLinkClass} border-site-action bg-site-surface text-site-action ${focusRingClass}`}
                      >
                        {copy.archive.upcomingEvents}
                      </Link>
                    </>
                  ) : null}
                  {!isPast ? (
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      className={`${eventNavigationLinkClass} border-site-action bg-site-surface text-site-action ${focusRingClass}`}
                    >
                      {copied ? (
                        <Check className="mr-2 size-4" aria-hidden="true" />
                      ) : (
                        <Share2 className="mr-2 size-4" aria-hidden="true" />
                      )}
                      {copied ? copy.common.linkCopied : copy.common.shareEvent}
                    </button>
                  ) : null}
                  {!isPast ? (
                    <Link
                      to={EVENT_PATHS.es.current}
                      className={`${eventNavigationLinkClass} border-site-action bg-site-surface text-site-action ${focusRingClass}`}
                    >
                      {copy.event.backToCalendar}
                    </Link>
                  ) : null}
                </div>
              </aside>
            </div>
          </article>
          {hasGallery ? (
            <HistoricalEventGallery
              key={location.pathname}
              eventId={event.id}
              eventTitle={eventTitle}
              selectedPhotoId={selectedPhoto?.shareId}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
