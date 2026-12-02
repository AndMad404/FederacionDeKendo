import { createContext, useContext } from "react";
import {
  EVENT_PATHS,
  findEventByPathname,
  getEventPath,
  getEventPhotoFromPath,
  getEventPhotoPath,
  getEventSlugFromPath,
} from "../utils/eventRoutes";
import { hasDistinctEventTranslation } from "../utils/localizedEvents";

export type Language = "es" | "en";

const ENGLISH_PREFIX = "/en";

export function getLanguageFromPathname(pathname: string): Language {
  return pathname === ENGLISH_PREFIX ||
    pathname.startsWith(`${ENGLISH_PREFIX}/`)
    ? "en"
    : "es";
}

const STATIC_ROUTE_PAIRS = [
  ["/", "/en/"],
  ["/galeria/", "/en/gallery/"],
  ["/afiliados/", "/en/affiliates/"],
] as const;

function normalizePathname(pathname: string) {
  if (pathname === "/") return pathname;
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

export function getLocalizedPath(pathname: string, language: Language) {
  const normalized = normalizePathname(pathname);
  const photo = getEventPhotoFromPath(normalized);
  if (photo) {
    return getEventPhotoPath(
      photo.event.id,
      photo.shareId,
      language === "en" && hasDistinctEventTranslation(photo.event)
        ? "en"
        : "es",
    );
  }
  if (
    normalized === EVENT_PATHS.es.current ||
    normalized === EVENT_PATHS.en.current
  )
    return EVENT_PATHS.es.current;
  if (
    [EVENT_PATHS.es.archived, EVENT_PATHS.en.archived].some(
      (prefix) =>
        normalized.startsWith(prefix) &&
        /^(?:$|(?:pagina|page)\/\d+\/$)/.test(normalized.slice(prefix.length)),
    )
  )
    return EVENT_PATHS.es.archived;

  for (const [spanishPath, englishPath] of STATIC_ROUTE_PAIRS) {
    if (normalized === spanishPath || normalized === englishPath) {
      return language === "en" ? englishPath : spanishPath;
    }
  }

  const spanishArchivedEvent = getEventSlugFromPath(
    normalized,
    EVENT_PATHS.es.archived,
  );
  if (spanishArchivedEvent) {
    if (language === "es") return normalized;
    const event = findEventByPathname(normalized);
    return event && hasDistinctEventTranslation(event)
      ? getEventPath(event, "en")
      : EVENT_PATHS.es.archived;
  }

  const englishArchivedEvent = getEventSlugFromPath(
    normalized,
    EVENT_PATHS.en.archived,
  );
  if (englishArchivedEvent) {
    if (language === "en") return normalized;
    const event = findEventByPathname(normalized);
    return event ? getEventPath(event, "es") : "/";
  }

  const spanishEvent = getEventSlugFromPath(normalized, EVENT_PATHS.es.current);
  if (spanishEvent) {
    if (language === "es") return normalized;
    const event = findEventByPathname(normalized);
    return event && hasDistinctEventTranslation(event)
      ? getEventPath(event, "en")
      : EVENT_PATHS.es.current;
  }

  const englishEvent = getEventSlugFromPath(normalized, EVENT_PATHS.en.current);
  if (englishEvent && englishEvent !== "past") {
    return language === "es"
      ? `${EVENT_PATHS.es.current}${englishEvent}/`
      : normalized;
  }

  return language === "en" ? "/en/" : "/";
}

export function isLanguageSwitch(
  previousPathname: string,
  nextPathname: string,
) {
  const nextLanguage = getLanguageFromPathname(nextPathname);
  return (
    getLanguageFromPathname(previousPathname) !== nextLanguage &&
    getLocalizedPath(previousPathname, nextLanguage) ===
      normalizePathname(nextPathname)
  );
}

export const COPY = {
  es: {
    nav: {
      label: "Navegación principal",
      homeLabel: "Ir al inicio",
      open: "Abrir menú",
      close: "Cerrar menú",
      language: "Idioma",
      switchToSpanish: "Ver sitio en español",
      switchToEnglish: "View site in English",
      calendarMenu: "Opciones del calendario",
      upcomingEvents: "Próximos eventos",
      pastEvents: "Eventos Pasados",
      links: [
        { id: "home", path: "/", label: "Inicio" },
        { id: "calendar", path: EVENT_PATHS.es.current, label: "Calendario" },
        { id: "gallery", path: "/galeria/", label: "Galería" },
        { id: "affiliates", path: "/afiliados/", label: "Afiliados" },
      ],
    },
    shell: {
      skip: "Saltar al contenido principal",
      loading: "Cargando contenido…",
    },
    home: {
      title: "Federación de Asociaciones de Kendo en Costa Rica",
      lead: "Promovemos el kendo en Costa Rica a través de torneos e intercambios culturales.",
      description:
        "Consulta los horarios de nuestros dojos afiliados, contacta con ellos o explora nuestros eventos de kendo.",
      dojos: "Encuentra un dojo",
      events: "Calendario de Eventos",
      upcoming: "Calendario de Próximos Eventos",
      heroAlt:
        "Grupo de practicantes de kendo reunidos después de una actividad",
    },
    footer: {
      purposeTitle: "Propósito del",
      purpose:
        "El concepto del Kendo es disciplinar el carácter humano a través de la aplicación de los principios de la Katana.",
      contacts: "Contactos de la Federación",
      copyright: "© 2026 Federación de Asociaciones de Kendo.",
      rights: "Todos los derechos reservados.",
    },
    common: {
      rangeSeparator: "al",
      place: "Lugar",
      opensMaps: "Abre Google Maps en una pestaña nueva.",
      toBeConfirmed: "Ubicación pendiente de confirmar",
      informationPending: "Información pendiente de confirmar.",
      eventDetails: "Detalles del evento",
      linkCopied: "Enlace copiado",
      shareEvent: "Compartir evento",
      sharePhoto: "Compartir foto",
      shareOnDevice: "Compartir enlace",
      copyLink: "Copiar enlace",
      downloadPhoto: "Descargar foto",
      chooseInstagram: "Elegir Instagram en el dispositivo",
      downloadInstagramPhoto: "Descargar JPG para Instagram",
      preparingPhoto: "Preparando la foto…",
      instagramPostInstructions:
        "Elige Instagram y selecciona Publicación. También puedes descargar la imagen y subirla desde Instagram.",
      openInstagram: "Abrir Instagram",
      shareError: "No se pudo completar la acción.",
      closeShare: "Cerrar opciones para compartir",
    },
    calendar: {
      title: "Calendario de Eventos",
      upcomingLabel: "Próximos eventos",
      description: "Torneos, exámenes y actividades de kendo.",
      empty: "No hay próximos eventos publicados.",
      pastEvents: "Ver mas Eventos Pasados",
      copiedAnnouncement: "Enlace del evento copiado al portapapeles.",
      navigation: "Navegación del calendario",
      previousMonth: "Ver mes anterior",
      previousPair: "Ver los dos meses anteriores",
      nextMonth: "Ver mes siguiente",
      nextPair: "Ver los dos meses siguientes",
      page: "Página",
      of: "de",
      eventPagination: "Paginación de eventos de",
      previousEvents: "Ver eventos anteriores del mes",
      nextEvents: "Ver más eventos del mes",
      viewDetailsLabel: "Ver detalles del evento",
      openLocationLabel: "Abrir ubicación de",
      mapsPreposition: "en",
      viewLocation: "Ver ubicación",
      copiedLabel: "Enlace de",
      copiedLabelSuffix: "copiado",
      shareLabel: "Compartir",
      shareLabelSuffix: "por WhatsApp o copiar enlace",
    },
    affiliates: {
      title: "Dojos afiliados",
      description: "Encuentra dónde practicar kendo.",
      pagination: "Paginación de dojos afiliados",
      previousPage: "Página anterior de dojos",
      nextPage: "Página siguiente de dojos",
      of: "de",
    },
    gallery: {
      title: "Galería de kendo",
      openDetails: "Abrir detalles",
      openDetailsInGallery: "Abrir detalles en la galería",
      close: "Cerrar galería",
      previousImage: "Imagen anterior",
      nextImage: "Imagen siguiente",
      viewImage: "Ver imagen:",
      thumbnails: "Miniaturas de galería",
    },
    event: {
      defaultType: "Actividad de kendo",
      external: "Evento externo",
      officialImage: "Imagen oficial del evento",
      officialFlyer: "Flyer oficial del",
      openImage: "Abrir",
      enlargeFlyer: "Ampliar flyer",
      photograph: "Fotografía",
      eventPhotos: "Fotografías del evento",
      openPhoto: "Abrir fotografía",
      previousImage: "Fotografía anterior",
      nextImage: "Fotografía siguiente",
      selectImage: "Seleccionar fotografía",
      completed: "Actividad finalizada",
      scheduled: "Actividad programada",
      date: "Fecha",
      time: "Horario",
      timeZone: "Zona horaria",
      location: "Ubicación",
      description: "Descripción",
      backToCalendar: "Volver al calendario",
      viewArchive: "Eventos Pasados",
      directions: "Cómo llegar",
      viewDetailsLabel: "Consultar detalles del evento",
      addToCalendar: "Añade a tu calendario",
      publicAccessLabel: "Acceso al público:",
      publicAccess: "Gratuito.",
      participantNoticeLabel: "Para participantes:",
      participantNotice:
        "Para conocer los requisitos, la inscripción y el reglamento, comuníquese con la organización.",
      externalAudienceNoticeLabel: "Costo y participación:",
      externalAudienceNotice:
        "Consulte la convocatoria oficial o comuníquese con la organización del evento para conocer precios, requisitos e inscripción.",
    },
    archive: {
      title: "Eventos pasados",
      description: "Archivo histórico de actividades publicadas.",
      upcomingEvents: "Calendario de Próximos Eventos",
      empty: "Todavía no hay eventos en el archivo.",
      viewEvent: "Detalles del evento",
      pagination: "Paginación del archivo",
      previous: "Anterior",
      next: "Siguiente",
      page: "Página",
      of: "de",
      year: "Año",
      allYears: "Todos los años",
      type: "Categorías",
      allTypes: "Todas las categorías",
      eventType: "Tipo de evento",
      all: "Todos",
      types: {
        torneo: "Torneo",
        examen: "Examen",
        seminario: "Seminario",
        evento: "Evento",
      },
    },
    notFound: {
      title: "Página no encontrada",
      description:
        "La página que buscas no existe o fue movida. Puedes continuar desde alguna de estas secciones.",
    },
  },
  en: {
    nav: {
      label: "Main navigation",
      homeLabel: "Go to home page",
      open: "Open menu",
      close: "Close menu",
      language: "Language",
      switchToSpanish: "Ver sitio en español",
      switchToEnglish: "View site in English",
      calendarMenu: "Calendar options",
      upcomingEvents: "Upcoming events",
      pastEvents: "View More Past Events",
      links: [
        { id: "home", path: "/en/", label: "Home" },
        { id: "calendar", path: EVENT_PATHS.es.current, label: "Calendar" },
        { id: "gallery", path: "/en/gallery/", label: "Gallery" },
        { id: "affiliates", path: "/en/affiliates/", label: "Affiliates" },
      ],
    },
    shell: {
      skip: "Skip to main content",
      loading: "Loading content…",
    },
    home: {
      title: "Federation of Kendo Associations in Costa Rica",
      lead: "We promote kendo in Costa Rica through tournaments and cultural exchanges.",
      description:
        "Check schedules for our affiliated dojos, get in touch with them, or explore our kendo events.",
      dojos: "Find a dojo",
      events: "Upcoming Events Calendar",
      upcoming: "Upcoming Events Calendar",
      heroAlt: "Group of kendo practitioners gathered after an activity",
    },
    footer: {
      purposeTitle: "The purpose of",
      purpose:
        "The concept of Kendo is to discipline the human character through the application of the principles of the Katana.",
      contacts: "Federation contact",
      copyright: "© 2026 Federation of Kendo Associations.",
      rights: "All rights reserved.",
    },
    common: {
      rangeSeparator: "to",
      place: "Place",
      opensMaps: "Opens Google Maps in a new tab.",
      toBeConfirmed: "Location to be confirmed",
      informationPending: "Information to be confirmed.",
      eventDetails: "Event details",
      linkCopied: "Link copied",
      shareEvent: "Share event",
      sharePhoto: "Share photo",
      shareOnDevice: "Share link",
      copyLink: "Copy link",
      downloadPhoto: "Download photo",
      chooseInstagram: "Choose Instagram on your device",
      downloadInstagramPhoto: "Download JPG for Instagram",
      preparingPhoto: "Preparing the photo…",
      instagramPostInstructions:
        "Choose Instagram and select Post. You can also download the image and upload it from Instagram.",
      openInstagram: "Open Instagram",
      shareError: "The action could not be completed.",
      closeShare: "Close sharing options",
    },
    calendar: {
      title: "Upcoming Events Calendar",
      upcomingLabel: "Upcoming events",
      description: "Kendo tournaments, examinations, and activities.",
      empty: "There are no upcoming published events.",
      pastEvents: "View More Past Events",
      copiedAnnouncement: "Event link copied to the clipboard.",
      navigation: "Calendar navigation",
      previousMonth: "View previous month",
      previousPair: "View previous two months",
      nextMonth: "View next month",
      nextPair: "View next two months",
      page: "Page",
      of: "of",
      eventPagination: "Event pagination for",
      previousEvents: "View previous events this month",
      nextEvents: "View more events this month",
      viewDetailsLabel: "View details for",
      openLocationLabel: "Open the location of",
      mapsPreposition: "in",
      viewLocation: "View location",
      copiedLabel: "Link for",
      copiedLabelSuffix: "copied",
      shareLabel: "Share",
      shareLabelSuffix: "via WhatsApp or copy link",
    },
    affiliates: {
      title: "Affiliated dojos",
      description: "Affiliated dojos where you can practice kendo.",
      pagination: "Affiliated dojo pagination",
      previousPage: "Previous dojo page",
      nextPage: "Next dojo page",
      of: "of",
    },
    gallery: {
      title: "Kendo gallery",
      openDetails: "Open details",
      openDetailsInGallery: "Open details in the gallery",
      close: "Close gallery",
      previousImage: "Previous image",
      nextImage: "Next image",
      viewImage: "View image:",
      thumbnails: "Gallery thumbnails",
    },
    event: {
      defaultType: "Kendo activity",
      external: "External event",
      officialImage: "Official image for",
      officialFlyer: "Official flyer for",
      openImage: "Open",
      enlargeFlyer: "Enlarge flyer",
      photograph: "Photograph",
      eventPhotos: "Event photographs",
      openPhoto: "Open photograph",
      previousImage: "Previous image",
      nextImage: "Next image",
      selectImage: "Select image",
      completed: "Completed activity",
      scheduled: "Scheduled activity",
      date: "Date",
      time: "Time",
      timeZone: "Time zone",
      location: "Location",
      description: "Description",
      backToCalendar: "Back to calendar",
      viewArchive: "View More Past Events",
      directions: "Directions",
      viewDetailsLabel: "View details for",
      addToCalendar: "Add to calendar",
      publicAccessLabel: "Public access:",
      publicAccess: "Free.",
      participantNoticeLabel: "For participants:",
      participantNotice:
        "Contact the organization for eligibility requirements, registration, and regulations.",
      externalAudienceNoticeLabel: "Cost and participation:",
      externalAudienceNotice:
        "Consult the official announcement or contact the event organization for pricing, eligibility requirements, and registration.",
    },
    archive: {
      title: "Past events",
      description: "Historical archive of published activities.",
      upcomingEvents: "Upcoming Events Calendar",
      empty: "There are no events in the archive yet.",
      viewEvent: "Event details",
      pagination: "Archive pagination",
      previous: "Previous",
      next: "Next",
      page: "Page",
      of: "of",
      year: "Year",
      allYears: "All years",
      type: "Categories",
      allTypes: "All categories",
      eventType: "Event type",
      all: "All",
      types: {
        torneo: "Tournament",
        examen: "Examination",
        seminario: "Seminar",
        evento: "Event",
      },
    },
    notFound: {
      title: "Page not found",
      description:
        "The page you are looking for does not exist or has moved. You can continue from one of these sections.",
    },
  },
} as const;

interface LanguageContextValue {
  language: Language;
  locale: "es-CR" | "en";
  copy: (typeof COPY)[Language];
}

export const LanguageContext = createContext<LanguageContextValue | null>(null);

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context)
    throw new Error("useLanguage must be used within LanguageProvider.");
  return context;
}
