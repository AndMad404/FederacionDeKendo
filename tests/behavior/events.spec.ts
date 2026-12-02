import { expect, test, type Page } from "@playwright/test";
import { expectInteractiveReady } from "../helpers/interactive-ready";
import { preparePage } from "../helpers/prepare-page";

const FIXED_UPCOMING_TIME = new Date("2026-08-23T12:00:00-06:00");
const TOURNAMENT_EVENT_PATH = "/eventos/3er-torneo/";
const GASSHUKU_EVENT_PATH = "/eventos/gasshuku-monteverde/";
const HISTORICAL_EVENT_PATH = "/eventos/pasados/2do-examen-2026/";
const HISTORICAL_TOURNAMENT_PATH = "/eventos/pasados/3er-torneo/";
const FIXED_HISTORICAL_TIME = new Date("2026-08-24T12:00:00-06:00");
const FIXED_ARCHIVE_TIME = new Date("2028-01-01T12:00:00-06:00");

async function discoverUpcomingEvent(page: Page) {
  await page.clock.setFixedTime(FIXED_UPCOMING_TIME);
  await page.goto("/eventos/");
  await page.waitForLoadState("networkidle");

  const eventLink = page.getByRole("link", {
    name: "Detalles del evento: Gasshuku Monteverde",
  });
  await expect(eventLink).toHaveAttribute("href", GASSHUKU_EVENT_PATH);
  const path = await eventLink.getAttribute("href");
  expect(path).toMatch(/^\/eventos\/[^/]+\/$/);

  const accessibleName = await eventLink.getAttribute("aria-label");
  const title = accessibleName?.replace("Detalles del evento: ", "");
  expect(title).toBeTruthy();

  return { eventLink, path: path!, title: title! };
}

test("calendar cards link to the canonical event page with public metadata", async ({
  page,
}) => {
  const { eventLink, path, title } = await discoverUpcomingEvent(page);
  await expect(eventLink).toHaveAttribute("href", path);
  await eventLink.click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(
    page.getByRole("heading", { name: title, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "index, follow",
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `https://fak-kendo.org${path}`,
  );
});
test("shows the next event after the previous event ends", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-22T16:59:59-06:00"));
  await page.goto("/eventos/");

  const firstEventLink = page
    .getByRole("link", { name: /Detalles del evento/ })
    .first();
  await expect(firstEventLink).toHaveAttribute("href", TOURNAMENT_EVENT_PATH);

  await page.clock.setFixedTime(new Date("2026-08-22T17:00:00-06:00"));
  await page.reload();
  await expect(firstEventLink).toHaveAttribute("href", GASSHUKU_EVENT_PATH);
});

test("scheduled event pages offer an add-to-calendar button", async ({
  page,
}) => {
  const { path, title } = await discoverUpcomingEvent(page);
  await page.goto(path);

  const addToCalendar = page.getByRole("link", {
    name: "Añade a tu calendario",
  });
  await expect(addToCalendar).toBeVisible();
  await expect(page.locator("#event-page-title + p")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Descripción:", exact: true }),
  ).toBeVisible();
  await expect(addToCalendar).toHaveAttribute("target", "_blank");
  const href = await addToCalendar.getAttribute("href");
  expect(href).toBeTruthy();
  expect(new URL(href!).searchParams.get("text")).toBe(title);
  const notice = page
    .locator("aside p")
    .filter({ hasText: "Acceso al público:" });
  await expect(notice.locator("strong")).toHaveText([
    "Acceso al público:",
    "Para participantes:",
  ]);
  await expect(notice).toContainText("Gratuito.");
  await expect(notice.locator("br")).toHaveCount(2);
  await expect(notice).toHaveCSS("text-align", "center");
});

test("accepts only current canonical event routes", async ({ page }) => {
  await page.goto("/eventos/examen-2026-08-08/");
  await expect(page.getByText(/página que buscas no existe/i)).toBeVisible();

  await page.goto("/eventos/#examen-2026-08-08");
  await expect(page).toHaveURL(/\/eventos\/#examen-2026-08-08$/);
  await expect(
    page.getByRole("heading", {
      name: "Calendario de Eventos",
      level: 1,
    }),
  ).toBeVisible();
});

test("homepage event details link to the canonical event page", async ({
  page,
}) => {
  await page.clock.setFixedTime(FIXED_UPCOMING_TIME);
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const eventLink = page.getByRole("link", {
    name: "Detalles del evento: Gasshuku Monteverde",
  });
  await expect(eventLink).toHaveAttribute("href", GASSHUKU_EVENT_PATH);
  await expect(
    page.getByRole("button", { name: "Compartir evento", exact: true }),
  ).toHaveCount(0);
  const path = await eventLink.getAttribute("href");
  expect(path).toMatch(/^\/eventos\/[^/]+\/$/);
  await eventLink.click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
});

test("shares the canonical page and displays the complete description", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      value: ({ files }: ShareData) => files?.[0]?.type === "image/jpeg",
    });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: ShareData) => {
        document.body.dataset.sharedFile = files?.[0]?.name;
      },
    });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  const { eventLink, path, title } = await discoverUpcomingEvent(page);
  await eventLink.click();
  await expect(
    page.getByRole("heading", { name: title, level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Compartir evento" }).click();
  const share = page.getByRole("dialog", { name: "Compartir evento" });
  await share.getByText("Instagram", { exact: true }).click();
  const instagram = share.locator("details");
  await expect(
    instagram.getByRole("link", { name: "Abrir Instagram" }),
  ).toHaveAttribute("href", "https://www.instagram.com/");
  const download = instagram.getByRole("link", {
    name: "Descargar JPG para Instagram",
  });
  await expect(download).toBeVisible();
  await instagram
    .getByRole("button", { name: "Elegir Instagram en el dispositivo" })
    .click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-shared-file",
    (await download.getAttribute("download"))!,
  );
  const copyLink = share.getByRole("button", { name: "Copiar enlace" });
  await expect(copyLink).toHaveCount(1);
  await copyLink.click();
  await expect(share.getByRole("status")).toHaveText("Enlace copiado");
  const copiedUrl = new URL(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  expect(copiedUrl.pathname).toBe(path);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    copiedUrl.href,
  );
  await page.keyboard.press("Escape");

  await expect(
    page.getByRole("heading", { name: "Descripción", level: 2 }).locator("+ p"),
  ).toHaveCount(0);
  const description = page
    .getByRole("heading", { name: "Descripción", level: 2 })
    .locator("+ div");
  await expect(description.locator("ul > li")).toHaveCount(7);
  await expect(
    description.getByText("Transporte ida y vuelta", { exact: true }),
  ).toBeVisible();
  await expect(description.locator("p")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Leer descripción completa" }),
  ).toHaveCount(0);
});

test("moves an event from upcoming to history after its local date expires", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-08-08T23:59:59-06:00"));
  await page.goto("/eventos/pasados/");
  await expect(page.locator(`a[href="${HISTORICAL_EVENT_PATH}"]`)).toHaveCount(
    0,
  );

  await page.clock.setFixedTime(new Date("2026-08-09T00:00:00-06:00"));
  await page.reload();
  await expect(
    page.locator(`a[href="${HISTORICAL_EVENT_PATH}"]`),
  ).toBeVisible();

  await page.goto(HISTORICAL_EVENT_PATH);
  await expect(page.getByText("Actividad finalizada")).toBeVisible();
  await expect(page.locator("#event-page-title + p")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Añade a tu calendario" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Acceso al público:", { exact: true }),
  ).toHaveCount(0);
});

test("historical tournament details preserve complete information with its gallery", async ({
  page,
}) => {
  await page.clock.setFixedTime(FIXED_HISTORICAL_TIME);
  await page.goto(HISTORICAL_TOURNAMENT_PATH);

  await expect(page.getByText("Actividad finalizada")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "3er Torneo 2026", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#event-page-title + p")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Migas de navegación" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Tamashii Martial Arts Pinares", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("Categoría con Bogu y sin Bogu", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", {
      name: "Fotografías del evento 3er Torneo 2026",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Abrir Fotografía/ }),
  ).toHaveCount(1);
});

test("historical gallery opens the shared lightbox from the selected image", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preparePage(page, HISTORICAL_EVENT_PATH, FIXED_HISTORICAL_TIME);

  const gallery = page.getByRole("region", {
    name: "Fotografías del evento 2do Examen 2026",
  });
  await expect(gallery).toBeVisible();

  const thumbnails = gallery.getByRole("group", {
    name: "Seleccionar fotografía",
  });
  await expect(thumbnails).toBeVisible();
  await expect(gallery.locator("img[alt]")).toHaveCount(4);

  expect(
    await gallery
      .locator("img")
      .evaluateAll((images) =>
        images.every((image) => image.loading === "lazy"),
      ),
  ).toBe(true);

  await gallery.getByRole("button", { name: "Fotografía siguiente" }).click();

  const opener = gallery.getByRole("button", {
    name: "Abrir Fotografía 2 del evento 2do Examen 2026",
  });
  await expect(opener).toBeVisible();
  await opener.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName(
    "Fotografía 2 del evento 2do Examen 2026",
  );
  await expect(
    dialog.getByRole("img", {
      name: "Fotografía 2 del evento 2do Examen 2026",
    }),
  ).toBeVisible();
});
test("shares the same photo from both views and opens its deep link", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: ({ files }: ShareData) => files?.[0]?.type === "image/jpeg",
    });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: ShareData) => {
        document.body.dataset.sharedFile = files?.[0]?.name;
      },
    });
  });
  await preparePage(page, HISTORICAL_EVENT_PATH, FIXED_HISTORICAL_TIME);
  const gallery = page.getByRole("region", { name: /Fotografías del evento/ });
  await gallery.getByRole("button", { name: /Abrir Fotografía 1/ }).click();
  const lightbox = page.getByRole("dialog", {
    name: /Fotografía 1 del evento/,
  });
  await expect(lightbox).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(lightbox).toHaveCount(0);
  await page
    .getByRole("dialog", { name: /Fotografía 2 del evento/ })
    .getByRole("button", { name: "Compartir foto" })
    .click();

  const share = page.getByRole("dialog", { name: "Compartir foto" });
  const facebook = await share
    .getByRole("link", { name: "Facebook" })
    .getAttribute("href");
  const photoUrl = new URL(new URL(facebook!).searchParams.get("u")!);
  const image = await share
    .getByRole("link", { name: "Descargar foto" })
    .getAttribute("href");
  await share.getByText("Instagram", { exact: true }).click();
  await share
    .getByRole("button", { name: "Elegir Instagram en el dispositivo" })
    .click();
  const jpegName = image!
    .split("/")
    .pop()!
    .replace(/\.[^.]+$/, ".jpg");
  await expect(page.locator("body")).toHaveAttribute(
    "data-shared-file",
    jpegName,
  );
  await page.keyboard.press("Escape");
  await expect(share).toBeHidden();
  await expect(
    page.getByRole("dialog", { name: /Fotografía 2 del evento/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(
    gallery.getByRole("button", { name: /Abrir Fotografía 2/ }),
  ).toBeFocused();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", { value: () => false });
  });
  await gallery.getByRole("button", { name: "Compartir foto" }).click();
  await expect(share.getByRole("link", { name: "Facebook" })).toHaveAttribute(
    "href",
    facebook!,
  );
  await expect(share.getByRole("link", { name: "WhatsApp" })).toHaveAttribute(
    "href",
    "https://wa.me/?text=" + encodeURIComponent(photoUrl.href),
  );
  await expect(
    share.getByRole("link", { name: "Descargar foto" }),
  ).toHaveAttribute("href", image!);
  await share.getByText("Instagram", { exact: true }).click();
  await expect(
    share.getByRole("button", { name: "Elegir Instagram en el dispositivo" }),
  ).toHaveCount(0);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    share.getByRole("link", { name: "Descargar JPG para Instagram" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(jpegName);
  await page.goto(photoUrl.pathname);
  await expect(
    gallery.getByRole("button", { name: /Abrir Fotografía 2/ }),
  ).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    new URL(image!, photoUrl).href,
  );
});

test("shows the share icon for each photo in past and upcoming events", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preparePage(page, "/eventos/pasados/seminario-noviembre-2026/");
  const thumbnails = page.getByRole("group", {
    name: "Seleccionar fotografía",
  });
  const figure = page.locator("main figure");
  const share = figure.getByRole("button", { name: "Compartir foto" });
  const links = new Set<string>();
  const photos = await thumbnails.getByRole("button").all();
  expect(photos.length).toBeGreaterThan(1);
  for (const photo of photos) {
    await photo.click();
    await expect(share).toHaveText("");
    const bounds = await share.evaluate((control) => {
      const image = control.closest("figure")!.querySelector("img")!;
      const width = Number(image.getAttribute("width"));
      const height = Number(image.getAttribute("height"));
      const frame = image.getBoundingClientRect();
      const scale = Math.min(frame.width / width, frame.height / height);
      const photoRight = frame.x + (frame.width + width * scale) / 2;
      const photoBottom = frame.y + (frame.height + height * scale) / 2;
      const icon = control.getBoundingClientRect();
      return {
        right: photoRight - icon.right,
        bottom: photoBottom - icon.bottom,
      };
    });
    expect(bounds.right).toBeCloseTo(12, 0);
    expect(bounds.bottom).toBeCloseTo(12, 0);
    await share.click();
    const dialog = page.getByRole("dialog", { name: "Compartir foto" });
    links.add(
      (await dialog
        .getByRole("link", { name: "Facebook" })
        .getAttribute("href"))!,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  expect(links.size).toBe(photos.length);

  const { eventLink } = await discoverUpcomingEvent(page);
  await eventLink.click();
  await expect(share).toBeVisible();
  await expect(share).toHaveText("");
});

test("offers the event link on covers in Calendario and the archive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(FIXED_UPCOMING_TIME);
  for (const path of ["/eventos/", "/eventos/pasados/"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const share = page
      .getByRole("button", { name: "Compartir evento", exact: true })
      .first();
    await expect(share).toHaveText("");
    const card = share.locator("xpath=ancestor::li[1]");
    const eventPath = await card
      .getByRole("link", { name: /Detalles del evento|Ver evento/ })
      .getAttribute("href");
    await share.focus();
    const bounds = await share.boundingBox();
    expect(bounds!.width).toBeGreaterThanOrEqual(44);
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    const cover = (await card.locator("[data-event-thumbnail]").boundingBox())!;
    const rightInset = cover.x + cover.width - bounds!.x - bounds!.width;
    const bottomInset = cover.y + cover.height - bounds!.y - bounds!.height;
    expect(rightInset).toBeGreaterThan(0);
    expect(rightInset).toBeLessThanOrEqual(12);
    expect(bottomInset).toBeGreaterThan(0);
    expect(bottomInset).toBeLessThanOrEqual(12);
    await page.keyboard.press("Enter");
    const options = page.getByRole("dialog", { name: "Compartir evento" });
    const facebook = new URL(
      (await options
        .getByRole("link", { name: "Facebook" })
        .getAttribute("href"))!,
    );
    expect(new URL(facebook.searchParams.get("u")!).pathname).toBe(eventPath);
    await options.getByText("Instagram", { exact: true }).click();
    await expect(
      options.getByRole("link", { name: "Descargar JPG para Instagram" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(share).toBeFocused();
  }
});

test("historical tournament selection follows carousel navigation on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.clock.setFixedTime(FIXED_HISTORICAL_TIME);
  await page.goto(HISTORICAL_TOURNAMENT_PATH);

  const gallery = page.getByRole("region", {
    name: /Fotografías del evento/,
  });
  const thumbnails = gallery.getByRole("group", {
    name: "Seleccionar fotografía",
  });
  await expect(thumbnails).toBeVisible();
  await page.waitForLoadState("networkidle");
  const active = thumbnails.locator('[aria-current="true"]');
  const initial = await active.getAttribute("aria-label");
  expect(await thumbnails.evaluate((strip) => strip.scrollLeft)).toBe(0);

  await gallery.getByRole("button", { name: "Fotografía siguiente" }).click();
  await expect.poll(() => active.getAttribute("aria-label")).not.toBe(initial);
  await expect
    .poll(() => thumbnails.evaluate((strip) => strip.scrollLeft))
    .toBeGreaterThan(0);
});

test("renders the historical archive and the local not-found view", async ({
  page,
}) => {
  await page.clock.setFixedTime(FIXED_ARCHIVE_TIME);
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto("/eventos/pasados/");
  await expectInteractiveReady(page, "past-events");
  await expect(
    page.getByRole("heading", { name: "Eventos pasados", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Migas de navegación" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Anterior" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Siguiente" })).toBeEnabled();

  await page.goto("/eventos/ruta-inexistente/");
  await expect(page.getByText(/página que buscas no existe/i)).toBeVisible();

  await page.goto("/en/events/missing-route/");
  await expect(
    page.getByText(/page you are looking for does not exist/i),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(consoleErrors).toEqual([]);
});

test("switches languages while preserving the current section", async ({
  page,
}) => {
  await page.goto("/galeria/");

  await page.getByRole("link", { name: "View site in English" }).click();
  await expect(page).toHaveURL(/\/en\/gallery\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Kendo gallery", level: 1 }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Ver sitio en español" }).click();
  await expect(page).toHaveURL(/\/galeria\/$/);
});

for (const width of [320, 390, 1366]) {
  for (const path of [
    "/eventos/panama-5ta-copa-shogun-torneo-por-equipos-y-seminario/",
    "/eventos/pasados/clak-seminario-instructores-chile/",
  ]) {
    test(`${width}px ${path} replaces language links when English is unavailable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.clock.setFixedTime(new Date("2026-10-03T12:00:00-06:00"));
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      const nav = page.getByRole("navigation", {
        name: "Navegación principal",
      });
      if (width < 768) {
        await page.getByRole("button", { name: "Abrir menú" }).click();
      }
      const label = nav.getByText(
        width < 768 ? "Page only in Spanish" : "Spanish only",
        { exact: true },
      );
      await expect(label).toBeVisible();
      await expect(label).toHaveAttribute("lang", "en");
      await expect(
        nav.getByRole("link", { name: "View site in English" }),
      ).toHaveCount(0);
      await expect(
        nav.getByRole("link", { name: "Ver sitio en español" }),
      ).toHaveCount(0);
      await expect(
        label.locator("xpath=ancestor::a | ancestor::button"),
      ).toHaveCount(0);
      const box = await label.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await label.click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
    });
  }

  test(`${width}px translated event switches languages without leaving the event`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(FIXED_UPCOMING_TIME);
    await page.goto(GASSHUKU_EVENT_PATH);
    if (width < 768) {
      await page.getByRole("button", { name: "Abrir menú" }).click();
    }
    await page.getByRole("link", { name: "View site in English" }).click();
    await expect(page).toHaveURL(/\/en\/events\/gasshuku-monteverde\/$/);
    await expect(page.locator("main h1")).toHaveText("Gasshuku Monteverde");
    if (width < 768) {
      await page.getByRole("button", { name: "Open menu" }).click();
    }
    await page.getByRole("link", { name: "Ver sitio en español" }).click();
    await expect(page).toHaveURL(new RegExp(`${GASSHUKU_EVENT_PATH}$`));
  });
}

test("exposes language controls inside the mobile menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/");

  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByText("Español", { exact: true })).toBeVisible();
  await expect(page.getByText("English", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View site in English" }),
  ).toHaveAttribute("aria-current", "page");
});

test("preserves scroll position when switching languages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, 320));
  const scrollBefore = await page.evaluate(() => window.scrollY);

  await page.getByRole("button", { name: "Abrir menú" }).click();
  await page.getByRole("link", { name: "View site in English" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await page.waitForTimeout(350);

  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(
    scrollBefore,
    0,
  );
});
