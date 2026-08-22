import type { Category, DaySummary, Session } from "./types";

export const DAY_SECONDS = 86400;

export const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());

export const parseDate = (value: unknown): Date | null => {
  const date =
    value instanceof Date
      ? new Date(value.getTime())
      : new Date(String(value ?? ""));
  return isValidDate(date) ? date : null;
};

export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const fromDayKey = (key: string) => {
  const date = new Date(`${key}T12:00:00`);
  return isValidDate(date) ? date : new Date();
};

export const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const addDays = (date: Date, amount: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);

export const goalSecondsFor = (category: Category) =>
  Math.max(
    1,
    Number.isFinite(category.goalSeconds)
      ? Number(category.goalSeconds)
      : Math.max(1, category.goal) * 60,
  );

export const formatDuration = (seconds: number, compact = false) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  if (compact && hours > 0) return `${hours}h ${minutes}m`;
  if (hours > 0)
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
};

export const formatGoal = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  const parts = [] as string[];
  if (hours) parts.push(`${hours}h`);
  if (minutes || hours === 0) parts.push(`${minutes}m`);
  if (remainder) parts.push(`${remainder}s`);
  return parts.join(" ");
};

export const localDateTime = (date: string, time: string) => {
  const normalizedTime = /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time;
  const parsed = new Date(`${date}T${normalizedTime}`);
  return isValidDate(parsed) ? parsed : null;
};

export const sessionIntervals = (session: Session, now = Date.now()) => {
  const intervals: Array<[number, number]> = [];
  for (const segment of Array.isArray(session.segments)
    ? session.segments
    : []) {
    const start = parseDate(segment.start)?.getTime();
    const end = parseDate(segment.end)?.getTime();
    if (start !== undefined && end !== undefined && end > start)
      intervals.push([start, end]);
  }
  if (session.status === "running") {
    const lastEnd = intervals.at(-1)?.[1];
    const start =
      parseDate(session.activeStartedAt)?.getTime() ??
      lastEnd ??
      parseDate(session.startedAt)?.getTime();
    if (start !== undefined && now > start) intervals.push([start, now]);
  }
  return intervals;
};

export const sessionSeconds = (session: Session, now = Date.now()) =>
  sessionIntervals(session, now).reduce(
    (sum, [start, end]) => sum + (end - start) / 1000,
    0,
  );

export const splitIntervalByDay = (startMs: number, endMs: number) => {
  const chunks: Array<{ key: string; seconds: number }> = [];
  let cursor = startMs;
  while (cursor < endMs) {
    const cursorDate = new Date(cursor);
    const nextDay = new Date(
      cursorDate.getFullYear(),
      cursorDate.getMonth(),
      cursorDate.getDate() + 1,
    ).getTime();
    const chunkEnd = Math.min(nextDay, endMs);
    chunks.push({
      key: dayKey(cursorDate),
      seconds: Math.max(0, (chunkEnd - cursor) / 1000),
    });
    cursor = chunkEnd;
  }
  return chunks;
};

export const sessionSecondsForDay = (
  session: Session,
  key: string,
  now = Date.now(),
) =>
  sessionIntervals(session, now).reduce(
    (sum, [start, end]) =>
      sum +
      splitIntervalByDay(start, end)
        .filter((chunk) => chunk.key === key)
        .reduce((chunkSum, chunk) => chunkSum + chunk.seconds, 0),
    0,
  );

export const summarizeDay = (
  date: Date,
  sessions: Session[],
  categories: Category[],
  now = Date.now(),
): DaySummary => {
  const key = dayKey(date);
  const byCategory: Record<string, number> = {};
  let focusedSeconds = 0;
  let sessionCount = 0;
  for (const session of sessions) {
    let counted = false;
    for (const [start, end] of sessionIntervals(session, now)) {
      for (const chunk of splitIntervalByDay(start, end)) {
        if (chunk.key === key) {
          byCategory[session.categoryId] =
            (byCategory[session.categoryId] || 0) + chunk.seconds;
          focusedSeconds += chunk.seconds;
          counted = true;
        }
      }
    }
    if (counted) sessionCount += 1;
  }
  const goalSeconds = categories
    .filter((category) => !category.archived)
    .reduce((sum, category) => sum + goalSecondsFor(category), 0);
  return { key, date, focusedSeconds, goalSeconds, sessionCount, byCategory };
};

export const periodDays = (length: number, end = new Date()) =>
  Array.from({ length }, (_, index) =>
    addDays(startOfDay(end), -(length - index - 1)),
  );

export const streak = (
  sessions: Session[],
  categories: Category[],
  now = Date.now(),
) => {
  const active = new Set<string>();
  for (let offset = 0; offset <= 366; offset += 1) {
    const date = addDays(new Date(now), -offset);
    if (summarizeDay(date, sessions, categories, now).focusedSeconds > 0)
      active.add(dayKey(date));
  }
  let cursor = startOfDay(new Date(now));
  if (!active.has(dayKey(cursor)) && active.has(dayKey(addDays(cursor, -1))))
    cursor = addDays(cursor, -1);
  let count = 0;
  while (active.has(dayKey(cursor))) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
};
