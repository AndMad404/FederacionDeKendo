import assert from "node:assert/strict";
import test from "node:test";
import {
  addCalendarDays,
  createEventDate,
} from "../../src/app/utils/calendarDate.ts";

import {
  CALENDAR_EVENTS,
  getEventTranslationStatus,
  getLocalizedEvent,
  getLocalizedEvents,
} from "../../dist-ssr/entry-server.js";

import {
  closeSourceModuleLoader,
  loadSourceModule,
} from "../helpers/load-source-module.mjs";

test.after(async () => closeSourceModuleLoader());

test("language switches use each Panamericano canonical slug in both directions", async () => {
  const { getLocalizedPath, isLanguageSwitch } = await loadSourceModule(
    "/src/app/config/i18n.ts",
  );
  const spanish = "/eventos/pasados/1er-panamericano-de-kendo/";
  const english = "/en/events/past/1st-pan-american-kendo/";
  assert.equal(getLocalizedPath(spanish, "en"), english);
  assert.equal(getLocalizedPath(english, "es"), spanish);
  assert.equal(isLanguageSwitch(spanish, english), true);
  assert.equal(isLanguageSwitch(english, spanish), true);
});

const tournament = {
  id: "2026-08-22-3er-torneo",
  title: "3er Torneo",
  date: "2026-08-22",
  startTime: "13:00",
  endTime: "17:00",
  timeZone: "America/Costa_Rica",
};

const gasshuku = {
  id: "2026-09-12-gasshuku-monteverde",
  title: "Gasshuku Monteverde",
  date: "2026-09-12",
  endDate: "2026-09-14",
  timeZone: "America/Costa_Rica",
};

const publishedGasshuku = CALENDAR_EVENTS.find(
  ({ id }) => id === "gasshuku-monteverde",
);

test("event time distinguishes multiple days, timed days and missing hours", async () => {
  const { formatEventTime } = await loadSourceModule(
    "/src/app/utils/calendarEventPresentation.ts",
  );

  assert.equal(formatEventTime(gasshuku), "Todos los días");
  assert.equal(formatEventTime(gasshuku, "en"), "Every day");
  assert.equal(formatEventTime(tournament), "1:00p.m. - 5:00p.m.");
  assert.equal(formatEventTime(tournament, "en"), "1:00 PM - 5:00 PM");
  for (const [startTime, expected] of [
    ["00:00", "12:00a.m."],
    ["09:05", "9:05a.m."],
    ["12:00", "12:00p.m."],
    ["23:30", "11:30p.m."],
  ]) {
    assert.equal(
      formatEventTime({ ...tournament, startTime, endTime: undefined }),
      expected,
    );
  }
  assert.equal(
    formatEventTime({ ...tournament, endDate: "2026-08-23" }),
    "Todos los días",
  );
  // An all-day Calendar end date is exclusive: next day means one day.
  assert.equal(
    formatEventTime({ date: "2026-08-22", endDate: "2026-08-23" }),
    "Horario por confirmar",
  );
  assert.equal(
    formatEventTime({ date: "2026-08-22" }),
    "Horario por confirmar",
  );
});

test("events move directly from upcoming to past at their local end", async () => {
  const { getUpcomingEvents, isPastEvent } = await loadSourceModule(
    "/src/app/utils/calendarEvents.ts",
  );
  const { getEventPath, getPastEvents, EVENT_PATHS } = await loadSourceModule(
    "/src/app/utils/eventRoutes.ts",
  );
  const timedEvent = CALENDAR_EVENTS.find(
    (event) => event.startTime && event.endTime && !event.endDate,
  );
  assert.ok(timedEvent, "The calendar must contain a single-day timed event");
  const { date, startTime, endTime, timeZone } = timedEvent;
  const lastDay = addCalendarDays(date, 1);
  const exclusiveEnd = addCalendarDays(lastDay, 1);
  const fixture = {
    id: "event-transition",
    title: "Event transition",
    date,
    timeZone,
  };
  const cases = [
    ["timed", { startTime, endTime }, createEventDate(date, endTime, timeZone)],
    [
      "timed over several days",
      { startTime, endTime, endDate: lastDay },
      createEventDate(lastDay, endTime, timeZone),
    ],
    ["all-day", {}, createEventDate(lastDay, undefined, timeZone)],
    [
      "all-day over several days",
      { endDate: exclusiveEnd },
      createEventDate(exclusiveEnd, undefined, timeZone),
    ],
    [
      "start time only",
      { startTime },
      new Date(
        createEventDate(date, startTime, timeZone).getTime() + 60 * 60 * 1000,
      ),
    ],
  ];

  for (const [label, schedule, endsAt] of cases) {
    const event = { ...fixture, ...schedule };
    const justBeforeEnd = new Date(endsAt.getTime() - 1);
    assert.deepEqual(getUpcomingEvents([event], justBeforeEnd), [event], label);
    assert.equal(isPastEvent(event, justBeforeEnd), false, label);
    assert.deepEqual(getUpcomingEvents([event], endsAt), [], label);
    assert.equal(isPastEvent(event, endsAt), true, label);
  }

  const endsAt = createEventDate(date, endTime, timeZone);
  const justBeforeEnd = new Date(endsAt.getTime() - 1);
  const includesTimedEvent = (events) =>
    events.some(({ id }) => id === timedEvent.id);
  assert.equal(includesTimedEvent(getPastEvents(justBeforeEnd)), false);
  assert.equal(includesTimedEvent(getPastEvents(endsAt)), true);
  assert.ok(
    getEventPath(timedEvent, "es", endsAt).startsWith(EVENT_PATHS.es.archived),
  );
});

test("identifies explicit external announcements and legacy #EventoExterno descriptions", async () => {
  const { isExternalEvent } = await loadSourceModule(
    "/src/app/utils/calendarEvents.ts",
  );

  assert.equal(
    isExternalEvent({ summary: "#EventoExterno Seminario de CLAK" }),
    true,
  );

  assert.equal(isExternalEvent({ summary: "Seminario" }), false);
  assert.equal(isExternalEvent({ summary: "Seminario", external: true }), true);
  assert.equal(
    isExternalEvent({ summary: "Seminario", external: false }),
    false,
  );
  assert.equal(
    isExternalEvent({ summary: "#EventoExterno", external: false }),
    true,
  );
});

test("uses the reviewed English Gasshuku translation from the editorial record", () => {
  assert.ok(publishedGasshuku);
  const localized = getLocalizedEvent(publishedGasshuku, "en");

  assert.equal(getEventTranslationStatus(publishedGasshuku), "valid");
  assert.equal(localized?.title, "Gasshuku Monteverde");
  assert.match(localized?.summary ?? "", /round-trip transportation/);
  assert.doesNotMatch(localized?.summary ?? "", /La participación incluye/);
});

test("classifies unavailable editorial translations and falls back to Spanish", () => {
  const missing = {
    ...publishedGasshuku,
    id: "not-translated",
    aliases: [],
  };

  const stale = {
    ...publishedGasshuku,
    title: "Gasshuku Monteverde actualizado",
  };

  assert.equal(getEventTranslationStatus(missing), "missing");
  assert.equal(getEventTranslationStatus(stale), "stale");
  assert.deepEqual(getLocalizedEvent(missing, "en"), missing);
  assert.deepEqual(getLocalizedEvent(stale, "en"), stale);
});

test("preserves reviewed translations through a URL change without accepting changed source content", () => {
  const renamed = {
    ...publishedGasshuku,
    id: "gasshuku-renamed",
    aliases: [publishedGasshuku.id, ...publishedGasshuku.aliases],
  };
  assert.equal(getEventTranslationStatus(renamed), "valid");
  assert.match(
    getLocalizedEvent(renamed, "en").summary,
    /round-trip transportation/,
  );
  const changed = { ...renamed, summary: "Descripcion actualizada" };
  assert.equal(getEventTranslationStatus(changed), "stale");
  assert.deepEqual(getLocalizedEvent(changed, "en"), changed);
});

test("keeps untranslated events available in both route languages", () => {
  const stale = {
    ...publishedGasshuku,
    summary: "Texto español actualizado.",
  };

  assert.deepEqual(getLocalizedEvents([stale], "en"), [stale]);
  assert.deepEqual(getLocalizedEvents([stale], "es"), [stale]);
});
