export function createIcs(events) {
  return [
    "BEGIN:VCALENDAR",
    ...events.flatMap(
      ({ uid, date = "20260808", title = "Examen", location }) => [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTART;VALUE=DATE:${date}`,
        `SUMMARY:${title}`,
        ...(location ? [`LOCATION:${location.replace(/,/g, "\\,")}`] : []),
        "END:VEVENT",
      ],
    ),
    "END:VCALENDAR",
  ].join("\n");
}
