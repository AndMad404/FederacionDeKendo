import seoData from "./seo-data.json";
import { GALLERY_IMAGES, getGalleryImages } from "../data/gallery";
import { EVENT_GALLERIES } from "../data/eventGalleries";
import { CALENDAR_EVENTS } from "../data/calendarEvents";
import { formatCalendarDateTimeWithOffset } from "../utils/calendarDate.ts";
import { getEventLocationName } from "../utils/calendarEventPresentation";
import {
  parseGoogleMapsUrl,
  startsWithPlusCode,
} from "../utils/googleMapsLocation";
import {
  getEventInclusiveEndDate,
  isExternalEvent,
  isPastEvent,
} from "../utils/calendarEvents";
import { EVENT_INDEXING_ENABLED } from "./events";
import {
  EVENT_PATHS,
  findEventByPathname,
  isArchivedEventPath,
  getEventPath,
  getEventLegacySlugs,
  getEventPublicSlug,
  getEventPhotoFromPath,
  getEventPhotoPath,
  getEventPhotoImageUrl,
} from "../utils/eventRoutes";
import { getLanguageFromPathname, type Language } from "./i18n";
import {
  getLocalizedEvent,
  hasDistinctEventTranslation,
} from "../utils/localizedEvents";
import type { RouteComponent } from "./routeTypes";

export type { RouteComponent } from "./routeTypes";

type SchemaType = "WebPage" | "CollectionPage";

interface PreloadImage {
  href: string;
  type?: string;
  srcSet?: string;
  sizes?: string;
}

interface SeoData {
  siteUrl: string;
  facebookAppId: string;
  siteName: string;
  defaultDescription: string;
  locale: string;
  language: string;
  logo: string;
  defaultImage: string;
  defaultImageAlt: string;
  defaultImageWidth: number;
  defaultImageHeight: number;
  author: {
    name: string;
    url: string;
  };
  organization: {
    sport: string;
    areaServed?: string;
    sameAs: string[];
  };
  routes: Record<string, RouteMeta>;
}

export interface RouteMeta {
  path: string;
  language: Language;
  locale: "es_CR" | "en_US";
  alternatePath?: string;
  component: RouteComponent;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  imageType: string;
  schemaType: SchemaType;
  preloadImage?: PreloadImage;
  eventId?: string;
  socialImage?: {
    source: string;
    url: string;
    alt: string;
    width: number;
    height: number;
  };
  archivePage?: number;
  /** Whether this route is approved for public indexing after site launch. */
  indexable?: boolean;
  canonicalWhileNoindex?: boolean;
  suppressStructuredData?: boolean;
  /** true para rutas que no deben indexarse (ej. 404). No aparecen en ROUTE_META. */
  noindex?: boolean;
}

type StructuredData = Record<string, unknown>;
type StructuredDataBuilder = (
  meta: RouteMeta,
  canonicalUrl: string,
) => StructuredData[];

// Route-specific entities can be added here without expanding the base graph.
const ROUTE_STRUCTURED_DATA_BUILDERS: Partial<
  Record<RouteComponent, StructuredDataBuilder>
> = {
  gallery: buildGalleryStructuredData,
};

export interface RouteSeoPayload {
  title: string;
  description: string;
  robots: "index, follow" | "noindex, follow" | "noindex, nofollow";
  canonicalUrl: string | null;
  siteName: string;
  locale: string;
  image: {
    url: string;
    alt: string;
    width: number;
    height: number;
    type: string;
  };
  structuredData: StructuredData | null;
  preloadImage?: PreloadImage;
}

export interface HeadDescriptor {
  tag: "link" | "meta" | "script";
  attributes: Record<string, string>;
  text?: string;
}

function assertSeoData(value: unknown): asserts value is SeoData {
  if (!value || typeof value !== "object") {
    throw new Error("SEO config must be an object.");
  }

  const data = value as Partial<SeoData>;
  if (
    !data.siteUrl ||
    !data.siteName ||
    !data.author?.name ||
    !data.author.url ||
    !data.routes
  ) {
    throw new Error("SEO config is missing site identity, author, or routes.");
  }

  if (
    typeof data.facebookAppId !== "string" ||
    !/^[1-9][0-9]*$/.test(data.facebookAppId)
  ) {
    throw new Error("SEO config requires a valid Facebook App ID.");
  }

  const validComponents = new Set<RouteComponent>([
    "home",
    "calendar",
    "gallery",
    "affiliates",
    "privacy",
    "event",
    "pastEvents",
    "notFound",
  ]);
  const validSchemaTypes = new Set<SchemaType>(["WebPage", "CollectionPage"]);

  for (const [routeKey, routeValue] of Object.entries(data.routes)) {
    const route = routeValue as Partial<RouteMeta>;
    if (
      route.path !== routeKey ||
      (route.language !== "es" && route.language !== "en") ||
      !route.locale ||
      (!route.alternatePath &&
        route.component !== "calendar" &&
        route.component !== "pastEvents") ||
      !route.title ||
      !route.description ||
      !route.image ||
      !route.imageAlt ||
      !route.imageWidth ||
      !route.imageHeight ||
      !route.imageType ||
      !route.component ||
      !validComponents.has(route.component) ||
      !route.schemaType ||
      !validSchemaTypes.has(route.schemaType)
    ) {
      throw new Error(`Invalid SEO route config for ${routeKey}.`);
    }
  }
}

assertSeoData(seoData);
const DATA: SeoData = seoData as SeoData;

const SITE_URL = DATA.siteUrl.replace(/\/$/, "");
// The owner approved fak-kendo.org as the canonical production domain and
// authorized the public SEO launch on 2026-09-17. Route-level approvals remain
// explicit so event and archive pages can keep their separate editorial gate.
const SITE_INDEXING_ENABLED = true;
const SITE_NAME = DATA.siteName;
const DEFAULT_SITE_DESCRIPTION = DATA.defaultDescription;
const DEFAULT_SOCIAL_IMAGE_ALT = DATA.defaultImageAlt;
const DEFAULT_SOCIAL_IMAGE_WIDTH = DATA.defaultImageWidth;
const DEFAULT_SOCIAL_IMAGE_HEIGHT = DATA.defaultImageHeight;
const AUTHOR = DATA.author;
const ROUTE_META = DATA.routes;
const HOME_TITLES: Record<Language, string> = {
  es: ROUTE_META["/"].title,
  en: ROUTE_META["/en/"].title,
};
const CALENDAR_META: Record<Language, RouteMeta> = {
  es: ROUTE_META[EVENT_PATHS.es.current],
  en: {
    ...ROUTE_META[EVENT_PATHS.es.current],
    imageAlt: "Kendo practitioners seated in the dojo after an activity",
  },
};

function normalizeRoutePath(pathname: string) {
  if (pathname === "/") return pathname;

  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

export function absoluteUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;

  return path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`;
}

function formatEventDate(date: string, language: Language) {
  return new Intl.DateTimeFormat(language === "en" ? "en-US" : "es-CR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function normalizeDescription(text: string) {
  return text
    .replace(/(?:^|\s)\*\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EVENT_ADDRESS_COUNTRY_RULES = [
  { code: "PA", pattern: /\bpanama\b/u },
  { code: "CL", pattern: /\bchile\b/u },
  { code: "BR", pattern: /\b(?:brasil|brazil)\b/u },
] as const;

export function getEventAddressCountry(event: {
  title: string;
  location?: string;
  summary?: string;
}): "CR" | "PA" | "CL" | "BR" {
  const countryEvidence = [event.location, event.title, event.summary]
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en-US");

  return (
    EVENT_ADDRESS_COUNTRY_RULES.find(({ pattern }) =>
      pattern.test(countryEvidence),
    )?.code ?? "CR"
  );
}

function improveGenericEventTitle(title: string, language: Language) {
  if (language === "en") {
    if (/^Examination$/iu.test(title)) return "Kendo Examination";
    if (/^Seminar$/iu.test(title)) return "Kendo Seminar";
    return title.replace(
      /^(\d+(?:st|nd|rd|th)) Tournament$/iu,
      "$1 Kendo Tournament",
    );
  }

  if (/^Examen$/iu.test(title)) return "Examen de Kendo";
  if (/^Seminario$/iu.test(title)) return "Seminario de Kendo";
  return title.replace(
    /^(\d+(?:er|do|ro|to|mo|vo)) Torneo$/iu,
    "$1 Torneo de Kendo",
  );
}

function buildEventSeoLabel(
  event: Pick<(typeof CALENDAR_EVENTS)[number], "title" | "date">,
  language: Language,
) {
  const [year, , isoDay] = event.date.split("-");
  const day = Number(isoDay);
  const date = new Date(event.date + "T00:00:00Z");
  const locale = language === "en" ? "en-US" : "es-CR";
  const month = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  }).format(date);
  const shortMonth = new Intl.DateTimeFormat(locale, {
    month: "short",
    timeZone: "UTC",
  })
    .format(date)
    .replace(/\.$/u, "");
  const monthPattern = "(?:" + month + "|" + shortMonth + ")\\.?";
  const localizedDate =
    language === "en"
      ? monthPattern + "(?:\\s+0?" + day + ",?)?\\s+" + year
      : "(?:0?" +
        day +
        "\\s+(?:de\\s+)?)?" +
        monthPattern +
        "\\s+(?:de\\s+)?" +
        year;
  const duplicateDate = new RegExp(
    "(?<![\\p{L}\\p{N}-])(?:" +
      [event.date, localizedDate, year].join("|") +
      ")(?![\\p{L}\\p{N}-])",
    "giu",
  );
  const eventName = normalizeDescription(
    improveGenericEventTitle(normalizeDescription(event.title), language)
      .replace(duplicateDate, " ")
      .replace(/\(\s*\)|\[\s*\]/gu, " "),
  ).replace(/^[—–:|]\s*|\s*[—–:|]$/gu, "");
  const displayMonth =
    month.charAt(0).toLocaleUpperCase(locale) + month.slice(1);
  const displayDate =
    language === "en"
      ? displayMonth + " " + day + ", " + year
      : day + " " + displayMonth + " " + year;
  return [eventName, displayDate].filter(Boolean).join(" ");
}

function ensureTerminalPunctuation(text: string) {
  const normalized = normalizeDescription(text);
  return /[.!?…]$/u.test(normalized) ? normalized : `${normalized}.`;
}

function getFirstSentence(text?: string) {
  if (!text) return undefined;

  const normalized = normalizeDescription(text);
  if (!normalized) return undefined;

  const sentence = normalized.match(/^.*?[.!?…](?=\s|$)/u)?.[0] ?? normalized;
  return ensureTerminalPunctuation(sentence);
}

// Dynamic event pages need a dependable minimum viable description even when
// Calendar provides little or no editorial copy. Static routes are curated
// separately and intentionally do not share this character limit.
const EVENT_DESCRIPTION_MAX_LENGTH = 155;

interface EventMetaDescriptionInput {
  event: (typeof CALENDAR_EVENTS)[number];
  localizedEvent: (typeof CALENDAR_EVENTS)[number];
  language: Language;
  now?: string;
  overrides?: Partial<Record<Language, string>>;
}

export function buildEventMetaDescription({
  event,
  localizedEvent,
  language,
  overrides,
}: EventMetaDescriptionInput) {
  const context = `${event.id} (${language})`;
  const title = normalizeDescription(localizedEvent.title);
  if (!title) throw new Error(`${context}: event name is required.`);
  if (!event.date) throw new Error(`${context}: event date is required.`);

  const override = overrides?.[language];
  if (override !== undefined) {
    if (
      override !== normalizeDescription(override) ||
      !/[.!?…]$/u.test(override)
    ) {
      throw new Error(`${context}: invalid editorial description override.`);
    }
    return override;
  }

  const english = language === "en";
  const date = formatEventDate(event.date, language);
  const summary = getFirstSentence(localizedEvent.summary);
  const fallback = english
    ? "View the official event details."
    : "Consulta los detalles oficiales del evento.";
  const time = normalizeDescription(event.startTime ?? "") || undefined;
  const location = event.location;
  const venue =
    location && !parseGoogleMapsUrl(location) && !startsWithPlusCode(location)
      ? normalizeDescription(getEventLocationName(location))
      : undefined;

  const buildBase = (includeTime: boolean, includeVenue: boolean) => {
    const optionalDetails = [
      includeTime && time ? (english ? `at ${time}` : `a las ${time}`) : null,
      includeVenue && venue ? (english ? `at ${venue}` : `en ${venue}`) : null,
    ].filter(Boolean);
    const connector = english ? ` on ${date}` : ` el ${date}`;
    return `${title}${connector}${optionalDetails.length ? ` ${optionalDetails.join(" ")}` : ""}.`;
  };

  const variants = [
    buildBase(true, true),
    buildBase(true, false),
    buildBase(false, false),
  ];

  for (const base of variants) {
    if (summary) {
      const withSummary = `${base} ${summary}`;
      if (withSummary.length <= EVENT_DESCRIPTION_MAX_LENGTH) {
        return withSummary;
      }
    }

    const withFallback = `${base} ${fallback}`;
    if (withFallback.length <= EVENT_DESCRIPTION_MAX_LENGTH) {
      return withFallback;
    }
  }

  const requiredBase = variants[variants.length - 1];
  if (requiredBase.length <= EVENT_DESCRIPTION_MAX_LENGTH) return requiredBase;

  throw new Error(
    `${context}: required event description exceeds 155 characters.`,
  );
}

function buildGalleryStructuredData(
  meta: RouteMeta,
  canonicalUrl: string,
): StructuredData[] {
  return [
    {
      "@type": "ImageGallery",
      "@id": `${canonicalUrl}#image-gallery`,
      url: canonicalUrl,
      name: meta.title,
      description: meta.description,
      inLanguage: meta.language,
      image: getGalleryImages(meta.language).map((image) => ({
        "@type": "ImageObject",
        "@id": `${canonicalUrl}#image-${image.id}`,
        contentUrl: absoluteUrl(image.src),
        name: image.title,
        caption: image.alt,
        description: image.description,
        width: image.width,
        height: image.height,
        encodingFormat: "image/webp",
        representativeOfPage: image.id === 1,
      })),
    },
  ];
}

function createNotFoundMeta(language: Language): RouteMeta {
  const english = language === "en";
  return {
    path: english ? "/en/404/" : "/404/",
    language,
    locale: english ? "en_US" : "es_CR",
    alternatePath: english ? "/404/" : "/en/404/",
    component: "notFound",
    title: english
      ? `Page not found | ${SITE_NAME}`
      : `Página no encontrada | ${SITE_NAME}`,
    description: english
      ? "The page you are looking for does not exist or has moved."
      : "La página que buscas no existe o fue movida.",
    image: DATA.defaultImage,
    imageAlt: DATA.defaultImageAlt,
    imageWidth: DATA.defaultImageWidth,
    imageHeight: DATA.defaultImageHeight,
    imageType: "image/webp",
    schemaType: "WebPage",
    indexable: false,
    noindex: true,
    suppressStructuredData: true,
  };
}

export function getRouteMeta(pathname: string) {
  const normalizedPath = normalizeRoutePath(pathname);
  const configuredRoute = ROUTE_META[normalizedPath];
  if (configuredRoute) return configuredRoute;

  const photo = getEventPhotoFromPath(normalizedPath);
  if (photo)
    return createEventPhotoRouteMeta(
      photo.event,
      photo.language,
      photo.shareId,
      photo.image,
    );

  const event = findEventByPathname(normalizedPath);
  const language = getLanguageFromPathname(pathname);
  if (event && getLocalizedEvent(event, language)) {
    return createEventRouteMeta(event, language);
  }

  return (
    getRouteManifest().find((route) => route.path === normalizedPath) ??
    createNotFoundMeta(language)
  );
}

export function getRouteManifest({ includeEventPhotos = false } = {}) {
  return [
    ...Object.values(ROUTE_META),
    ...CALENDAR_EVENTS.flatMap((event) => {
      const spanishRoute = createEventRouteMeta(event, "es");
      const translations = hasDistinctEventTranslation(event);
      const routes = translations
        ? [spanishRoute, createEventRouteMeta(event, "en")]
        : [spanishRoute];
      if (!includeEventPhotos) return routes;
      const images = new Map(
        EVENT_GALLERIES[event.id]?.images.map((image) => [
          image.shareId,
          image,
        ]),
      );
      for (const [shareId, image] of images) {
        routes.push(createEventPhotoRouteMeta(event, "es", shareId, image));
        if (translations)
          routes.push(createEventPhotoRouteMeta(event, "en", shareId, image));
      }
      return routes;
    }),
  ];
}

export function getEventRedirects() {
  const redirects = [
    { from: "/calendario/", to: EVENT_PATHS.es.current },
    { from: "/en/calendar/", to: EVENT_PATHS.es.current },
    { from: EVENT_PATHS.en.current, to: EVENT_PATHS.es.current },
    { from: EVENT_PATHS.en.archived, to: EVENT_PATHS.es.archived },
    { from: `${EVENT_PATHS.es.archived}pagina/*`, to: EVENT_PATHS.es.archived },
    { from: `${EVENT_PATHS.es.archived}page/*`, to: EVENT_PATHS.es.archived },
    { from: `${EVENT_PATHS.en.archived}page/*`, to: EVENT_PATHS.es.archived },
    { from: `${EVENT_PATHS.en.archived}pagina/*`, to: EVENT_PATHS.es.archived },
    ...CALENDAR_EVENTS.flatMap((event) => {
      const spanishPath = getEventPath(event, "es");
      const englishPath = getEventPath(event, "en");
      const archived = isArchivedEventPath(spanishPath);
      const aliases = getEventLegacySlugs(event);

      const spanishSources = new Set([
        `${EVENT_PATHS.es.current}${getEventPublicSlug(event, "es")}/`,
        `${EVENT_PATHS.es.current}${event.id}/`,
        ...(archived ? [`${EVENT_PATHS.es.archived}${event.id}/`] : []),
        ...aliases.flatMap((alias) => [
          `${EVENT_PATHS.es.current}${alias}/`,
          ...(archived ? [`${EVENT_PATHS.es.archived}${alias}/`] : []),
        ]),
      ]);

      const englishSources = new Set([
        `${EVENT_PATHS.en.current}${getEventPublicSlug(event, "en")}/`,
        `${EVENT_PATHS.en.current}${event.id}/`,
        ...(archived ? [`${EVENT_PATHS.en.archived}${event.id}/`] : []),
        ...aliases.flatMap((alias) => [
          `${EVENT_PATHS.en.current}${alias}/`,
          ...(archived ? [`${EVENT_PATHS.en.archived}${alias}/`] : []),
        ]),
      ]);

      return [
        ...[...spanishSources]
          .filter((from) => from !== spanishPath)
          .map((from) => ({ from, to: spanishPath })),
        ...[...englishSources]
          .filter((from) => from !== englishPath)
          .map((from) => ({ from, to: englishPath })),
      ];
    }),
  ];

  const targetBySource = new Map<string, string>();
  for (const { from, to } of redirects) {
    const existingTarget = targetBySource.get(from);
    if (existingTarget) {
      throw new Error(
        `Duplicate redirect source: ${from} (${existingTarget} and ${to}).`,
      );
    }
    if (from === to) {
      throw new Error(`Self redirect is not allowed: ${from}.`);
    }
    targetBySource.set(from, to);
  }

  for (const { from, to } of redirects) {
    if (targetBySource.has(to)) {
      throw new Error(
        `Redirect chain is not allowed: ${from} -> ${to} -> ${targetBySource.get(to)}.`,
      );
    }
  }

  return redirects;
}
function createEventRouteMeta(
  event: (typeof CALENDAR_EVENTS)[number],
  language: Language,
  selectedImage?: EventPhoto,
): RouteMeta {
  const english = language === "en";
  const localizedEvent = getLocalizedEvent(event, language);
  if (!localizedEvent) {
    throw new Error(`Missing valid ${language} translation for ${event.id}.`);
  }
  const calendarMeta = CALENDAR_META[language];
  const gallery = EVENT_GALLERIES[event.id];
  const cover =
    selectedImage ??
    gallery?.images.find((image) => image.kind === "flyer") ??
    (gallery?.posterSource
      ? gallery.images[0]
      : (gallery?.thumbnail ?? gallery?.images[0]));
  const isFlyer =
    cover?.kind === "flyer" ||
    Boolean(gallery?.posterSource && !gallery.driveOrdered);
  const imageLabel = english
    ? isFlyer
      ? "Official flyer for"
      : "Photograph of"
    : isFlyer
      ? "Afiche oficial de"
      : "Fotografía de";
  const eventLabel = buildEventSeoLabel(localizedEvent, language);
  const englishAlternate = hasDistinctEventTranslation(event);
  return {
    path: getEventPath(event, language),
    language,
    locale: english ? "en_US" : "es_CR",
    alternatePath: english
      ? getEventPath(event, "es")
      : englishAlternate
        ? getEventPath(event, "en")
        : undefined,
    component: "event",
    eventId: event.id,
    title: eventLabel + " | " + HOME_TITLES[language],
    description: buildEventMetaDescription({
      event,
      localizedEvent,
      language,
    }),
    socialImage: cover
      ? getEventSocialImage(event.id, cover, imageLabel + " " + eventLabel)
      : undefined,
    image: calendarMeta.image,
    imageAlt: calendarMeta.imageAlt,
    imageWidth: calendarMeta.imageWidth,
    imageHeight: calendarMeta.imageHeight,
    imageType: calendarMeta.imageType,
    schemaType: "WebPage",
    indexable: EVENT_INDEXING_ENABLED,
    noindex: !EVENT_INDEXING_ENABLED,
    canonicalWhileNoindex: true,
  };
}

type EventPhoto = NonNullable<
  ReturnType<typeof getEventPhotoFromPath>
>["image"];

function getEventSocialImage(eventId: string, image: EventPhoto, alt: string) {
  return {
    source: image.src,
    url: getEventPhotoImageUrl(eventId, image.shareId),
    alt,
    width: image.width,
    height: image.height,
  };
}

function createEventPhotoRouteMeta(
  event: (typeof CALENDAR_EVENTS)[number],
  language: Language,
  shareId: string,
  image: EventPhoto,
): RouteMeta {
  const meta = createEventRouteMeta(event, language, image);
  return {
    ...meta,
    path: getEventPhotoPath(event.id, shareId, language),
    alternatePath: hasDistinctEventTranslation(event)
      ? getEventPhotoPath(event.id, shareId, language === "es" ? "en" : "es")
      : undefined,
    noindex: true,
  };
}

export function getRouteSitemapImageUrls(meta: RouteMeta) {
  if (meta.component === "gallery") {
    return GALLERY_IMAGES.map((image) => absoluteUrl(image.src));
  }

  if (meta.component === "home") {
    return [
      absoluteUrl("/images/hero/kendo-hero-formacion-960.webp?v=20260704-0120"),
    ];
  }

  if (
    meta.component === "calendar" ||
    meta.component === "event" ||
    meta.component === "pastEvents"
  ) {
    return [
      absoluteUrl("/images/calendar/kendo-calendar-960.webp?v=20260723-1004"),
    ];
  }

  return [getRouteImageUrl(meta)];
}

function getCanonicalUrl(meta: RouteMeta) {
  return absoluteUrl(meta.path);
}

function getRouteImageUrl(meta: RouteMeta) {
  return absoluteUrl(meta.image || DATA.defaultImage);
}

function getRouteImageMetadata(meta?: RouteMeta) {
  const image = meta?.socialImage;
  if (image) {
    return {
      url: absoluteUrl(image.url),
      alt: image.alt,
      width: image.width,
      height: image.height,
      type: "image/jpeg",
    };
  }
  return {
    url: absoluteUrl(DATA.defaultImage),
    alt: DEFAULT_SOCIAL_IMAGE_ALT,
    width: DEFAULT_SOCIAL_IMAGE_WIDTH,
    height: DEFAULT_SOCIAL_IMAGE_HEIGHT,
    type: "image/webp",
  };
}

function getRouteStructuredData(meta: RouteMeta): StructuredData | null {
  if (meta.suppressStructuredData) return null;

  const canonicalUrl = getCanonicalUrl(meta);
  const organizationId = `${SITE_URL}/#organization`;
  const websiteId = `${SITE_URL}/#website`;
  const organizationData: StructuredData = {
    "@type": "SportsOrganization",
    "@id": organizationId,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    logo: absoluteUrl(DATA.logo),
    description: DEFAULT_SITE_DESCRIPTION,
    sport: DATA.organization.sport,
    sameAs: DATA.organization.sameAs,
  };

  if (DATA.organization.areaServed) {
    organizationData.areaServed = DATA.organization.areaServed;
  }

  const image = getRouteImageMetadata();
  const routeEntities =
    ROUTE_STRUCTURED_DATA_BUILDERS[meta.component]?.(meta, canonicalUrl) ?? [];
  if (meta.component === "event" && meta.eventId) {
    const event = CALENDAR_EVENTS.find(
      (candidate) => candidate.id === meta.eventId,
    );
    const externalOrganizer = event?.organizer?.trim();
    const external = event ? isExternalEvent(event) : false;
    const organizer = external
      ? externalOrganizer && !externalOrganizer.includes("@")
        ? { "@type": "Organization", name: externalOrganizer }
        : undefined
      : { "@id": organizationId };
    if (
      event?.location?.trim() &&
      !parseGoogleMapsUrl(event.location) &&
      !startsWithPlusCode(event.location) &&
      organizer
    ) {
      const localizedEvent = getLocalizedEvent(event, meta.language);
      if (!localizedEvent) return null;
      const startDate = event.startTime
        ? formatCalendarDateTimeWithOffset(
            event.date,
            event.startTime,
            event.timeZone,
          )
        : event.date;
      const inclusiveEndDate = getEventInclusiveEndDate(event);
      const endDate = inclusiveEndDate
        ? event.endTime
          ? formatCalendarDateTimeWithOffset(
              inclusiveEndDate,
              event.endTime,
              event.timeZone,
            )
          : inclusiveEndDate
        : event.endTime
          ? formatCalendarDateTimeWithOffset(
              event.date,
              event.endTime,
              event.timeZone,
            )
          : event.startTime
            ? undefined
            : event.date;
      const location = event.location.trim();
      const past = isPastEvent(event);
      routeEntities.push({
        "@type": "Event",
        "@id": `${canonicalUrl}#event`,
        name: localizedEvent.title,
        description: localizedEvent.summary || meta.description,
        organizer,
        startDate,
        ...(endDate ? { endDate } : {}),
        eventStatus: past
          ? "https://schema.org/EventCompleted"
          : "https://schema.org/EventScheduled",
        ...(!external && !past
          ? { offers: { "@type": "Offer", price: 0, priceCurrency: "CRC" } }
          : {}),
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: {
          "@type": "Place",
          name: getEventLocationName(location),
          address: {
            "@type": "PostalAddress",
            streetAddress: location,
            addressCountry: getEventAddressCountry(event),
          },
        },
        image: [getRouteImageUrl(meta)],
        url: canonicalUrl,
      });
    }
  }
  const mainEntityReferences = routeEntities
    .map((entity) => entity["@id"])
    .filter((id): id is string => typeof id === "string")
    .map((id) => ({ "@id": id }));

  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationData,
      {
        "@type": "WebSite",
        "@id": websiteId,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        inLanguage: meta.language,
        publisher: {
          "@id": organizationId,
        },
      },
      {
        "@type": meta.schemaType,
        "@id": `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: meta.title,
        description: meta.description,
        inLanguage: meta.language,
        author: {
          "@type": "Person",
          name: AUTHOR.name,
          url: AUTHOR.url,
        },
        isPartOf: {
          "@id": websiteId,
        },
        about: {
          "@id": organizationId,
        },
        primaryImageOfPage: {
          "@type": "ImageObject",
          url: image.url,
          width: image.width,
          height: image.height,
          caption: image.alt,
        },
        ...(mainEntityReferences.length > 0
          ? { mainEntity: mainEntityReferences }
          : {}),
      },
      ...routeEntities,
    ],
  };
}

export function getRouteSeoPayload(meta: RouteMeta): RouteSeoPayload {
  const noindex =
    !SITE_INDEXING_ENABLED || !meta.indexable || Boolean(meta.noindex);

  return {
    title: meta.title,
    description: meta.description || DEFAULT_SITE_DESCRIPTION,
    robots: noindex
      ? meta.component === "notFound"
        ? "noindex, nofollow"
        : "noindex, follow"
      : "index, follow",
    canonicalUrl:
      noindex && Boolean(meta.noindex) && !meta.canonicalWhileNoindex
        ? null
        : getCanonicalUrl(meta),
    siteName: SITE_NAME,
    locale: meta.locale,
    image: getRouteImageMetadata(meta),
    structuredData: noindex ? null : getRouteStructuredData(meta),
    preloadImage: meta.preloadImage,
  };
}

export function getRouteHeadDescriptors(meta: RouteMeta): HeadDescriptor[] {
  const seo = getRouteSeoPayload(meta);
  const descriptors: HeadDescriptor[] = [
    {
      tag: "meta",
      attributes: { name: "author", content: AUTHOR.name },
    },
    {
      tag: "meta",
      attributes: { name: "description", content: seo.description },
    },
    {
      tag: "meta",
      attributes: { name: "robots", content: seo.robots },
    },
  ];

  if (!seo.canonicalUrl) return descriptors;

  if (seo.preloadImage) {
    descriptors.push({
      tag: "link",
      attributes: {
        rel: "preload",
        href: seo.preloadImage.href,
        as: "image",
        ...(seo.preloadImage.type ? { type: seo.preloadImage.type } : {}),
        fetchpriority: "high",
        ...(seo.preloadImage.srcSet
          ? { imagesrcset: seo.preloadImage.srcSet }
          : {}),
        ...(seo.preloadImage.sizes
          ? { imagesizes: seo.preloadImage.sizes }
          : {}),
      },
    });
  }

  descriptors.push(
    {
      tag: "link",
      attributes: { rel: "canonical", href: seo.canonicalUrl },
    },
    ...[
      ["fb:app_id", DATA.facebookAppId],
      ["og:type", "website"],
      ["og:site_name", seo.siteName],
      ["og:title", seo.title],
      ["og:description", seo.description],
      ["og:url", seo.canonicalUrl],
      ["og:image", seo.image.url],
      ["og:image:secure_url", seo.image.url],
      ["og:image:type", seo.image.type],
      ["og:image:width", String(seo.image.width)],
      ["og:image:height", String(seo.image.height)],
      ["og:image:alt", seo.image.alt],
      ["og:locale", seo.locale],
      ["og:locale:alternate", meta.language === "en" ? "es_CR" : "en_US"],
    ].map(([property, content]) => ({
      tag: "meta" as const,
      attributes: { property, content },
    })),
  );

  descriptors.push(
    ...[
      ["twitter:card", "summary_large_image"],
      ["twitter:title", seo.title],
      ["twitter:description", seo.description],
      ["twitter:image", seo.image.url],
      ["twitter:image:alt", seo.image.alt],
    ].map(([name, content]) => ({
      tag: "meta" as const,
      attributes: { name, content },
    })),
  );

  const spanishPath = meta.language === "es" ? meta.path : meta.alternatePath;
  const englishPath = meta.language === "en" ? meta.path : meta.alternatePath;
  if (!spanishPath) return descriptors;

  descriptors.push(
    {
      tag: "link",
      attributes: {
        rel: "alternate",
        hreflang: "es-CR",
        href: absoluteUrl(spanishPath),
      },
    },
    {
      tag: "link",
      attributes: {
        rel: "alternate",
        hreflang: "x-default",
        href: absoluteUrl(spanishPath),
      },
    },
  );

  if (englishPath) {
    descriptors.push({
      tag: "link",
      attributes: {
        rel: "alternate",
        hreflang: "en",
        href: absoluteUrl(englishPath),
      },
    });
  }

  if (seo.structuredData) {
    descriptors.push({
      tag: "script",
      attributes: { type: "application/ld+json", id: "route-json-ld" },
      text: JSON.stringify(seo.structuredData).replace(/</g, "\\u003c"),
    });
  }

  return descriptors;
}
