import { useSequenceTransition } from "../hooks/useContentTransition";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ChevronDown } from "lucide-react";
import {
  MOBILE_PAST_EVENTS_PAGE_SIZE,
  PAST_EVENTS_PAGE_SIZE,
} from "../config/events";
import {
  textButtonInteractionClass,
  focusRingClass,
  panelSurfaceClass,
  primaryButtonClass,
} from "../styles/shared";
import { getEventDateLabel } from "../utils/calendarEventPresentation";
import { ShareButton } from "./ui/ShareButton";
import { getEventPath, getPastEvents } from "../utils/eventRoutes";
import { EVENT_GALLERIES } from "../data/eventGalleries";
import { EventThumbnail } from "./events/EventThumbnail";
import { getEventThumbnail } from "../utils/eventThumbnail";
import {
  buildArchiveUrl,
  filterAndSortArchiveEvents,
  getArchiveYears,
  normalizeArchiveFilters,
  type ArchiveEventType,
} from "../utils/eventArchive.ts";
import { MediaPageBanner } from "./ui/MediaPageBanner";
import { calendarBannerImage } from "../config/calendarBanner";
import { useLanguage } from "../config/i18n";
import { getLocalizedEvents } from "../utils/localizedEvents";
import { useHydratedNow, useIsHydrated } from "../hooks/useHydratedNow";
import { useSwipeNavigation } from "../hooks/useSwipeNavigation";
import { EventSummary } from "./EventSummary";
import { EventSectionNavigation } from "./events/EventSectionNavigation";
import { NavigationArrowButton } from "./ui/ModalControls";

const mobileArchiveQuery = "(max-width: 767px)";
const subscribeToViewport = (callback: () => void) => {
  const query = window.matchMedia(mobileArchiveQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};
const getMobileViewport = () => window.matchMedia(mobileArchiveQuery).matches;
const getServerViewport = () => true;

export function PastEventsSection() {
  const { language, copy } = useLanguage();
  const { search } = useLocation();
  const navigate = useNavigate();
  const isHydrated = useIsHydrated();
  const isMobile = useSyncExternalStore(
    subscribeToViewport,
    getMobileViewport,
    getServerViewport,
  );
  const now = useHydratedNow();
  const historicalEvents = now ? getPastEvents(now) : [];
  const searchParams = new URLSearchParams(search);
  const filters = normalizeArchiveFilters({
    year: searchParams.get("year") ?? undefined,
    type: searchParams.get("type") ?? undefined,
  });
  const events = getLocalizedEvents(
    filterAndSortArchiveEvents(historicalEvents, filters),
    language,
  );
  const years = getArchiveYears(historicalEvents);
  const pageSize = isMobile
    ? MOBILE_PAST_EVENTS_PAGE_SIZE
    : PAST_EVENTS_PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(events.length / pageSize));
  const paginationKey = `${language}:${search}`;
  const [pagination, setPagination] = useState({ key: paginationKey, page: 1 });
  const requestedPage = pagination.key === paginationKey ? pagination.page : 1;
  const page = Math.min(requestedPage, pageCount);
  const eventsRef = useRef<HTMLUListElement>(null);
  useSequenceTransition(eventsRef, page, paginationKey);
  const canonicalPageUrl = buildArchiveUrl(1, language, filters);
  const hasLegacyPageQuery = searchParams.has("page");
  const pageEvents = events.slice((page - 1) * pageSize, page * pageSize);
  const eventTypes: ArchiveEventType[] = ["torneo", "examen", "seminario"];

  useEffect(() => {
    if (hasLegacyPageQuery) navigate(canonicalPageUrl, { replace: true });
  }, [canonicalPageUrl, hasLegacyPageQuery, navigate]);

  const navigateToPage = (targetPage: number) => {
    if (targetPage < 1 || targetPage > pageCount) return;
    setPagination({ key: paginationKey, page: targetPage });
  };
  const { swipeHandlers } = useSwipeNavigation({
    onSwipeLeft: () => navigateToPage(page + 1),
    onSwipeRight: () => navigateToPage(page - 1),
    allowInteractiveStart: true,
    preventDefaultOnSwipe: true,
  });

  function changeFilter(name: "year" | "type", value: string) {
    setPagination({ key: paginationKey, page: 1 });
    navigate(
      buildArchiveUrl(1, language, {
        ...filters,
        [name]: value || undefined,
      }),
    );
  }

  return (
    <section
      aria-labelledby="past-events-title"
      data-interactive-ready={isHydrated ? "past-events" : undefined}
      className="relative my-2 flex w-full flex-col overflow-hidden rounded-xl bg-site-canvas page-fit:h-[calc(100%_-_1rem)] page-fit:min-h-0"
    >
      <MediaPageBanner
        className="relative z-10 h-28 shrink-0 overflow-hidden land-compact:h-20"
        titleId="past-events-title"
        title={copy.archive.title}
        description={copy.archive.description}
        image={calendarBannerImage}
      />

      <div className="relative z-20 -mt-11 flex min-h-0 flex-1 items-start justify-center px-3 pb-0 pt-3 sm:-mt-13 sm:px-4 sm:pb-0 sm:pt-4 tall-md:items-stretch tall-md:px-4 tall-md:pt-4 page-fit:absolute page-fit:inset-0 page-fit:mt-0 page-fit:items-start page-fit:px-4 page-fit:pb-0 page-fit:pt-20 land-sm:px-2 land-sm:pb-0 land-sm:pt-2 land-compact:-mt-8">
        <div
          data-page-content-boundary
          className={`flex w-full touch-pan-y select-none flex-col justify-start gap-3 p-3 sm:gap-4 text-center sm:p-4 md:max-w-[100rem] page-fit:h-full land-sm:p-2 ${panelSurfaceClass}`}
          {...swipeHandlers}
        >
          <EventSectionNavigation active="past" />

          <div className="my-[-0.1875px] grid w-full grid-cols-[auto_max-content_minmax(0,1fr)_auto] items-center gap-1 sm:mx-auto sm:w-fit sm:grid-cols-[2.75rem_8.5rem_8.5rem_2.75rem] sm:items-end sm:gap-4 md:grid-cols-[3rem_9rem_9rem_3rem]">
            <label className="relative col-start-2 row-start-1 min-w-0 text-xs font-bold text-site-muted sm:w-fit sm:justify-self-end md:w-full">
              <span
                aria-hidden="true"
                data-selected={Boolean(filters.year)}
                className={`control-selection flex min-h-11 items-center justify-center gap-1 rounded-full px-1.5 py-2 text-xs sm:gap-2 sm:px-2 sm:text-sm md:px-7 ${filters.year ? "bg-site-action text-site-on-dark" : "bg-site-surface text-site-action"}`}
              >
                <span>{filters.year ?? copy.archive.year}</span>
                <ChevronDown className="size-3 shrink-0 sm:size-4 md:absolute md:right-2.5" />
              </span>
              <select
                name="year"
                aria-label={copy.archive.year}
                value={filters.year ?? ""}
                onChange={(event) => changeFilter("year", event.target.value)}
                className={`archive-filter absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full p-0 text-center text-sm text-transparent [text-align-last:center] ${focusRingClass} ${textButtonInteractionClass} border border-site-action bg-transparent`}
              >
                <option value="">{copy.archive.allYears}</option>
                {years.map((year) => (
                  <option
                    key={year}
                    value={year}
                    className="bg-site-surface text-site-text"
                  >
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <label className="relative col-start-3 row-start-1 min-w-0 text-xs font-bold text-site-muted sm:w-fit sm:justify-self-start md:w-full">
              <span
                aria-hidden="true"
                data-selected={Boolean(filters.type)}
                className={`control-selection flex min-h-11 items-center justify-center gap-1 rounded-full px-1.5 py-2 text-xs sm:gap-2 sm:px-2 sm:text-sm md:px-7 ${filters.type ? "bg-site-action text-site-on-dark" : "bg-site-surface text-site-action"}`}
              >
                <ChevronDown className="size-3 shrink-0 sm:size-4 md:absolute md:left-2.5" />
                <span className="min-w-0 wrap-anywhere">
                  {filters.type
                    ? copy.archive.types[filters.type]
                    : copy.archive.type}
                </span>
              </span>
              <select
                name="type"
                aria-label={copy.archive.type}
                value={filters.type ?? ""}
                onChange={(event) => changeFilter("type", event.target.value)}
                className={`archive-filter absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full px-2 py-0 text-left text-sm text-transparent ${focusRingClass} ${textButtonInteractionClass} border border-site-action bg-transparent`}
              >
                <option value="">{copy.archive.allTypes}</option>
                {eventTypes.map((type) => (
                  <option
                    key={type}
                    value={type}
                    className="bg-site-surface text-site-text"
                  >
                    {copy.archive.types[type]}
                  </option>
                ))}
              </select>
            </label>
            <nav aria-label={copy.archive.pagination} className="contents">
              <NavigationArrowButton
                direction="previous"
                label={copy.archive.previous}
                disabled={page === 1}
                className="col-start-1 row-start-1"
                onClick={() => navigateToPage(page - 1)}
              />
              <NavigationArrowButton
                direction="next"
                label={copy.archive.next}
                disabled={page === pageCount}
                className="col-start-4 row-start-1"
                onClick={() => navigateToPage(page + 1)}
              />
            </nav>
          </div>

          {pageEvents.length ? (
            <ul
              ref={eventsRef}
              className={`grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4 page-fit:min-h-0 page-fit:flex-1 page-fit:grid-rows-[auto_auto_minmax(0,1fr)_auto] ${pageEvents.length === 2 ? "xl:[&>li:first-child]:col-start-2" : ""}`}
            >
              {pageEvents.map((event) => {
                const gallery = EVENT_GALLERIES[event.id];
                const thumbnail = getEventThumbnail(event.id, "archive");
                const eventPath = getEventPath(event, language);
                const share = (
                  <ShareButton
                    path={eventPath}
                    title={event.title}
                    eventImageSrc={thumbnail?.image.src}
                  />
                );

                return (
                  <li
                    key={event.id}
                    className="row-span-4 grid grid-rows-subgrid gap-3 rounded-xl border border-site-border bg-site-canvas p-3 sm:p-4"
                  >
                    <div className="contents">
                      <h2 className="order-1 self-center font-bold">
                        {event.title}
                      </h2>
                      <p className="inline-block rounded-lg order-2 justify-self-center bg-site-media px-2.5 py-2 text-sm font-bold uppercase leading-tight text-site-action sm:px-2 sm:py-1">
                        {getEventDateLabel(event, language)}
                      </p>
                    </div>
                    <div className="relative order-3 flex items-center justify-center page-fit:min-h-0 [&>picture]:aspect-[3/4] page-fit:[&>picture]:aspect-auto page-fit:[&>picture]:h-full">
                      {thumbnail ? (
                        <>
                          <EventThumbnail
                            eventId={event.id}
                            format={"archive"}
                            fullResolution
                            className={
                              event.external && thumbnail.source === "generated"
                                ? "page-fit:bg-[#fafafa]"
                                : thumbnail.source === "gallery" &&
                                    gallery?.posterSource
                                  ? "md:[&_img]:object-cover"
                                  : undefined
                            }
                            sizes="(min-width: 1664px) 24rem, (min-width: 1280px) calc((100vw - 10rem) / 4), (min-width: 768px) 50vw, 100vw"
                            fit={gallery?.posterSource ? "contain" : "cover"}
                          />
                          <div className="absolute right-2 bottom-2">
                            {share}
                          </div>
                        </>
                      ) : (
                        <EventSummary
                          summary={
                            event.summary ?? copy.common.informationPending
                          }
                          compact
                        />
                      )}
                    </div>
                    <div className="order-4 flex items-center gap-2">
                      <Link
                        to={eventPath}
                        className={`flex-1 text-center text-sm ${primaryButtonClass} ${focusRingClass}`}
                      >
                        {copy.archive.viewEvent}
                      </Link>
                      {thumbnail ? null : share}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-8 text-center text-site-muted">
              {copy.archive.empty}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
