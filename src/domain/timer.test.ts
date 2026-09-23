import { describe, expect, it } from "vitest";
import {
  createSession,
  pauseSession,
  resumeSession,
  selectActiveSession,
  stopSession,
} from "./timer";
import { sessionSeconds } from "./time";

describe("timer lifecycle", () => {
  it("keeps one session across pause and resume segments", () => {
    const started = createSession("session", "writing", "2026-08-22T09:00:00.000Z");
    const paused = pauseSession(started, "2026-08-22T09:25:00.000Z");
    const resumed = resumeSession(paused, "2026-08-22T09:30:00.000Z");
    const stopped = stopSession(resumed, "2026-08-22T09:40:00.000Z");

    expect(stopped.id).toBe("session");
    expect(stopped.status).toBe("completed");
    expect(stopped.segments).toEqual([
      { start: "2026-08-22T09:00:00.000Z", end: "2026-08-22T09:25:00.000Z" },
      { start: "2026-08-22T09:30:00.000Z", end: "2026-08-22T09:40:00.000Z" },
    ]);
  });

  it("keeps the optional planned focus block on the session", () => {
    expect(
      createSession("session", "writing", "2026-08-22T09:00:00.000Z", "plan-1", "Writing block"),
    ).toMatchObject({ planItemId: "plan-1", label: "Writing block" });
  });

  it("keeps the explicitly selected session instead of reverting to the first record", () => {
    const first = createSession("a", "writing", "2026-08-22T09:00:00.000Z");
    const second = createSession("b", "coding", "2026-08-22T10:00:00.000Z");
    expect(selectActiveSession([first, second], "b")?.id).toBe("b");
  });

  it("falls back deterministically after reload: running first, then newest paused", () => {
    const oldPaused = pauseSession(
      createSession("a", "writing", "2026-08-22T09:00:00.000Z"),
      "2026-08-22T09:05:00.000Z",
    );
    const newestPaused = pauseSession(
      createSession("b", "coding", "2026-08-22T11:00:00.000Z"),
      "2026-08-22T11:05:00.000Z",
    );
    const running = createSession("c", "research", "2026-08-22T08:00:00.000Z");
    expect(selectActiveSession([oldPaused, newestPaused, running])?.id).toBe("c");
    expect(selectActiveSession([oldPaused, newestPaused])?.id).toBe("b");
    expect(selectActiveSession([oldPaused, newestPaused], "missing")).toBe(newestPaused);
  });

  it("makes repeated controls safe and idempotent", () => {
    const session = createSession("session", "writing", "2026-08-22T09:00:00.000Z");
    const paused = pauseSession(session, "2026-08-22T09:10:00.000Z");

    expect(pauseSession(paused, "2026-08-22T09:11:00.000Z")).toBe(paused);
    expect(resumeSession(session)).toBe(session);
    expect(stopSession(stopSession(paused, "2026-08-22T09:20:00.000Z"), "2026-08-22T09:21:00.000Z").endedAt)
      .toBe("2026-08-22T09:20:00.000Z");
  });

  it("does not count a paused break after resuming", () => {
    const session = createSession("session", "writing", "2026-08-22T09:00:00.000Z");
    const paused = pauseSession(session, "2026-08-22T09:00:10.000Z");
    const resumed = resumeSession(paused, "2026-08-22T09:01:00.000Z");

    expect(sessionSeconds(resumed, new Date("2026-08-22T09:01:00.000Z").getTime())).toBe(10);
    expect(sessionSeconds(resumed, new Date("2026-08-22T09:01:10.000Z").getTime())).toBe(20);

    const pausedAgain = pauseSession(
      resumed,
      "2026-08-22T09:01:10.000Z",
    );
    expect(pausedAgain.segments).toEqual([
      { start: "2026-08-22T09:00:00.000Z", end: "2026-08-22T09:00:10.000Z" },
      { start: "2026-08-22T09:01:00.000Z", end: "2026-08-22T09:01:10.000Z" },
    ]);
    expect(sessionSeconds(pausedAgain)).toBe(20);
  });
});
