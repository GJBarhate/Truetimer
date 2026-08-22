import type { Session } from "./types";

export const createSession = (
  id: string,
  categoryId: string,
  startedAt: string,
): Session => ({
  id,
  categoryId,
  startedAt,
  segments: [],
  status: "running",
});

export const pauseSession = (session: Session, endedAt: string): Session => {
  if (session.status !== "running") return session;
  const start = session.segments.at(-1)?.end || session.startedAt;
  return {
    ...session,
    status: "paused",
    segments: [...session.segments, { start, end: endedAt }],
  };
};

export const resumeSession = (session: Session): Session =>
  session.status === "paused" ? { ...session, status: "running" } : session;

export const stopSession = (session: Session, endedAt: string): Session => {
  if (session.status === "completed") return session;
  const segments =
    session.status === "running"
      ? [
          ...session.segments,
          {
            start: session.segments.at(-1)?.end || session.startedAt,
            end: endedAt,
          },
        ]
      : session.segments;
  return { ...session, status: "completed", endedAt, segments };
};
