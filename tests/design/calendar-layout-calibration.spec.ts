import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import calibration from "../fixtures/calendar-layout-calibration.json" with { type: "json" };
import {
  generatedPages,
  getGeneratedEventPath,
} from "../helpers/generated-pages";
import { getGeneratedSiteTime } from "../helpers/generated-site.mjs";
import { EVENT_GALLERY_CONTRACT } from "../../src/app/utils/eventGalleryContract";
import { preparePage } from "../helpers/prepare-page";
import { recordCalendarLayout } from "../helpers/calendar-layout";
import { measureCalendarBlocks } from "../helpers/calendar-block-measurements";
import {
  ALIGNMENT_TOLERANCE,
  expectEventGalleryAlignment,
  expectShortEventFitsViewport,
} from "../helpers/event-gallery-geometry";
import { APPROVED_VIEWPORTS } from "./design-contract";

const HYDRATION_VIEWPORTS = [
  { width: 1920, height: 960 },
  { width: 1194, height: 834 },
  { width: 834, height: 1194 },
];
// Blocks the app bundle but keeps the generated pre-hydration layout script.
const isAppScript = (url: URL) =>
  /^\/assets\/(?!event-gallery-layout-)[^/]+\.js$/.test(url.pathname);

// Event pages whose static HTML has thumbnails, found with the same marker the
// build uses to inject the layout script. Photo-share routes are skipped
// because they repeat their event's gallery.
function eventPagesWithThumbnails() {
  return generatedPages({ spanishOnly: true })
    .map(({ path }) => path)
    .filter(
      (path) =>
        path.startsWith("/eventos/") &&
        !path.startsWith("/eventos/fotos/") &&
        readFileSync(
          resolve(process.cwd(), "dist", path.slice(1), "index.html"),
          "utf8",
        ).includes(` ${EVENT_GALLERY_CONTRACT.thumbnails}=`),
    );
}

async function readThumbnailPlacement(page: Page) {
  return page.evaluate((contract) => {
    const layout = document.querySelector<HTMLElement>(`[${contract.layout}]`)!;
    const strip = layout
      .querySelector(`[${contract.thumbnails}]`)!
      .getBoundingClientRect();
    return {
      placement: layout.dataset[contract.placementKey],
      left: strip.left,
      top: strip.top + window.scrollY,
      width: strip.width,
    };
  }, EVENT_GALLERY_CONTRACT);
}

// Pattern gate: every generated event page with a gallery strip must resolve
// its placement before React hydrates, and hydration must not move it. Pages
// come from the build output, so a new event is covered without editing tests.
for (const path of eventPagesWithThumbnails()) {
  for (const viewport of HYDRATION_VIEWPORTS) {
    test(`thumbnails keep their placement through hydration: ${path} at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.clock.setFixedTime(getGeneratedSiteTime());
      let blocked = 0;
      const blockApp = (route: { abort: () => Promise<void> }) => {
        blocked += 1;
        return route.abort();
      };
      await page.route(isAppScript, blockApp);
      await page.goto(path);
      expect(blocked, "the app bundle must be blocked").toBeGreaterThan(0);
      await expect(
        page.locator(`[${EVENT_GALLERY_CONTRACT.thumbnails}]`),
      ).toBeVisible();
      const initial = await readThumbnailPlacement(page);
      expect(
        initial.placement,
        "the static page resolves placement without React",
      ).toBeDefined();
      await page.unroute(isAppScript, blockApp);

      await preparePage(page, path);
      const hydrated = await readThumbnailPlacement(page);
      expect(hydrated.placement).toBe(initial.placement);
      for (const key of ["left", "top", "width"] as const) {
        expect(
          Math.abs(hydrated[key] - initial[key]),
          `the thumbnail strip ${key} does not move on hydration`,
        ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
      }
    });
  }
}

test("short event thumbnails fill the left column and stay selected when rotating", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 960 });
  await preparePage(page, getGeneratedEventPath("3er-examen-2026"));
  const strip = page.getByRole("group", { name: "Seleccionar fotografía" });
  const layout = page.locator("[data-event-gallery-layout]");
  await expect(layout).toHaveAttribute("data-thumbnails-placement", "side");
  await expectEventGalleryAlignment(page);

  const thumbnail = strip.getByRole("button").nth(1);
  await thumbnail.click();
  await expect(thumbnail).toHaveAttribute("aria-current", "true");

  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(layout).toHaveAttribute("data-thumbnails-placement", "side");
  // Placement stays "side" while the resize observer updates the strip dimensions.
  await expect(async () => {
    await expectEventGalleryAlignment(page);
  }).toPass({ timeout: 5_000 });

  await page.setViewportSize({ width: 834, height: 1194 });
  await expect(layout).toHaveAttribute("data-thumbnails-placement", "below");
  await expect(thumbnail).toHaveAttribute("aria-current", "true");
  await expectEventGalleryAlignment(page);
});

test("long event descriptions keep thumbnails under the featured photo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await preparePage(page, getGeneratedEventPath("gasshuku-monteverde"));
  await expect(page.locator("[data-thumbnails-placement]")).toHaveAttribute(
    "data-thumbnails-placement",
    "below",
  );
  await expectEventGalleryAlignment(page);
});

for (const viewport of APPROVED_VIEWPORTS) {
  test(`dense-page geometry calibration at ${viewport.name}`, async ({
    page,
  }, info) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date("2026-10-01T12:00:00-06:00"));
    await page.goto("http://127.0.0.1:4174/eventos/pasados/calibration-dense/");
    expect(
      await recordCalendarLayout(
        page,
        info,
        "calibration",
        calibration.photoCount,
      ),
    ).toEqual([]);
    const measured = await measureCalendarBlocks(
      page,
      "calibration",
      calibration.photoCount,
    );
    const reference = calibration.viewports.find(
      (item) => item.width === viewport.width,
    )!;
    // Ranges apply only to this dense specimen, never to arbitrary imported events.
    for (const [component, range] of Object.entries({
      description: reference.description,
      article: reference.article,
      photo: reference.photo,
      thumbnails: reference.thumbnail,
    })) {
      expect(measured.blocks[component].height).toBeGreaterThanOrEqual(
        range.min,
      );
      expect(measured.blocks[component].height).toBeLessThanOrEqual(range.max);
    }
    await expectEventGalleryAlignment(page);
    if (viewport.width === 1366) {
      // Preserve the former desktop spacing coverage around xl and on a wider screen.
      for (const width of [1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await recordCalendarLayout(
            page,
            info,
            `dense-desktop-${width}`,
            calibration.photoCount,
          ),
        ).toEqual([]);
        await expectEventGalleryAlignment(page);
      }
      await page.goto("http://127.0.0.1:4174/eventos/pasados/content-0/");
      expect(
        await recordCalendarLayout(page, info, "short-wide-desktop", 8),
      ).toEqual([]);
      await expectEventGalleryAlignment(page);
      await expectShortEventFitsViewport(page);
    }
  });
}
