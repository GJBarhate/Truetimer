import { describe, expect, it } from "vitest";
import { buildTodayDashboard } from "./today";
import type { Category, Session } from "./types";

const category: Category = {
  id: "writing",
  name: "Writing",
  icon: "✦",
  goal: 120,
  goalSeconds: 7200,
};

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 7, day, hour, minute).toISOString();

const completed = (id: string, start: string, end: string): Session => ({
  id,
  categoryId: category.id,
  startedAt: start,
  endedAt: end,
  status: "completed",
  segments: [{ start, end }],
});

describe("Today dashboard", () => {
  it("builds selected-category today and historical comparisons", () => {
    const sessions = [
      completed("today", at(22, 9), at(22, 10, 20)),
      completed("yesterday", at(21, 9), at(21, 9, 45)),
      completed("older", at(20, 9), at(20, 10)),
    ];
    const dashboard = buildTodayDashboard(
      [category],
      sessions,
      category.id,
      new Date(at(22, 12)).getTime(),
    );
    expect(dashboard.activeCategory?.todaySeconds).toBe(4800);
    expect(dashboard.activeCategory?.yesterdaySeconds).toBe(2700);
    expect(dashboard.activeCategory?.dayBeforeYesterdaySeconds).toBe(3600);
    expect(dashboard.activeCategory?.remainingSeconds).toBe(2400);
    expect(dashboard.activeCategory?.progressPercent).toBeCloseTo(66.67, 1);
    expect(dashboard.activeCategory?.trendSeconds).toBe(2100);
  });

  it("falls back safely when there is no active category", () => {
    const dashboard = buildTodayDashboard([], [], "missing", Date.now());
    expect(dashboard.activeCategory).toBeNull();
    expect(dashboard.categorySnapshots).toHaveLength(0);
  });

  it("keeps the accumulated total after a stop and restart", () => {
    const sessions: Session[] = [
      completed("first", at(22, 9), at(22, 9, 1)),
      completed("second", at(22, 9, 10), at(22, 9, 12)),
    ];
    const dashboard = buildTodayDashboard(
      [category],
      sessions,
      category.id,
      new Date(at(22, 9, 13)).getTime(),
    );

    expect(dashboard.activeCategory?.todaySeconds).toBe(180);
  });

});
