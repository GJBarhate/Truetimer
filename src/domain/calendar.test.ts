import { describe, expect, it } from "vitest";
import { calendarEventsFor } from "./calendar";

describe("Maharashtra calendar reference events", () => {
  it("exposes Ekadashi without opening the day", () => {
    expect(
      calendarEventsFor("2026-01-14").some((event) =>
        event.name.includes("Ekadashi"),
      ),
    ).toBe(true);
  });
  it("exposes Purnima and Amavasya observances", () => {
    expect(
      calendarEventsFor("2026-01-03").some((event) => event.kind === "purnima"),
    ).toBe(true);
    expect(
      calendarEventsFor("2026-01-18").some(
        (event) => event.kind === "amavasya",
      ),
    ).toBe(true);
  });
  it("keeps Maharashtra holiday provenance", () => {
    expect(calendarEventsFor("2026-11-11")[0]?.source).toBe(
      "maharashtra-government",
    );
  });
});
