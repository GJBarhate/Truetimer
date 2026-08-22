import { describe, expect, it } from "vitest";
import {
  formatGoal,
  goalSecondsFor,
  localDateTime,
  periodDays,
  sessionSeconds,
  splitIntervalByDay,
  summarizeDay,
} from "./time";
import {
  createSession,
  pauseSession,
  resumeSession,
  stopSession,
} from "./timer";
import type { Category, Session } from "./types";

const at = (day: number, hour: number, minute = 0, second = 0) =>
  new Date(2026, 7, day, hour, minute, second).toISOString();

const categories: Category[] = [
  { id: "job", name: "Job", icon: "✦", goal: 600, goalSeconds: 36_000 },
  {
    id: "prep",
    name: "Interview prep",
    icon: "◒",
    goal: 480,
    goalSeconds: 28_800,
  },
];

const completed = (
  id: string,
  categoryId: string,
  start: string,
  end: string,
): Session => ({
  id,
  categoryId,
  startedAt: start,
  endedAt: end,
  status: "completed",
  segments: [{ start, end }],
});

describe("timer lifecycle", () => {
  it("starts, pauses, resumes, and stops without losing accumulated time", () => {
    const started = createSession("s1", "job", at(22, 9));
    const paused = pauseSession(started, at(22, 9, 7));
    expect(paused.status).toBe("paused");
    expect(sessionSeconds(paused, new Date(at(22, 12)).getTime())).toBe(420);

    const resumed = resumeSession(paused, at(22, 9, 9));
    expect(sessionSeconds(resumed, new Date(at(22, 9, 10)).getTime())).toBe(
      480,
    );

    const stopped = stopSession(resumed, at(22, 9, 15));
    expect(stopped.status).toBe("completed");
    expect(sessionSeconds(stopped)).toBe(780);
  });

  it("does not keep counting a paused session", () => {
    const paused = pauseSession(
      createSession("s1", "job", at(22, 9)),
      at(22, 9, 7),
    );
    expect(sessionSeconds(paused, new Date(at(22, 18)).getTime())).toBe(420);
  });

  it("keeps the same-day total when a stopped timer is started again", () => {
    const sessions = [
      completed("s1", "job", at(22, 9), at(22, 10)),
      completed("s2", "job", at(22, 11), at(22, 12)),
    ];
    const summary = summarizeDay(new Date(at(22, 12)), sessions, categories);
    expect(summary.byCategory.job).toBe(7200);
    expect(summary.focusedSeconds).toBe(7200);
  });

  it("starts a new daily bucket on the next local calendar day", () => {
    const sessions = [completed("s1", "job", at(22, 23), at(23, 1))];
    expect(
      summarizeDay(new Date(at(22, 23)), sessions, categories).focusedSeconds,
    ).toBe(3600);
    expect(
      summarizeDay(new Date(at(23, 12)), sessions, categories).focusedSeconds,
    ).toBe(3600);
  });
});

describe("goal and date calculations", () => {
  it("combines category totals as 7h / 18h and rounds to 39%", () => {
    const sessions = [
      completed("job-session", "job", at(22, 8), at(22, 12)),
      completed("prep-session", "prep", at(22, 13), at(22, 16)),
    ];
    const summary = summarizeDay(new Date(at(22, 18)), sessions, categories);
    expect(summary.focusedSeconds).toBe(25_200);
    expect(summary.goalSeconds).toBe(64_800);
    expect(
      Math.round((summary.focusedSeconds / summary.goalSeconds) * 100),
    ).toBe(39);
  });

  it("supports legacy minute goals and readable hour/minute/second goals", () => {
    expect(
      goalSecondsFor({ id: "legacy", name: "Legacy", icon: "✦", goal: 45 }),
    ).toBe(2700);
    expect(formatGoal(3661)).toBe("1h 1m 1s");
  });

  it("splits a cross-midnight interval into local-day buckets", () => {
    expect(
      splitIntervalByDay(
        new Date(at(22, 23, 30)).getTime(),
        new Date(at(23, 0, 30)).getTime(),
      ),
    ).toEqual([
      { key: "2026-08-22", seconds: 1800 },
      { key: "2026-08-23", seconds: 1800 },
    ]);
  });

  it("rejects malformed manual date/time input and supports seconds", () => {
    expect(localDateTime("2026-08-22", "09:15:30")?.getSeconds()).toBe(30);
    expect(localDateTime("not-a-date", "09:15:30")).toBeNull();
    expect(localDateTime("2026-08-22", "not-a-time")).toBeNull();
  });

  it.each([7, 30, 90])(
    "returns exactly %i days for an insight range",
    (length) => {
      expect(periodDays(length, new Date(at(22, 12)))).toHaveLength(length);
    },
  );
});
