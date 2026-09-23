import { describe, expect, it, vi } from "vitest";
import {
  isCompleteOn,
  movePlanItem,
  planItemsForDay,
  plannedSecondsFor,
  weekdayFor,
} from "./plan";
import type { WeeklyPlanItem } from "./types";
import { loadWeeklyPlan, STORAGE_KEYS } from "./storage";

const item = (id: string, weekday: WeeklyPlanItem["weekday"], order: number): WeeklyPlanItem => ({
  id,
  weekday,
  order,
  kind: "task",
  title: id,
  createdAt: "2026-09-22T00:00:00.000Z",
  updatedAt: "2026-09-22T00:00:00.000Z",
});

describe("weekly plan", () => {
  it("maps local Sunday and Monday into a Monday-first week", () => {
    expect(weekdayFor(new Date(2026, 8, 21))).toBe("mon");
    expect(weekdayFor(new Date(2026, 8, 27))).toBe("sun");
  });

  it("keeps each day independently ordered and moves one item safely", () => {
    const items = [item("two", "mon", 1), item("one", "mon", 0), item("tuesday", "tue", 0)];
    expect(planItemsForDay(items, "mon").map((candidate) => candidate.id)).toEqual(["one", "two"]);
    expect(planItemsForDay(movePlanItem(items, "two", "up"), "mon").map((candidate) => candidate.id)).toEqual(["two", "one"]);
    expect(planItemsForDay(movePlanItem(items, "two", "up"), "tue").map((candidate) => candidate.id)).toEqual(["tuesday"]);
  });

  it("records completion for one real date and calculates planned time", () => {
    const focus = { ...item("focus", "mon", 0), kind: "focus" as const, categoryId: "deep", plannedSeconds: 5400 };
    expect(isCompleteOn(focus, [{ planItemId: "focus", dayKey: "2026-09-21", completedAt: "2026-09-21T10:00:00.000Z" }], new Date(2026, 8, 21))).toBe(true);
    expect(isCompleteOn(focus, [{ planItemId: "focus", dayKey: "2026-09-21", completedAt: "2026-09-21T10:00:00.000Z" }], new Date(2026, 8, 28))).toBe(false);
    expect(plannedSecondsFor([focus, { ...item("task", "mon", 1), plannedSeconds: 1800 }])).toBe(7200);
  });

  it("keeps multiple focus items without category links after reload", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) || null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    store.set(
      STORAGE_KEYS.weeklyPlan,
      JSON.stringify([
        { ...item("wed-one", "wed", 0), kind: "focus", plannedSeconds: 1800 },
        { ...item("wed-two", "wed", 1), kind: "focus", plannedSeconds: 3600 },
      ]),
    );
    expect(loadWeeklyPlan().filter((candidate) => candidate.weekday === "wed")).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});
