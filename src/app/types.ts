export interface GalleryImage {
  id: number;
  src: string;
  srcSet?: string;
  sizes?: string;
  featuredSrc?: string;
  featuredSrcSet?: string;
  featuredWidth?: number;
  featuredHeight?: number;
  width: number;
  height: number;
  thumbnailSrc: string;
  thumbnailSrcSet?: string;
  thumbnailWidth: number;
  thumbnailHeight: number;
  disableObjectPosition?: boolean;
  objectPosition?: string;
  mobileObjectPosition?: string;
  title: string;
  alt: string;
  tag: string;
  description?: string;
}

type CalendarEventType = "torneo" | "examen" | "seminario" | "evento";

type LegacyCalendarEventType =
  | "Examen"
  | "Torneo"
  | "Seminario"
  | "Entrenamiento especial"
  | "Actividad federativa";

export interface CalendarEvent {
  id: string;
  /** Previous slugs retained as vanity URLs that redirect to the current URL. */
  aliases?: string[];
  archiveEligibleAt?: string;
  sourceUpdatedAt?: string;
  title: string;
  date: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  locationName?: string;
  summary?: string;
  /** External announcement; independent of the visible description. */
  external?: boolean;
  eventType?: CalendarEventType;
  type?: LegacyCalendarEventType;
  organizer?: string;
  infoUrl?: string;
  ctaLabel?: string;
  timeZone?: string;
}

export type IconKey =
  "mail" | "phone" | "mapPin" | "instagram" | "facebook" | "globe";

export interface InfoItem {
  icon: IconKey;
  label: string;
  labelTranslationKey?: "email" | "phone";
  value: string;
  valueTranslationKey?: "viewLocation";
  href: string;
}

export interface ScheduleSlot {
  location: string;
  days: string;
  hours: string;
}

export interface DojoData {
  title: string;
  info: InfoItem[];
  schedule: ScheduleSlot[];
}
