import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Archive,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Command,
  Download,
  Edit3,
  Flame,
  Focus,
  LayoutDashboard,
  Moon,
  Pause,
  Play,
  Plus,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  Sun,
  TimerReset,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  addDays,
  dayKey,
  formatDuration,
  formatGoal,
  fromDayKey,
  goalSecondsFor,
  localDateTime,
  periodDays,
  sessionSeconds,
  sessionSecondsForDay,
  sessionIntervals,
  splitIntervalByDay,
  startOfDay,
  streak,
  summarizeDay,
} from "./domain/time";
import { formatClockTime } from "./domain/clock";
import { calendarEventsFor } from "./domain/calendar";
import {
  isCompleteOn,
  movePlanItem,
  normalizePlanOrder,
  planItemsForDay,
  plannedSecondsFor,
  weekdayFor,
  weekdayLabel,
} from "./domain/plan";
import { buildTodayDashboard } from "./domain/today";
import {
  loadCategories,
  loadCloudOwner,
  loadCloudSignature,
  loadPreferences,
  loadPlanCompletions,
  loadSessions,
  loadTheme,
  loadWeeklyPlan,
  migrateStorage,
  saveJson,
  saveCloudOwner,
  saveCloudSignature,
  STORAGE_KEYS,
} from "./domain/storage";
import {
  createSession,
  pauseSession,
  resumeSession,
  selectActiveSession,
  stopSession,
} from "./domain/timer";
import { WEEKDAYS } from "./domain/types";
import {
  firebaseConfigured,
  createAccountWithEmail,
  onUserChanged,
  readTimer,
  resetPasswordForEmail,
  saveTimer,
  signInWithGoogle,
  signInWithEmail,
  signOutUser,
  subscribeToTimer,
  waitForAuthState,
  type AuthUser,
} from "./firebase";
import type {
  Category,
  CalendarEvent,
  DaySummary,
  PlanCompletion,
  Preferences,
  Session,
  TodayCategorySnapshot,
  TodayDashboard,
  ThemeMode,
  Weekday,
  WeeklyPlanItem,
} from "./domain/types";
import "./styles.css";

const uid = () =>
  crypto.randomUUID?.() ||
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const categoryColors = ["amber", "blue", "violet", "green", "rose", "cyan"];
const iconChoices = ["✦", "◒", "↗", "⚡", "●", "▲", "✸", "❖", "◆"];
const mrDigits = (value: number) =>
  String(value).replace(/[0-9]/g, (digit) => "०१२३४५६७८९"[Number(digit)]);
type Page = "today" | "plan" | "calendar" | "insights" | "categories" | "settings";
type PlanEditor = {
  weekday: Weekday;
  item?: WeeklyPlanItem;
  copyFrom?: WeeklyPlanItem;
};
type PlanItemDraft = Pick<
  WeeklyPlanItem,
  "weekday" | "kind" | "title" | "categoryId" | "startTime" | "plannedSeconds"
> & { placement: string };

const placePlanItem = (
  items: WeeklyPlanItem[],
  item: WeeklyPlanItem,
  placement: string,
) => {
  const previous = items.find((candidate) => candidate.id === item.id);
  const withoutItem = items.filter((candidate) => candidate.id !== item.id);
  const sameDay = planItemsForDay(withoutItem, item.weekday);
  const rest = withoutItem.filter((candidate) => candidate.weekday !== item.weekday);
  const keepIndex =
    previous?.weekday === item.weekday ? Math.min(previous.order, sameDay.length) : sameDay.length;
  const afterIndex = sameDay.findIndex((candidate) => candidate.id === placement);
  const index =
    placement === "__start"
      ? 0
      : placement === "__keep"
        ? keepIndex
        : placement === "__end"
          ? sameDay.length
          : afterIndex >= 0
            ? afterIndex + 1
            : sameDay.length;
  const ordered = sameDay.slice();
  ordered.splice(index, 0, { ...item, order: index });
  return normalizePlanOrder([
    ...rest,
    ...ordered.map((candidate, order) => ({ ...candidate, order })),
  ]);
};

const createStarterPlan = (categories: Category[]): WeeklyPlanItem[] => {
  const timestamp = new Date().toISOString();
  const active = categories.filter((category) => !category.archived);
  const focus = (weekday: Weekday, order: number, title: string, category: Category | undefined, seconds: number, startTime?: string): WeeklyPlanItem => ({
    id: uid(),
    weekday,
    order,
    kind: category ? "focus" : "task",
    title,
    categoryId: category?.id,
    plannedSeconds: seconds,
    startTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const task = (weekday: Weekday, order: number, title: string): WeeklyPlanItem => ({
    id: uid(),
    weekday,
    order,
    kind: "task",
    title,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return normalizePlanOrder([
    focus("mon", 0, "Deep focus", active[0], 90 * 60, "09:00"),
    task("mon", 1, "Plan the week"),
    focus("tue", 0, "Learning sprint", active[1] || active[0], 60 * 60, "10:00"),
    focus("wed", 0, "Deep focus", active[0], 90 * 60, "09:00"),
    task("thu", 0, "Review priorities"),
    focus("fri", 0, "Finish the week well", active[2] || active[0], 60 * 60),
  ]);
};
type Toast = {
  id: string;
  message: string;
  action?: { label: string; run: () => void };
};

function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [cloudError, setCloudError] = useState("");
  const [cloudStatus, setCloudStatus] = useState<"loading" | "ready" | "offline">("loading");
  const [categories, setCategories] = useState<Category[]>(loadCategories);
  const [sessions, setSessions] = useState<Session[]>(loadSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlanItem[]>(loadWeeklyPlan);
  const [planCompletions, setPlanCompletions] =
    useState<PlanCompletion[]>(loadPlanCompletions);
  const [preferences, setPreferences] = useState<Preferences>(() => ({
    ...loadPreferences(),
    theme: loadTheme(),
  }));
  const [page, setPage] = useState<Page>("today");
  const [selectedPlanItemId, setSelectedPlanItemId] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState("");
  const [focusOpen, setFocusOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() =>
    startOfDay(new Date()),
  );
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [planEditor, setPlanEditor] = useState<PlanEditor | null>(null);
  const [planDay, setPlanDay] = useState<Weekday>(() => weekdayFor());
  const [starterPlan, setStarterPlan] = useState<WeeklyPlanItem[] | null>(null);
  const [now, setNow] = useState(Date.now());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const focusTrigger = useRef<HTMLButtonElement | null>(null);
  const cloudReady = useRef(false);
  const cloudSignature = useRef("");
  const cloudWriteQueue = useRef(Promise.resolve());
  const pendingWorkspace = useRef<{
    sessions: Session[];
    activeSessionId: string | null;
    categories: Category[];
    weeklyPlan: WeeklyPlanItem[];
    planCompletions: PlanCompletion[];
    preferences: Preferences;
  } | null>(null);

  const workspaceSignature = (workspace: {
    sessions: Session[];
    activeSessionId: string | null;
    categories: Category[];
    weeklyPlan: WeeklyPlanItem[];
    planCompletions: PlanCompletion[];
    preferences: Preferences;
  }) => JSON.stringify(workspace);

  const friendlyCloudError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error || "");
    return /offline|unavailable|network/i.test(message)
      ? "Cloud sync is temporarily offline. Your local timer remains available and sync will retry automatically."
      : message || "Cloud sync is temporarily unavailable.";
  };

  useEffect(() => {
    if (!firebaseConfigured) {
      setAuthLoading(false);
      return;
    }
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        setAuthLoading(false);
        setAuthError("Authentication is taking longer than expected. Try signing in again.");
      }
    }, 5000);
    const unsubscribe = onUserChanged((nextUser) => {
      settled = true;
      window.clearTimeout(timeout);
      setUser(nextUser);
      setAuthLoading(false);
    });
    void waitForAuthState().then((nextUser) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      setUser(nextUser);
      setAuthLoading(false);
    }).catch((error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      setAuthLoading(false);
      setAuthError(error instanceof Error ? error.message : "Authentication could not be initialized.");
    });
    // Keep the sign-in screen actionable even if browser storage delays an
    // auth callback. A restored user is applied by the listener above.
    setAuthLoading(false);
    return () => {
      settled = true;
      window.clearTimeout(timeout);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    cloudReady.current = false;
    cloudSignature.current = "";
    cloudWriteQueue.current = Promise.resolve();
    pendingWorkspace.current = null;
    if (!user) {
      setCloudStatus("loading");
      return;
    }
    // Never display another account's cached sessions while this user's cloud
    // document is being resolved. Same-user local data can remain visible.
    if (loadCloudOwner() !== user.uid) {
      setSessions([]);
      setActiveSessionId(null);
      setCategories([]);
      setWeeklyPlan([]);
      setPlanCompletions([]);
    }
    setCloudStatus("loading");
    let cancelled = false;
    let unsubscribe: () => void = () => undefined;
    const sync = async () => {
      try {
        const cloud = await readTimer(user.uid);
        if (!cloud) {
          const localOwner = loadCloudOwner();
          const canMigrateLocal = !localOwner || localOwner === user.uid;
          const initialSessions = canMigrateLocal ? sessions : [];
          const initialActiveId = canMigrateLocal ? activeSessionId : null;
          const initialCategories = canMigrateLocal ? categories : [];
          const initialWeeklyPlan = canMigrateLocal ? weeklyPlan : [];
          const initialPlanCompletions = canMigrateLocal ? planCompletions : [];
          const initialPreferences = canMigrateLocal ? preferences : {
            theme: "system" as ThemeMode,
            showFestivals: true,
            marathiLabels: true,
            reducedMotion: false,
          };
          cloudSignature.current = workspaceSignature({
            sessions: initialSessions,
            activeSessionId: initialActiveId,
            categories: initialCategories,
            weeklyPlan: initialWeeklyPlan,
            planCompletions: initialPlanCompletions,
            preferences: initialPreferences,
          });
          if (!canMigrateLocal) {
            setSessions([]);
            setActiveSessionId(null);
            setCategories([]);
            setWeeklyPlan([]);
            setPlanCompletions([]);
            setPreferences(initialPreferences);
          }
          await saveTimer(user.uid, {
            sessions: initialSessions,
            activeSessionId: initialActiveId,
            categories: initialCategories,
            weeklyPlan: initialWeeklyPlan,
            planCompletions: initialPlanCompletions,
            preferences: initialPreferences,
          });
          saveCloudSignature(cloudSignature.current);
        } else if (!cancelled) {
          const localOwner = loadCloudOwner();
          const canBackfill = localOwner === user.uid;
          const localWorkspace = { sessions, activeSessionId, categories, weeklyPlan, planCompletions, preferences };
          const localSignature = workspaceSignature(localWorkspace);
          const lastSyncedSignature = loadCloudSignature();
          const localHasUnsyncedChanges = canBackfill && lastSyncedSignature !== null && localSignature !== lastSyncedSignature;
          const merged = localHasUnsyncedChanges
            ? localWorkspace
            : {
                sessions: cloud.sessions,
                activeSessionId: cloud.activeSessionId,
                categories: canBackfill && cloud.missingFields?.categories ? categories : cloud.categories,
                weeklyPlan: canBackfill && cloud.missingFields?.weeklyPlan ? weeklyPlan : cloud.weeklyPlan,
                planCompletions: canBackfill && cloud.missingFields?.planCompletions ? planCompletions : cloud.planCompletions,
                preferences: canBackfill && cloud.missingFields?.preferences ? preferences : cloud.preferences,
              };
          cloudSignature.current = workspaceSignature(merged);
          if (localHasUnsyncedChanges || (canBackfill && cloud.missingFields && Object.values(cloud.missingFields).some(Boolean))) {
            await saveTimer(user.uid, merged);
            saveCloudSignature(cloudSignature.current);
          }
          setSessions(merged.sessions);
          setActiveSessionId(merged.activeSessionId);
          setCategories(merged.categories);
          setWeeklyPlan(merged.weeklyPlan);
          setPlanCompletions(merged.planCompletions);
          setPreferences(merged.preferences);
        }
        saveCloudOwner(user.uid);
        cloudReady.current = true;
        unsubscribe = subscribeToTimer(user.uid, (cloudData) => {
          if (cancelled) return;
          const next = cloudData || {
            sessions: [], activeSessionId: null, categories: [], weeklyPlan: [],
            planCompletions: [], preferences: {
              theme: "system" as ThemeMode, showFestivals: true,
              marathiLabels: true, reducedMotion: false,
            },
          };
          cloudSignature.current = workspaceSignature(next);
          saveCloudSignature(cloudSignature.current);
          setSessions(next.sessions);
          setActiveSessionId(next.activeSessionId);
          setCategories(next.categories);
          setWeeklyPlan(next.weeklyPlan);
          setPlanCompletions(next.planCompletions);
          setPreferences(next.preferences);
          setCloudStatus("ready");
          setCloudError("");
        }, (error) => {
          setCloudStatus("offline");
          setCloudError(friendlyCloudError(error));
        });
        if (!cancelled) setCloudStatus("ready");
      } catch (error) {
        if (cancelled) return;
        const localOwner = loadCloudOwner();
        if (localOwner !== user.uid) {
          setSessions([]);
          setActiveSessionId(null);
          setCategories([]);
          setWeeklyPlan([]);
          setPlanCompletions([]);
          setPreferences({ theme: "system", showFestivals: true, marathiLabels: true, reducedMotion: false });
        }
        cloudReady.current = true;
        setCloudStatus("offline");
        setCloudError(friendlyCloudError(error));
        pendingWorkspace.current = {
          sessions, activeSessionId, categories, weeklyPlan, planCompletions, preferences,
        };
      }
    };
    void sync();
    return () => { cancelled = true; unsubscribe(); };
  }, [user]);

  const cloudWrite = (workspace: {
    sessions: Session[];
    activeSessionId: string | null;
    categories: Category[];
    weeklyPlan: WeeklyPlanItem[];
    planCompletions: PlanCompletion[];
    preferences: Preferences;
  }) => {
    const signature = workspaceSignature(workspace);
    if (user && cloudReady.current && signature !== cloudSignature.current) {
      cloudSignature.current = signature;
      pendingWorkspace.current = workspace;
      const uid = user.uid;
      cloudWriteQueue.current = cloudWriteQueue.current
        .catch(() => undefined)
        .then(() => saveTimer(uid, workspace).then(() => {
          saveCloudSignature(signature);
          if (pendingWorkspace.current && workspaceSignature(pendingWorkspace.current) === signature) {
            pendingWorkspace.current = null;
          }
        }))
        .catch((error) => {
          setCloudError(friendlyCloudError(error));
        });
    }
  };

  useEffect(() => {
    if (!user) return;
    const retry = () => {
      const workspace = pendingWorkspace.current;
      if (workspace && cloudReady.current) cloudWrite(workspace);
    };
    window.addEventListener("online", retry);
    const interval = window.setInterval(retry, 15000);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(interval);
    };
  }, [user]);

  useEffect(() => migrateStorage(), []);
  useEffect(() => {
    saveJson(STORAGE_KEYS.sessions, sessions);
    if (user) cloudWrite({ sessions, activeSessionId, categories, weeklyPlan, planCompletions, preferences });
  }, [activeSessionId, categories, planCompletions, preferences, sessions, user, weeklyPlan]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.categories, categories);
  }, [categories]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.weeklyPlan, weeklyPlan);
  }, [weeklyPlan]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.planCompletions, planCompletions);
  }, [planCompletions]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.preferences, preferences);
  }, [preferences]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.theme, preferences.theme);
  }, [preferences.theme]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        preferences.theme === "system"
          ? media.matches
            ? "dark"
            : "light"
          : preferences.theme;
    };
    apply();
    media.addEventListener?.("change", apply);
    return () => media.removeEventListener?.("change", apply);
  }, [preferences.theme]);

  // Keep one stable active session when moving between pages. Older paused
  // records can exist in storage, so prefer the newest live record and then
  // the newest paused record instead of whichever one happens to be first.
  const running = useMemo(
    () => selectActiveSession(sessions, activeSessionId),
    [activeSessionId, sessions],
  );
  const todayDate = useMemo(() => new Date(now), [now]);
  const todayWeekday = weekdayFor(todayDate);
  const todayPlan = useMemo(
    () => planItemsForDay(weeklyPlan, todayWeekday),
    [todayWeekday, weeklyPlan],
  );
  useEffect(() => {
    const runningPlanId = running?.planItemId ||
      weeklyPlan.find((item) => item.id === running?.categoryId)?.id;
    const nextId = runningPlanId && todayPlan.some((item) => item.id === runningPlanId)
      ? runningPlanId
      : todayPlan.some((item) => item.id === selectedPlanItemId)
        ? selectedPlanItemId
        : todayPlan[0]?.id || "";
    if (nextId !== selectedPlanItemId) setSelectedPlanItemId(nextId);
  }, [running?.categoryId, running?.planItemId, selectedPlanItemId, todayPlan, weeklyPlan]);
  const scheduledFocusCategoryId = useMemo(() => {
    const scheduled = todayPlan.find(
      (item) =>
        item.kind === "focus" &&
        item.categoryId &&
        categories.some(
          (category) => category.id === item.categoryId && !category.archived,
        ),
    );
    return scheduled?.categoryId || "";
  }, [categories, todayPlan]);
  const todayCategoryId = running?.categoryId || scheduledFocusCategoryId || activeCategoryId;
  const activeCategory = categories.find(
    (category) => category.id === todayCategoryId && !category.archived,
  );
  const selectedCategoryId = activeCategory?.id || "";
  const today = useMemo(
    () => summarizeDay(new Date(now), sessions, categories, now),
    [now, sessions, categories],
  );
  const todayDashboard = useMemo(
    () => buildTodayDashboard(categories, sessions, selectedCategoryId, now),
    [categories, sessions, selectedCategoryId, now],
  );
  const notify = (message: string, action?: Toast["action"]) => {
    const id = uid();
    setToasts((current) => [...current.slice(-2), { id, message, action }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      action ? 7000 : 3600,
    );
  };

  const start = () => {
    if (running || !activeCategory) return;
    const sessionId = uid();
    setSessions((current) => [
      ...current,
      createSession(
        sessionId,
        activeCategory.id,
        new Date().toISOString(),
        undefined,
        activeCategory.name,
      ),
    ]);
    setActiveSessionId(sessionId);
  };
  const startPlanItem = (item: WeeklyPlanItem) => {
    if (running) {
      notify("Finish or pause your current session before starting another block.");
      return;
    }
    const category = categories.find(
      (candidate) => candidate.id === item.categoryId && !candidate.archived,
    );
    if (item.kind !== "focus") {
      notify("Only focus items can be started.");
      return;
    }
    if (category) setActiveCategoryId(category.id);
    const sessionId = uid();
    setSessions((current) => [
      ...current,
      createSession(
        sessionId,
        category?.id || item.id,
        new Date().toISOString(),
        item.id,
        item.title,
      ),
    ]);
    setActiveSessionId(sessionId);
  };
  const pause = () => {
    if (!running || running.status !== "running") return;
    setActiveSessionId(running.id);
    const end = new Date().toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? pauseSession(session, end) : session,
      ),
    );
  };
  const resume = () => {
    if (!running || running.status !== "paused") return;
    setActiveSessionId(running.id);
    const resumedAt = new Date().toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? resumeSession(session, resumedAt) : session,
      ),
    );
  };
  const stop = () => {
    if (!running) return;
    setActiveSessionId(null);
    const end = new Date().toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? stopSession(session, end) : session,
      ),
    );
    notify("Session saved. Your daily total is still available.");
  };
  const togglePlanCompletion = (item: WeeklyPlanItem) => {
    const currentDayKey = dayKey(todayDate);
    const existing = planCompletions.find(
      (completion) =>
        completion.planItemId === item.id && completion.dayKey === currentDayKey,
    );
    if (existing) {
      setPlanCompletions((current) =>
        current.filter((completion) => completion !== existing),
      );
      notify(`${item.title} reopened for today.`);
      return;
    }
    const completion: PlanCompletion = {
      planItemId: item.id,
      dayKey: currentDayKey,
      completedAt: new Date().toISOString(),
    };
    setPlanCompletions((current) => [...current, completion]);
    notify(`${item.title} completed for today.`, {
      label: "Undo",
      run: () =>
        setPlanCompletions((current) =>
          current.filter(
            (candidate) =>
              !(
                candidate.planItemId === completion.planItemId &&
                candidate.dayKey === completion.dayKey
              ),
          ),
        ),
    });
  };
  const updateDisplayedPlan = (
    update: (items: WeeklyPlanItem[]) => WeeklyPlanItem[],
  ) => {
    if (starterPlan) {
      setStarterPlan((current) => (current ? update(current) : current));
      return;
    }
    setWeeklyPlan((current) => update(current));
  };
  const savePlanItem = (draft: PlanItemDraft) => {
    const timestamp = new Date().toISOString();
    const { placement, ...values } = draft;
    const source = planEditor?.item;
    const copied = planEditor?.copyFrom;
    const nextItem: WeeklyPlanItem = source
      ? {
          ...source,
          ...values,
          categoryId: values.kind === "focus" ? values.categoryId : undefined,
          updatedAt: timestamp,
        }
      : {
          id: uid(),
          ...values,
          categoryId: values.kind === "focus" ? values.categoryId : undefined,
          order: 0,
          createdAt: copied?.createdAt || timestamp,
          updatedAt: timestamp,
        };
    updateDisplayedPlan((current) => placePlanItem(current, nextItem, placement));
    setPlanDay(draft.weekday);
    setPlanEditor(null);
    notify(source ? "Plan item updated." : "Added to your weekly plan.");
  };
  const deletePlanItem = (item: WeeklyPlanItem) => {
    const snapshot = starterPlan || weeklyPlan;
    updateDisplayedPlan((current) =>
      current.filter((candidate) => candidate.id !== item.id),
    );
    if (!starterPlan)
      setPlanCompletions((current) =>
        current.filter((completion) => completion.planItemId !== item.id),
      );
    notify(`${item.title} removed from the weekly plan.`, {
      label: "Undo",
      run: () => {
        if (starterPlan) setStarterPlan(snapshot);
        else setWeeklyPlan(snapshot);
        notify("Plan item restored.");
      },
    });
  };
  const openStarterPlan = () => {
    setPlanDay(todayWeekday);
    setStarterPlan(createStarterPlan(categories));
    setPage("plan");
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (target.matches("input, textarea, select")) return;
      if (event.key === " " && page === "today") {
        event.preventDefault();
        running ? (running.status === "running" ? pause() : resume()) : start();
      }
      if (event.key.toLowerCase() === "f" && running) {
        event.preventDefault();
        setFocusOpen(true);
      }
      if (event.key === "Escape") {
        setPaletteOpen(false);
        if (!focusOpen) setSelectedDay(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusOpen, page, running, activeCategory]);
  const deleteSession = (id: string) => {
    const snapshot = sessions;
    if (activeSessionId === id) setActiveSessionId(null);
    setSessions((current) => current.filter((session) => session.id !== id));
    notify("Session deleted.", {
      label: "Undo",
      run: () => {
        setSessions(snapshot);
        notify("Session restored.");
      },
    });
  };
  const deleteOrArchiveCategory = (category: Category) => {
    if (sessions.some((session) => session.categoryId === category.id)) {
      setCategories((current) =>
        current.map((item) =>
          item.id === category.id ? { ...item, archived: true } : item,
        ),
      );
      notify("Category archived. Its history is safe.");
      if (activeCategoryId === category.id)
        setActiveCategoryId(
          categories.find((item) => item.id !== category.id && !item.archived)
            ?.id || "",
        );
      return;
    }
    const snapshot = categories;
    setCategories((current) =>
      current.filter((item) => item.id !== category.id),
    );
    notify("Category deleted.", {
      label: "Undo",
      run: () => {
        setCategories(snapshot);
        notify("Category restored.");
      },
    });
  };
  const saveManual = (
    categoryId: string,
    date: string,
    time: string,
    seconds: number,
  ) => {
    const started = localDateTime(date, time);
    if (!started || seconds <= 0) {
      notify("Enter a valid date, time, and duration.");
      return;
    }
    const ended = new Date(started.getTime() + seconds * 1000);
    const startIso = started.toISOString();
    const endIso = ended.toISOString();
    setSessions((current) => [
      ...current,
      {
        id: uid(),
        categoryId,
        startedAt: startIso,
        endedAt: endIso,
        segments: [{ start: startIso, end: endIso }],
        status: "completed",
      },
    ]);
    setManualOpen(false);
    notify("Time entry added.");
  };
  const updateSession = (
    id: string,
    categoryId: string,
    date: string,
    time: string,
    seconds: number,
  ) => {
    const started = localDateTime(date, time);
    if (!started || seconds <= 0) {
      notify("Enter a valid date, time, and duration.");
      return;
    }
    const ended = new Date(started.getTime() + seconds * 1000);
    const startIso = started.toISOString();
    const endIso = ended.toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === id
          ? {
              ...session,
              categoryId,
              startedAt: startIso,
              endedAt: endIso,
              segments: [{ start: startIso, end: endIso }],
              status: "completed",
            }
          : session,
      ),
    );
    setEditingSession(null);
    notify("Session updated.");
  };
  const exportCsv = () => {
    const rows = [
      "date,category,started,ended,focused_seconds",
      ...sessions.map((session) =>
        [
          dayKey(new Date(session.startedAt)),
          categories.find((category) => category.id === session.categoryId)
            ?.name || "Unknown",
          session.startedAt,
          session.endedAt || "",
          Math.round(sessionSeconds(session, now)),
        ]
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      ),
    ];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([rows.join("\n")], { type: "text/csv" }),
    );
    link.download = `truetime-${dayKey()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    notify("CSV exported.");
  };

  if (authLoading) return <AuthScreen loading />;
  if (!firebaseConfigured) return <AuthScreen error="Firebase is not configured. Copy .env.example to .env.local and add the Firebase Console values." />;
  if (!user) return <AuthScreen error={authError} onGoogleSignIn={async () => {
    setAuthError("");
    try { await signInWithGoogle(); }
    catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
      setAuthError(code === "auth/unauthorized-domain"
        ? "This Vercel domain is not authorized in Firebase. Add truetimer-32ut.vercel.app under Authentication → Settings → Authorized domains."
        : code === "auth/popup-blocked"
        ? "Allow popups for this site and try Google sign-in again."
        : code === "auth/popup-closed-by-user"
          ? "Google sign-in was cancelled."
          : error instanceof Error ? error.message : "Google sign-in failed.");
    }
  }} onAuthenticate={async (email, password, mode) => {
    setAuthError("");
    try {
      if (mode === "register") await createAccountWithEmail(email, password);
      else await signInWithEmail(email, password);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
      setAuthError(code === "auth/configuration-not-found" || code === "auth/internal-error"
        ? "Firebase Authentication is not configured for this project. Check the Vercel environment variables and Firebase Console."
        : code === "auth/operation-not-allowed"
          ? "Email/Password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method."
        : code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found"
          ? "Email or password is incorrect."
          : code === "auth/email-already-in-use"
            ? "An account with this email already exists. Sign in instead."
            : code === "auth/weak-password"
              ? "Use a password with at least 6 characters."
              : code === "auth/invalid-email"
                ? "Enter a valid email address."
                : error instanceof Error ? error.message : "Authentication failed.");
    }
  }} onResetPassword={async (email) => {
    setAuthError("");
    try { await resetPasswordForEmail(email); setAuthError("Password reset email sent. Check your inbox."); }
    catch (error) { setAuthError(error instanceof Error ? error.message : "Unable to send the reset email."); }
  }} />;
  const nav = [
    ["today", "Today", LayoutDashboard],
    ["calendar", "Calendar", CalendarDays],
    ["insights", "Insights", Sparkles],
    ["categories", "Categories", TimerReset],
    ["settings", "Settings", SettingsIcon],
  ] as const;
  const pageTitle =
    page === "today" ? "Today" : page[0].toUpperCase() + page.slice(1);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Zap size={16} />
          </span>
          <span>TrueTime</span>
        </div>
        <nav className="primary-nav" aria-label="Primary navigation">
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              className={page === id ? "nav-item is-active" : "nav-item"}
              onClick={() => setPage(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-session">
          <span className="eyebrow">{running ? "ACTIVE SESSION" : "TODAY"}</span>
          {running ? (
            <>
              <div className="sidebar-live">
                <span className="live-dot" />
                {(running.planItemId
                  ? weeklyPlan.find((item) => item.id === running.planItemId)?.title
                  : weeklyPlan.find((item) => item.id === running.categoryId)?.title) ||
                  categories.find(
                    (category) => category.id === running.categoryId,
                  )?.name ||
                  running.label ||
                  "Active session"}
              </div>
              <strong>{formatDuration(sessionSeconds(running, now))}</strong>
              <button
                className="icon-button sidebar-session-action"
                aria-label={
                  running.status === "running"
                    ? "Pause live session"
                    : "Resume live session"
                }
                onClick={running.status === "running" ? pause : resume}
              >
                {running.status === "running" ? (
                  <Pause size={14} />
                ) : (
                  <Play size={14} />
                )}
              </button>
            </>
          ) : (
            <span className="muted">No active session</span>
          )}
        </div>
        <div className="sidebar-bottom sidebar-clock" aria-label="Current local time">
          <span className="eyebrow">LOCAL TIME</span>
          <span className="sidebar-clock-date">
            {todayDate.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase()} {String(todayDate.getDate()).padStart(2, "0")}-{String(todayDate.getMonth() + 1).padStart(2, "0")}-{todayDate.getFullYear()}
          </span>
          <strong>{formatClockTime(todayDate).toLowerCase()}</strong>
        </div>
      </aside>
      <main className={`main-content page-${page}`}>
        <header className="page-header">
          {page === "today" ? (
            <div className="today-heading-copy">
              <span className="eyebrow">YOUR DAILY FOCUS</span>
              <h1>Today</h1>
              <div className="today-heading-meta">
                <span className="header-date">
                  {todayDate.toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}
                </span>
              </div>
            </div>
          ) : (
            <div>
              <h1>{pageTitle}</h1>
            </div>
          )}
          <div className="header-actions">
            <button
              className="icon-button"
              aria-label="Toggle light and dark theme"
              onClick={() =>
                setPreferences((current) => ({
                  ...current,
                  theme: current.theme === "dark" ? "light" : "dark",
                }))
              }
            >
              {preferences.theme === "dark" ? (
                <Sun size={17} />
              ) : (
                <Moon size={17} />
              )}
            </button>
            <span className="avatar" aria-label="Account avatar">
              {user.photoURL ? <img src={user.photoURL} alt="" /> : (user.displayName?.[0] || "A")}
            </span>
            <button className="secondary-button" onClick={() => void signOutUser()}>Sign out</button>
          </div>
        </header>
        {cloudError && <div className="toast" role="status">Cloud sync issue: {cloudError}</div>}
        {page === "today" && (
          <TodayPage
            categories={categories}
            activeCategory={activeCategory}
            activeCategoryId={selectedCategoryId}
            setActiveCategoryId={setActiveCategoryId}
            running={running}
            dashboard={todayDashboard}
            plan={todayPlan}
            weeklyPlan={weeklyPlan}
            completions={planCompletions}
            sessions={sessions}
            selectedPlanItemId={selectedPlanItemId}
            setSelectedPlanItemId={setSelectedPlanItemId}
            todayDate={todayDate}
            now={now}
            start={start}
            pause={pause}
            resume={resume}
            stop={stop}
            startPlanItem={startPlanItem}
            togglePlanCompletion={togglePlanCompletion}
            openPlan={() => setPage("plan")}
            openStarterPlan={openStarterPlan}
            registerFocus={(button) => {
              focusTrigger.current = button;
            }}
            openFocus={() => setFocusOpen(true)}
          />
        )}
        {page === "calendar" && (
          <CalendarPage
            month={calendarMonth}
            setMonth={(date) => setCalendarMonth(startOfDay(date))}
            sessions={sessions}
            categories={categories}
            weeklyPlan={weeklyPlan}
            now={now}
            selectedDay={selectedDay}
            setSelectedDay={setSelectedDay}
            deleteSession={deleteSession}
            setEditingSession={setEditingSession}
            showFestivals={true}
            marathiLabels={true}
          />
        )}
        {page === "insights" && (
          <InsightsPage
            sessions={sessions}
            categories={categories}
            weeklyPlan={weeklyPlan}
            now={now}
          />
        )}
        {page === "categories" && (
          <CategoriesPage
            categories={categories}
            sessions={sessions}
            today={today}
            setCategories={setCategories}
            openManual={() => setManualOpen(true)}
            editCategory={setEditingCategory}
            deleteCategory={deleteOrArchiveCategory}
            scheduleItems={starterPlan || weeklyPlan}
            scheduleDay={planDay}
            setScheduleDay={setPlanDay}
            scheduleDraft={Boolean(starterPlan)}
            saveSchedule={() => {
              if (!starterPlan) return;
              setWeeklyPlan(starterPlan);
              setStarterPlan(null);
              notify("Your weekly schedule is saved.");
            }}
            discardSchedule={() => {
              setStarterPlan(null);
              notify("Schedule suggestions discarded. Nothing was saved.");
            }}
            addScheduleItem={() => setPlanEditor({ weekday: planDay })}
            editScheduleItem={(item) => setPlanEditor({ weekday: item.weekday, item })}
            duplicateScheduleItem={(item) =>
              setPlanEditor({ weekday: item.weekday, copyFrom: item })
            }
            deleteScheduleItem={deletePlanItem}
            moveScheduleItem={(id, direction) =>
              updateDisplayedPlan((current) => movePlanItem(current, id, direction))
            }
          />
        )}
        {page === "settings" && (
          <SettingsPage
            preferences={preferences}
            setPreferences={setPreferences}
            exportCsv={exportCsv}
          />
        )}
      </main>
      {focusOpen && activeCategory && (
        <FocusOverlay
          running={running}
          category={
            categories.find(
              (category) => category.id === running?.categoryId,
            ) || activeCategory
          }
          now={now}
          pause={pause}
          resume={resume}
          stop={stop}
          close={() => {
            setFocusOpen(false);
            window.setTimeout(() => focusTrigger.current?.focus(), 0);
          }}
        />
      )}
      {paletteOpen && (
        <Palette
          close={() => setPaletteOpen(false)}
          setPage={setPage}
          start={start}
          pause={pause}
          resume={resume}
          stop={stop}
          running={running}
          setFocus={() => setFocusOpen(true)}
          exportCsv={exportCsv}
        />
      )}
      {manualOpen && (
        <ManualModal
          categories={categories.filter((category) => !category.archived)}
          close={() => setManualOpen(false)}
          save={saveManual}
        />
      )}
      {editingCategory && (
        <CategoryModal
          category={editingCategory}
          close={() => setEditingCategory(null)}
          save={(updated) => {
            setCategories((current) =>
              current.map((category) =>
                category.id === updated.id ? updated : category,
              ),
            );
            setEditingCategory(null);
            notify("Category updated.");
          }}
        />
      )}
      {editingSession && (
        <SessionModal
          session={editingSession}
          categories={categories.filter((category) => !category.archived)}
          close={() => setEditingSession(null)}
          save={updateSession}
        />
      )}
      {planEditor && (
        <PlanItemModal
          editor={planEditor}
          categories={categories.filter((category) => !category.archived)}
          items={starterPlan || weeklyPlan}
          close={() => setPlanEditor(null)}
          save={savePlanItem}
        />
      )}
      <ToastStack
        toasts={toasts}
        dismiss={(id) =>
          setToasts((current) => current.filter((toast) => toast.id !== id))
        }
      />
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  comparison,
  comparisonSecondary,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  comparison?: string;
  comparisonSecondary?: string;
  tone?: string;
}) {
  return (
    <article className={`metric-card tone-${tone}`}>
      <span className="eyebrow">{label}</span>
      <strong>{value}</strong>
      <span className="metric-detail">{detail}</span>
      {comparison && <span className="metric-comparison">{comparison}</span>}
      {comparisonSecondary && (
        <span className="metric-comparison is-older">
          {comparisonSecondary}
        </span>
      )}
    </article>
  );
}
function ProgressBar({
  value,
  tone = "amber",
}: {
  value: number;
  tone?: string;
}) {
  return (
    <div
      className="progress-track"
      aria-label={`${Math.round(value)}% complete`}
    >
      <span
        className={`progress-fill tone-${tone}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

function TodayPage({
  categories,
  activeCategory,
  activeCategoryId,
  setActiveCategoryId,
  running,
  dashboard,
  plan,
  weeklyPlan,
  completions,
  sessions,
  selectedPlanItemId,
  setSelectedPlanItemId,
  todayDate,
  now,
  start,
  pause,
  resume,
  stop,
  startPlanItem,
  togglePlanCompletion,
  openPlan,
  openStarterPlan,
  registerFocus,
  openFocus,
}: {
  categories: Category[];
  activeCategory?: Category;
  activeCategoryId: string;
  setActiveCategoryId: (id: string) => void;
  running?: Session;
  dashboard: TodayDashboard;
  plan: WeeklyPlanItem[];
  weeklyPlan: WeeklyPlanItem[];
  completions: PlanCompletion[];
  sessions: Session[];
  selectedPlanItemId: string;
  setSelectedPlanItemId: (id: string) => void;
  todayDate: Date;
  now: number;
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  startPlanItem: (item: WeeklyPlanItem) => void;
  togglePlanCompletion: (item: WeeklyPlanItem) => void;
  openPlan: () => void;
  openStarterPlan: () => void;
  registerFocus: (button: HTMLButtonElement) => void;
  openFocus: () => void;
}) {
  const active = dashboard.activeCategory;
  const hasPlanToday = plan.length > 0;
  const selectedPlanItem = plan.find((item) => item.id === selectedPlanItemId);
  const selectedPlanIndex = selectedPlanItem
    ? plan.findIndex((item) => item.id === selectedPlanItem.id)
    : -1;
  const selectedItemTodaySeconds = selectedPlanItem
    ? sessions
        .filter((session) => session.planItemId === selectedPlanItem.id)
        .reduce(
          (total, session) =>
            total + sessionSecondsForDay(session, dayKey(todayDate), now),
          0,
        )
    : 0;
  const planHistory = useMemo(
    () =>
      [0, 1, 2].map((offset) => {
        const date = addDays(todayDate, -offset);
        const dayItems = planItemsForDay(weeklyPlan, weekdayFor(date));
        const item = selectedPlanIndex >= 0 ? dayItems[selectedPlanIndex] : undefined;
        const seconds = item
          ? sessions
              .filter((session) => session.planItemId === item.id)
              .reduce((total, session) => total + sessionSecondsForDay(session, dayKey(date), now), 0)
          : 0;
        return { item, seconds };
      }),
    [now, plan, selectedPlanIndex, sessions, todayDate, weeklyPlan],
  );
  const todaySeconds = hasPlanToday
    ? selectedItemTodaySeconds
    : active?.todaySeconds || 0;
  const goalSeconds = hasPlanToday ? selectedPlanItem?.plannedSeconds || 0 : 0;
  // The primary timer is this session only. Paused time and prior sessions
  // stay in the daily total below, but must not appear as current focus time.
  const timerSeconds = running ? sessionSeconds(running, now) : todaySeconds;
  const progress = goalSeconds > 0 ? Math.min(100, (todaySeconds / goalSeconds) * 100) : 0;
  const goalReached = goalSeconds > 0 && todaySeconds >= goalSeconds;
  const status = running
    ? running.status === "running"
      ? "Recording now"
      : "Paused"
    : !hasPlanToday
      ? "No plan today"
      : goalReached
        ? "Goal reached"
      : todaySeconds
        ? "Ready to continue"
        : "Ready to focus";
  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );
  const planProgress = plan.map((item) => {
    const trackedSeconds = sessions
      .filter((session) => session.planItemId === item.id)
      .reduce(
        (total, session) =>
          total + sessionSecondsForDay(session, dayKey(todayDate), now),
        0,
      );
    const targetSeconds = item.plannedSeconds || 0;
    return {
      item,
      trackedSeconds,
      targetSeconds,
      percent: targetSeconds
        ? Math.min(100, (trackedSeconds / targetSeconds) * 100)
        : 0,
    };
  });
  const plannedTodaySeconds = planProgress.reduce(
    (total, entry) => total + entry.targetSeconds,
    0,
  );
  const trackedTodaySeconds = planProgress.reduce(
    (total, entry) => total + entry.trackedSeconds,
    0,
  );
  const totalPlanProgress = plannedTodaySeconds
    ? Math.min(100, (trackedTodaySeconds / plannedTodaySeconds) * 100)
    : 0;

  return (
    <div className="page-stack today-page">
      <section className="today-layout">
        <article
          className={`hero-card card ${running?.status === "running" ? "is-running" : ""} ${goalReached ? "is-goal-reached" : ""}`}
        >
          <div className="hero-top">
            <div className="status-copy">
              <span
                className={`status-dot ${running?.status === "running" ? "is-live" : ""} ${running?.status === "paused" ? "is-paused" : ""}`}
              />
              <span>{status}</span>
            </div>
            <button
              className="icon-button"
              aria-label="Open Focus Mode"
              ref={registerFocus}
              onClick={openFocus}
            >
              <Focus size={17} />
            </button>
          </div>

          <div className="hero-timer">
            <div
              className="timer-ring"
              style={{ "--progress": `${progress}%` } as CSSProperties}
              aria-label={`${activeCategory?.name || "Focus"}: ${formatDuration(timerSeconds)} elapsed, ${Math.round(progress)} percent of goal`}
            >
              <div className="timer-value">{formatDuration(timerSeconds)}</div>
              <span className="timer-goal-state">
                {!hasPlanToday
                  ? "No scheduled target"
                  : goalReached
                    ? "Goal reached"
                    : `${Math.round(progress)}% of goal`}
              </span>
            </div>
            <label className="category-select">
              {hasPlanToday ? (
                <>
                  <span>{activeCategory?.icon || "—"}</span>
                  <select
                    value={selectedPlanItem?.id || ""}
                    disabled={Boolean(running)}
                    onChange={(event) => setSelectedPlanItemId(event.target.value)}
                    aria-label="Today’s scheduled item"
                  >
                    {plan.map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.title}
                        {item.plannedSeconds ? ` · ${formatGoal(item.plannedSeconds)}` : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronRight size={14} />
                </>
              ) : (
                <span className="category-select-empty">No schedule</span>
              )}
            </label>
          </div>

          <div className="hero-bottom">
            <div className="focus-summary">
              <span className="eyebrow">
                {selectedPlanItem?.title || activeCategory?.name || "NO PLAN"} TODAY
              </span>
              <strong>{formatDuration(todaySeconds, true)}</strong>
              <span className="focus-goal-copy">
                {!hasPlanToday
                  ? "Nothing scheduled for today"
                  : goalReached
                    ? `${formatGoal(goalSeconds)} planned · Goal reached`
                    : `${formatGoal(goalSeconds)} planned · ${formatGoal(Math.max(0, goalSeconds - todaySeconds))} remaining`}
              </span>
              <ProgressBar value={progress} />
            </div>
            <div className="timer-actions">
              {!running ? (
                <button
                  className="primary-button"
                  onClick={() =>
                    selectedPlanItem?.kind === "focus"
                      ? startPlanItem(selectedPlanItem)
                      : start()
                  }
                  disabled={!hasPlanToday || selectedPlanItem?.kind !== "focus"}
                >
                  <Play size={16} fill="currentColor" />
                  {!hasPlanToday
                    ? "Nothing scheduled"
                    : todaySeconds
                    ? `Continue ${selectedPlanItem?.title || activeCategory?.name || "focus"}`
                    : `Start ${selectedPlanItem?.title || activeCategory?.name || "focus"}`}
                </button>
              ) : running.status === "running" ? (
                <button className="secondary-button" onClick={pause}>
                  <Pause size={16} /> Pause
                </button>
              ) : (
                <button className="secondary-button" onClick={resume}>
                  <Play size={16} /> Resume
                </button>
              )}
              {running && (
                <button className="danger-button" onClick={stop}>
                  <Square size={14} fill="currentColor" /> Stop
                </button>
              )}
            </div>
          </div>
        </article>

        <aside className="today-side">
          <TodayHistory
            snapshot={active}
            categoryName={activeCategory?.name || "Focus"}
            planItemName={selectedPlanItem?.title}
            planHistory={planHistory}
          />
          <article className="card streak-card today-next-card">
            <span className="eyebrow">NEXT BEST ACTION</span>
            <strong>
              {running
                ? running.status === "paused"
                  ? "Resume when ready"
                  : "Keep focusing"
                : `Start ${selectedPlanItem?.title || activeCategory?.name || "a focus item"}`}
            </strong>
            <span className="metric-detail">
              {selectedPlanItem
                ? `${formatGoal(Math.max(0, goalSeconds - todaySeconds))} left to reach this item’s target.`
                : active?.remainingSeconds
                  ? `${formatGoal(active.remainingSeconds)} left to reach today’s goal.`
                : "Choose a focus item and begin your next block."}
            </span>
            {hasPlanToday && (
              <div className="next-progress-summary">
                <div className="next-progress-heading">
                  <span>Today’s progress</span>
                  <b>
                    {formatDuration(trackedTodaySeconds, true)}
                    {plannedTodaySeconds
                      ? ` / ${formatGoal(plannedTodaySeconds)}`
                      : ""}
                  </b>
                </div>
                <ProgressBar value={totalPlanProgress} tone="amber" />
                <div className="next-progress-items">
                  {planProgress.map(({ item, trackedSeconds, targetSeconds, percent }) => (
                    <div className="next-progress-item" key={item.id}>
                      <span className="next-progress-item-name">{item.title}</span>
                      <span className="next-progress-item-time">
                        {formatDuration(trackedSeconds, true)}
                        {targetSeconds ? ` / ${formatGoal(targetSeconds)}` : ""}
                      </span>
                      <ProgressBar value={percent} tone="amber" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>
        </aside>
      </section>

      <section className={`card category-overview ${hasPlanToday ? "has-plan-overview" : ""}`}>
        <div className="section-heading">
          <div>
            <span className="eyebrow">{hasPlanToday ? "TODAY’S PLAN" : "TODAY OVERVIEW"}</span>
            <h2>{hasPlanToday ? "Your scheduled items" : "Every category, one clear view"}</h2>
          </div>
          <span className="muted">
            {hasPlanToday ? `${plan.length} items` : `${dashboard.categorySnapshots.length} categories`}
          </span>
        </div>
        {hasPlanToday ? (
          <div className="today-plan-overview-list">
            {plan.map((item, index) => {
              const actualSeconds = sessions
                .filter((session) => session.planItemId === item.id)
                .reduce((total, session) => total + sessionSecondsForDay(session, dayKey(todayDate), now), 0);
              const complete = isCompleteOn(item, completions, todayDate);
              return (
                <div className={`today-plan-overview-row ${complete ? "is-complete" : ""}`} key={item.id}>
                  <span className="today-plan-overview-index">{String(index + 1).padStart(2, "0")}</span>
                  <span className="today-plan-overview-name">
                    <b>{item.title}</b>
                    <small>{item.kind === "focus" ? "Focus" : "Task"}</small>
                  </span>
                  <span className="today-plan-overview-time">
                    <b>{formatDuration(actualSeconds, true)}</b>
                    <small>{item.plannedSeconds ? `${formatGoal(item.plannedSeconds)} planned` : "No duration"}</small>
                  </span>
                </div>
              );
            })}
          </div>
        ) : <div className="category-progress-grid">
          {dashboard.categorySnapshots.map((snapshot) => {
            const category = categoryById.get(snapshot.categoryId);
            if (!category) return null;
            return (
              <TodayCategoryRow
                key={snapshot.categoryId}
                category={category}
                snapshot={snapshot}
                selected={snapshot.categoryId === activeCategory?.id}
                disabled={Boolean(running)}
                onSelect={() => setActiveCategoryId(snapshot.categoryId)}
              />
            );
          })}
          {dashboard.categorySnapshots.length === 0 && (
            <div className="today-empty">
              <b>Create your first category</b>
              <span>Add a category to start tracking focused time.</span>
            </div>
          )}
        </div>}
      </section>
    </div>
  );
}

function TodayPlan({
  plan,
  completions,
  sessions,
  categories,
  date,
  now,
  running,
  startPlanItem,
  togglePlanCompletion,
  openPlan,
  openStarterPlan,
}: {
  plan: WeeklyPlanItem[];
  completions: PlanCompletion[];
  sessions: Session[];
  categories: Category[];
  date: Date;
  now: number;
  running?: Session;
  startPlanItem: (item: WeeklyPlanItem) => void;
  togglePlanCompletion: (item: WeeklyPlanItem) => void;
  openPlan: () => void;
  openStarterPlan: () => void;
}) {
  if (plan.length === 0) return null;

  const completedCount = plan.filter((item) =>
    isCompleteOn(item, completions, date),
  ).length;
  const nextItem = plan.find((item) => !isCompleteOn(item, completions, date));
  return (
    <aside className="card today-agenda">
      <div className="today-agenda-heading">
        <div>
          <span className="eyebrow">{weekdayLabel[weekdayFor(date)].toUpperCase()} PLAN</span>
          <h2>{nextItem ? `Next: ${nextItem.title}` : "Today is complete"}</h2>
        </div>
        <button className="secondary-button small-button" onClick={openPlan}>
          Edit plan
        </button>
      </div>
      <div className="today-agenda-meta">
        <span>{completedCount}/{plan.length} complete</span>
        {plannedSecondsFor(plan) > 0 && (
          <span>{formatGoal(plannedSecondsFor(plan))} planned</span>
        )}
      </div>
      <div className="today-agenda-list">
        {plan.map((item) => {
          const complete = isCompleteOn(item, completions, date);
          const category = categories.find(
            (candidate) => candidate.id === item.categoryId,
          );
          const trackedSeconds = sessions
            .filter((session) => session.planItemId === item.id)
            .reduce(
              (total, session) =>
                total + sessionSecondsForDay(session, dayKey(date), now),
              0,
            );
          const isRunning = running?.planItemId === item.id;
          return (
            <article
              className={`today-plan-item ${complete ? "is-complete" : ""} ${isRunning ? "is-running" : ""}`}
              key={item.id}
            >
              <button
                className="plan-check"
                aria-label={complete ? `Reopen ${item.title}` : `Complete ${item.title}`}
                onClick={() => togglePlanCompletion(item)}
              >
                {complete && <Check size={13} />}
              </button>
              <div className="today-plan-item-copy">
                <div>
                  <span className={`plan-kind plan-kind-${item.kind}`}>
                    {item.kind === "focus" ? "FOCUS" : "TASK"}
                  </span>
                  <b>{item.title}</b>
                </div>
                <small>
                  {[item.startTime, item.plannedSeconds && formatGoal(item.plannedSeconds)]
                    .filter(Boolean)
                    .join(" · ") || "Flexible"}
                  {item.kind === "focus" && category
                    ? ` · ${category.name}`
                    : ""}
                  {trackedSeconds > 0 ? ` · ${formatDuration(trackedSeconds, true)} tracked` : ""}
                </small>
              </div>
              {item.kind === "focus" && !complete ? (
                <button
                  className="secondary-button small-button"
                  disabled={Boolean(running && !isRunning)}
                  onClick={() => startPlanItem(item)}
                >
                  <Play size={13} fill="currentColor" />
                  {isRunning ? "Running" : "Start"}
                </button>
              ) : null}
            </article>
          );
        })}
      </div>
    </aside>
  );
}

function TodayHistory({
  snapshot,
  categoryName,
  planItemName,
  planHistory,
}: {
  snapshot: TodayCategorySnapshot | null;
  categoryName: string;
  planItemName?: string;
  planHistory: Array<{ item?: WeeklyPlanItem; seconds: number }>;
}) {
  const rows = planItemName
    ? [
        { label: "Today", seconds: planHistory[0]?.seconds || 0, current: true },
        { label: "Yesterday", seconds: planHistory[1]?.seconds || 0 },
        { label: "Day before yesterday", seconds: planHistory[2]?.seconds || 0 },
      ]
    : [
        { label: "Today", seconds: snapshot?.todaySeconds || 0, current: true },
        { label: "Yesterday", seconds: snapshot?.yesterdaySeconds || 0 },
        { label: "Day before yesterday", seconds: snapshot?.dayBeforeYesterdaySeconds || 0 },
      ];
  const todayHistorySeconds = rows[0]?.seconds || 0;
  const yesterdayHistorySeconds = rows[1]?.seconds || 0;
  return (
    <article className="card today-history-card">
      <div className="today-history-heading">
        <div>
          <span className="eyebrow">{planItemName || categoryName} HISTORY</span>
          <b>Recent rhythm</b>
        </div>
        {(planItemName || (snapshot?.trendSeconds !== null && snapshot?.trendSeconds !== undefined)) && (
            <span
              className={`history-trend ${todayHistorySeconds - yesterdayHistorySeconds >= 0 ? "is-positive" : "is-negative"}`}
            >
              {todayHistorySeconds - yesterdayHistorySeconds >= 0 ? "+" : "−"}
              {formatDuration(Math.abs(todayHistorySeconds - yesterdayHistorySeconds), true)} vs yesterday
            </span>
          )}
      </div>
      <div className="today-history-rows">
        {rows.map((row) => (
          <div
            className={`today-history-row ${row.current ? "is-current" : ""}`}
            key={row.label}
          >
            <span>{row.label}</span>
            <b>{row.current || row.seconds ? formatDuration(row.seconds, true) : "No data yet"}</b>
            <small>{row.current ? `/ ${formatGoal(planItemName ? planHistory[0]?.item?.plannedSeconds || 0 : snapshot?.goalSeconds || 0)} goal` : ""}</small>
          </div>
        ))}
      </div>
    </article>
  );
}

function TodayCategoryRow({
  category,
  snapshot,
  selected,
  disabled,
  onSelect,
}: {
  category: Category;
  snapshot: TodayCategorySnapshot;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const goalReached = snapshot.todaySeconds >= snapshot.goalSeconds;
  return (
    <button
      className={`category-progress-row today-category-row ${selected ? "is-selected" : ""} ${goalReached ? "is-goal-reached" : ""}`}
      onClick={onSelect}
      disabled={disabled}
      aria-label={`${category.name}. Today ${formatDuration(snapshot.todaySeconds, true)} of ${formatGoal(snapshot.goalSeconds)} goal. Yesterday ${formatDuration(snapshot.yesterdaySeconds, true)}. Day before yesterday ${formatDuration(snapshot.dayBeforeYesterdaySeconds, true)}.`}
    >
      <span className={`category-icon color-${category.color || "amber"}`}>
        {category.icon}
      </span>
      <span className="category-progress-name">
        <b>{category.name}</b>
        <small>{formatGoal(snapshot.goalSeconds)} daily goal</small>
      </span>
      <span className="category-progress-time">
        <b>
          Today {formatDuration(snapshot.todaySeconds, true)} /{" "}
          {formatGoal(snapshot.goalSeconds)}
        </b>
        <small>
          Yesterday {formatDuration(snapshot.yesterdaySeconds, true)}
        </small>
        <small className="category-older">
          Day before yesterday{" "}
          {formatDuration(snapshot.dayBeforeYesterdaySeconds, true)}
        </small>
      </span>
      <span className="row-progress" aria-hidden="true">
        <span style={{ width: `${snapshot.progressPercent}%` }} />
      </span>
    </button>
  );
}

function LegacyTodayPage({
  categories,
  sessions,
  activeCategory,
  activeCategoryId,
  setActiveCategoryId,
  running,
  today,
  activeTodaySeconds,
  now,
  start,
  pause,
  resume,
  stop,
  registerFocus,
  openFocus,
}: {
  categories: Category[];
  sessions: Session[];
  activeCategory?: Category;
  activeCategoryId: string;
  setActiveCategoryId: (id: string) => void;
  running?: Session;
  today: DaySummary;
  activeTodaySeconds: number;
  now: number;
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  registerFocus: (button: HTMLButtonElement) => void;
  openFocus: () => void;
}) {
  const activeProgress = activeCategory
    ? Math.min(100, (activeTodaySeconds / goalSecondsFor(activeCategory)) * 100)
    : 0;
  const timerSeconds = activeTodaySeconds;
  const yesterday = summarizeDay(
    addDays(startOfDay(new Date(now)), -1),
    sessions,
    categories,
    now,
  );
  const dayBeforeYesterday = summarizeDay(
    addDays(startOfDay(new Date(now)), -2),
    sessions,
    categories,
    now,
  );
  const activeGoal = activeCategory ? goalSecondsFor(activeCategory) : 0;
  const activeYesterdaySeconds = activeCategory
    ? yesterday.byCategory[activeCategory.id] || 0
    : 0;
  const activeDayBeforeYesterdaySeconds = activeCategory
    ? dayBeforeYesterday.byCategory[activeCategory.id] || 0
    : 0;
  const activeGoalProgress = activeGoal
    ? Math.min(100, (activeTodaySeconds / activeGoal) * 100)
    : 0;
  return (
    <div className="page-stack today-page">
      <section className="today-layout">
        <article
          className={`hero-card card ${running?.status === "running" ? "is-running" : ""}`}
        >
          <div className="hero-top">
            <div className="status-copy">
              <span
                className={
                  running?.status === "running"
                    ? "status-dot is-live"
                    : "status-dot"
                }
              />
              {running
                ? running.status === "running"
                  ? "Recording now"
                  : "Paused"
                : activeTodaySeconds
                  ? "Ready to continue"
                  : "Ready when you are"}
            </div>
            <button
              className="icon-button"
              aria-label="Open Focus Mode"
              ref={registerFocus}
              onClick={openFocus}
            >
              <Focus size={17} />
            </button>
          </div>
          <div className="hero-timer">
            <div
              className="timer-ring"
              style={{ "--progress": `${activeProgress}%` } as CSSProperties}
            >
              <div className="timer-value">{formatDuration(timerSeconds)}</div>
            </div>
            <label className="category-select">
              <span>{activeCategory?.icon || "✦"}</span>
              <select
                value={running?.categoryId || activeCategoryId}
                disabled={Boolean(running)}
                onChange={(event) => setActiveCategoryId(event.target.value)}
                aria-label="Focus category"
              >
                {categories
                  .filter((category) => !category.archived)
                  .map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
              <ChevronRight size={14} />
            </label>
          </div>
          <div className="hero-bottom">
            <div>
              <span className="eyebrow">
                {activeCategory?.name || "Focus"} TODAY
              </span>
              <strong>
                {formatDuration(activeTodaySeconds)}{" "}
                <small>
                  /{" "}
                  {formatGoal(
                    activeCategory ? goalSecondsFor(activeCategory) : 0,
                  )}
                </small>
              </strong>
              <ProgressBar value={activeProgress} />
            </div>
            <div className="timer-actions">
              {!running ? (
                <button className="primary-button" onClick={start}>
                  <Play size={16} fill="currentColor" />
                  {activeTodaySeconds ? "Continue" : "Start timer"}
                </button>
              ) : running.status === "running" ? (
                <button className="secondary-button" onClick={pause}>
                  <Pause size={16} />
                  Pause
                </button>
              ) : (
                <button className="secondary-button" onClick={resume}>
                  <Play size={16} />
                  Resume
                </button>
              )}
              {running && (
                <button className="danger-button" onClick={stop}>
                  <Square size={14} fill="currentColor" />
                  Stop
                </button>
              )}
            </div>
          </div>
        </article>
        <div className="today-side">
          <Metric
            label={`${activeCategory?.name || "Focus"} today`}
            value={formatDuration(activeTodaySeconds, true)}
            detail={`Today ${formatDuration(activeTodaySeconds, true)} / ${formatGoal(activeGoal)} goal`}
            comparison={`Yesterday ${formatDuration(activeYesterdaySeconds, true)} / ${formatGoal(activeGoal)}`}
            comparisonSecondary={`Day before yesterday ${formatDuration(activeDayBeforeYesterdaySeconds, true)} / ${formatGoal(activeGoal)}`}
            tone="amber"
          />
          <Metric
            label={`${activeCategory?.name || "Focus"} goal`}
            value={`${Math.round(activeGoalProgress)}%`}
            detail={`Today ${formatDuration(activeTodaySeconds, true)} / ${formatGoal(activeGoal)}`}
            comparison={`Yesterday ${formatDuration(activeYesterdaySeconds, true)} / ${formatGoal(activeGoal)}`}
            comparisonSecondary={`Day before yesterday ${formatDuration(activeDayBeforeYesterdaySeconds, true)} / ${formatGoal(activeGoal)}`}
            tone="blue"
          />
          <article className="card streak-card">
            <span className="eyebrow">
              {activeCategory?.name || "Focus"} CONSISTENCY
            </span>
            <strong>
              <Flame size={21} />{" "}
              {activeTodaySeconds ? "Active today" : "Start your first session"}
            </strong>
            <span className="metric-detail">
              Today {formatDuration(activeTodaySeconds, true)} · Yesterday{" "}
              {formatDuration(activeYesterdaySeconds, true)}
              <br />
              Day before yesterday{" "}
              {formatDuration(activeDayBeforeYesterdaySeconds, true)}
            </span>
          </article>
        </div>
      </section>
      <section className="card category-overview">
        <div className="section-heading">
          <div>
            <span className="eyebrow">TODAY OVERVIEW</span>
            <h2>Where your time went</h2>
          </div>
          <span className="muted">
            {categories.filter((category) => !category.archived).length}{" "}
            categories
          </span>
        </div>
        <div className="category-progress-grid">
          {categories
            .filter((category) => !category.archived)
            .map((category) => {
              const seconds = today.byCategory[category.id] || 0;
              const percent = Math.min(
                100,
                (seconds / goalSecondsFor(category)) * 100,
              );
              return (
                <button
                  className={`category-progress-row ${category.id === activeCategory?.id ? "is-selected" : ""}`}
                  key={category.id}
                  onClick={() => !running && setActiveCategoryId(category.id)}
                >
                  <span
                    className={`category-icon color-${category.color || "amber"}`}
                  >
                    {category.icon}
                  </span>
                  <span className="category-progress-name">
                    <b>{category.name}</b>
                    <small>
                      {formatGoal(goalSecondsFor(category))} daily goal
                    </small>
                  </span>
                  <span className="category-progress-time">
                    <b>
                      Today {formatDuration(seconds, true)} /{" "}
                      {formatGoal(goalSecondsFor(category))}
                    </b>
                    <small>
                      Yesterday{" "}
                      {formatDuration(
                        yesterday.byCategory[category.id] || 0,
                        true,
                      )}
                    </small>
                    <small className="category-older">
                      Day before yesterday{" "}
                      {formatDuration(
                        dayBeforeYesterday.byCategory[category.id] || 0,
                        true,
                      )}
                    </small>
                  </span>
                  <span className="row-progress">
                    <span style={{ width: `${percent}%` }} />
                  </span>
                </button>
              );
            })}
        </div>
      </section>
    </div>
  );
}

function FocusOverlay({
  running,
  category,
  now,
  pause,
  resume,
  stop,
  close,
}: {
  running?: Session;
  category: Category;
  now: number;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  close: () => void;
}) {
  const exitRef = useRef<HTMLButtonElement>(null);
  const elapsed = running ? sessionSeconds(running, now) : 0;
  const progress = Math.min(100, (elapsed / goalSecondsFor(category)) * 100);
  const actionRef = useRef({ running, pause, resume, close });
  actionRef.current = { running, pause, resume, close };
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    exitRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") actionRef.current.close();
      if (event.key === " ") {
        event.preventDefault();
        const current = actionRef.current;
        current.running?.status === "running"
          ? current.pause()
          : current.running && current.resume();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div
      className="focus-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Focus Mode"
    >
      <div className="focus-atmosphere" />
      <button className="focus-exit" ref={exitRef} onClick={close}>
        <X size={16} />
        Exit
      </button>
      <div className="focus-center">
        <span className="eyebrow">
          {running?.status === "running"
            ? "FOCUSING"
            : running
              ? "PAUSED"
              : "SESSION COMPLETE"}
        </span>
        <div
          className="focus-ring"
          style={{ "--progress": `${progress}%` } as CSSProperties}
        >
          <strong>{formatDuration(elapsed)}</strong>
        </div>
        <span className="focus-category">
          <span className={`category-icon color-${category.color || "amber"}`}>
            {category.icon}
          </span>
          {category.name}
        </span>
        <div className="focus-goal">
          <ProgressBar value={progress} />
          <span>
            {formatDuration(elapsed)} of {formatGoal(goalSecondsFor(category))}
          </span>
        </div>
      </div>
      <div className="focus-controls">
        {running?.status === "running" ? (
          <button className="secondary-button" onClick={pause}>
            <Pause size={16} />
            Pause
          </button>
        ) : running ? (
          <button className="secondary-button" onClick={resume}>
            <Play size={16} />
            Resume
          </button>
        ) : null}
        {running && (
          <button className="danger-button" onClick={stop}>
            <Square size={14} />
            Stop
          </button>
        )}
      </div>
      <span className="focus-hint">Esc to exit · Space to pause</span>
    </div>
  );
}

function CalendarPage({
  month,
  setMonth,
  sessions,
  categories,
  weeklyPlan,
  now,
  selectedDay,
  setSelectedDay,
  deleteSession,
  setEditingSession,
  showFestivals,
  marathiLabels,
}: {
  month: Date;
  setMonth: (date: Date) => void;
  sessions: Session[];
  categories: Category[];
  weeklyPlan: WeeklyPlanItem[];
  now: number;
  selectedDay: string | null;
  setSelectedDay: (key: string | null) => void;
  deleteSession: (id: string) => void;
  setEditingSession: (session: Session) => void;
  showFestivals: boolean;
  marathiLabels: boolean;
}) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, index) =>
    addDays(first, index - offset),
  );
  const weekdays = marathiLabels
    ? [
        ["सोम", "MON"],
        ["मंगळ", "TUE"],
        ["बुध", "WED"],
        ["गुरु", "THU"],
        ["शुक्र", "FRI"],
        ["शनि", "SAT"],
        ["रवि", "SUN"],
      ]
    : [
        ["MON", "MON"],
        ["TUE", "TUE"],
        ["WED", "WED"],
        ["THU", "THU"],
        ["FRI", "FRI"],
        ["SAT", "SAT"],
        ["SUN", "SUN"],
      ];
  const selectedSummary = selectedDay
    ? summarizeDay(fromDayKey(selectedDay), sessions, categories, now)
    : null;
  const selectedSessions = selectedDay
    ? sessions.filter((session) =>
        sessionIntervals(session, now).some(([start, end]) =>
          splitIntervalByDay(start, end).some(
            (chunk) => chunk.key === selectedDay,
          ),
        ),
      )
    : [];
  const selectedEvents =
    selectedDay && showFestivals ? calendarEventsFor(selectedDay) : [];
  return (
    <div className="page-stack">
      <div className="toolbar">
        <div className="toolbar-group">
          <button
            className="secondary-button small-button"
            onClick={() => setMonth(startOfDay(new Date()))}
          >
            Today
          </button>
          <button
            className="icon-button"
            aria-label="Previous month"
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Next month"
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }
          >
            <ChevronRight size={16} />
          </button>
          <div className="month-label">
            <strong>
              {month.toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
            </strong>
            <span>
              {
                [
                  "जानेवारी",
                  "फेब्रुवारी",
                  "मार्च",
                  "एप्रिल",
                  "मे",
                  "जून",
                  "जुलै",
                  "ऑगस्ट",
                  "सप्टेंबर",
                  "ऑक्टोबर",
                  "नोव्हेंबर",
                  "डिसेंबर",
                ][month.getMonth()]
              }{" "}
              {mrDigits(month.getFullYear())}
            </span>
          </div>
        </div>
        <div className="calendar-toolbar-meta">
          <span className="calendar-hint">Select a date for its real log</span>
          <div className="calendar-legend" aria-label="Calendar legend">
            <span>
              <i className="legend-dot color-amber" />
              Focused time
            </span>
            {showFestivals && (
              <>
                <span>
                  <i className="legend-dot color-rose" />
                  Official holiday
                </span>
                <span>
                  <i className="legend-dot color-violet" />
                  Festival
                </span>
              </>
            )}
          </div>
        </div>
      </div>
      <section className="calendar-card card">
        <div
          className="calendar-grid"
          role="grid"
          aria-label={`${month.toLocaleDateString(undefined, { month: "long", year: "numeric" })} calendar`}
        >
          <div className="weekday-row" role="row">
            {weekdays.map(([local, english]) => (
              <span role="columnheader" key={english}>
                <b>{local}</b>
                <small>{english}</small>
              </span>
            ))}
          </div>
          <div className="day-grid">
            {days.map((date) => {
              const key = dayKey(date);
              const summary = summarizeDay(date, sessions, categories, now);
              const events = calendarEventsFor(key);
              const event = events[0];
              const inMonth = date.getMonth() === month.getMonth();
              const percent = summary.goalSeconds
                ? Math.min(
                    100,
                    (summary.focusedSeconds / summary.goalSeconds) * 100,
                  )
                : 0;
              return (
                <button
                  role="gridcell"
                  aria-selected={selectedDay === key}
                  aria-label={`${date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}. ${formatDuration(summary.focusedSeconds)} focused. ${Math.round(percent)} percent of goal${event && showFestivals ? `. ${event.type === "public-holiday" ? "Public holiday" : "Festival"}: ${event.name}${events.length > 1 ? ` and ${events.length - 1} more` : ""}` : ""}`}
                  className={`day-cell ${inMonth ? "" : "is-outside"} ${date.getDay() === 0 ? "is-sunday" : ""} ${key === dayKey(new Date(now)) ? "is-today" : ""} ${selectedDay === key ? "is-selected" : ""} ${event && showFestivals ? "is-holiday" : ""} ${event?.type === "public-holiday" && showFestivals ? "is-official-holiday" : ""}`}
                  key={key}
                  onClick={() => setSelectedDay(key)}
                >
                  <span className="day-number">
                    {date.getDate()}
                    <small>
                      {marathiLabels ? mrDigits(date.getDate()) : ""}
                    </small>
                  </span>
                  {event && showFestivals && (
                    <span
                      className={`holiday-mark ${event.type === "public-holiday" ? "is-official" : "is-festival"}`}
                      title={`${event.type === "public-holiday" ? "Public holiday" : "Festival"}: ${events.map((item) => item.name).join(" · ")}`}
                    >
                      ●
                    </span>
                  )}
                  {event && showFestivals && (
                    <span
                      className={`day-event-label event-${event.kind || "festival"} ${event.type === "public-holiday" ? "event-official" : ""}`}
                      title={marathiLabels ? event.marathiName : event.name}
                    >
                      {marathiLabels ? event.marathiName : event.name}
                    </span>
                  )}
                  {events.length > 1 && showFestivals && (
                    <span className="day-event-more">
                      +{events.length - 1} more
                    </span>
                  )}
                  <span className="day-total">
                    {formatDuration(summary.focusedSeconds, true)}
                  </span>
                  {summary.focusedSeconds > 0 && (
                    <span
                      className="day-intensity"
                      style={{ opacity: 0.18 + percent / 125 }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      {selectedDay && selectedSummary && (
        <DayDrawer
          date={fromDayKey(selectedDay)}
          summary={selectedSummary}
          sessions={selectedSessions}
          events={selectedEvents}
          dayKey={selectedDay}
          now={now}
          categories={categories}
          weeklyPlan={weeklyPlan}
          edit={setEditingSession}
          remove={deleteSession}
          close={() => setSelectedDay(null)}
        />
      )}
    </div>
  );
}

function DayDrawer({
  date,
  summary,
  sessions,
  events,
  dayKey: selectedDayKey,
  now,
  categories,
  weeklyPlan,
  edit,
  remove,
  close,
}: {
  date: Date;
  summary: DaySummary;
  sessions: Session[];
  events: CalendarEvent[];
  dayKey: string;
  now: number;
  categories: Category[];
  weeklyPlan: WeeklyPlanItem[];
  edit: (session: Session) => void;
  remove: (id: string) => void;
  close: () => void;
}) {
  return (
    <aside className="day-drawer" aria-label="Day details">
      <div className="drawer-heading">
        <div>
          <span className="eyebrow">DAY DETAILS</span>
          <h2>
            {date.toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </h2>
        </div>
        <button
          className="icon-button"
          aria-label="Close day details"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <div className="drawer-summary">
        <div>
          <span className="eyebrow">FOCUSED</span>
          <strong>{formatDuration(summary.focusedSeconds)}</strong>
        </div>
        <div>
          <span className="eyebrow">GOAL</span>
          <strong>
            {summary.goalSeconds
              ? `${Math.round((summary.focusedSeconds / summary.goalSeconds) * 100)}%`
              : "—"}
          </strong>
        </div>
        <div>
          <span className="eyebrow">SESSIONS</span>
          <strong>{summary.sessionCount}</strong>
        </div>
      </div>
      {events.length > 0 && (
        <div className="calendar-event-list" aria-label="Calendar events">
          {events.map((event) => (
            <div className="calendar-event" key={`${event.date}-${event.name}`}>
              <span
                className={`event-dot ${event.type === "public-holiday" ? "is-official" : "is-festival"}`}
              />
              <div>
                <b>{event.name}</b>
                <small>{event.marathiName}</small>
              </div>
              <span className="event-type">
                {event.type === "public-holiday"
                  ? "Public holiday"
                  : "Festival"}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="drawer-list">
        {sessions.length ? (
          sessions.map((session) => {
            const category = categories.find(
              (item) => item.id === session.categoryId,
            );
            const planItem = session.planItemId
              ? weeklyPlan.find((item) => item.id === session.planItemId)
              : undefined;
            const sessionName = planItem?.title || category?.name || "Focus";
            return (
              <div className="session-row" key={session.id}>
                <span
                  className={`category-icon color-${category?.color || "amber"}`}
                >
                  {category?.icon || "✦"}
                </span>
                <div>
                  <b>{sessionName}</b>
                  <small>
                    {new Date(session.startedAt).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}{" "}
                    · {session.status}
                  </small>
                </div>
                <strong>
                  {formatDuration(
                    sessionSecondsForDay(session, selectedDayKey, now),
                  )}
                </strong>
                <button
                  className="icon-button compact"
                  aria-label={`Edit ${sessionName}`}
                  onClick={() => edit(session)}
                >
                  <Edit3 size={14} />
                </button>
                <button
                  className="icon-button compact danger-icon"
                  aria-label={`Delete ${sessionName}`}
                  onClick={() => remove(session.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })
        ) : (
          <EmptyState
            title="Nothing logged on this day"
            detail="Start a timer or add a manual entry to build your history."
          />
        )}
      </div>
    </aside>
  );
}

function InsightsPage({
  sessions,
  categories,
  weeklyPlan,
  now,
}: {
  sessions: Session[];
  categories: Category[];
  weeklyPlan: WeeklyPlanItem[];
  now: number;
}) {
  const [range, setRange] = useState<7 | 30 | 90>(7);
  const days = periodDays(range, new Date(now));
  const previousDays = periodDays(range, addDays(new Date(now), -range));
  const summaries = days.map((date) => summarizeDay(date, sessions, categories, now));
  const plannedGoalFor = (date: Date, summary: DaySummary) =>
    Math.max(summary.goalSeconds, plannedSecondsFor(planItemsForDay(weeklyPlan, weekdayFor(date))));
  const previous = previousDays.reduce(
    (sum, date) =>
      sum + summarizeDay(date, sessions, categories, now).focusedSeconds,
    0,
  );
  const total = summaries.reduce(
    (sum, summary) => sum + summary.focusedSeconds,
    0,
  );
  const goal = summaries.reduce(
    (sum, summary) => sum + plannedGoalFor(summary.date, summary),
    0,
  );
  const progress = goal ? Math.min(100, (total / goal) * 100) : 0;
  const best = summaries.reduce<DaySummary | null>(
    (bestDay, summary) =>
      !bestDay || summary.focusedSeconds > bestDay.focusedSeconds
        ? summary
        : bestDay,
    null,
  );
  const top = categories
    .map((category) => ({
      category,
      seconds: summaries.reduce(
        (sum, summary) => sum + (summary.byCategory[category.id] || 0),
        0,
      ),
    }))
    .sort((a, b) => b.seconds - a.seconds)[0];
  const max = Math.max(
    1,
    ...summaries.map((summary) =>
      Math.max(summary.focusedSeconds, plannedGoalFor(summary.date, summary)),
    ),
  );
  const delta = previous
    ? Math.round(((total - previous) / previous) * 100)
    : null;
  const categoryStats = categories
    .filter((category) => !category.archived)
    .map((category) => {
      const focusedSeconds = summaries.reduce(
        (sum, summary) => sum + (summary.byCategory[category.id] || 0),
        0,
      );
      const plannedSeconds = goalSecondsFor(category) * range;
      return {
        category,
        focusedSeconds,
        plannedSeconds,
        percent: plannedSeconds
          ? Math.min(100, (focusedSeconds / plannedSeconds) * 100)
          : 0,
      };
    })
    .sort((a, b) => b.focusedSeconds - a.focusedSeconds);
  return (
    <div className="page-stack insights-page">
      <div className="range-bar">
        <div>
          <span className="eyebrow">YOUR PROGRESS</span>
          <p className="muted">
            Actual focused time compared with the goals you set.
          </p>
        </div>
        <div
          className="segmented-control"
          role="group"
          aria-label="Insight range"
        >
          {([7, 30, 90] as const).map((value) => (
            <button
              className={range === value ? "is-selected" : ""}
              key={value}
              onClick={() => setRange(value)}
            >
              {value}d
            </button>
          ))}
        </div>
      </div>
      <div className="metric-grid">
        <Metric
          label="Focused time"
          value={formatDuration(total, true)}
          detail={`${range}-day total`}
          tone="amber"
        />
        <Metric
          label="Goal progress"
          value={`${Math.round(progress)}%`}
          detail={`${formatDuration(total)} / ${formatGoal(goal)}`}
          tone="blue"
        />
        <Metric
          label="Daily average"
          value={formatDuration(total / Math.max(1, range), true)}
          detail="focused time per day"
          tone="violet"
        />
        <Metric
          label="Compared with before"
          value={delta === null ? "—" : `${delta >= 0 ? "+" : ""}${delta}%`}
          detail="previous equal period"
          tone={delta !== null && delta >= 0 ? "green" : "default"}
        />
      </div>
      <section className="card chart-card">
        <div className="section-heading">
          <div>
            <span className="eyebrow">FOCUSED VERSUS GOAL</span>
            <h2>Daily rhythm</h2>
          </div>
          <div className="chart-legend">
            <span>
              <i className="legend-bar color-amber" />
              Focused
            </span>
            <span>
              <i className="legend-bar legend-outline" />
              Goal
            </span>
          </div>
        </div>
        <div className={`insight-chart range-${range}`}>
          {summaries.map((summary, index) => (
            <div
              className="chart-column"
              key={summary.key}
              title={`${summary.date.toLocaleDateString()} · ${formatDuration(summary.focusedSeconds)} focused · ${formatGoal(plannedGoalFor(summary.date, summary))} goal`}
            >
              <div className="chart-bars">
                <span
                  className="chart-goal"
                  style={{ height: `${(plannedGoalFor(summary.date, summary) / max) * 100}%` }}
                />
                <span
                  className={`chart-focused ${summary.focusedSeconds > 0 ? "has-value" : ""}`}
                  style={{
                    height: `${(summary.focusedSeconds / max) * 100}%`,
                  }}
                />
              </div>
              <small>
                {range === 7
                  ? summary.date
                      .toLocaleDateString("en", { weekday: "short" })
                      .slice(0, 2)
                  : index % Math.ceil(range / 6) === 0
                    ? summary.date.getDate()
                    : ""}
              </small>
            </div>
          ))}
        </div>
        {total === 0 && (
          <p className="chart-empty-hint">
            No focused time yet — your daily goal is ready to compare.
          </p>
        )}
        <div className="chart-key">
          <span>
            <i className="legend-bar color-amber" />
            Focused
          </span>
          <span>
            <i className="legend-bar legend-outline" />
            Daily goal
          </span>
        </div>
      </section>
      <section className="card category-insight-card">
        <div className="section-heading">
          <div>
            <span className="eyebrow">BY CATEGORY</span>
            <h2>Where your focus went</h2>
          </div>
          <span className="muted">{range}-day view</span>
        </div>
        {categoryStats.length === 0 ? (
          <EmptyState
            title="No categories yet"
            detail="Create a category to see its focus trend here."
          />
        ) : (
          <div className="category-insight-list">
            {categoryStats.map(
              ({ category, focusedSeconds, plannedSeconds, percent }) => (
                <div
                  className={`category-insight-row color-${category.color || "amber"}`}
                  key={category.id}
                >
                  <span
                    className={`category-icon color-${category.color || "amber"}`}
                  >
                    {category.icon}
                  </span>
                  <div className="category-insight-main">
                    <div className="category-insight-heading">
                      <b>{category.name}</b>
                      <span>{Math.round(percent)}% complete</span>
                    </div>
                    <div className="category-insight-track">
                      <span style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                  <div className="category-insight-values">
                    <strong>{formatDuration(focusedSeconds, true)}</strong>
                    <small>/ {formatGoal(plannedSeconds)} goal</small>
                  </div>
                </div>
              ),
            )}
          </div>
        )}
      </section>
      <section className="insight-bottom">
        <article className="card insight-highlight">
          <span className="eyebrow">BEST DAY</span>
          <strong>
            {best && best.focusedSeconds
              ? formatDuration(best.focusedSeconds, true)
              : "—"}
          </strong>
          <span className="metric-detail">
            {best
              ? best.date.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })
              : "Keep going to build a pattern."}
          </span>
        </article>
        <article className="card insight-highlight">
          <span className="eyebrow">TOP CATEGORY</span>
          <strong>{top?.seconds ? top.category.name : "—"}</strong>
          <span className="metric-detail">
            {top?.seconds
              ? `${formatDuration(top.seconds, true)} focused`
              : "No category data yet."}
          </span>
        </article>
        <article className="card insight-highlight">
          <span className="eyebrow">ACTIVE STREAK</span>
          <strong>
            {streak(sessions, categories, now)}{" "}
            {streak(sessions, categories, now) === 1 ? "day" : "days"}
          </strong>
          <span className="metric-detail">One day at a time.</span>
        </article>
      </section>
    </div>
  );
}

function PlanPage({
  categories,
  items,
  selectedDay,
  setSelectedDay,
  draftMode,
  saveStarter,
  discardStarter,
  addItem,
  editItem,
  duplicateItem,
  deleteItem,
  moveItem,
}: {
  categories: Category[];
  items: WeeklyPlanItem[];
  selectedDay: Weekday;
  setSelectedDay: (weekday: Weekday) => void;
  draftMode: boolean;
  saveStarter: () => void;
  discardStarter: () => void;
  addItem: () => void;
  editItem: (item: WeeklyPlanItem) => void;
  duplicateItem: (item: WeeklyPlanItem) => void;
  deleteItem: (item: WeeklyPlanItem) => void;
  moveItem: (id: string, direction: "up" | "down") => void;
}) {
  const dayItems = planItemsForDay(items, selectedDay);
  const focusCount = items.filter((item) => item.kind === "focus").length;
  return (
    <div className="page-stack plan-page">
      {draftMode && (
        <section className="card starter-plan-banner">
          <div>
            <span className="eyebrow">YOUR SUGGESTED START</span>
            <h2>Shape this rhythm before you save it.</h2>
            <p className="muted">
              These are editable suggestions, not a commitment. Change the
              day, duration, or order—then save only when it feels like yours.
            </p>
          </div>
          <div className="starter-plan-actions">
            <button className="secondary-button" onClick={discardStarter}>
              Discard
            </button>
            <button className="primary-button" onClick={saveStarter}>
              <Check size={16} /> Save my weekly plan
            </button>
          </div>
        </section>
      )}
      <section className="plan-intro">
        <div>
          <span className="eyebrow">REPEATS EVERY WEEK</span>
            <h2>Plan your week</h2>
          <p className="muted">
            Add items to each day. Your routine repeats every week.
          </p>
        </div>
        <div className="plan-intro-stats" aria-label="Weekly plan summary">
          <span>{items.length} items</span>
          <span>{focusCount} focus blocks</span>
          {plannedSecondsFor(items) > 0 && (
            <span>{formatGoal(plannedSecondsFor(items))} planned</span>
          )}
        </div>
      </section>
      <section className="card weekly-planner">
        <div className="week-rail" role="tablist" aria-label="Choose a day to plan">
          {WEEKDAYS.map((weekday) => {
            const count = planItemsForDay(items, weekday).length;
            return (
              <button
                className={selectedDay === weekday ? "is-selected" : ""}
                key={weekday}
                role="tab"
                aria-selected={selectedDay === weekday}
                onClick={() => setSelectedDay(weekday)}
              >
                <small>{weekday.slice(0, 1).toUpperCase()}</small>
                <b>{weekdayLabel[weekday].slice(0, 3)}</b>
                <span>{count || "—"}</span>
              </button>
            );
          })}
        </div>
        <div className="plan-day-heading">
          <div>
            <span className="eyebrow">{weekdayLabel[selectedDay].toUpperCase()}</span>
            <h2>{dayItems.length ? "Today’s items" : "No items yet"}</h2>
          </div>
          <button className="primary-button" onClick={addItem}>
            <Plus size={16} /> Add item
          </button>
        </div>
        <div className="plan-day-list">
          {dayItems.map((item, index) => {
            const category = categories.find(
              (candidate) => candidate.id === item.categoryId,
            );
            const unavailable = item.kind === "focus" && (!category || category.archived);
            return (
              <article className="plan-editor-row" key={item.id}>
                <span className="plan-order" aria-label={`Position ${index + 1}`}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="plan-editor-copy">
                  <div>
                    <span className={`plan-kind plan-kind-${item.kind}`}>
                      {item.kind === "focus" ? "FOCUS" : "TASK"}
                    </span>
                    <b>{item.title}</b>
                  </div>
                  <small>
                    {[item.startTime, item.plannedSeconds && formatGoal(item.plannedSeconds)]
                      .filter(Boolean)
                      .join(" · ") || "Flexible"}
                    {item.kind === "focus" && category
                      ? ` · ${category.name}`
                      : ""}
                    {unavailable ? " · Needs an active category" : ""}
                  </small>
                </div>
                <div className="plan-row-actions">
                  <button
                    className="icon-button"
                    aria-label={`Move ${item.title} up`}
                    disabled={index === 0}
                    onClick={() => moveItem(item.id, "up")}
                  >
                    ↑
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Move ${item.title} down`}
                    disabled={index === dayItems.length - 1}
                    onClick={() => moveItem(item.id, "down")}
                  >
                    ↓
                  </button>
                  <button className="secondary-button small-button" onClick={() => editItem(item)}>
                    <Edit3 size={13} /> Edit
                  </button>
                  <button className="secondary-button small-button" onClick={() => duplicateItem(item)}>
                    Duplicate
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => deleteItem(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
          {dayItems.length === 0 && (
            <div className="plan-empty-state">
              <span>Nothing is scheduled here yet.</span>
              <button className="secondary-button small-button" onClick={addItem}>
                Add the first item
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function CategoriesPage({
  categories,
  sessions,
  today,
  setCategories,
  openManual,
  editCategory,
  deleteCategory,
  scheduleItems,
  scheduleDay,
  setScheduleDay,
  scheduleDraft,
  saveSchedule,
  discardSchedule,
  addScheduleItem,
  editScheduleItem,
  duplicateScheduleItem,
  deleteScheduleItem,
  moveScheduleItem,
}: {
  categories: Category[];
  sessions: Session[];
  today: DaySummary;
  setCategories: React.Dispatch<React.SetStateAction<Category[]>>;
  openManual: () => void;
  editCategory: (category: Category) => void;
  deleteCategory: (category: Category) => void;
  scheduleItems: WeeklyPlanItem[];
  scheduleDay: Weekday;
  setScheduleDay: (weekday: Weekday) => void;
  scheduleDraft: boolean;
  saveSchedule: () => void;
  discardSchedule: () => void;
  addScheduleItem: () => void;
  editScheduleItem: (item: WeeklyPlanItem) => void;
  duplicateScheduleItem: (item: WeeklyPlanItem) => void;
  deleteScheduleItem: (item: WeeklyPlanItem) => void;
  moveScheduleItem: (id: string, direction: "up" | "down") => void;
}) {
  const [name, setName] = useState("");
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const addCategory = (event: FormEvent) => {
    event.preventDefault();
    const total = hours * 3600 + minutes * 60 + seconds;
    if (!name.trim() || total <= 0) return;
    const color = categoryColors[categories.length % categoryColors.length];
    setCategories((current) => [
      ...current,
      {
        id: uid(),
        name: name.trim(),
        icon: iconChoices[categories.length % iconChoices.length],
        goal: Math.ceil(total / 60),
        goalSeconds: total,
        color,
      },
    ]);
    setName("");
    setHours(1);
    setMinutes(0);
    setSeconds(0);
  };
  const visible = categories.filter((category) => !category.archived);
  return (
    <div className="page-stack categories-page">
      <section className="card category-create">
        <div>
          <span className="eyebrow">BUILD YOUR DAY</span>
          <h2>What deserves your best time?</h2>
          <p className="muted">
            Create a category with a clear daily goal. You can change it any
            time.
          </p>
        </div>
        <form className="category-create-form" onSubmit={addCategory}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Category name"
            aria-label="Category name"
          />
          <DurationFields
            prefix="Goal"
            hours={hours}
            minutes={minutes}
            seconds={seconds}
            setHours={setHours}
            setMinutes={setMinutes}
            setSeconds={setSeconds}
          />
          <button className="primary-button" type="submit">
            <Plus size={16} />
            Add category
          </button>
        </form>
        <button
          className="secondary-button small-button manual-entry-button"
          onClick={openManual}
        >
          <Plus size={15} />
          Add time manually
        </button>
      </section>
      <section className="card category-list-card">
        <div className="section-heading">
          <div>
            <span className="eyebrow">YOUR CATEGORIES</span>
            <h2>Goals that stay visible</h2>
          </div>
          <span className="muted">{visible.length} active</span>
        </div>
        {visible.length ? (
          visible.map((category) => {
            const focused = today.byCategory[category.id] || 0;
            const progress = Math.min(
              100,
              (focused / goalSecondsFor(category)) * 100,
            );
            const hasHistory = sessions.some(
              (session) => session.categoryId === category.id,
            );
            return (
              <div className="category-management-row" key={category.id}>
                <span
                  className={`category-icon large color-${category.color || "amber"}`}
                >
                  {category.icon}
                </span>
                <div className="category-management-main">
                  <div>
                    <b>{category.name}</b>
                    <span className="goal-copy">
                      {formatGoal(goalSecondsFor(category))} daily goal
                    </span>
                  </div>
                  <ProgressBar
                    value={progress}
                    tone={category.color || "amber"}
                  />
                  <small>
                    {formatDuration(focused)} focused today ·{" "}
                    {Math.round(progress)}% complete
                  </small>
                </div>
                <button
                  className="secondary-button small-button"
                  onClick={() => editCategory(category)}
                >
                  <Edit3 size={14} />
                  Edit
                </button>
                <button
                  className="icon-button"
                  aria-label={
                    hasHistory
                      ? `Archive ${category.name}`
                      : `Delete ${category.name}`
                  }
                  title={hasHistory ? "Archive category" : "Delete category"}
                  onClick={() => deleteCategory(category)}
                >
                  {hasHistory ? <Archive size={16} /> : <Trash2 size={16} />}
                </button>
              </div>
            );
          })
        ) : (
          <EmptyState
            title="No categories yet"
            detail="Add one above to start tracking focused time."
          />
        )}
      </section>
      <section className="category-schedule-section">
        <div className="section-heading category-schedule-heading">
          <div>
            <span className="eyebrow">WEEKLY SCHEDULE</span>
            <h2>Your weekly routine</h2>
            <p className="muted">
              Set Monday–Sunday once. It repeats every week.
            </p>
          </div>
        </div>
        <PlanPage
          categories={categories}
          items={scheduleItems}
          selectedDay={scheduleDay}
          setSelectedDay={setScheduleDay}
          draftMode={scheduleDraft}
          saveStarter={saveSchedule}
          discardStarter={discardSchedule}
          addItem={addScheduleItem}
          editItem={editScheduleItem}
          duplicateItem={duplicateScheduleItem}
          deleteItem={deleteScheduleItem}
          moveItem={moveScheduleItem}
        />
      </section>
    </div>
  );
}

function SettingsPage({
  preferences,
  setPreferences,
  exportCsv,
}: {
  preferences: Preferences;
  setPreferences: React.Dispatch<React.SetStateAction<Preferences>>;
  exportCsv: () => void;
}) {
  return (
    <div className="page-stack settings-page">
      <div className="settings-intro">
        <span className="eyebrow">WORKSPACE PREFERENCES</span>
        <h2>Quiet controls for a clear day.</h2>
        <p className="muted">
          TrueTime stays on this device. Change only what you need.
        </p>
      </div>
      <section className="settings-section">
        <span className="settings-section-label">APPEARANCE</span>
        <div className="card setting-row">
          <div>
            <b>Theme</b>
            <p className="muted">Choose light, dark, or follow your device.</p>
          </div>
          <div className="segmented-control" role="group" aria-label="Theme">
            {(["light", "dark", "system"] as ThemeMode[]).map((theme) => (
              <button
                className={preferences.theme === theme ? "is-selected" : ""}
                key={theme}
                onClick={() =>
                  setPreferences((current) => ({ ...current, theme }))
                }
              >
                {theme[0].toUpperCase() + theme.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="settings-section">
        <span className="settings-section-label">DATA & SHORTCUTS</span>
        <div className="card setting-row">
          <div>
            <b>Export your data</b>
            <p className="muted">Download a portable CSV of every session.</p>
          </div>
          <button className="secondary-button" onClick={exportCsv}>
            <Download size={15} />
            Export CSV
          </button>
        </div>
        <div className="card setting-row">
          <div>
            <b>Keyboard shortcuts</b>
            <p className="muted">
              Space start/pause · F Focus Mode · Esc close · ⌘K commands
            </p>
          </div>
          <CircleHelp size={19} className="muted" />
        </div>
      </section>
    </div>
  );
}
function Palette({
  close,
  setPage,
  start,
  pause,
  resume,
  stop,
  setFocus,
  running,
  exportCsv,
}: {
  close: () => void;
  setPage: (page: Page) => void;
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  setFocus: () => void;
  running?: Session;
  exportCsv: () => void;
}) {
  const [query, setQuery] = useState("");
  const actions = [
    { label: "Go to Today", group: "Navigate", run: () => setPage("today") },
    { label: "Go to Plan", group: "Navigate", run: () => setPage("plan") },
    {
      label: "Go to Calendar",
      group: "Navigate",
      run: () => setPage("calendar"),
    },
    {
      label: "Go to Insights",
      group: "Navigate",
      run: () => setPage("insights"),
    },
    {
      label: "Go to Categories",
      group: "Navigate",
      run: () => setPage("categories"),
    },
    {
      label: "Go to Settings",
      group: "Navigate",
      run: () => setPage("settings"),
    },
    ...(running
      ? [
          {
            label:
              running.status === "running" ? "Pause timer" : "Resume timer",
            group: "Timer",
            run: running.status === "running" ? pause : resume,
          },
          { label: "Stop timer", group: "Timer", run: stop },
          { label: "Open Focus Mode", group: "Timer", run: setFocus },
        ]
      : [{ label: "Start timer", group: "Timer", run: start }]),
    { label: "Export CSV", group: "Workspace", run: exportCsv },
  ];
  const filtered = actions.filter((action) =>
    action.label.toLowerCase().includes(query.toLowerCase()),
  );
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query]);
  const run = (index: number) => {
    filtered[index]?.run();
    close();
  };
  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="palette card"
        role="dialog"
        aria-modal="true"
        aria-label="Quick actions"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="palette-search">
          <Command size={17} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search actions…"
            aria-label="Search actions"
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive(
                  (value) => (value + 1) % Math.max(1, filtered.length),
                );
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive(
                  (value) =>
                    (value - 1 + filtered.length) %
                    Math.max(1, filtered.length),
                );
              }
              if (event.key === "Enter") run(active);
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-count" aria-live="polite">
          {filtered.length} actions
        </div>
        <div className="palette-list">
          {filtered.map((action, index) => (
            <button
              className={
                index === active ? "palette-row is-active" : "palette-row"
              }
              key={action.label}
              onMouseEnter={() => setActive(index)}
              onClick={() => run(index)}
            >
              <span>
                <small>{action.group}</small>
                {action.label}
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function DurationFields({
  prefix,
  hours,
  minutes,
  seconds,
  setHours,
  setMinutes,
  setSeconds,
}: {
  prefix: string;
  hours: number;
  minutes: number;
  seconds: number;
  setHours: (value: number) => void;
  setMinutes: (value: number) => void;
  setSeconds: (value: number) => void;
}) {
  const clamp = (value: string, max?: number) =>
    Math.max(0, Math.min(max ?? Number.MAX_SAFE_INTEGER, Number(value) || 0));
  return (
    <div className="duration-fields" aria-label={`${prefix} duration`}>
      <label>
        <span>{prefix} h</span>
        <input
          type="number"
          min="0"
          value={hours}
          onChange={(event) => setHours(clamp(event.target.value))}
        />
      </label>
      <label>
        <span>{prefix} m</span>
        <input
          type="number"
          min="0"
          max="59"
          value={minutes}
          onChange={(event) => setMinutes(clamp(event.target.value, 59))}
        />
      </label>
      <label>
        <span>{prefix} s</span>
        <input
          type="number"
          min="0"
          max="59"
          value={seconds}
          onChange={(event) => setSeconds(clamp(event.target.value, 59))}
        />
      </label>
    </div>
  );
}
function PlanItemModal({
  editor,
  categories,
  items,
  close,
  save,
}: {
  editor: PlanEditor;
  categories: Category[];
  items: WeeklyPlanItem[];
  close: () => void;
  save: (draft: PlanItemDraft) => void;
}) {
  const source = editor.item || editor.copyFrom;
  const [kind, setKind] = useState<WeeklyPlanItem["kind"]>(
    source?.kind || "focus",
  );
  const [title, setTitle] = useState(source?.title || "");
  const [weekday, setWeekday] = useState<Weekday>(editor.weekday);
  const [categoryId, setCategoryId] = useState(
    source?.categoryId || categories[0]?.id || "",
  );
  const [startTime, setStartTime] = useState(source?.startTime || "");
  const initialSeconds = source?.plannedSeconds || 0;
  const [hours, setHours] = useState(Math.floor(initialSeconds / 3600));
  const [minutes, setMinutes] = useState(
    Math.floor((initialSeconds % 3600) / 60),
  );
  const [seconds, setSeconds] = useState(initialSeconds % 60);
  const [placement, setPlacement] = useState(
    editor.item ? "__keep" : "__end",
  );
  const [error, setError] = useState("");
  const dayItems = planItemsForDay(items, weekday).filter(
    (item) => item.id !== editor.item?.id,
  );
  const saveItem = (event: FormEvent) => {
    event.preventDefault();
    const normalizedTitle = title.trim();
    const plannedSeconds = hours * 3600 + minutes * 60 + seconds;
    if (!normalizedTitle) {
      setError("Give this plan item a clear name.");
      return;
    }
    if (plannedSeconds <= 0) {
      setError("Add a duration.");
      return;
    }
    const existingDaySeconds = dayItems.reduce(
      (total, item) => total + (item.plannedSeconds || 0),
      0,
    );
    if (existingDaySeconds + plannedSeconds > 24 * 60 * 60) {
      setError("A day cannot contain more than 24 hours.");
      return;
    }
    save({
      kind,
      title: normalizedTitle,
      weekday,
      categoryId: kind === "focus" ? categoryId : undefined,
      startTime: startTime || undefined,
      plannedSeconds,
      placement,
    });
  };
  return (
    <div className="modal-backdrop">
      <form className="modal card plan-item-modal" onSubmit={saveItem}>
        <DialogHeader
          eyebrow={editor.item ? "EDIT PLAN ITEM" : editor.copyFrom ? "DUPLICATE PLAN ITEM" : "ADD TO WEEKLY PLAN"}
          title={editor.item ? "Refine the plan" : "Give this block a place"}
          close={close}
        />
        <div className="plan-kind-picker" role="group" aria-label="Plan item type">
          <button
            type="button"
            className={kind === "focus" ? "is-selected" : ""}
            onClick={() => setKind("focus")}
          >
            <Focus size={15} /> Focus block
          </button>
          <button
            type="button"
            className={kind === "task" ? "is-selected" : ""}
            onClick={() => setKind("task")}
          >
            <Check size={15} /> Task
          </button>
        </div>
        <label className="field">
          <span>{kind === "focus" ? "What will you focus on?" : "What needs doing?"}</span>
          <input
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={kind === "focus" ? "e.g. Deep research" : "e.g. Send project update"}
          />
        </label>
        <div className="form-grid plan-time-grid">
          <label className="field">
            <span>Day</span>
            <select
              value={weekday}
              onChange={(event) => setWeekday(event.target.value as Weekday)}
            >
              {WEEKDAYS.map((day) => (
                <option key={day} value={day}>
                  {weekdayLabel[day]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Start time <small>optional</small></span>
            <input
              type="time"
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
            />
          </label>
        </div>
        <DurationFields
          prefix="Duration"
          hours={hours}
          minutes={minutes}
          seconds={seconds}
          setHours={setHours}
          setMinutes={setMinutes}
          setSeconds={setSeconds}
        />
        <label className="field">
          <span>Place it</span>
          <select value={placement} onChange={(event) => setPlacement(event.target.value)}>
            {editor.item && <option value="__keep">Keep current position</option>}
            <option value="__start">At the start of {weekdayLabel[weekday]}</option>
            <option value="__end">At the end of {weekdayLabel[weekday]}</option>
            {dayItems.map((item) => (
              <option key={item.id} value={item.id}>
                After {item.title}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button full-button" type="submit">
          <Check size={16} /> {editor.item ? "Save changes" : "Add to plan"}
        </button>
      </form>
    </div>
  );
}

function ManualModal({
  categories,
  close,
  save,
}: {
  categories: Category[];
  close: () => void;
  save: (category: string, date: string, time: string, seconds: number) => void;
}) {
  const [category, setCategory] = useState(categories[0]?.id || "");
  const [date, setDate] = useState(dayKey());
  const [time, setTime] = useState("09:00");
  const [hours, setHours] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [seconds, setSeconds] = useState(0);
  return (
    <div className="modal-backdrop">
      <form
        className="modal card"
        onSubmit={(event) => {
          event.preventDefault();
          save(category, date, time, hours * 3600 + minutes * 60 + seconds);
        }}
      >
        <DialogHeader
          eyebrow="MANUAL ENTRY"
          title="Add focused time"
          close={close}
        />
        <label className="field">
          <span>Category</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date</span>
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Start time</span>
            <input
              type="time"
              step="1"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <DurationFields
            prefix="Duration"
            hours={hours}
            minutes={minutes}
            seconds={seconds}
            setHours={setHours}
            setMinutes={setMinutes}
            setSeconds={setSeconds}
          />
        </div>
        <button className="primary-button full-button" type="submit">
          <Check size={16} />
          Save entry
        </button>
      </form>
    </div>
  );
}
function CategoryModal({
  category,
  close,
  save,
}: {
  category: Category;
  close: () => void;
  save: (category: Category) => void;
}) {
  const [name, setName] = useState(category.name);
  const total = goalSecondsFor(category);
  const [hours, setHours] = useState(Math.floor(total / 3600));
  const [minutes, setMinutes] = useState(Math.floor((total % 3600) / 60));
  const [seconds, setSeconds] = useState(total % 60);
  return (
    <div className="modal-backdrop">
      <form
        className="modal card"
        onSubmit={(event) => {
          event.preventDefault();
          const goalSeconds = Math.max(
            1,
            hours * 3600 + minutes * 60 + seconds,
          );
          save({
            ...category,
            name: name.trim() || category.name,
            goal: Math.ceil(goalSeconds / 60),
            goalSeconds,
          });
        }}
      >
        <DialogHeader
          eyebrow="EDIT CATEGORY"
          title="Keep the goal honest"
          close={close}
        />
        <label className="field">
          <span>Name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <DurationFields
          prefix="Goal"
          hours={hours}
          minutes={minutes}
          seconds={seconds}
          setHours={setHours}
          setMinutes={setMinutes}
          setSeconds={setSeconds}
        />
        <button className="primary-button full-button" type="submit">
          <Check size={16} />
          Save category
        </button>
      </form>
    </div>
  );
}
function SessionModal({
  session,
  categories,
  close,
  save,
}: {
  session: Session;
  categories: Category[];
  close: () => void;
  save: (
    id: string,
    category: string,
    date: string,
    time: string,
    seconds: number,
  ) => void;
}) {
  const started = new Date(session.startedAt);
  const initial = Math.max(1, Math.round(sessionSeconds(session)));
  const [category, setCategory] = useState(session.categoryId);
  const [date, setDate] = useState(dayKey(started));
  const [time, setTime] = useState(started.toTimeString().slice(0, 8));
  const [hours, setHours] = useState(Math.floor(initial / 3600));
  const [minutes, setMinutes] = useState(Math.floor((initial % 3600) / 60));
  const [seconds, setSeconds] = useState(initial % 60);
  return (
    <div className="modal-backdrop">
      <form
        className="modal card"
        onSubmit={(event) => {
          event.preventDefault();
          save(
            session.id,
            category,
            date,
            time,
            hours * 3600 + minutes * 60 + seconds,
          );
        }}
      >
        <DialogHeader
          eyebrow="EDIT SESSION"
          title="Correct time entry"
          close={close}
        />
        <label className="field">
          <span>Category</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date</span>
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Start time</span>
            <input
              type="time"
              step="1"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <DurationFields
            prefix="Duration"
            hours={hours}
            minutes={minutes}
            seconds={seconds}
            setHours={setHours}
            setMinutes={setMinutes}
            setSeconds={setSeconds}
          />
        </div>
        <button className="primary-button full-button" type="submit">
          <Check size={16} />
          Save changes
        </button>
      </form>
    </div>
  );
}
function DialogHeader({
  eyebrow,
  title,
  close,
}: {
  eyebrow: string;
  title: string;
  close: () => void;
}) {
  return (
    <div className="dialog-header">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      <button
        className="icon-button"
        type="button"
        aria-label="Close dialog"
        onClick={close}
      >
        <X size={18} />
      </button>
    </div>
  );
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Sparkles size={18} />
      </span>
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}
function ToastStack({
  toasts,
  dismiss,
}: {
  toasts: Toast[];
  dismiss: (id: string) => void;
}) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.message}</span>
          <div>
            {toast.action && (
              <button
                onClick={() => {
                  toast.action?.run();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button
              className="toast-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(toast.id)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function AuthScreen({
  loading,
  error,
  onAuthenticate,
  onGoogleSignIn,
  onResetPassword,
}: {
  loading?: boolean;
  error?: string;
  onAuthenticate?: (email: string, password: string, mode: "login" | "register") => Promise<void>;
  onGoogleSignIn?: () => Promise<void>;
  onResetPassword?: (email: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!onAuthenticate || !email.trim() || password.length < 6) return;
    setSubmitting(true);
    try { await onAuthenticate(email.trim(), password, mode); }
    finally { setSubmitting(false); }
  };
  return (
    <div className="auth-screen">
      <div className="auth-card card">
        <div className="auth-brand">
          <span className="brand-mark"><Zap size={17} /></span>
          <span>TrueTime</span>
        </div>
        <span className="eyebrow">YOUR FOCUS, EVERYWHERE</span>
        <h1>{loading ? "Checking your workspace" : "Keep your focus in sync"}</h1>
        <p className="auth-copy">{loading ? "Restoring your secure workspace…" : "Use your email to carry your timer across devices."}</p>
        {error && <div className="auth-error" role="alert"><b>Sign-in needs attention</b><span>{error}</span></div>}
        {!loading && onAuthenticate && <form className="auth-form" onSubmit={submit}>
          <label className="field"><span>Email</span><input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label className="field"><span>Password</span><input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required /></label>
          <button className="primary-button full-button auth-button" type="submit" disabled={submitting}>
            {submitting ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
          <div className="auth-links">
            <button type="button" onClick={() => setMode(mode === "login" ? "register" : "login")}>
              {mode === "login" ? "Create an account" : "Already have an account? Sign in"}
            </button>
            {mode === "login" && <button type="button" onClick={() => email.trim() && void onResetPassword?.(email.trim())}>Forgot password?</button>}
          </div>
        </form>}
        {!loading && onGoogleSignIn && <>
          <div className="auth-divider"><span>or</span></div>
          <button className="secondary-button full-button auth-google-button" type="button" onClick={() => void onGoogleSignIn()}>
            <span className="google-glyph">G</span>
            Continue with Google
          </button>
        </>}
        {!loading && <span className="auth-footnote">Your timer data stays private to your account.</span>}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
