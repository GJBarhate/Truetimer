import { normalizePlanOrder } from "./plan";
import { WEEKDAYS } from "./types";
import type {
  Category,
  PlanCompletion,
  Preferences,
  Session,
  ThemeMode,
  WeeklyPlanItem,
} from "./types";

export const STORAGE_KEYS = {
  sessions: "tt-sessions",
  categories: "tt-cats",
  preferences: "tt-prefs",
  weeklyPlan: "tt-weekly-plan",
  planCompletions: "tt-plan-completions",
  theme: "truetime-theme",
  version: "tt-schema-version",
  cloudOwner: "tt-cloud-owner",
  cloudSignature: "tt-cloud-signature",
} as const;

export const initialCategories: Category[] = [];

const legacyDefaultCategoryIds = new Set(["deep", "learn", "writing"]);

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
    if (!item.id || !item.name || legacyDefaultCategoryIds.has(String(item.id))) return [];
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
  if (categories.length !== raw.length) {
    try {
      localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(categories));
    } catch {
      // Keep the in-memory cleanup even when storage is unavailable.
    }
  }
  return categories;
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
        label: item.label ? String(item.label) : undefined,
        categoryId: String(item.categoryId),
        planItemId: item.planItemId ? String(item.planItemId) : undefined,
        startedAt: String(item.startedAt),
        endedAt: item.endedAt ? String(item.endedAt) : undefined,
        segments,
        status: safeStatus(item.status),
      } as Session,
    ];
  });
};

const isWeekday = (value: unknown): value is WeeklyPlanItem["weekday"] =>
  typeof value === "string" && (WEEKDAYS as readonly string[]).includes(value);

const validTime = (value: unknown) =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export const loadWeeklyPlan = () => {
  const raw = read<unknown>(STORAGE_KEYS.weeklyPlan, []);
  if (!Array.isArray(raw)) return [] as WeeklyPlanItem[];
  const plan = raw.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Partial<WeeklyPlanItem>;
    const kind = item.kind === "focus" || item.kind === "task" ? item.kind : null;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!item.id || !kind || !title || !isWeekday(item.weekday)) return [];
    const categoryId = item.categoryId ? String(item.categoryId) : undefined;
    const plannedSeconds = Number(item.plannedSeconds);
    return [
      {
        id: String(item.id),
        weekday: item.weekday,
        order: Math.max(0, Math.floor(Number(item.order) || 0)),
        kind,
        title,
        categoryId,
        startTime: validTime(item.startTime) ? item.startTime : undefined,
        plannedSeconds:
          Number.isFinite(plannedSeconds) && plannedSeconds > 0
            ? Math.floor(plannedSeconds)
            : undefined,
        createdAt: item.createdAt ? String(item.createdAt) : new Date(0).toISOString(),
        updatedAt: item.updatedAt ? String(item.updatedAt) : new Date(0).toISOString(),
      },
    ];
  });
  return normalizePlanOrder(plan);
};

export const loadPlanCompletions = () => {
  const raw = read<unknown>(STORAGE_KEYS.planCompletions, []);
  if (!Array.isArray(raw)) return [] as PlanCompletion[];
  const seen = new Set<string>();
  return raw.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Partial<PlanCompletion>;
    if (!item.planItemId || !item.dayKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.dayKey)))
      return [];
    const planItemId = String(item.planItemId);
    const key = `${planItemId}:${String(item.dayKey)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [
      {
        planItemId,
        dayKey: String(item.dayKey),
        completedAt: item.completedAt ? String(item.completedAt) : new Date(0).toISOString(),
      },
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

export const loadCloudOwner = () => {
  try {
    return localStorage.getItem(STORAGE_KEYS.cloudOwner);
  } catch {
    return null;
  }
};

export const saveCloudOwner = (uid: string) => {
  try {
    localStorage.setItem(STORAGE_KEYS.cloudOwner, uid);
  } catch {
    /* private browsing or quota limits */
  }
};

export const loadCloudSignature = () => {
  try { return localStorage.getItem(STORAGE_KEYS.cloudSignature); }
  catch { return null; }
};

export const saveCloudSignature = (signature: string) => {
  try { localStorage.setItem(STORAGE_KEYS.cloudSignature, signature); }
  catch { /* private browsing or quota limits */ }
};

export const migrateStorage = () => {
  try {
    localStorage.setItem(STORAGE_KEYS.version, "3");
  } catch {
    /* ignore unavailable storage */
  }
};
