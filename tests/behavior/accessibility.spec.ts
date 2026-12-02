import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectInteractiveReady } from "../helpers/interactive-ready";

const FIXED_TEST_TIME = new Date("2026-08-12T12:00:00-06:00");
const REPRESENTATIVE_ROUTES = [
  "/",
  "/eventos/",
  "/galeria/",
  "/afiliados/",
  "/eventos/pasados/",
  "/eventos/pasados/2do-examen-2026/",
  "/en/",
];

async function expectNoAutomatedViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

for (const route of REPRESENTATIVE_ROUTES) {
  test(`${route} has no detectable WCAG A or AA violations`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(FIXED_TEST_TIME);
    await page.goto(route);
    await expect(page.locator("main h1")).toBeVisible();
    await expectNoAutomatedViolations(page);
  });
}

for (const route of ["/", "/en/"]) {
  test(`${route} mobile navigation has no detectable WCAG A or AA violations`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(FIXED_TEST_TIME);
    await page.goto(route);
    const hero = page.locator("main header").filter({
      has: page.getByRole("heading", { level: 1 }),
    });
    const copy = hero.locator("h1, p");
    await expect(copy).toHaveCount(3);
    for (const line of await copy.all()) {
      await expect(line).toHaveCSS("paint-order", /^stroke\b/);
      await expect(line).not.toHaveCSS("-webkit-text-stroke-width", "0px");
    }
    await page.locator('button[aria-controls="mobile-menu"]').click();
    await expect(page.locator("#mobile-menu")).toBeVisible();
    await expectNoAutomatedViolations(page);
  });
}

test("the open gallery lightbox has no detectable WCAG A or AA violations", async ({
  page,
}) => {
  await page.clock.setFixedTime(FIXED_TEST_TIME);
  await page.goto("/galeria/");
  await expectInteractiveReady(page, "gallery");
  await page.locator(".gallery-featured-frame > button").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Audit the settled modal, rather than intermediate colors during its fade-in.
  await dialog.evaluate(async (element) => {
    const overlay = element.parentElement ?? element;
    const animations = overlay
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation.effect?.getComputedTiming().iterations !== Infinity,
      );
    await Promise.all(
      animations.map((animation) => animation.finished.catch(() => {})),
    );
  });
  await expect(dialog).toHaveCSS("opacity", "1");
  await expect(dialog.locator("..")).toHaveCSS("opacity", "1");
  await expectNoAutomatedViolations(page);
});
