import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import {
  CALENDAR_EVENTS,
  EVENT_GALLERY_CONTRACT,
  getEventGalleryLayout,
  getEventRedirects,
  getRouteHeadDescriptors,
  getRouteManifest,
  getRouteMeta,
  getRouteSeoPayload,
  getRouteSitemapImageUrls,
  isArchivedEventPath,
  render,
} from "../dist-ssr/entry-server.js";
import { validateLlmsTxt } from "./check-llms-txt.mjs";
import {
  generateLlmsTxt,
  generateRobotsTxt,
} from "./generate-crawler-files.mjs";
import { createHomeStyleRenderer } from "./home-critical-css.mjs";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const baseHtml = await readFile(path.join(DIST_DIR, "index.html"), "utf8");
const renderHomeStyles = await createHomeStyleRenderer(baseHtml, DIST_DIR);
const prerenderedAt = new Date().toISOString();
const eventLayoutScript = `(${getEventGalleryLayout.toString()})(${JSON.stringify(EVENT_GALLERY_CONTRACT)})?.measure();\n`;
const eventLayoutHash = createHash("sha256")
  .update(eventLayoutScript)
  .digest("hex")
  .slice(0, 12);
const eventLayoutSrc = `/assets/event-gallery-layout-${eventLayoutHash}.js`;
await writeFile(
  path.join(DIST_DIR, eventLayoutSrc.slice(1)),
  eventLayoutScript,
);

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeText(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
}

function latestIsoTimestamp(values) {
  const timestamps = values
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));

  return timestamps.length
    ? new Date(Math.max(...timestamps)).toISOString()
    : undefined;
}

function getRouteLastModified(route) {
  if (route.component !== "event" || !route.eventId) return undefined;

  const event = CALENDAR_EVENTS.find(
    (candidate) => candidate.id === route.eventId,
  );
  if (!event) return undefined;

  const isPast = isArchivedEventPath(route.path);

  return latestIsoTimestamp(
    isPast
      ? [event.sourceUpdatedAt, event.archiveEligibleAt]
      : [event.sourceUpdatedAt],
  );
}

function managedHead(route) {
  return getRouteHeadDescriptors(route)
    .map((descriptor) => {
      const attributes = Object.entries(descriptor.attributes)
        .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
        .join(" ");
      const opening = `${descriptor.tag} ${attributes}`;

      if (descriptor.tag === "script") {
        return `    <${opening}>${descriptor.text ?? ""}</script>`;
      }

      return `    <${opening} />`;
    })
    .join("\n");
}

function stripManagedHead(html) {
  return html
    .replace(/\n\s*<(?:link|meta)\s+[^>]*data-route-seo[^>]*>/gi, "")
    .replace(/\n\s*<script\s+[^>]*data-route-seo[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/\n\s*<link\s+rel="preload"[^>]*\s+as="image"[^>]*>/gi, "")
    .replace(/\n\s*<link\s+rel="canonical"[^>]*>/gi, "")
    .replace(/\n\s*<meta\s+name="(?:description|robots)"[^>]*>/gi, "")
    .replace(/\n\s*<meta\s+name="author"[^>]*>/gi, "")
    .replace(/\n\s*<meta\s+property="og:[^"]+"[^>]*>/gi, "")
    .replace(
      /\n\s*<script\s+type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi,
      "",
    );
}

function renderRouteHtml(route) {
  const seo = getRouteSeoPayload(route);
  let html = stripManagedHead(baseHtml);

  html = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeText(seo.title)}</title>`,
  );
  html = html.replace(
    /<html\s+lang="[^"]+"/i,
    `<html lang="${route.language}"`,
  );

  const bodyHtml = render(route.path, prerenderedAt);
  const hasThumbnails =
    route.component === "event" &&
    bodyHtml.includes(` ${EVENT_GALLERY_CONTRACT.thumbnails}=`);
  if (hasThumbnails) {
    html = html.replace(
      "</head>",
      `    <link rel="preload" as="script" href="${eventLayoutSrc}" />\n  </head>`,
    );
  }
  html = html.replace(
    '<div id="root"></div>',
    () =>
      `<div id="root">${bodyHtml}</div>` +
      (hasThumbnails ? `\n    <script src="${eventLayoutSrc}"></script>` : ""),
  );

  html = html.replace(
    /(<title>[\s\S]*?<\/title>)/i,
    `$1\n${managedHead(route)}`,
  );

  if (route.component === "home") {
    html = renderHomeStyles(html, bodyHtml);
  }

  return html.replace(
    "</head>",
    `    <meta name="app-prerendered-at" content="${prerenderedAt}" />\n  </head>`,
  );
}

async function writeRouteHtml(route) {
  const outputDir =
    route.path === "/"
      ? DIST_DIR
      : path.join(DIST_DIR, route.path.replace(/^\//, ""));
  const outputPath = path.join(outputDir, "index.html");

  await mkdir(outputDir, { recursive: true });
  await writeFile(outputPath, renderRouteHtml(route), "utf8");
  console.log(`generated ${path.relative(ROOT, outputPath)}`);
}

function renderNotFoundHtml() {
  const seo = getRouteSeoPayload(getRouteMeta("/404-not-found/"));
  let html = stripManagedHead(baseHtml);

  html = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeText(seo.title)}</title>`,
  );
  html = html.replace(/<html\s+lang="[^"]+"/i, '<html lang="es"');

  const bodyHtml = render("/404-not-found/", prerenderedAt);
  html = html.replace(
    '<div id="root"></div>',
    `<div id="root">${bodyHtml}</div>`,
  );

  return html.replace(
    "</head>",
    `    <meta name="app-prerendered-at" content="${prerenderedAt}" />\n${managedHead(getRouteMeta("/404-not-found/"))}\n  </head>`,
  );
}

async function writeNotFoundHtml() {
  const outputPath = path.join(DIST_DIR, "404.html");

  await writeFile(outputPath, renderNotFoundHtml(), "utf8");
  console.log(`generated ${path.relative(ROOT, outputPath)}`);
}

const routes = getRouteManifest({ includeEventPhotos: true });
const socialImages = new Map(
  routes.flatMap(({ socialImage }) =>
    socialImage ? [[socialImage.url, socialImage.source]] : [],
  ),
);
for (const [url, source] of socialImages) {
  const destination = path.join(DIST_DIR, url.slice(1));
  await mkdir(path.dirname(destination), { recursive: true });
  await sharp(path.join(DIST_DIR, source.slice(1)))
    .flatten({ background: "#fff" })
    .jpeg({ quality: 85, mozjpeg: true })
    .toFile(destination);
}

for (const route of routes) {
  await writeRouteHtml(route);
}

await writeNotFoundHtml();

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ...routes.flatMap((route) => {
    const seo = getRouteSeoPayload(route);
    const lastModified = getRouteLastModified(route);
    return seo.robots === "index, follow" && seo.canonicalUrl
      ? [
          "  <url>",
          `    <loc>${escapeText(seo.canonicalUrl)}</loc>`,
          ...(lastModified
            ? [`    <lastmod>${escapeText(lastModified)}</lastmod>`]
            : []),
          ...getRouteSitemapImageUrls(route).flatMap((imageUrl) => [
            "    <image:image>",
            `      <image:loc>${escapeText(imageUrl)}</image:loc>`,
            "    </image:image>",
          ]),
          "  </url>",
        ]
      : [];
  }),
  "</urlset>",
  "",
].join("\n");

await writeFile(path.join(DIST_DIR, "sitemap.xml"), sitemap, "utf8");
console.log("generated dist\\sitemap.xml");

const indexablePaths = new Set(
  routes.flatMap((route) => {
    const seo = getRouteSeoPayload(route);
    return seo.robots === "index, follow" && seo.canonicalUrl
      ? [new URL(seo.canonicalUrl).pathname]
      : [];
  }),
);
const llmsTxt = generateLlmsTxt(routes, getRouteSeoPayload);
const llmsValidation = validateLlmsTxt(llmsTxt, indexablePaths);
if (!llmsValidation.compliant) {
  throw new Error(
    `Generated llms.txt is invalid: ${llmsValidation.alarms.join(" ")}`,
  );
}
await writeFile(path.join(DIST_DIR, "llms.txt"), llmsTxt, "utf8");
console.log("generated dist\\llms.txt");

const robotsTxt = generateRobotsTxt(routes, getRouteSeoPayload);
await writeFile(path.join(DIST_DIR, "robots.txt"), robotsTxt, "utf8");
console.log("generated dist\\robots.txt");

const eventRedirects = getEventRedirects();
// Cloudflare Pages counts rules after the first wildcard toward the dynamic limit.
const redirects = [
  ...eventRedirects.filter(({ from }) => !from.includes("*")),
  ...eventRedirects.filter(({ from }) => from.includes("*")),
]
  .map(({ from, to }) => `${from} ${to} 301`)
  .join("\n");
await writeFile(
  path.join(DIST_DIR, "_redirects"),
  redirects ? `${redirects}\n` : "",
  "utf8",
);
console.log("generated dist\\_redirects");
