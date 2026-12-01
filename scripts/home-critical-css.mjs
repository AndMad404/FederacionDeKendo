import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "postcss";

const stylesheetTag =
  /<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="(\/assets\/[^"]+\.css)")[^>]*>/;
const leadingClass = /^\.((?:[\w-]|\\(?:[\da-f]{1,6}\s?|[^\n\r\f]))+)/i;
const htmlEntities = {
  "&amp;": "&",
  "&quot;": '"',
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
};

function getMarkupClasses(markup) {
  const classes = new Set();
  for (const [, attribute] of markup.matchAll(/\sclass="([^"]*)"/g)) {
    const decoded = attribute.replace(
      /&(?:amp|quot|#x27|lt|gt);/g,
      (entity) => htmlEntities[entity],
    );
    for (const name of decoded.split(/\s+/)) classes.add(name);
  }
  return classes;
}

function getUtilityClass(selector) {
  return selector
    .trim()
    .match(leadingClass)?.[1]
    .replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_, hex, character) =>
      hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : character,
    );
}

export async function createHomeStyleRenderer(baseHtml, distDir) {
  const [stylesheet, href] = baseHtml.match(stylesheetTag) ?? [];
  if (!stylesheet) return (html) => html;

  const css = parse(await readFile(path.join(distDir, href.slice(1)), "utf8"));

  return (html, bodyHtml) => {
    const classes = getMarkupClasses(bodyHtml);
    const critical = css.clone();
    let removedUtilities = 0;

    // Keep the base layers and every breakpoint used by the prerendered home.
    critical.walkAtRules("layer", (layer) => {
      if (layer.params !== "utilities") return;
      layer.walkRules((rule) => {
        if (rule.parent.type === "rule") return;
        const utilityClasses = rule.selectors.map(getUtilityClass);
        if (utilityClasses.every((name) => name && !classes.has(name))) {
          rule.remove();
          removedUtilities++;
        }
      });
    });
    if (!removedUtilities) return html;

    const deferred = stylesheet.replace(
      'rel="stylesheet"',
      'rel="stylesheet" media="print" data-home-styles',
    );
    return html.replace(stylesheet, () =>
      [
        "<style data-home-critical-css>",
        critical.toString().replace(/<\/style/gi, "\\3c /style"),
        "</style>",
        deferred,
        '<script defer src="/home-styles.js"></script>',
        "<noscript>" + stylesheet + "</noscript>",
      ].join("\n    "),
    );
  };
}
