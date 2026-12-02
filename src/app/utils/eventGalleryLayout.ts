import type { EventGalleryContract } from "./eventGalleryContract";

// Kept self-contained so the static build can run the same measurement before
// hydration: it is serialized with Function.prototype.toString, so it must not
// reference anything outside its own body. Elements are found by contract
// attributes, never by tag shape or event.
export function getEventGalleryLayout(
  contract: EventGalleryContract,
  content = document.querySelector<HTMLElement>(`[${contract.layout}]`),
) {
  const find = (root: ParentNode | null | undefined, attribute: string) =>
    root?.querySelector<HTMLElement>(`[${attribute}]`) ?? null;
  const contentWrapper = content?.parentElement;
  const article = find(content, contract.article);
  const actions = find(article, contract.actions);
  const gallery = find(content, contract.gallery);
  const thumbnails = find(gallery, contract.thumbnails);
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
    const thumbnailHeight = actions.getBoundingClientRect().height;
    const galleryHeight = Math.max(articleBox.height, availableHeight);
    const hasTwoColumns =
      getComputedStyle(content).gridTemplateColumns.split(" ").length > 1;
    const thumbnailTop = articleBox.height + galleryRowGap;
    const thumbnailsOnSide =
      Boolean(thumbnails) &&
      hasTwoColumns &&
      thumbnailTop + thumbnailHeight <= availableHeight;
    const heightBelowPhoto = thumbnailsOnSide
      ? 0
      : thumbnailHeight + galleryRowGap;

    content.dataset[contract.placementKey] = thumbnailsOnSide
      ? "side"
      : "below";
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

  return { measure, article, actions, footer };
}
