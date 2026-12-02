import {
  getGoogleMapsPlaceName,
  parseGoogleMapsUrl,
} from "../src/app/utils/googleMapsLocation.ts";
import type { RegistryEvent } from "./calendar-sync-types.ts";

const shortMapHosts = new Set(["maps.app.goo.gl", "goo.gl"]);

async function resolvePlaceName(url: URL) {
  const signal = AbortSignal.timeout(5_000);
  try {
    for (
      let redirects = 0;
      redirects < 3 && shortMapHosts.has(url.hostname);
      redirects++
    ) {
      const response = await fetch(url, { redirect: "manual", signal });
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location)
        return undefined;

      const target = parseGoogleMapsUrl(new URL(location, url).href);
      if (!target) return undefined;
      url = target;
    }
    return getGoogleMapsPlaceName(url);
  } catch {
    // The original share link remains usable if Maps cannot supply its name.
    return undefined;
  }
}

export async function resolveCalendarMapLocations(
  events: RegistryEvent[],
  previousEvents: RegistryEvent[],
) {
  const labels = new Map<string, Promise<string | undefined>>();
  for (const { location, locationName } of previousEvents) {
    if (location && locationName)
      labels.set(location, Promise.resolve(locationName));
  }
  await Promise.all(
    events.map(async (event) => {
      const url = event.location && parseGoogleMapsUrl(event.location);
      if (!url || !event.location) return;

      const location = event.location;
      const label = labels.get(location) ?? resolvePlaceName(url);
      labels.set(location, label);
      const locationName = await label;
      if (locationName) event.locationName = locationName;
    }),
  );
}
