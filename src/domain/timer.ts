import type { Session } from "./types";

export const createSession = (
  id: string,
  categoryId: string,
  startedAt: string,
  planItemId?: string,
  label?: string,
): Session => ({
  id,
  label,
  categoryId,
  planItemId,
  startedAt,
  segments: [],
  activeStartedAt: startedAt,
  status: "running",
});

/** Select the session the UI should keep visible across navigation. */
export const selectActiveSession = (
  sessions: Session[],
  explicitId?: string | null,
) => {
  const active = sessions.filter(
    (session) => session.status === "running" || session.status === "paused",
  );
  const explicit = active.find((session) => session.id === explicitId);
  if (explicit) return explicit;
  return [...active].sort((left, right) => {
    const statusOrder = (session: Session) =>
      session.status === "running" ? 0 : 1;
    return (
      statusOrder(left) - statusOrder(right) ||
      right.startedAt.localeCompare(left.startedAt) ||
      right.id.localeCompare(left.id)
    );
  })[0];
};

export const pauseSession = (session: Session, endedAt: string): Session => {
  if (session.status !== "running") return session;
  const start =
    session.activeStartedAt ||
    session.segments.at(-1)?.end ||
    session.startedAt;
  return {
    ...session,
    status: "paused",
    segments: [...session.segments, { start, end: endedAt }],
    activeStartedAt: undefined,
  };
};

export const resumeSession = (
  session: Session,
  resumedAt = new Date().toISOString(),
): Session =>
  session.status === "paused"
    ? { ...session, status: "running", activeStartedAt: resumedAt }
    : session;

export const stopSession = (session: Session, endedAt: string): Session => {
  if (session.status === "completed") return session;
  const segments =
    session.status === "running"
      ? [
          ...session.segments,
          {
            start:
              session.activeStartedAt ||
              session.segments.at(-1)?.end ||
              session.startedAt,
            end: endedAt,
          },
        ]
      : session.segments;
  return {
    ...session,
    status: "completed",
    endedAt,
    segments,
    activeStartedAt: undefined,
  };
};
