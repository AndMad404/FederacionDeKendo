import { expect, type Page } from "@playwright/test";
import { EVENT_GALLERY_CONTRACT } from "../../src/app/utils/eventGalleryContract";

// Allow small rendering differences while catching visible misalignment.
export const ALIGNMENT_TOLERANCE = 4;

export async function expectEventGalleryAlignment(page: Page) {
  const layout = await page.evaluate((contract) => {
    const main = document.querySelector("main")!;
    const byAttribute = (root: ParentNode | null | undefined, name: string) =>
      root?.querySelector<HTMLElement>(`[${name}]`) ?? null;
    const article = byAttribute(main, contract.article)!;
    const gallery = byAttribute(main, contract.gallery);
    const figure = gallery?.querySelector("figure");
    const strip = byAttribute(gallery, contract.thumbnails)?.querySelector(
      '[role="group"]',
    );
    const thumbnails = [...(strip?.querySelectorAll("button") ?? [])];
    return {
      article: article.getBoundingClientRect(),
      actions: byAttribute(article, contract.actions)!.getBoundingClientRect(),
      description: article
        .querySelector("h2")!
        .parentElement!.getBoundingClientRect(),
      gallery: gallery?.getBoundingClientRect(),
      figure: figure?.getBoundingClientRect(),
      strip: strip?.getBoundingClientRect(),
      thumbnailsOnSide:
        byAttribute(main, contract.layout)?.dataset[contract.placementKey] ===
        "side",
      stripOverflows: strip ? strip.scrollWidth > strip.clientWidth + 1 : false,
      thumbnails: thumbnails.map((element) => element.getBoundingClientRect()),
      isPoster:
        gallery
          ?.getAttribute("aria-label")
          ?.match(/^(Imagen oficial|Official image)/) != null,
      footer: document.querySelector("footer")!.getBoundingClientRect(),
      desktop:
        getComputedStyle(article.parentElement!).gridTemplateColumns.split(" ")
          .length > 1,
      width: window.innerWidth,
    };
  }, EVENT_GALLERY_CONTRACT);
  const {
    article,
    actions,
    description,
    gallery,
    figure,
    strip,
    thumbnails,
    footer,
  } = layout;
  expect(actions.top, "Actions follow the description").toBeGreaterThanOrEqual(
    description.bottom - ALIGNMENT_TOLERANCE,
  );
  if (!gallery || !figure) return;

  if (layout.desktop) {
    expect(
      gallery.left,
      "Text and gallery occupy separate columns",
    ).toBeGreaterThanOrEqual(article.right);
    expect(
      Math.abs(gallery.top - article.top),
      "Gallery aligns with the top of the left card",
    ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
    if (!strip && !layout.isPoster) {
      expect(
        Math.abs(figure.bottom - article.bottom),
        "Single photo aligns with the bottom of the left card",
      ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
    }
  } else {
    expect(
      gallery.top,
      "Stacked gallery follows the text card",
    ).toBeGreaterThanOrEqual(article.bottom - ALIGNMENT_TOLERANCE);
  }
  expect(
    footer.top,
    "Footer follows both columns without overlap",
  ).toBeGreaterThanOrEqual(
    Math.max(article.bottom, gallery.bottom) - ALIGNMENT_TOLERANCE,
  );
  if (!strip) return;

  const thumbnailColumn = layout.thumbnailsOnSide ? article : figure;
  expect(
    strip.top,
    "Thumbnails stay below the content in their column",
  ).toBeGreaterThan(thumbnailColumn.bottom);
  if (layout.thumbnailsOnSide) {
    expect(layout.desktop).toBe(true);
    expect(strip.bottom).toBeLessThanOrEqual(
      figure.bottom + ALIGNMENT_TOLERANCE,
    );
  }
  expect(
    Math.abs(strip.left - thumbnailColumn.left),
    "Thumbnail strip aligns with its column's left edge",
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  expect(
    Math.abs(strip.right - thumbnailColumn.right),
    "Thumbnail strip aligns with its column's right edge",
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  // Only contained rows should be centered. An overflowing row moves when
  // navigating, while its viewport stays aligned with the featured image.
  if (layout.width >= 640 && thumbnails.length && !layout.stripOverflows) {
    const spaceLeft = thumbnails[0].left - strip.left;
    const spaceRight = strip.right - thumbnails.at(-1)!.right;
    expect(
      Math.abs(spaceLeft - spaceRight),
      "Short thumbnail rows are centered",
    ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  }
}

export async function expectShortEventFitsViewport(page: Page) {
  const geometry = await page.evaluate(() => ({
    documentHeight: document.documentElement.scrollHeight,
    viewportHeight: window.innerHeight,
    photoHeight: document.querySelector("main figure")!.getBoundingClientRect()
      .height,
    actionGap:
      document.querySelector("main article aside")!.getBoundingClientRect()
        .top -
      document
        .querySelector("main article h2")!
        .parentElement!.getBoundingClientRect().bottom,
  }));
  expect(geometry.documentHeight).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );
  expect(geometry.photoHeight).toBeGreaterThan(300);
  expect(geometry.actionGap).toBeLessThanOrEqual(11);
}
