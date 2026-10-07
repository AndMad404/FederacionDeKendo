import { designRepresentatives } from "../helpers/design-representatives";
import { registerCalendarLayoutTests } from "../helpers/calendar-layout-suite";

registerCalendarLayoutTests(
  designRepresentatives().filter((page) =>
    ["calendar", "pastEvents", "event"].includes(page.design),
  ),
);
