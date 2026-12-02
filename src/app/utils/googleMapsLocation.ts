const plusCodePrefix =
  /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,7}(?=\s|,|$)/iu;

export function startsWithPlusCode(value: string) {
  return plusCodePrefix.test(value.trimStart());
}

export function parseGoogleMapsUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    return undefined;

  const { hostname, pathname } = url;
  if (
    hostname === "maps.app.goo.gl" ||
    hostname === "maps.google.com" ||
    (hostname === "goo.gl" && pathname.startsWith("/maps/")) ||
    ((hostname === "www.google.com" || hostname === "google.com") &&
      (pathname === "/maps" || pathname.startsWith("/maps/")))
  )
    return url;
}

export function getGoogleMapsPlaceName(url: URL) {
  const place = /^\/maps\/place\/([^/@]+)/.exec(url.pathname)?.[1];
  if (!place) return undefined;
  try {
    const label = decodeURIComponent(
      place
        .replace(
          /^([23456789CFGHJMPQRVWX]{2,8})\+(?=[23456789CFGHJMPQRVWX]{2,7}(?:\+|,|$))/iu,
          "$1%2B",
        )
        .replace(/\+/g, " "),
    ).trim();
    const name = startsWithPlusCode(label)
      ? label.replace(plusCodePrefix, "").split(",", 1)[0].trim()
      : label;
    return name || undefined;
  } catch {
    return undefined;
  }
}
