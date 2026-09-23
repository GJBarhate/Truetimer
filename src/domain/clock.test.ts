import { describe, expect, it } from "vitest";
import { clockAnglesFor, formatClockTime } from "./clock";

describe("clock helpers", () => {
  it("formats midnight and noon in 12-hour time", () => {
    expect(formatClockTime(new Date(2026, 7, 25, 0, 4, 9))).toBe("12:04:09 AM");
    expect(formatClockTime(new Date(2026, 7, 25, 12, 4, 9))).toBe("12:04:09 PM");
  });

  it("moves the hour hand with minutes", () => {
    expect(clockAnglesFor(new Date(2026, 7, 25, 3, 30, 0))).toEqual({
      hour: 105,
      minute: 180,
      second: 0,
    });
  });
});
