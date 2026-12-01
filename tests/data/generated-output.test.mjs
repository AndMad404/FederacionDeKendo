import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CALENDAR_EVENTS,
  getRouteManifest,
  getRouteSeoPayload,
} from "../../dist-ssr/entry-server.js";
import {
  getExpectedEventZoneName,
  readDist,
} from "../helpers/generated-output-fixtures.mjs";
import seoData from "../../src/app/config/seo-data.json";
import { EVENT_GALLERIES } from "../../src/app/data/eventGalleries.ts";
import { MOBILE_PAST_EVENTS_PAGE_SIZE } from "../../src/app/config/events.ts";
import {
  getEventPath,
  getEventPhotoFromPath,
  getEventPhotoPath,
  getPastEvents,
} from "../../src/app/utils/eventRoutes.ts";

test("only both home pages deliver critical styles and defer the full sheet", async () => {
  for (const path of ["index.html", "en/index.html"]) {
    const html = await readDist(path);
    const critical = html.match(
      /<style data-home-critical-css>([\s\S]*?)<\/style>/,
    )?.[1];
    const fullPath = html.match(
      /<link rel="stylesheet" media="print" data-home-styles[^>]*href="([^"]+)"/,
    )?.[1];

    assert.ok(critical, path);
    assert.ok(fullPath, path);
    assert.match(html, /<script defer src="\/home-styles\.js"><\/script>/);
    assert.ok(html.includes('href="' + fullPath + '"></noscript>'));
    assert.ok(
      critical.trim().length < (await readDist(fullPath.slice(1))).length,
    );
    assert.match(critical, /\.text-balance\b/);
  }

  const event = await readDist("eventos/index.html");
  assert.doesNotMatch(event, /data-home-critical-css|data-home-styles/);
  assert.match(event, /<link rel="stylesheet"[^>]+href="\/assets\/[^"]+\.css"/);
});

test("renders complete and incomplete historical event headings", async () => {
  for (const [path, title] of [
    ["eventos/pasados/1er-examen-2026/index.html", "1er Examen 2026"],
    ["eventos/pasados/2do-examen-2026/index.html", "2do Examen 2026"],
    [
      "eventos/pasados/clak-seminario-instructores-chile/index.html",
      "CLAK Seminario Instructores CHILE",
    ],
  ]) {
    assert.match(await readDist(path), new RegExp(`<h1[^>]*>${title}</h1>`));
  }
});

test("generates localized, unique, indexable SEO output for every event route", async (t) => {
  const routeManifest = getRouteManifest();
  const eventRoutes = routeManifest.filter(
    (route) => route.component === "event",
  );

  await t.test(
    "event HTML contains canonical and language metadata",
    async () => {
      for (const route of eventRoutes) {
        const html = await readDist(`${route.path.slice(1)}index.html`);
        const seo = getRouteSeoPayload(route);
        const event = CALENDAR_EVENTS.find(
          (candidate) => candidate.id === route.eventId,
        );
        const spanishPath =
          route.language === "es" ? route.path : route.alternatePath;
        const englishPath =
          route.language === "en" ? route.path : route.alternatePath;

        assert.equal(seo.robots, "index, follow");
        assert.ok(seo.canonicalUrl);
        assert.ok(html.includes(`<title>${seo.title}</title>`));
        assert.ok(html.includes('name="robots" content="index, follow"'));
        assert.ok(html.includes(`rel="canonical" href="${seo.canonicalUrl}"`));
        assert.ok(
          html.includes(`property="og:url" content="${seo.canonicalUrl}"`),
        );
        assert.ok(event, `${route.path}: calendar event is missing`);
        assert.ok(event.timeZone, `${route.path}: event time zone is missing`);
        const visibleHtml = html.replace(/<!--[\s\S]*?-->/g, "");
        const timeWithOffset =
          /<dd>([^<]*)<span[^>]*>\s*\((UTC[^)]*)\)<\/span><\/dd>/.exec(
            visibleHtml,
          );
        const expectedZone = event.startTime
          ? getExpectedEventZoneName(
              event.date,
              event.startTime,
              event.timeZone,
              "shortOffset",
            )
              .replace("GMT", "UTC")
              .replace("-", "−")
          : undefined;
        assert.equal(
          timeWithOffset?.[2],
          expectedZone,
          `${route.path}: show the actual event offset only when a start time is published`,
        );
        if (event.startTime) {
          assert.match(
            timeWithOffset[1],
            /^\d{1,2}:\d{2}(?:[ap]\.m\.| [AP]M)/,
            `${route.path}: publish a 12-hour local event time`,
          );
        }
        assert.ok(
          html.includes(
            `hreflang="es-CR" href="https://fak-kendo.org${spanishPath}"`,
          ),
        );
        if (englishPath) {
          assert.ok(
            html.includes(
              `hreflang="en" href="https://fak-kendo.org${englishPath}"`,
            ),
          );
        } else {
          assert.doesNotMatch(html, /hreflang="en"/);
        }
        assert.match(html, /application\/ld\+json/);
      }
    },
  );

  await t.test("event titles are unique within each language", () => {
    for (const language of ["es", "en"]) {
      const titles = eventRoutes
        .filter((route) => route.language === language)
        .map((route) => getRouteSeoPayload(route).title);
      assert.equal(new Set(titles).size, titles.length);
    }
  });

  await t.test("static route titles remain approved", () => {
    const expectedStaticTitles = new Map([
      ["/", "Federación de Kendo en Costa Rica"],
      ["/eventos/", "Eventos de Kendo en Costa Rica"],
      ["/galeria/", "Galería de Kendo | Costa Rica"],
      ["/afiliados/", "Dojos de Kendo en Costa Rica"],
      ["/eventos/pasados/", "Eventos pasados de Kendo | Costa Rica"],
      ["/en/", "Kendo Federation in Costa Rica"],
      ["/en/gallery/", "Kendo Gallery | Costa Rica"],
      ["/en/affiliates/", "Kendo Dojos in Costa Rica"],
    ]);

    for (const [path, expectedTitle] of expectedStaticTitles) {
      const route = routeManifest.find((candidate) => candidate.path === path);
      assert.equal(route?.title, expectedTitle, path);
    }
  });

  await t.test("selected event titles remain approved", () => {
    const expectedEventTitles = new Map([
      [
        "1er-examen-2026:es",
        "1er Examen 2 Mayo 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "2do-examen-2026:es",
        "2do Examen 8 Agosto 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "gasshuku-monteverde:es",
        "Gasshuku Monteverde 12 Septiembre 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "3er-torneo:es",
        "3er Torneo 22 Agosto 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "3er-torneo:en",
        "3rd Tournament August 22, 2026 | Kendo Federation in Costa Rica",
      ],
      [
        "seminario-noviembre-2026:es",
        "Seminario 28 Noviembre 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "panama-5ta-copa-shogun-torneo-por-equipos-y-seminario:es",
        "Copa Shogun — Panamá 20 Noviembre 2026 | Federación de Kendo en Costa Rica",
      ],
      [
        "clak-seminario-instructores-chile:es",
        "CLAK Seminario Instructores CHILE 29 Mayo 2026 | Federación de Kendo en Costa Rica",
      ],
    ]);

    for (const [key, expectedTitle] of expectedEventTitles) {
      const [eventId, language] = key.split(":");
      const route = eventRoutes.find(
        (candidate) =>
          candidate.eventId === eventId && candidate.language === language,
      );
      assert.equal(route?.title, expectedTitle, key);
      assert.match(
        route?.path ?? "",
        /\/(?:eventos\/pasados|en\/events\/past)\//,
        key,
      );
    }
  });

  await t.test("publishes only the main archive route in each language", () => {
    assert.deepEqual(
      routeManifest
        .filter((route) => route.component === "pastEvents")
        .map((route) => route.path),
      ["/eventos/pasados/"],
    );
  });
});

test("shares one event date and matching social titles and image alts", async () => {
  const events = new Map(CALENDAR_EVENTS.map((event) => [event.id, event]));
  const routes = getRouteManifest({ includeEventPhotos: true });
  for (const route of routes.filter(({ eventId }) => eventId)) {
    const { path, eventId, language } = route;
    const event = events.get(eventId);
    const seo = getRouteSeoPayload(route);
    const year = event.date.slice(0, 4);
    const countYear = (value) =>
      value.split(/[^\p{L}\p{N}]+/u).filter((word) => word === year).length;
    assert.equal(countYear(seo.title), 1, path);
    const homePath = language === "en" ? "/en/" : "/";
    assert.ok(seo.title.endsWith(" | " + seoData.routes[homePath].title), path);
    if (route.socialImage) {
      assert.equal(countYear(seo.image.alt), 1, path);
      assert.ok(seo.image.alt.endsWith(seo.title.split(" | ")[0]), path);
    }

    const html = await readDist(path.slice(1) + "index.html");
    assert.equal(
      html.match(/name="twitter:title" content="([^"]+)"/)?.[1],
      html.match(/property="og:title" content="([^"]+)"/)?.[1],
      path,
    );
    assert.equal(
      html.match(/name="twitter:image:alt" content="([^"]+)"/)?.[1],
      html.match(/property="og:image:alt" content="([^"]+)"/)?.[1],
      path,
    );
  }
});

test("includes the configured Facebook App ID exactly once in shared pages", async () => {
  const routes = getRouteManifest({ includeEventPhotos: true });
  for (const { path } of routes) {
    const html = await readDist(path.slice(1) + "index.html");
    const appIds = Array.from(
      html.matchAll(/property="fb:app_id" content="([^"]+)"/g),
      ([, id]) => id,
    );
    assert.deepEqual(appIds, [seoData.facebookAppId], path);
  }
});

test("uses the WebP social card in generated Open Graph metadata", async () => {
  const gallery = await readDist("galeria/index.html");

  assert.match(gallery, /<html lang="es" prefix="og: https:\/\/ogp\.me\/ns#">/);
  assert.match(
    gallery,
    /property="og:image" content="https:\/\/fak-kendo\.org\/images\/social\/kendo-social-card-20260921\.webp"/,
  );
  assert.match(gallery, /property="og:image:type" content="image\/webp"/);
  assert.match(gallery, /name="twitter:card" content="summary_large_image"/);

  for (const route of ["index.html", "eventos/index.html"]) {
    const html = await readDist(route);
    assert.match(
      html,
      /og:image" content="https:\/\/fak-kendo\.org\/images\/social\/kendo-social-card-20260921\.webp"/,
    );
    assert.match(html, /og:image:type" content="image\/webp"/);
    assert.match(html, /og:image:width" content="1200"/);
    assert.match(html, /og:image:height" content="630"/);
  }
});

test("prerenders photo-specific social previews and the institutional fallback", async () => {
  const routes = getRouteManifest({ includeEventPhotos: true });
  const photoRoutes = routes.filter((route) =>
    getEventPhotoFromPath(route.path),
  );
  assert.ok(photoRoutes.length > 0);
  const publishedPaths = new Set(photoRoutes.map(({ path }) => path));
  for (const event of CALENDAR_EVENTS) {
    for (const image of EVENT_GALLERIES[event.id]?.images ?? []) {
      assert.match(image.shareId ?? "", /^[a-f0-9]{24}$/, image.src);
      assert.ok(
        publishedPaths.has(getEventPhotoPath(event.id, image.shareId, "es")),
        image.src,
      );
    }
  }
  for (const route of photoRoutes) {
    const photo = getEventPhotoFromPath(route.path);
    const html = await readDist(route.path.slice(1) + "index.html");
    const seo = getRouteSeoPayload(route);
    assert.equal(route.socialImage.source, photo.image.src);
    assert.ok(html.includes('src="' + photo.image.src + '"'));
    assert.ok(
      html.includes('property="og:url" content="' + seo.canonicalUrl + '"'),
    );
    assert.ok(
      html.includes('property="og:image" content="' + seo.image.url + '"'),
    );
    assert.match(html, /property="og:image:type" content="image\/jpeg"/);
    assert.equal(seo.robots, "noindex, follow");
    const jpeg = await readFile(
      new URL("../../dist" + new URL(seo.image.url).pathname, import.meta.url),
    );
    assert.equal(jpeg.subarray(0, 3).toString("hex"), "ffd8ff");
  }

  const eventRoutes = getRouteManifest().filter(
    (route) => route.component === "event",
  );
  const coverRoute = eventRoutes.find((route) => route.socialImage);
  const fallbackRoute = eventRoutes.find((route) => !route.socialImage);
  assert.ok(coverRoute && fallbackRoute);
  const cover = await readDist(coverRoute.path.slice(1) + "index.html");
  assert.match(cover, /property="og:image:type" content="image\/jpeg"/);
  const fallback = await readDist(fallbackRoute.path.slice(1) + "index.html");
  const home = getRouteSeoPayload(routes.find((route) => route.path === "/"));
  assert.ok(
    fallback.includes('property="og:image" content="' + home.image.url + '"'),
  );
});

test("renders indexable home and calendar routes with canonical metadata", async () => {
  const home = await readDist("index.html");
  const calendar = await readDist("eventos/index.html");
  for (const html of [home, calendar]) {
    assert.match(html, /name="robots" content="index, follow"/);
    assert.match(html, /application\/ld\+json/);
  }
  assert.match(home, /rel="canonical" href="https:\/\/fak-kendo\.org\/"/);
});

test("generates the first archive page for the recorded prerender date", async () => {
  const archive = await readDist("eventos/pasados/index.html");
  assert.match(archive, /Eventos pasados/);
  const timestamp = archive.match(
    /<meta name="app-prerendered-at" content="([^"]+)" \/>/,
  )?.[1];
  assert.ok(timestamp, "archive must record its prerender date");
  const now = new Date(timestamp);
  const expected = getPastEvents(now)
    .slice(0, MOBILE_PAST_EVENTS_PAGE_SIZE)
    .map((event) => getEventPath(event, "es", now));
  const links = [
    ...archive.matchAll(/href="(\/eventos\/pasados\/[^"/]+\/)"/g),
  ].map((match) => match[1]);
  assert.deepEqual(links, expected);
});

test("omits breadcrumbs from event and archive routes", async () => {
  const pastEvent = await readDist(
    "eventos/pasados/2do-examen-2026/index.html",
  );
  const englishRoute = getRouteManifest().find(
    (route) => route.eventId === "2do-examen-2026" && route.language === "en",
  );
  const englishPastEvent = englishRoute
    ? await readDist(`${englishRoute.path.slice(1)}index.html`)
    : undefined;
  const archive = await readDist("eventos/pasados/index.html");

  for (const html of [pastEvent, englishPastEvent, archive].filter(Boolean)) {
    assert.doesNotMatch(html, /aria-label="Migas de navegación"/);
    assert.doesNotMatch(html, /aria-label="Breadcrumb"/);
    assert.doesNotMatch(html, /"@type":"BreadcrumbList"/);
    assert.doesNotMatch(html, /#breadcrumb/);
  }
});

test("shares one deterministic prerender timestamp across generated routes", async () => {
  const home = await readDist("index.html");
  const archive = await readDist("eventos/pasados/index.html");
  const timestampPattern =
    /<meta name="app-prerendered-at" content="([^"]+)" \/>/;
  const homeTimestamp = home.match(timestampPattern)?.[1];
  const archiveTimestamp = archive.match(timestampPattern)?.[1];

  assert.ok(homeTimestamp);
  assert.equal(archiveTimestamp, homeTimestamp);
  assert.equal(new Date(homeTimestamp).toISOString(), homeTimestamp);
});
