import { expect, test } from "@playwright/test";
import calibration from "../fixtures/calendar-layout-calibration.json" with { type: "json" };
import { getGeneratedEventPath } from "../helpers/generated-pages";
import { preparePage } from "../helpers/prepare-page";
import { recordCalendarLayout } from "../helpers/calendar-layout";
import { measureCalendarBlocks } from "../helpers/calendar-block-measurements";
import {
  expectEventGalleryAlignment,
  expectShortEventFitsViewport,
} from "../helpers/event-gallery-geometry";
import { APPROVED_VIEWPORTS } from "./design-contract";

test("short event thumbnails fill the left column and stay selected when rotating", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 960 });
  await preparePage(page, getGeneratedEventPath("3er-examen-2026"));
  const strip = page.getByRole("group", { name: "Seleccionar fotografía" });
  const layout = page.locator("[data-thumbnails-placement]");
  await expect(layout).toHaveAttribute("data-thumbnails-placement", "side");
  await expectEventGalleryAlignment(page);

  const thumbnail = strip.getByRole("button").nth(1);
  await thumbnail.click();
  await expect(thumbnail).toHaveAttribute("aria-current", "true");

  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(layout).toHaveAttribute("data-thumbnails-placement", "side");
  await expectEventGalleryAlignment(page);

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
