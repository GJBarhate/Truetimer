import type { Category, Preferences, Session, ThemeMode } from "./types";

export const STORAGE_KEYS = {
  sessions: "tt-sessions",
  categories: "tt-cats",
  preferences: "tt-prefs",
  theme: "truetime-theme",
  version: "tt-schema-version",
} as const;

export const initialCategories: Category[] = [
  {
    id: "deep",
    name: "Deep Work",
    icon: "✦",
    goal: 120,
    goalSeconds: 7200,
    color: "amber",
  },
  {
    id: "learn",
    name: "Learning",
    icon: "◒",
    goal: 60,
    goalSeconds: 3600,
    color: "blue",
  },
  {
    id: "writing",
    name: "Writing",
    icon: "↗",
    goal: 90,
    goalSeconds: 5400,
    color: "violet",
  },
];

export const initialPreferences: Preferences = {
  theme: "system",
  showFestivals: true,
  marathiLabels: true,
  reducedMotion: false,
};

const read = <T>(key: string, fallback: T): T => {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};

const safeStatus = (value: unknown): Session["status"] =>
  value === "running" || value === "paused" || value === "completed"
    ? value
    : "completed";

const isTheme = (value: unknown): value is ThemeMode =>
  value === "light" || value === "dark" || value === "system";

export const loadCategories = () => {
  const raw = read<unknown>(STORAGE_KEYS.categories, initialCategories);
  if (!Array.isArray(raw)) return initialCategories;
  const categories = raw.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Partial<Category>;
    if (!item.id || !item.name) return [];
    const goal = Number(item.goal) || 1;
    const goalSeconds = Number(item.goalSeconds) || goal * 60;
    return [
      {
        ...item,
        id: String(item.id),
        name: String(item.name),
        icon: String(item.icon || "✦"),
        goal,
        goalSeconds,
      } as Category,
    ];
  });
  return categories.length ? categories : initialCategories;
};

export const loadSessions = () => {
  const raw = read<unknown>(STORAGE_KEYS.sessions, []);
  if (!Array.isArray(raw)) return [] as Session[];
  return raw.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Partial<Session>;
    if (!item.id || !item.categoryId || !item.startedAt) return [];
    const segments = Array.isArray(item.segments)
      ? item.segments.flatMap((segment) => {
          if (!segment || typeof segment !== "object") return [];
          const part = segment as { start?: unknown; end?: unknown };
          return part.start && part.end
            ? [{ start: String(part.start), end: String(part.end) }]
            : [];
        })
      : [];
    return [
      {
        ...item,
        id: String(item.id),
        categoryId: String(item.categoryId),
        startedAt: String(item.startedAt),
        endedAt: item.endedAt ? String(item.endedAt) : undefined,
        segments,
        status: safeStatus(item.status),
      } as Session,
    ];
  });
};

export const loadPreferences = (): Preferences => {
  const raw = read<unknown>(STORAGE_KEYS.preferences, {});
  const stored =
    raw && typeof raw === "object" ? (raw as Partial<Preferences>) : {};
  return {
    ...initialPreferences,
    ...stored,
    theme: isTheme(stored.theme) ? stored.theme : initialPreferences.theme,
    showFestivals: stored.showFestivals !== false,
    marathiLabels: stored.marathiLabels !== false,
    reducedMotion: stored.reducedMotion === true,
  };
};

export const loadTheme = (): ThemeMode => {
  const value = read<unknown>(STORAGE_KEYS.theme, initialPreferences.theme);
  return isTheme(value) ? value : "system";
};

export const saveJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private browsing or quota limits */
  }
};

export const migrateStorage = () => {
  try {
    localStorage.setItem(STORAGE_KEYS.version, "2");
  } catch {
    /* ignore unavailable storage */
  }
};
