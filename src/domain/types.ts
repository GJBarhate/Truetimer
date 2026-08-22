export type ThemeMode = "light" | "dark" | "system";

export type Category = {
  id: string;
  name: string;
  icon: string;
  goal: number;
  goalSeconds?: number;
  color?: string;
  archived?: boolean;
};

export type SessionStatus = "running" | "paused" | "completed";

export type SessionSegment = { start: string; end: string };

export type Session = {
  id: string;
  categoryId: string;
  startedAt: string;
  endedAt?: string;
  segments: SessionSegment[];
  /** Start of the currently running segment; omitted by older stored sessions. */
  activeStartedAt?: string;
  status: SessionStatus;
};

export type Preferences = {
  theme: ThemeMode;
  autoFocus?: boolean;
  awayMinutes?: number;
  showFestivals: boolean;
  marathiLabels: boolean;
  reducedMotion?: boolean;
};

export type DaySummary = {
  key: string;
  date: Date;
  focusedSeconds: number;
  goalSeconds: number;
  sessionCount: number;
  byCategory: Record<string, number>;
};

export type TodayCategorySnapshot = {
  categoryId: string;
  todaySeconds: number;
  yesterdaySeconds: number;
  dayBeforeYesterdaySeconds: number;
  goalSeconds: number;
  remainingSeconds: number;
  progressPercent: number;
  trendSeconds: number | null;
};

export type TodayDashboard = {
  activeCategory: TodayCategorySnapshot | null;
  totalTodaySeconds: number;
  totalGoalSeconds: number;
  categorySnapshots: TodayCategorySnapshot[];
};

export type CalendarEvent = {
  date: string;
  name: string;
  marathiName: string;
  type: "public-holiday" | "festival";
  source: "maharashtra-government" | "indian-festival-calendar";
  kind?: "festival" | "ekadashi" | "purnima" | "amavasya" | "observance";
};
