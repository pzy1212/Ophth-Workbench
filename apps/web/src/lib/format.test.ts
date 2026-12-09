import { expect, it } from "vitest";

import { formatClock, formatShortDate, getLocalIsoDate } from "./format";

it("displays UTC timestamps on the same Shanghai date as calendar selectors", () => {
  const timestamp = "2026-09-11T16:30:00Z";
  expect(getLocalIsoDate(new Date(timestamp))).toBe("2026-09-12");
  expect(formatShortDate(timestamp)).toBe(formatShortDate("2026-09-12"));
  expect(formatClock(timestamp)).toBe("00:30");
});
