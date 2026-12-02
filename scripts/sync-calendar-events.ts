import type {
  RegistryEvent,
  Registry,
  IcsProperty,
  RevisionReason,
  PendingRevision,
  Decision,
  Difference,
  HistoricalReport,
  HistoricalChange,
  Execution,
  Notification,
  NotificationReport,
  CalendarError,
  SyncOptions,
  GalleryEvent,
} from "./calendar-sync-types.ts";
import type { CalendarEvent } from "../src/app/types";
import { resolveCalendarMapLocations } from "./calendar-map-locations.ts";

import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  readFile,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  calculateArchiveEligibleAt,
  calculateGalleryCheckAt,
  calculateGalleryDeadlineAt,
  getArchiveEligibleAt,
  isArchiveEligible,
} from "../src/app/utils/eventArchive.ts";
import {
  addCalendarDays,
  DEFAULT_EVENT_TIME_ZONE,
  getCalendarDateTimeSortKey,
} from "../src/app/utils/calendarDate.ts";
import {
  downloadDriveFile,
  getDriveFolderId,
  replaceTransaction,
  synchronizeEventGalleries,
} from "./sync-event-galleries.ts";
import {
  createCalendarDrive,
  DriveQuotaError,
  getEventFolderDetails,
} from "./calendar-drive.ts";
import {
  isExternalEvent,
  isPastEvent,
} from "../src/app/utils/calendarEvents.ts";
import eventTranslations from "../src/app/data/eventTranslations.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const defaultOutputPath = path.join(
  repoRoot,
  "src",
  "app",
  "data",
  "calendarEvents.ts",
);
const defaultRegistryPath = path.join(
  repoRoot,
  "src",
  "app",
  "data",
  "calendarEventRegistry.json",
);
const defaultTimeZone =
  process.env.CALENDAR_TIME_ZONE ?? DEFAULT_EVENT_TIME_ZONE;
const draftPrefix = "[BORRADOR]";
const inferredEventTypes: [string, RegExp][] = [
  ["torneo", /(?:^|\s)torneos?(?:$|\s)/],
  ["examen", /(?:^|\s)examen(?:es)?(?:$|\s)/],
];
const googleDriveFolderUrl =
  /^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]+(?:[/?#].*)?$/;
const embeddedGoogleDriveFolderUrl =
  /https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]+(?:[/?#][^\s"'<>\])}]*)?/g;
const embeddedGoogleDriveFolderAnchor =
  /<a\b[^>]*\bhref=["'](https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]+(?:[/?#][^\s"']*)?)["'][^>]*>[\s\S]*?<\/a>/gi;
const albumUrlSymbol = Symbol("privateAlbumUrl");
// Block a run when at least half of the published Calendar events disappear,
// with a minimum of two missing events to allow individual absences.
const massDisappearancePolicy = {
  minimumMissingEvents: 2,
  missingEventRatio: 0.5,
} as const;

export function getTranslationPublicationCounts(
  events: (Pick<CalendarEvent, "title" | "summary"> & { id?: string })[],
  translations: Record<
    string,
    { source: { title: string; summary?: string } }
  > = eventTranslations,
) {
  return events.reduce(
    (counts, event) => {
      const translation = translations[String(event.id)];
      if (!translation) {
        counts.missing += 1;
      } else if (
        translation.source.title !== event.title ||
        translation.source.summary !== event.summary
      ) {
        counts.stale += 1;
      } else {
        counts.valid += 1;
      }
      return counts;
    },
    { valid: 0, missing: 0, stale: 0 },
  );
}

export const HISTORICAL_COMPARISON_FIELDS: (keyof RegistryEvent)[] = [
  "slug",
  "archiveEligibleAt",
  "title",
  "date",
  "endDate",
  "startTime",
  "endTime",
  "location",
  "summary",
  "eventType",
  "organizer",
  "infoUrl",
  "timeZone",
];

export const HISTORICAL_SNAPSHOT_FIELDS: (keyof RegistryEvent)[] = [
  "sourceId",
  "slug",
  "aliases",
  "archiveEligibleAt",
  "sourceUpdatedAt",
  "historical",
  "inactive",
  ...HISTORICAL_COMPARISON_FIELDS.filter(
    (field) => !["slug", "archiveEligibleAt"].includes(field),
  ),
];

const driveUrl =
  /https?:\/\/(?:[A-Za-z0-9-]+\.)?drive\.google\.com\/[^\s<>)\]]+/gi;

export function getPrivateAlbumUrl(
  event: (RegistryEvent & { [albumUrlSymbol]?: string }) | undefined,
) {
  return event?.[albumUrlSymbol];
}

function getGoogleDriveFolderId(url: string) {
  return new URL(url).pathname.split("/").at(-1);
}

function unfoldIcsLines(icsText: string) {
  return icsText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .reduce((lines, line) => {
      if (/^[ \t]/.test(line) && lines.length > 0) {
        lines[lines.length - 1] += line.slice(1);
      } else {
        lines.push(line);
      }

      return lines;
    }, [] as string[]);
}

function decodeIcsText(value: string) {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsProperty(line: string) {
  const colonIndex = line.indexOf(":");
  if (colonIndex === -1) return undefined;

  const rawName = line.slice(0, colonIndex);
  const rawValue = line.slice(colonIndex + 1);
  const [name, ...rawParams] = rawName.split(";");
  const params = Object.fromEntries(
    rawParams.map((param) => {
      const equalsIndex = param.indexOf("=");
      return equalsIndex === -1
        ? [param.toUpperCase(), ""]
        : [
            param.slice(0, equalsIndex).toUpperCase(),
            param.slice(equalsIndex + 1).replace(/^"|"$/g, ""),
          ];
    }),
  );

  return {
    name: name.toUpperCase(),
    params,
    rawValue,
    value: decodeIcsText(rawValue),
  };
}

export function parseVEvents(icsText: string) {
  if (!/BEGIN:VCALENDAR/.test(icsText) || !/END:VCALENDAR/.test(icsText)) {
    throw new Error(
      "Invalid iCalendar feed: VCALENDAR boundaries are missing.",
    );
  }

  const events = [];
  let currentEventLines: string[] | undefined;

  for (const line of unfoldIcsLines(icsText)) {
    if (line === "BEGIN:VEVENT") {
      if (currentEventLines) {
        throw new Error("Invalid iCalendar feed: nested VEVENT.");
      }
      currentEventLines = [];
    } else if (line === "END:VEVENT" && currentEventLines) {
      events.push(currentEventLines);
      currentEventLines = undefined;
    } else if (currentEventLines) {
      currentEventLines.push(line);
    }
  }

  if (currentEventLines) {
    throw new Error("Invalid iCalendar feed: an event is not closed.");
  }

  return events.map((eventLines) => {
    const properties = new Map();
    for (const line of eventLines) {
      const property = parseIcsProperty(line);
      if (property && !properties.has(property.name)) {
        properties.set(property.name, property);
      }
    }
    return properties;
  });
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function parseBasicDate(value: string) {
  return {
    year: Number.parseInt(value.slice(0, 4), 10),
    month: Number.parseInt(value.slice(4, 6), 10),
    day: Number.parseInt(value.slice(6, 8), 10),
  };
}

function parseBasicDateTime(value: string) {
  return {
    ...parseBasicDate(value),
    hours: Number.parseInt(value.slice(9, 11), 10),
    minutes: Number.parseInt(value.slice(11, 13), 10),
  };
}

function parseUtcCalendarTimestamp(property: IcsProperty | undefined) {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(
    property?.rawValue ?? "",
  );
  if (!match) return undefined;

  const [, year, month, day, hours, minutes, seconds] = match;
  const timestamp = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hours),
      Number(minutes),
      Number(seconds),
    ),
  );

  const iso = timestamp.toISOString();
  const expected = `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.000Z`;
  return iso === expected ? iso : undefined;
}

function formatDate({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function formatDateTimeInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return {
    date: `${value.year}-${value.month}-${value.day}`,
    time: `${value.hour}:${value.minute}`,
  };
}

function parseIcsDate(
  property: IcsProperty | undefined,
):
  | { date: string; time?: string; isDateOnly: boolean; timeZone: string }
  | undefined {
  if (!property) return undefined;
  const hasDateFormat = /^\d{8}$/.test(property.rawValue);
  const isDateOnly = property.params.VALUE === "DATE" || hasDateFormat;

  if (isDateOnly) {
    if (!hasDateFormat) return undefined;
    return {
      date: formatDate(parseBasicDate(property.rawValue)),
      isDateOnly: true,
      timeZone: defaultTimeZone,
    };
  }

  if (!/^\d{8}T\d{4,6}Z?$/i.test(property.rawValue)) {
    return undefined;
  }

  const parts = parseBasicDateTime(property.rawValue);
  if (/Z$/i.test(property.rawValue)) {
    const utcDate = new Date(
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hours,
        parts.minutes,
      ),
    );
    return {
      ...formatDateTimeInZone(utcDate, defaultTimeZone),
      isDateOnly: false,
      timeZone: defaultTimeZone,
    };
  }

  return {
    date: formatDate(parts),
    time: `${pad(parts.hours)}:${pad(parts.minutes)}`,
    isDateOnly: false,
    timeZone: property.params.TZID ?? defaultTimeZone,
  };
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

function hash(value: string, length: number = 24) {
  return createHash("sha256").update(value).digest("hex").slice(0, length);
}

export function createCanonicalSlug(title: string) {
  return slugify(title) || "actividad";
}

function parseTechnicalDescription(
  description: string | undefined,
  title: string,
) {
  if (!description) return { publicDescription: undefined };

  const lines = description.replace(/\r\n?/g, "\n").split("\n");
  const separatorIndex = lines.findLastIndex((line) => /^---\s*$/.test(line));
  const publicLines =
    separatorIndex === -1 ? lines : lines.slice(0, separatorIndex);

  const metadata = new Map();
  for (const line of separatorIndex === -1
    ? []
    : lines.slice(separatorIndex + 1)) {
    if (!line.trim()) continue;
    const match = /^([A-Z_]+)\s*:\s*(.+)$/.exec(line.trim());
    if (
      !match ||
      !["TIPO_EVENTO", "ALBUM_FOTOS", "ORGANIZADOR"].includes(match[1])
    ) {
      throw new Error(
        `Invalid technical metadata for ${title}: ${line.trim()}`,
      );
    }
    if (metadata.has(match[1])) {
      throw new Error(`Duplicate technical metadata ${match[1]} for ${title}.`);
    }
    metadata.set(match[1], match[2].trim());
  }

  let albumUrl = metadata.get("ALBUM_FOTOS");
  if (albumUrl && !googleDriveFolderUrl.test(albumUrl)) {
    throw new Error(`Invalid ALBUM_FOTOS for ${title}.`);
  }

  const sanitizedPublicLines = publicLines.map((line) => {
    const anchorMatches = [...line.matchAll(embeddedGoogleDriveFolderAnchor)];
    const matches = [
      ...anchorMatches.map((match) => match[1]),
      ...Array.from(line.matchAll(embeddedGoogleDriveFolderUrl)).map(
        (match) => match[0],
      ),
    ];
    for (const match of matches) {
      if (
        albumUrl &&
        getGoogleDriveFolderId(albumUrl) !== getGoogleDriveFolderId(match)
      ) {
        throw new Error(`Multiple album URLs for ${title}.`);
      }
      albumUrl = match;
    }
    const withoutAlbumAnchors = anchorMatches.reduce(
      (text, match) => text.replace(match[0], ""),
      line,
    );
    return matches
      .reduce((text, match) => text.replace(match, ""), withoutAlbumAnchors)
      .trimEnd();
  });

  const publicDescription = normalizePublicDescription(
    sanitizedPublicLines.join("\n"),
  );

  return {
    publicDescription: publicDescription || undefined,
    albumUrl,
    organizer: normalizePublicDescription(metadata.get("ORGANIZADOR") ?? ""),
  };
}

export function normalizePublicDescription(description: string) {
  return description
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function inferEventType(title: string) {
  const normalizedTitle = slugify(title).replace(/-/g, " ");
  const inferred = inferredEventTypes.find(([, pattern]) =>
    pattern.test(normalizedTitle),
  );
  if (inferred) return inferred[0];
  return "seminario";
}

function getOrganizer(property: IcsProperty | undefined) {
  if (!property) return undefined;
  return property.params.CN
    ? decodeIcsText(property.params.CN)
    : property.value.replace(/^mailto:/i, "");
}

export function parseCalendarEvent(
  properties: Map<string, IcsProperty>,
  warnings: string[] = [],
  publishedDatesBySourceId?: ReadonlyMap<string, string>,
): RegistryEvent | undefined {
  const rawTitle = properties.get("SUMMARY")?.value;
  if (rawTitle?.toUpperCase().startsWith(draftPrefix)) {
    warnings.push(
      `Draft omitted: ${rawTitle.slice(draftPrefix.length).trim() || "(untitled)"}`,
    );
    return undefined;
  }
  if (properties.has("RRULE")) {
    warnings.push(
      `Recurring event omitted: ${rawTitle || "(untitled)"}. Create individual events instead.`,
    );
    return undefined;
  }
  if (properties.get("STATUS")?.value === "CANCELLED") {
    warnings.push(`Cancelled event omitted: ${rawTitle || "(untitled)"}`);
    return undefined;
  }

  const uid = properties.get("UID")?.value;
  const startProperty = properties.get("DTSTART");
  const start = parseIcsDate(startProperty);
  const missingRequired = [
    !uid && "UID (identificador ausente)",
    !rawTitle?.trim() && "SUMMARY (titulo ausente)",
    !start &&
      (startProperty?.value
        ? "DTSTART (fecha de inicio invalida)"
        : "DTSTART (fecha de inicio ausente)"),
  ].filter(Boolean);
  if (!uid || !rawTitle?.trim() || !start) {
    const publishedDate = uid
      ? publishedDatesBySourceId?.get(hash(uid))
      : undefined;
    const date = start
      ? start.date
      : publishedDate
        ? `${publishedDate} (última fecha publicada)`
        : "fecha no disponible";
    warnings.push(
      `Evento omitido: ${rawTitle?.trim() || "(sin titulo)"} - ${date} - ${missingRequired.join(", ")}`,
    );
    return undefined;
  }

  const title = rawTitle.trim();
  const description = parseTechnicalDescription(
    properties.get("DESCRIPTION")?.value,
    title,
  );
  const end = parseIcsDate(properties.get("DTEND"));
  const sourceUpdatedAt = parseUtcCalendarTimestamp(
    properties.get("LAST-MODIFIED"),
  );
  const event: RegistryEvent = {
    sourceId: hash(uid),
    ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
    slug: createCanonicalSlug(title),
    title,
    date: start.date,
    timeZone: start.timeZone ?? defaultTimeZone,
  };

  if (!start.isDateOnly && start.time) event.startTime = start.time;
  if (end) {
    if (start.isDateOnly && end.isDateOnly) {
      const defaultEnd = addCalendarDays(start.date, 1);
      if (end.date !== defaultEnd) event.endDate = end.date;
    } else {
      if (end.date !== start.date) event.endDate = end.date;
      if (end.time) event.endTime = end.time;
    }
  }

  const lastEventDate =
    start.isDateOnly && end?.isDateOnly
      ? addCalendarDays(end.date, -1)
      : (end?.date ?? start.date);
  event.archiveEligibleAt = calculateArchiveEligibleAt(
    lastEventDate,
    defaultTimeZone,
  ).toISOString();

  const optionalProperties = {
    location: properties.get("LOCATION")?.value,
    summary: description.publicDescription,
    eventType: inferEventType(title),
    organizer: isExternalEvent({ summary: description.publicDescription })
      ? description.organizer
      : getOrganizer(properties.get("ORGANIZER")),
    infoUrl: properties.get("URL")?.value,
  };
  Object.assign(
    event,
    Object.fromEntries(
      Object.entries(optionalProperties).filter(([, value]) => Boolean(value)),
    ),
  );
  if (description.albumUrl) {
    Object.defineProperty(event, albumUrlSymbol, {
      value: description.albumUrl,
    });
  }

  return event;
}

function getEventIdentity(event: RegistryEvent, matchedAs?: string) {
  return {
    sourceId: event.sourceId,
    slug: event.slug,
    title: event.title,
    date: event.date,
    ...(matchedAs ? { matchedAs } : {}),
  };
}

function createStructuredCalendarError({
  kind,
  message,
  identity,
  before,
  after,
}: NonNullable<CalendarError["calendarNotification"]> & { message: string }) {
  const error: CalendarError = new Error(message);
  error.calendarNotification = { kind, identity, before, after };
  return error;
}

function assertUniqueCurrentSlugs(events: RegistryEvent[]) {
  const ownerBySlug = new Map();
  for (const event of events) {
    for (const slug of [event.slug, ...(event.aliases ?? [])]) {
      const previousOwner = ownerBySlug.get(slug);
      if (previousOwner) {
        const label =
          slug === event.slug
            ? "Duplicate calendar canonical slug"
            : "Duplicate calendar canonical slug or alias";
        throw createStructuredCalendarError({
          kind: "url_evento_duplicada",
          message: `${label}: ${slug} (${previousOwner.sourceId} and ${event.sourceId}).`,
          identity: { slug },
          before: previousOwner,
          after: getEventIdentity(
            event,
            slug === event.slug ? "canonical" : "vanity",
          ),
        });
      }
      ownerBySlug.set(
        slug,
        getEventIdentity(event, slug === event.slug ? "canonical" : "vanity"),
      );
    }
  }
}

export function assertSafeCalendarInput(
  previousRegistry: Registry,
  parsedEvents: RegistryEvent[],
  warnings: string[] = [],
) {
  const currentSourceIds = new Map();
  for (const event of parsedEvents) {
    const previousOwner = currentSourceIds.get(event.sourceId);
    if (previousOwner) {
      throw createStructuredCalendarError({
        kind: "id_fuente_duplicado",
        message: `Duplicate calendar source identity: ${event.sourceId}.`,
        identity: { sourceId: event.sourceId },
        before: previousOwner,
        after: getEventIdentity(event),
      });
    }
    currentSourceIds.set(event.sourceId, getEventIdentity(event));
  }

  const publishedEvents = (previousRegistry.events ?? []).filter(
    (event) =>
      event.editorialState !== "eliminado" &&
      event.inactive !== true &&
      event.syncPolicy !== "manual",
  );
  const disappeared = publishedEvents.filter(
    (event) => !currentSourceIds.has(event.sourceId),
  );
  const threshold = Math.max(
    massDisappearancePolicy.minimumMissingEvents,
    Math.ceil(
      publishedEvents.length * massDisappearancePolicy.missingEventRatio,
    ),
  );
  const emptyFeed = parsedEvents.length === 0;
  if (emptyFeed || disappeared.length >= threshold) {
    throw createStructuredCalendarError({
      kind: emptyFeed ? "parser_o_fuente_invalida" : "desaparicion_masiva",
      message: emptyFeed
        ? "Calendar feed contains no valid events; no files were changed."
        : `Mass calendar disappearance detected: ${disappeared.length} of ${publishedEvents.length} published events are absent (threshold ${threshold}); no files were changed.`,
      identity: {},
      before: { publishedEventCount: publishedEvents.length },
      after: {
        validEventCount: parsedEvents.length,
        threshold: emptyFeed ? null : threshold,
        missingEvents: disappeared.map(({ title, date, slug }) => ({
          title,
          date,
          slug,
        })),
        omittedEvents: warnings,
      },
    });
  }
}

export function mergeRegistry(
  previousRegistry: Registry,
  currentEvents: RegistryEvent[],
  now: Date = new Date(),
  warnings: string[] = [],
): Registry {
  const registryVersion = 4;
  assertUniqueCurrentSlugs(currentEvents);
  const historicalEvents = (previousRegistry.events ?? []).filter(
    (event) =>
      event.syncPolicy !== "manual" &&
      (event.historical === true || isArchiveEligible(event, now)),
  );
  const currentSourceIds = new Set(
    currentEvents.map((event) => event.sourceId),
  );
  if (
    historicalEvents.length > 0 &&
    historicalEvents.every((event) => !currentSourceIds.has(event.sourceId))
  ) {
    throw createStructuredCalendarError({
      kind: "desaparicion_masiva",
      message:
        "All historical events disappeared from the Calendar feed; no files were changed.",
      identity: {},
      before: { historicalEventCount: historicalEvents.length },
      after: {
        missingEvents: historicalEvents.map(({ title, date, slug }) => ({
          title,
          date,
          slug,
        })),
        omittedEvents: warnings,
      },
    });
  }
  const previousBySourceId = new Map(
    (previousRegistry.events ?? []).map((event) => [event.sourceId, event]),
  );
  const freezeHistoricalSnapshot = (event: RegistryEvent): RegistryEvent => ({
    ...event,
    archiveEligibleAt: getArchiveEligibleAt(event).toISOString(),
    historical: true,
  });
  const reconciledCurrentEvents = currentEvents.map((currentEvent) => {
    const previousEvent = previousBySourceId.get(currentEvent.sourceId);
    if (previousEvent?.syncPolicy === "manual") return previousEvent;
    const aliases = previousEvent
      ? [
          ...new Set([
            ...(previousEvent.aliases ?? []),
            ...(previousEvent.slug !== currentEvent.slug
              ? [previousEvent.slug]
              : []),
          ]),
        ].filter((slug) => slug !== currentEvent.slug)
      : [];
    if (previousEvent?.editorialState === "eliminado") {
      return previousEvent;
    }
    const wasHistorical =
      previousEvent?.historical === true ||
      (previousEvent ? isArchiveEligible(previousEvent, now) : false);
    const becomesHistorical =
      new Date(currentEvent.archiveEligibleAt!).getTime() <= now.getTime();

    if (wasHistorical) {
      const published = freezeHistoricalSnapshot(previousEvent!);
      const matchesPublished = HISTORICAL_COMPARISON_FIELDS.every(
        (field) =>
          JSON.stringify(published[field]) ===
          JSON.stringify(currentEvent[field]),
      );
      if (matchesPublished) {
        const { pendingRevision, editorialDecision, ...restored } = published;
        return { ...restored, editorialState: "publicado" };
      }
      return createPendingRevision(
        published,
        currentEvent,
        "historical_change",
        now,
        previousEvent!.pendingRevision,
      );
    }

    const publicContentMatchesPrevious =
      previousEvent &&
      HISTORICAL_COMPARISON_FIELDS.every(
        (field) =>
          JSON.stringify(previousEvent[field]) ===
          JSON.stringify(currentEvent[field]),
      );
    const sourceUpdatedAt = publicContentMatchesPrevious
      ? (previousEvent.sourceUpdatedAt ?? currentEvent.sourceUpdatedAt)
      : currentEvent.sourceUpdatedAt;

    return {
      ...currentEvent,
      ...(previousEvent?.driveGallery
        ? { driveGallery: previousEvent.driveGallery }
        : {}),
      ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
      editorialState: "publicado",
      ...(becomesHistorical ? { historical: true } : {}),
      ...(aliases?.length ? { aliases } : {}),
    };
  });
  const reconciledSourceIds = new Set(
    reconciledCurrentEvents.map((event) => event.sourceId),
  );
  const retainedEvents = (previousRegistry.events ?? [])
    .filter((event) => !reconciledSourceIds.has(event.sourceId))
    .map((event) => {
      if (event.syncPolicy === "manual") return event;
      const { inactive, ...legacyCompatibleEvent } = event;
      const published =
        legacyCompatibleEvent.historical === true ||
        isArchiveEligible(legacyCompatibleEvent, now)
          ? freezeHistoricalSnapshot(legacyCompatibleEvent)
          : legacyCompatibleEvent;
      if (event.editorialState === "eliminado") return published;
      const pending = createPendingRevision(
        published,
        undefined,
        event.historical === true || isArchiveEligible(event, now)
          ? "historical_missing"
          : "future_missing",
        now,
        event.pendingRevision,
      );
      if (
        event.editorialDecision?.action === "reject_deletion" &&
        event.editorialDecision.evidenceFingerprint ===
          pending.pendingRevision!.evidence.fingerprint
      ) {
        return published;
      }
      return pending;
    });
  const merged = [...reconciledCurrentEvents, ...retainedEvents];
  assertUniqueCurrentSlugs(merged);
  merged.sort(
    (a, b) =>
      getCalendarDateTimeSortKey(a.date, a.startTime) -
      getCalendarDateTimeSortKey(b.date, b.startTime),
  );
  return { version: registryVersion, events: merged };
}

function editorialRevisionId(
  event: RegistryEvent | undefined,
  reason: RevisionReason,
) {
  return fingerprintOrderedFields({ reason, ...(event ?? {}) }, [
    "reason",
    "sourceId",
    ...HISTORICAL_COMPARISON_FIELDS,
  ]);
}

const evidenceFields: (keyof RegistryEvent)[] = [
  "sourceId",
  ...HISTORICAL_COMPARISON_FIELDS,
  "aliases",
  "historical",
];

function redactEvidenceValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redactEvidenceValue) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        redactEvidenceValue(item),
      ]),
    ) as T;
  }
  if (typeof value !== "string") return value;
  return value
    .replace(driveUrl, "[redacted]")
    .replace(
      /(?:webcal:|https?):\/\/[^\s<>)\]]+\.ics(?:[?#][^\s<>)\]]*)?/gi,
      "[redacted]",
    ) as T;
}

function evidenceSnapshot(
  event: RegistryEvent | undefined,
): Record<string, unknown> | null {
  if (!event) return null;
  return Object.fromEntries(
    evidenceFields
      .filter((field) => event[field] !== undefined)
      .map((field) => [
        field,
        redactEvidenceValue(structuredClone(event[field])),
      ]),
  );
}

export function fingerprintEditorialEvidence({
  sourceId,
  revisionId,
  reason,
  published,
  proposed,
}: {
  sourceId: string;
  revisionId: string;
  reason: RevisionReason;
  published: unknown;
  proposed: unknown;
}) {
  return fingerprintOrderedFields(
    { sourceId, revisionId, reason, published, proposed },
    ["sourceId", "revisionId", "reason", "published", "proposed"],
  );
}

function createPendingRevision(
  publishedEvent: RegistryEvent,
  proposedEvent: RegistryEvent | undefined,
  reason: RevisionReason,
  now: Date = new Date(),
  previousRevision: PendingRevision | undefined,
): RegistryEvent {
  const published = Object.fromEntries(
    Object.entries(publishedEvent).filter(
      ([field]) => !["pendingRevision", "editorialDecision"].includes(field),
    ),
  );
  const id = editorialRevisionId(proposedEvent, reason);
  const observedAt = now.toISOString();
  const publishedEvidence = evidenceSnapshot(
    published as unknown as RegistryEvent,
  );
  const proposed = evidenceSnapshot(proposedEvent);
  const firstDetectedAt =
    previousRevision?.id === id
      ? (previousRevision.evidence?.firstDetectedAt ?? observedAt)
      : observedAt;
  const lastReceived =
    proposed ?? previousRevision?.evidence?.lastReceived ?? null;
  const missingAt =
    proposed === null
      ? (previousRevision?.evidence?.missingAt ?? observedAt)
      : null;
  const evidence = {
    sourceId: publishedEvent.sourceId,
    firstDetectedAt,
    lastObservedAt: observedAt,
    missingAt,
    lastReceived,
    published: publishedEvidence,
  };
  const fingerprint = fingerprintEditorialEvidence({
    sourceId: evidence.sourceId,
    revisionId: id,
    reason,
    published: evidence.published,
    proposed: evidence.lastReceived,
  });
  if (previousRevision?.evidence?.fingerprint === fingerprint) {
    return publishedEvent;
  }
  return {
    ...(published as unknown as RegistryEvent),
    editorialState: "pendiente",
    pendingRevision: {
      id,
      reason,
      proposed,
      evidence: {
        ...evidence,
        fingerprint,
      },
      ...(previousRevision?.notification?.evidenceFingerprint === fingerprint
        ? { notification: previousRevision.notification }
        : {}),
    },
  };
}

export function decidePendingDeletion(
  event: RegistryEvent,
  decision: Decision,
): RegistryEvent {
  if (event.editorialState !== "pendiente") {
    throw new Error(
      "Only a pending editorial revision can receive a deletion decision.",
    );
  }
  if (event.pendingRevision?.id !== decision.revisionId) {
    throw new Error(
      "The editorial decision is stale for the pending revision.",
    );
  }
  if (decision.action === "approve_deletion") {
    return {
      ...event,
      editorialState: "eliminado",
      editorialDecision: {
        revisionId: event.pendingRevision.id,
        action: decision.action,
        decidedAt: decision.decidedAt ?? new Date().toISOString(),
        ...(decision.reason
          ? { reason: redactEvidenceValue(decision.reason) }
          : {}),
        evidenceFingerprint: event.pendingRevision.evidence?.fingerprint,
        ...(decision.decisionRecordId
          ? { decisionRecordId: decision.decisionRecordId }
          : {}),
        ...(decision.actorRole ? { actorRole: decision.actorRole } : {}),
      },
    };
  }
  if (decision.action === "reject_deletion") {
    const { pendingRevision, ...published } = event;
    return {
      ...published,
      editorialState: "publicado",
      editorialDecision: {
        revisionId: pendingRevision.id,
        action: decision.action,
        decidedAt: decision.decidedAt ?? new Date().toISOString(),
        ...(decision.reason
          ? { reason: redactEvidenceValue(decision.reason) }
          : {}),
        evidenceFingerprint: pendingRevision.evidence?.fingerprint,
        ...(decision.decisionRecordId
          ? { decisionRecordId: decision.decisionRecordId }
          : {}),
        ...(decision.actorRole ? { actorRole: decision.actorRole } : {}),
      },
    };
  }
  throw new Error("Unsupported editorial decision.");
}

function requireDecisionRecord(decision: Decision) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(decision.decisionRecordId ?? "")
  ) {
    throw new Error(
      "A non-sensitive human decision record identifier is required.",
    );
  }
}

// This is the operational boundary for Phase 5.  The lower-level transition
// helper above remains available to describe the v4 state machine in isolation.
export function applyEditorialDecision(
  registry: Registry,
  decision: Decision,
): Registry {
  if (registry?.version !== 4 || !Array.isArray(registry.events)) {
    throw new Error(
      "Editorial decisions require a current v4 calendar registry.",
    );
  }
  requireDecisionRecord(decision);
  const index = registry.events.findIndex(
    (event) => event.sourceId === decision.sourceId,
  );
  if (index === -1)
    throw new Error("The editorial decision source identity is stale.");

  const event = registry.events[index];
  if (event.syncPolicy === "manual") {
    throw new Error(
      "Manually maintained events cannot receive Calendar decisions.",
    );
  }
  if (event.editorialState !== "pendiente" || !event.pendingRevision) {
    throw new Error(
      "The editorial decision no longer targets a pending revision.",
    );
  }
  if (
    event.pendingRevision.id !== decision.revisionId ||
    event.pendingRevision.evidence?.fingerprint !== decision.evidenceFingerprint
  ) {
    throw new Error(
      "The editorial decision is stale for the current revision evidence.",
    );
  }
  if (
    decision.action === "approve_deletion" &&
    event.historical !== true &&
    decision.actorRole !== "presidencia"
  ) {
    throw new Error("Only Presidencia can approve deletion of a future event.");
  }
  if (event.historical === true && !decision.decisionRecordId) {
    throw new Error("Historical revisions require a recorded human decision.");
  }

  const events = [...registry.events];
  events[index] = decidePendingDeletion(event, decision);
  return { ...registry, events };
}

function canonicalValue(value: unknown) {
  return value === undefined ? { absent: true } : value;
}

export function fingerprintOrderedFields(value: object, fields: string[]) {
  const canonical = fields.map((field) => [
    field,
    canonicalValue((value as Record<string, unknown>)[field]),
  ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function fingerprintHistoricalSnapshot(event: RegistryEvent) {
  return fingerprintOrderedFields(event, HISTORICAL_SNAPSHOT_FIELDS);
}

export function fingerprintHistoricalProposal(
  sourceId: string,
  differences: Difference[],
) {
  const byField = new Map(
    differences.map((difference) => [difference.field, difference]),
  );
  const canonical = HISTORICAL_COMPARISON_FIELDS.filter((field) =>
    byField.has(field),
  ).map((field) => {
    const difference = byField.get(field)!;
    return [field, difference.type, canonicalValue(difference.proposed)];
  });
  return createHash("sha256")
    .update(JSON.stringify([sourceId, canonical]))
    .digest("hex");
}

function reportValue(value: unknown) {
  if (value === undefined) return null;
  if (typeof value === "string") return value.replace(driveUrl, "[redacted]");
  return value;
}

export function detectHistoricalChanges(
  previousRegistry: Registry,
  currentEvents: RegistryEvent[],
  now: Date = new Date(),
): HistoricalReport {
  const currentBySourceId = new Map(
    currentEvents.map((event) => [event.sourceId, event]),
  );
  const changes = [];

  for (const publishedEvent of previousRegistry.events ?? []) {
    if (publishedEvent.syncPolicy === "manual") continue;
    if (publishedEvent.editorialState === "eliminado") continue;
    const isHistorical =
      publishedEvent.historical === true ||
      isArchiveEligible(publishedEvent, now);
    if (!isHistorical) continue;

    const currentEvent = currentBySourceId.get(publishedEvent.sourceId);
    const differences = [];
    if (!currentEvent) {
      differences.push({
        field: "feed",
        published: "presente",
        proposed: "ausente",
        type: "desaparecido_del_feed",
      });
    } else {
      for (const field of HISTORICAL_COMPARISON_FIELDS) {
        const published = publishedEvent[field];
        const proposed = currentEvent[field];
        if (JSON.stringify(published) === JSON.stringify(proposed)) continue;
        differences.push({
          field,
          published: reportValue(published),
          proposed: reportValue(proposed),
          type: proposed === undefined ? "eliminado" : "modificado",
        });
      }
    }

    if (differences.length) {
      const change: HistoricalChange = {
        sourceId: publishedEvent.sourceId,
        publicIdentity: {
          slug: publishedEvent.slug,
          title: reportValue(publishedEvent.title),
          date: publishedEvent.date,
        },
        differences,
        publishedFingerprint: fingerprintHistoricalSnapshot(publishedEvent),
        proposalFingerprint: fingerprintHistoricalProposal(
          publishedEvent.sourceId,
          differences,
        ),
      };
      const reason = currentEvent ? "historical_change" : "historical_missing";
      const revisionId = editorialRevisionId(currentEvent, reason);
      change.revisionId = revisionId;
      change.evidenceFingerprint = fingerprintEditorialEvidence({
        sourceId: publishedEvent.sourceId,
        revisionId,
        reason,
        published: evidenceSnapshot(publishedEvent),
        proposed: evidenceSnapshot(currentEvent),
      });
      changes.push(change);
    }
  }

  changes.sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return { version: 2, historicalChanges: changes };
}

function redactReportSecrets(
  report: HistoricalReport,
  secrets: (string | undefined)[],
) {
  const redact = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, redact(item)]),
      );
    }
    if (typeof value !== "string") return value;
    return secrets
      .filter(
        (secret): secret is string =>
          typeof secret === "string" && secret.length > 0,
      )
      .reduce((text, secret) => text.replaceAll(secret, "[redacted]"), value);
  };
  return redact(report) as HistoricalReport;
}

function redactNotificationValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redactNotificationValue) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        redactNotificationValue(item),
      ]),
    ) as T;
  }
  if (typeof value !== "string") return value;
  return redactEvidenceValue(value).replace(
    /(?:webcal:|https?):\/\/[^\s<>)\]]+/gi,
    "[redacted]",
  ) as T;
}

function getNotificationExecution(
  environment: NodeJS.ProcessEnv = process.env,
) {
  const runId = /^\d+$/.test(environment.GITHUB_RUN_ID ?? "")
    ? environment.GITHUB_RUN_ID!
    : null;
  const attempt = /^\d+$/.test(environment.GITHUB_RUN_ATTEMPT ?? "")
    ? environment.GITHUB_RUN_ATTEMPT!
    : null;
  const trigger = ["schedule", "workflow_dispatch"].includes(
    environment.GITHUB_EVENT_NAME ?? "",
  )
    ? environment.GITHUB_EVENT_NAME!
    : null;
  return {
    origin: runId ? "github_actions" : "local",
    runId,
    attempt,
    trigger,
  };
}

const pendingNotificationDetails = {
  future_missing: {
    cause:
      "Posible eliminacion detectada: el evento futuro ya no aparece en Calendar.",
    actionRequired:
      "Confirmar en Calendar si corresponde retirarlo; no se aplica ninguna decision automaticamente.",
  },
  historical_missing: {
    cause:
      "Posible eliminacion detectada: el evento historico ya no aparece en Calendar.",
    actionRequired:
      "Revisar la ausencia y conservar la version publicada hasta una decision humana posterior.",
  },
  historical_change: {
    cause: "La fuente propone cambios a un evento historico publicado.",
    actionRequired:
      "Revisar las diferencias antes de cualquier correccion humana posterior.",
  },
};

export function createCalendarNotifications(
  registry: Registry,
  execution: Execution = getNotificationExecution(),
): NotificationReport {
  const notifications = new Map();
  for (const event of registry.events ?? []) {
    if (event.editorialState !== "pendiente" || !event.pendingRevision)
      continue;
    const revision = event.pendingRevision;
    const id = revision.evidence?.fingerprint ?? revision.id;
    if (revision.notification?.evidenceFingerprint === id) continue;
    const details = pendingNotificationDetails[revision.reason] ?? {
      cause: "La fuente produjo una revision editorial pendiente.",
      actionRequired:
        "Revisar la revision antes de aplicar cualquier decision humana posterior.",
    };
    if (notifications.has(id)) continue;
    notifications.set(id, {
      id,
      kind: "revision_pendiente",
      identity: redactNotificationValue({
        slug: event.slug,
        title: event.title,
        date: event.date,
      }),
      temporality: event.historical === true ? "historico" : "futuro",
      cause: details.cause,
      actionRequired: details.actionRequired,
      before: redactNotificationValue(revision.evidence?.published ?? null),
      after: redactNotificationValue(
        revision.proposed ?? revision.evidence?.lastReceived ?? null,
      ),
      execution,
      fingerprints: {
        revisionId: revision.id,
        evidenceFingerprint: revision.evidence?.fingerprint ?? null,
      },
    });
  }
  return {
    version: 1,
    notifications: [...notifications.values()].sort((a, b) =>
      a.id.localeCompare(b.id),
    ),
  };
}

export function recordCalendarNotifications(
  registry: Registry,
  notificationReport: NotificationReport,
): Registry {
  const notificationIds = new Set(
    (notificationReport?.notifications ?? []).map(
      (notification) => notification.id,
    ),
  );
  if (!notificationIds.size) return registry;
  return {
    ...registry,
    events: registry.events.map((event) => {
      const revision = event.pendingRevision;
      const id = revision?.evidence?.fingerprint ?? revision?.id;
      if (!revision || !id || !notificationIds.has(id)) return event;
      return {
        ...event,
        pendingRevision: {
          ...revision,
          notification: { evidenceFingerprint: id },
        },
      };
    }),
  };
}

export function createCalendarFailureNotification(
  error: CalendarError,
  execution: Execution = getNotificationExecution(),
): NotificationReport {
  const structuredFailure = error?.calendarNotification;
  const message = redactNotificationValue(
    error instanceof Error ? error.message : String(error),
  );
  const normalized = String(message).toLowerCase();
  const kind =
    structuredFailure?.kind ??
    (normalized.includes("mass calendar disappearance")
      ? "desaparicion_masiva"
      : normalized.includes("calendar request failed")
        ? "fuente_inaccesible"
        : normalized.includes("icalendar") ||
            normalized.includes("calendar feed")
          ? "parser_o_fuente_invalida"
          : "verificacion_fallida");
  const actionRequired =
    kind === "cuota_drive_bloqueada"
      ? "Revisar las cuotas de Google Cloud y reintentar cuando haya capacidad. La ejecución no publicó cambios."
      : kind === "id_fuente_duplicado"
        ? "Corregir los IDs duplicados en Calendar y reejecutar; la publicacion fue interrumpida y conserva el ultimo conjunto valido."
        : kind === "url_evento_duplicada"
          ? "Corregir los titulos para que produzcan URLs unicas y reejecutar; la publicacion fue interrumpida y conserva el ultimo conjunto valido."
          : kind === "desaparicion_masiva"
            ? "Revisar la fuente antes de reintentar; el umbral bloqueo la publicacion y conserva el ultimo conjunto valido."
            : kind === "verificacion_fallida"
              ? "Corregir la verificacion fallida y reejecutar; no publicar ni aprobar cambios a partir de esta ejecucion."
              : "Corregir la fuente o el formato y reejecutar; el ultimo conjunto valido permanece sin cambios.";
  const identity = redactNotificationValue(structuredFailure?.identity ?? null);
  const id = fingerprintOrderedFields({ kind, message, identity }, [
    "kind",
    "message",
    "identity",
  ]);
  return {
    version: 1,
    notifications: [
      {
        id,
        kind,
        identity,
        temporality: "ejecucion_actual",
        cause: message,
        actionRequired,
        before: redactNotificationValue(structuredFailure?.before ?? null),
        after: redactNotificationValue(structuredFailure?.after ?? null),
        execution,
        fingerprints: {
          revisionId: null,
          evidenceFingerprint: null,
          failureFingerprint: id,
        },
      },
    ],
  };
}

function escapeWorkflowCommandMessage(value: unknown) {
  return String(value)
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

const notificationTitles: Record<string, string> = {
  id_fuente_duplicado: "IDs de Calendar duplicados",
  url_evento_duplicada: "URLs duplicadas de eventos",
  fuente_inaccesible: "No se pudo leer la fuente del calendario",
  parser_o_fuente_invalida:
    "La fuente del calendario tiene un formato invalido",
  desaparicion_masiva: "Desaparicion inusual de eventos del calendario",
  cuota_drive_bloqueada: "Ejecución bloqueada por cuota de Drive",
  carpeta_drive_fallida: "Fallo al preparar carpeta de Drive",
  carpeta_drive_vinculada: "Carpeta de Drive vinculada",
  galeria_drive_conservada: "Galería de Drive conservada",
  galeria_drive_actualizada: "Se retiraron fotos de una galería de Drive",
  verificacion_fallida: "Fallo una verificacion de la publicacion",
};

function notificationTitle(kind: string) {
  return notificationTitles[kind] ?? "Alerta operativa del calendario";
}

function notificationIdentity(notification: Notification) {
  const identity = notification.identity ?? {};
  return identity.slug ?? identity.sourceId ?? "no aplica";
}

function formatWorkflowWarning(notification: Notification) {
  const folderName = (notification.after as { folderName?: string } | null)
    ?.folderName;
  return `${notificationTitle(notification.kind)}. Afectado: ${notificationIdentity(notification)}. ${folderName ? `Carpeta: ${folderName}. ` : ""}${notification.cause} ${notification.actionRequired}`;
}

export function getCalendarNotificationWarnings(
  notificationReport: NotificationReport,
) {
  return (notificationReport?.notifications ?? []).map(
    (notification) =>
      `::${["carpeta_drive_fallida", "cuota_drive_bloqueada"].includes(notification.kind) ? "error" : notification.kind === "carpeta_drive_vinculada" ? "notice" : "warning"} title=${escapeWorkflowCommandMessage(`Calendario: ${notificationTitle(notification.kind)}`)}::${escapeWorkflowCommandMessage(formatWorkflowWarning(notification))}`,
  );
}

function serializeProperty(name: string, value: unknown, isLast: boolean) {
  return `    ${name}: ${JSON.stringify(value)}${isLast ? "" : ","}`;
}

function serializeCalendarEvent(event: RegistryEvent) {
  const entries = (
    [
      ["id", event.slug],
      ["aliases", event.aliases],
      ["archiveEligibleAt", event.archiveEligibleAt],
      ["sourceUpdatedAt", event.sourceUpdatedAt],
      ["title", event.title],
      ["date", event.date],
      ["endDate", event.endDate],
      ["startTime", event.startTime],
      ["endTime", event.endTime],
      ["location", event.location],
      ["locationName", event.locationName],
      ["summary", event.summary],
      ["external", event.external],
      ["eventType", event.eventType],
      ["organizer", event.organizer],
      ["infoUrl", event.infoUrl],
      ["timeZone", event.timeZone],
    ] as [string, unknown][]
  ).filter(
    ([, value]) =>
      value !== undefined && (!Array.isArray(value) || value.length),
  );
  return [
    "  {",
    ...entries.map(([name, value], index) =>
      serializeProperty(name, value, index === entries.length - 1),
    ),
    "  }",
  ].join("\n");
}

export function serializeCalendarEvents(events: RegistryEvent[]) {
  return `import type { CalendarEvent } from "../types";

// Auto-generated from Google Calendar. Do not edit manually.
export const CALENDAR_EVENTS: CalendarEvent[] = [
${events
  .filter(
    (event) => event.editorialState !== "eliminado" && event.inactive !== true,
  )
  .map(serializeCalendarEvent)
  .join(",\n")}
];
`;
}

export async function readCalendarSource(source: string) {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(
        `Calendar request failed: ${response.status} ${response.statusText}`,
      );
    }
    return response.text();
  }
  return readFile(path.resolve(repoRoot, source), "utf8");
}

async function readRegistry(registryPath: string): Promise<Registry> {
  try {
    const registry = JSON.parse(await readFile(registryPath, "utf8"));
    if (
      ![2, 3, 4].includes(registry.version) ||
      !Array.isArray(registry.events)
    ) {
      throw new Error("Unsupported calendar event registry.");
    }
    return registry;
  } catch (caught) {
    const error = caught as CalendarError;

    if (error?.code === "ENOENT") return { version: 3, events: [] };
    throw error;
  }
}

export async function applyEditorialDecisionToFiles({
  registryPath = defaultRegistryPath,
  outputPath = defaultOutputPath,
  decision,
}: {
  registryPath?: string;
  outputPath?: string;
  decision: Decision;
}) {
  const registry = await readRegistry(registryPath);
  const updatedRegistry = applyEditorialDecision(registry, decision);
  await writeAtomically([
    [registryPath, `${JSON.stringify(updatedRegistry, null, 2)}\n`],
    [outputPath, serializeCalendarEvents(updatedRegistry.events)],
  ]);
  return updatedRegistry;
}

export async function writeAtomically(files: [string, string][]) {
  const temporaryFiles = [];
  const backupFiles = [];
  const publishedFiles = [];
  try {
    for (const [filePath, contents] of files) {
      await mkdir(path.dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.${process.pid}.tmp`;
      await writeFile(temporaryPath, contents, "utf8");
      temporaryFiles.push([temporaryPath, filePath]);
    }
    for (const [, filePath] of temporaryFiles) {
      const backupPath = `${filePath}.${process.pid}.backup`;
      try {
        await rename(filePath, backupPath);
        backupFiles.push([backupPath, filePath]);
      } catch (caught) {
        const error = caught as CalendarError;

        if (error?.code !== "ENOENT") throw error;
      }
    }
    for (const [temporaryPath, filePath] of temporaryFiles) {
      await rename(temporaryPath, filePath);
      publishedFiles.push(filePath);
    }
    await Promise.allSettled(
      backupFiles.map(([backupPath]) => unlink(backupPath)),
    );
  } catch (caught) {
    const error = caught as CalendarError;

    await Promise.allSettled(
      temporaryFiles.map(([temporaryPath]) => unlink(temporaryPath)),
    );
    await Promise.allSettled(
      publishedFiles.map((filePath) => unlink(filePath)),
    );
    await Promise.allSettled(
      backupFiles.map(([backupPath, filePath]) => rename(backupPath, filePath)),
    );
    throw error;
  }
}

async function cleanupCalendarStages(
  stagedPaths: string[],
  synchronizationError: unknown,
) {
  // Wait for every removal, even when an invalid parent rejects early on Linux.
  const cleanupResults = await Promise.allSettled(
    stagedPaths.map((staged) => rm(staged, { recursive: true, force: true })),
  );
  const cleanupErrors = cleanupResults.flatMap((result) => {
    if (result.status === "fulfilled") return [];
    const error = result.reason as NodeJS.ErrnoException;
    // An absent file or a non-directory parent means no stage exists here.
    return error.code === "ENOENT" || error.code === "ENOTDIR"
      ? []
      : [result.reason];
  });
  if (cleanupErrors.length) {
    throw new AggregateError(
      synchronizationError === undefined
        ? cleanupErrors
        : [synchronizationError, ...cleanupErrors],
      "Failed to clean up calendar synchronization stages",
      { cause: synchronizationError },
    );
  }
}

async function stageTextFile(filePath: string, contents: string) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const staged = `${filePath}.${process.pid}.stage`;
  await writeFile(staged, contents, "utf8");
  return { target: filePath, staged };
}

function escapeActionText(value: unknown) {
  return [...String(value)]
    .map((character) => {
      const codePoint = character.codePointAt(0)!;
      return codePoint <= 31 || codePoint === 127 ? " " : character;
    })
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_{[\]}()#+.!|~-])/g, "\\$1");
}

function escapeSummaryHtml(value: unknown) {
  return [...String(value ?? "")]
    .map((character) => {
      const codePoint = character.codePointAt(0)!;
      return codePoint <= 31 || codePoint === 127 ? " " : character;
    })
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\|/g, "&#124;")
    .replace(/\[/g, "&#91;")
    .replace(/\]/g, "&#93;")
    .replace(/\*/g, "&#42;");
}

function escapeDiagnosticJson(value: unknown) {
  return JSON.stringify(value, null, 2)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function summaryInlineCode(value: unknown) {
  return `\`${escapeSummaryHtml(value).replace(/`/g, "'")}\``;
}

function formatNotificationComparison(notification: Notification) {
  const fields = [
    ["ID de origen", "sourceId"],
    ["Titulo", "title"],
    ["Fecha", "date"],
    ["URL canonica", "slug"],
    ["Tipo de coincidencia", "matchedAs"],
  ].filter(
    ([, field]) =>
      (notification.before as Record<string, unknown> | null)?.[field] ||
      (notification.after as Record<string, unknown> | null)?.[field],
  );
  if (!fields.length) return [];
  return [
    "**Registros comparados**",
    "",
    "| Campo | Registro anterior | Registro actual |",
    "| --- | --- | --- |",
    ...fields.map(
      ([label, field]) =>
        `| ${label} | ${escapeSummaryHtml((notification.before as Record<string, unknown> | null)?.[field] ?? "sin dato")} | ${escapeSummaryHtml((notification.after as Record<string, unknown> | null)?.[field] ?? "sin dato")} |`,
    ),
    "",
  ];
}

function formatNotificationDiagnostic(notification: Notification) {
  const diagnostic = {
    kind: notification.kind,
    identity: notification.identity,
    temporality: notification.temporality,
    cause: notification.cause,
    actionRequired: notification.actionRequired,
    execution: notification.execution,
    before: notification.before,
    after: notification.after,
    fingerprint: notification.id,
  };
  return [
    "<details>",
    "<summary>Detalles tecnicos para diagnostico automatico (JSON redactado)</summary>",
    "",
    `<pre><code>${escapeDiagnosticJson(diagnostic)}</code></pre>`,
    "</details>",
    "",
  ];
}

function formatNotificationSummary(notification: Notification, index: number) {
  const execution = notification.execution ?? {};
  return [
    `### ${index + 1}. ${notificationTitle(notification.kind)}`,
    "",
    `**Elemento afectado:** ${summaryInlineCode(notificationIdentity(notification))}`,
    `**Cuando ocurrio:** ${escapeSummaryHtml(notification.temporality ?? "ejecucion actual")}`,
    `**Causa:** ${escapeSummaryHtml(notification.cause)}`,
    `**Accion requerida:** ${escapeSummaryHtml(notification.actionRequired)}`,
    `**Ejecucion:** ${escapeSummaryHtml(execution.origin ?? "desconocida")} · run ${summaryInlineCode(execution.runId ?? "sin identificador")} · intento ${escapeSummaryHtml(execution.attempt ?? "sin dato")} · ${escapeSummaryHtml(execution.trigger ?? "origen no indicado")}`,
    "",
    ...formatNotificationComparison(notification),
    ...formatNotificationDiagnostic(notification),
  ];
}

export async function writeHistoricalChangesReport(
  report: HistoricalReport,
  reportPath: string | undefined,
) {
  if (!reportPath) return;
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function writeCalendarNotificationsReport(
  report: NotificationReport,
  reportPath: string | undefined,
) {
  if (!reportPath) return;
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function writeActionSummary(
  warnings: string[],
  eventCount: number,
  historicalReport: HistoricalReport | undefined,
  summaryPath: string | undefined = process.env.GITHUB_STEP_SUMMARY,
  operationalCounts: Record<string, number> = {},
) {
  if (!summaryPath) return;
  const historicalChanges = historicalReport?.historicalChanges ?? [];
  const galleryChanges = historicalReport?.galleryChanges ?? [];
  const lines = [
    "## Calendar synchronization",
    "",
    `Published events: ${eventCount}`,
    `Operational warnings: ${warnings.length}`,
    `Historical events requiring confirmation: ${historicalChanges.length}`,
    `Gallery states requiring attention: ${galleryChanges.length}`,
    `Events in preparation: ${operationalCounts.preparation ?? 0}`,
    `Archived events: ${operationalCounts.archived ?? 0}`,
    `Event types inferred from titles: ${operationalCounts.inferredTypes ?? 0}`,
    `Galleries imported this run: ${operationalCounts.importedGalleries ?? 0}`,
    `Frozen galleries: ${operationalCounts.frozenGalleries ?? 0}`,
    `Drive changes detected: ${operationalCounts.driveChanges ?? 0}`,
    `English translations valid: ${operationalCounts.validTranslations ?? 0}`,
    `English translations missing: ${operationalCounts.missingTranslations ?? 0}`,
    `English translations stale: ${operationalCounts.staleTranslations ?? 0}`,
    "",
    "### Operational warnings",
    "",
    ...(warnings.length
      ? warnings.map((warning) => `- ${escapeActionText(warning)}`)
      : ["None."]),
    "",
    "### Historical changes requiring confirmation",
    "",
    ...(historicalChanges.length
      ? historicalChanges.flatMap((event) => [
          `#### ${escapeActionText(event.publicIdentity.title)} (${escapeActionText(event.publicIdentity.date)})`,
          "",
          `Internal identity: \`${escapeActionText(event.sourceId)}\``,
          `Public identity: \`${escapeActionText(event.publicIdentity.slug)}\``,
          "",
          ...event.differences.map(
            (difference) =>
              `- ${escapeActionText(difference.field)}: ${escapeActionText(difference.type)}`,
          ),
          "",
        ])
      : ["None."]),
    "",
    "### Gallery states requiring attention",
    "",
    ...(galleryChanges.length
      ? galleryChanges.map(
          (change) =>
            `- ${escapeActionText(change.slug)}: ${escapeActionText(change.status)} (${escapeActionText(change.reason)})`,
        )
      : ["None."]),
    "",
  ];
  await appendFile(summaryPath, lines.join("\n"), "utf8");
}

export async function writeCalendarNotificationsSummary(
  notificationReport: NotificationReport,
  summaryPath: string | undefined = process.env.GITHUB_STEP_SUMMARY,
) {
  if (!summaryPath) return;
  const notifications = notificationReport?.notifications ?? [];
  const lines = [
    "## Alertas operativas del calendario",
    "",
    `${notifications.length} alerta(s) requiere(n) atencion.`,
    "",
    ...(notifications.length
      ? notifications.flatMap(formatNotificationSummary)
      : ["None.", ""]),
  ];
  await appendFile(summaryPath, lines.join("\n"), "utf8");
}

export async function synchronizeCalendar({
  source,
  outputPath = defaultOutputPath,
  registryPath = defaultRegistryPath,
  now = new Date(),
  galleryOptions,
  drive,
}: SyncOptions = {}) {
  if (!source) {
    throw new Error(
      "Missing CALENDAR_ICS_URL. Add it as a GitHub Actions secret or pass an ICS URL/file path as the first argument.",
    );
  }

  const icsText = await readCalendarSource(source);
  const warnings: string[] = [];
  const icsEvents = parseVEvents(icsText);
  const previousRegistry = await readRegistry(registryPath);
  const previousBySourceId = new Map(
    previousRegistry.events.map((event) => [event.sourceId, event]),
  );
  const publishedDatesBySourceId = new Map(
    previousRegistry.events.map(({ sourceId, date }) => [sourceId, date]),
  );
  const parsed = icsEvents
    .map((properties) =>
      parseCalendarEvent(properties, warnings, publishedDatesBySourceId),
    )
    .filter((value): value is NonNullable<typeof value> => Boolean(value));
  assertSafeCalendarInput(previousRegistry, parsed, warnings);
  const currentBySourceId = new Map(
    parsed.map((event) => [event.sourceId, event]),
  );
  const historicalReport = redactReportSecrets(
    detectHistoricalChanges(previousRegistry, parsed, now),
    [source, process.env.CALENDAR_ICS_URL],
  );
  historicalReport.galleryChanges = [];
  let registry = mergeRegistry(previousRegistry, parsed, now, warnings);

  const legacyGalleryEvents = () =>
    registry.events
      .filter((event) => event.syncPolicy !== "manual")
      .map((event) => {
        const lastEventDate =
          event.endDate && !event.startTime && !event.endTime
            ? addCalendarDays(event.endDate, -1)
            : (event.endDate ?? event.date);
        const firstCheckAt = calculateGalleryCheckAt(
          lastEventDate,
          event.timeZone,
        );
        if (firstCheckAt.getTime() > now.getTime()) return undefined;
        const deadlineAt = calculateGalleryDeadlineAt(
          lastEventDate,
          event.timeZone,
        );
        return {
          slug: event.slug,
          title: event.title,
          date: event.date,
          albumUrl: getPrivateAlbumUrl(currentBySourceId.get(event.sourceId)),
          galleryCheckPhase:
            deadlineAt.getTime() <= now.getTime() ? "final" : "first",
        };
      })
      .filter((value): value is NonNullable<typeof value> => Boolean(value));
  const driveNotices: Notification[] = [];
  function notifyDrive(
    event: RegistryEvent,
    kind: string,
    name: string,
    cause: string,
    actionRequired: string,
  ) {
    const category = getEventFolderDetails(event).category;
    driveNotices.push({
      id: hash(JSON.stringify([event.sourceId, kind, name, cause])),
      kind,
      identity: getEventIdentity(event),
      temporality: isArchiveEligible(event, now) ? "pasado" : "futuro",
      cause: redactNotificationValue(cause),
      actionRequired,
      before: null,
      after: { folderName: name, category },
      execution: getNotificationExecution(),
      fingerprints: {},
    });
  }

  const managedEvents: GalleryEvent[] = [];
  if (drive) {
    for (const event of registry.events) {
      if (event.inactive || event.editorialState === "eliminado") continue;
      const previous = previousBySourceId.get(event.sourceId);
      const past = isPastEvent({ ...event, id: event.slug }, now);
      const existingId =
        drive.existingFolders?.[event.sourceId] ??
        getDriveFolderId(
          getPrivateAlbumUrl(currentBySourceId.get(event.sourceId)),
        );
      if (previous && past && !event.driveGallery && !existingId) continue;
      event.driveGallery ??= "pending";
      const { category, name } = getEventFolderDetails(event);
      try {
        const { folder, linked } = await drive.prepareFolder(
          event.sourceId,
          category,
          name,
          existingId,
        );
        if (linked || event.driveGallery === "pending")
          notifyDrive(
            event,
            "carpeta_drive_vinculada",
            folder.name,
            "Carpeta disponible para el material del evento.",
            "Cargar el material en la carpeta indicada.",
          );
        event.driveGallery = "linked";
        managedEvents.push({
          slug: event.slug,
          title: event.title,
          date: event.date,
          albumUrl: `https://drive.google.com/drive/folders/${folder.id}`,
          drive: {
            past,
            folderName: folder.name,
            previousSlug: previous?.slug,
          },
        });
      } catch (error) {
        if (error instanceof DriveQuotaError) throw error;
        notifyDrive(
          event,
          "carpeta_drive_fallida",
          name,
          (error as Error).message,
          "La publicación del evento continúa. Revisar el acceso y reintentar en la siguiente sincronización.",
        );
      }
    }
  }
  const galleryEvents = drive ? managedEvents : legacyGalleryEvents();
  let galleryResult;
  let synchronizationError: unknown;
  try {
    if (galleryEvents.length || galleryOptions?.force) {
      galleryResult = await synchronizeEventGalleries({
        events: galleryEvents,
        ...galleryOptions,
        ...(drive
          ? {
              listFolder: (url: string) =>
                drive.listImages(getDriveFolderId(url)!),
              downloadFile: (file) =>
                downloadDriveFile(file, drive.fetchMedia, true),
            }
          : {}),
        deferPublish: true,
      });
      warnings.push(...galleryResult.warnings);
      historicalReport.galleryChanges = galleryResult.alarms;
      const eventsBySlug = new Map(
        registry.events.map((event) => [event.slug, event]),
      );
      for (const change of galleryResult.photoChanges) {
        notifyDrive(
          eventsBySlug.get(change.slug)!,
          "galeria_drive_actualizada",
          change.folderName,
          `Fotos retiradas: ${change.removed}. Fotos agregadas: ${change.added}.`,
          "Revisar la galería si la modificación fue inesperada.",
        );
      }
      for (const alarm of galleryResult.alarms) {
        if (!alarm.folderName) continue;
        const event = eventsBySlug.get(alarm.slug)!;
        notifyDrive(
          event,
          "galeria_drive_conservada",
          alarm.folderName,
          alarm.reason === "carpeta_vacia"
            ? "La carpeta quedó vacía. Se conservó la galería publicada."
            : alarm.reason,
          "Revisar el material disponible en Drive.",
        );
      }
    }

    const notificationReport = createCalendarNotifications(registry);
    notificationReport.notifications.push(...driveNotices);
    const notificationReportPath =
      process.env.CALENDAR_NOTIFICATIONS_REPORT_PATH;
    if (notificationReportPath) {
      await writeCalendarNotificationsReport(
        notificationReport,
        notificationReportPath,
      );
      registry = recordCalendarNotifications(registry, notificationReport);
    }

    await resolveCalendarMapLocations(registry.events, previousRegistry.events);
    const calendarPublication = [
      await stageTextFile(
        registryPath,
        `${JSON.stringify(registry, null, 2)}\n`,
      ),
      await stageTextFile(outputPath, serializeCalendarEvents(registry.events)),
    ];
    await replaceTransaction([
      ...(galleryResult?.publication ?? []),
      ...calendarPublication,
    ]);
    await writeHistoricalChangesReport(
      historicalReport,
      process.env.HISTORICAL_CHANGES_REPORT_PATH,
    );
    return {
      registry,
      galleryResult,
      warnings,
      historicalReport,
      notificationReport,
    };
  } catch (error) {
    synchronizationError = error;
    throw error;
  } finally {
    await cleanupCalendarStages(
      [
        ...(galleryResult?.publication ?? []).map(({ staged }) => staged),
        `${registryPath}.${process.pid}.stage`,
        `${outputPath}.${process.pid}.stage`,
      ],
      synchronizationError,
    );
  }
}

async function main() {
  const source = process.env.CALENDAR_ICS_URL ?? process.argv[2];
  const driveConfig = process.env.CALENDAR_DRIVE_CONFIG;
  let drive;
  if (driveConfig) {
    let config;
    try {
      config = JSON.parse(driveConfig);
    } catch {
      throw new DriveQuotaError(
        "CALENDAR_DRIVE_CONFIG no contiene un JSON válido.",
        {
          configuracion: "CALENDAR_DRIVE_CONFIG",
        },
      );
    }
    drive = createCalendarDrive(config);
  }
  const result = await synchronizeCalendar({
    source,
    drive,
    outputPath: process.env.CALENDAR_OUTPUT_PATH ?? defaultOutputPath,
    registryPath: process.env.CALENDAR_REGISTRY_PATH ?? defaultRegistryPath,
  });
  console.log(
    `Synced ${result.registry.events.length} event(s) with ${result.warnings.length} warning(s).`,
  );
  const translationCounts = getTranslationPublicationCounts(
    result.registry.events,
  );
  const actionWarnings = [...result.warnings];
  if (result.historicalReport.historicalChanges.length) {
    console.log(
      `::warning title=Historical calendar changes::${result.historicalReport.historicalChanges.length} historical event(s) require confirmation.`,
    );
  }
  for (const message of getCalendarNotificationWarnings({
    ...result.notificationReport,
    notifications: result.notificationReport.notifications.filter(
      ({ after }) =>
        typeof after === "object" && after !== null && "folderName" in after,
    ),
  }))
    console.log(message);
  await writeCalendarNotificationsSummary(result.notificationReport);
  await writeActionSummary(
    actionWarnings,
    result.registry.events.length,
    result.historicalReport,
    process.env.GITHUB_STEP_SUMMARY,
    {
      preparation: result.registry.events.filter((event) => !event.historical)
        .length,
      archived: result.registry.events.filter((event) => event.historical)
        .length,
      inferredTypes: result.registry.events.length,
      importedGalleries: result.galleryResult?.importedCount ?? 0,
      frozenGalleries: Object.keys(result.galleryResult?.state.galleries ?? {})
        .length,
      driveChanges: result.historicalReport.galleryChanges!.filter(
        (change) => change.status === "galeria_congelada_cambio_detectado",
      ).length,
      validTranslations: translationCounts.valid,
      missingTranslations: translationCounts.missing,
      staleTranslations: translationCounts.stale,
    },
  );
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main().catch(async (error) => {
    const notificationReport = createCalendarFailureNotification(error);
    for (const warning of getCalendarNotificationWarnings(notificationReport)) {
      console.log(warning);
    }
    await writeCalendarNotificationsReport(
      notificationReport,
      process.env.CALENDAR_NOTIFICATIONS_REPORT_PATH,
    );
    await writeCalendarNotificationsSummary(notificationReport);
    console.error(error);
    process.exitCode = 1;
  });
}
