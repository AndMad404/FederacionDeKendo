// Markup contract for the event gallery layout, shared by the static build
// script, the React effect and the geometry helper. It must stay serializable:
// the build injects it into the pre-hydration script with JSON.stringify.
// Tailwind variants and src/styles/globals.css repeat these names as literals
// because they need static strings; the hydration tests fail if they drift.
export const EVENT_GALLERY_CONTRACT = {
  layout: "data-event-gallery-layout",
  article: "data-event-article",
  actions: "data-event-actions",
  gallery: "data-event-gallery",
  thumbnails: "data-event-thumbnails",
  // dataset key; renders as data-thumbnails-placement
  placementKey: "thumbnailsPlacement",
} as const;

export type EventGalleryContract = typeof EVENT_GALLERY_CONTRACT;
