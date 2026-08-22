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
import { calendarEventsFor } from "./domain/calendar";
import { buildTodayDashboard } from "./domain/today";
import {
  loadCategories,
  loadPreferences,
  loadSessions,
  loadTheme,
  migrateStorage,
  saveJson,
  STORAGE_KEYS,
} from "./domain/storage";
import {
  createSession,
  pauseSession,
  resumeSession,
  stopSession,
} from "./domain/timer";
import type {
  Category,
  CalendarEvent,
  DaySummary,
  Preferences,
  Session,
  TodayCategorySnapshot,
  TodayDashboard,
  ThemeMode,
} from "./domain/types";
import "./styles.css";

const uid = () =>
  crypto.randomUUID?.() ||
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const categoryColors = ["amber", "blue", "violet", "green", "rose", "cyan"];
const iconChoices = ["✦", "◒", "↗", "⚡", "●", "▲", "✸", "❖", "◆"];
const mrDigits = (value: number) =>
  String(value).replace(/[0-9]/g, (digit) => "०१२३४५६७८९"[Number(digit)]);
type Page = "today" | "calendar" | "insights" | "categories" | "settings";
type Toast = {
  id: string;
  message: string;
  action?: { label: string; run: () => void };
};

function App() {
  const [categories, setCategories] = useState<Category[]>(loadCategories);
  const [sessions, setSessions] = useState<Session[]>(loadSessions);
  const [preferences, setPreferences] = useState<Preferences>(() => ({
    ...loadPreferences(),
    theme: loadTheme(),
  }));
  const [page, setPage] = useState<Page>("today");
  const [activeCategoryId, setActiveCategoryId] = useState("deep");
  const [focusOpen, setFocusOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() =>
    startOfDay(new Date()),
  );
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [now, setNow] = useState(Date.now());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const focusTrigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => migrateStorage(), []);
  useEffect(() => {
    saveJson(STORAGE_KEYS.sessions, sessions);
  }, [sessions]);
  useEffect(() => {
    saveJson(STORAGE_KEYS.categories, categories);
  }, [categories]);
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

  const running = sessions.find(
    (session) => session.status === "running" || session.status === "paused",
  );
  const activeCategory =
    categories.find(
      (category) =>
        category.id === (running?.categoryId || activeCategoryId) &&
        !category.archived,
    ) || categories.find((category) => !category.archived);
  const selectedCategoryId = activeCategory?.id || "";
  useEffect(() => {
    if (!running && selectedCategoryId && activeCategoryId !== selectedCategoryId) {
      setActiveCategoryId(selectedCategoryId);
    }
  }, [activeCategoryId, running, selectedCategoryId]);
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
    setSessions((current) => [
      ...current,
      createSession(uid(), activeCategory.id, new Date().toISOString()),
    ]);
  };
  const pause = () => {
    if (!running || running.status !== "running") return;
    const end = new Date().toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? pauseSession(session, end) : session,
      ),
    );
  };
  const resume = () => {
    if (!running || running.status !== "paused") return;
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? resumeSession(session) : session,
      ),
    );
  };
  const stop = () => {
    if (!running) return;
    const end = new Date().toISOString();
    setSessions((current) =>
      current.map((session) =>
        session.id === running.id ? stopSession(session, end) : session,
      ),
    );
    notify("Session saved. Your daily total is still available.");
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
          <span className="eyebrow">{running ? "LIVE SESSION" : "TODAY"}</span>
          {running ? (
            <>
              <div className="sidebar-live">
                <span className="live-dot" />
                {categories.find(
                  (category) => category.id === running.categoryId,
                )?.name || "Session"}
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
        <div className="sidebar-bottom">
          <button
            className="sidebar-action"
            onClick={() => setPaletteOpen(true)}
          >
            <Command size={16} />
            <span>Quick actions</span>
            <kbd>⌘K</kbd>
          </button>
        </div>
      </aside>
      <main className={`main-content page-${page}`}>
        <header className="page-header">
          <div>
            {page !== "today" && (
              <span className="eyebrow">TRUETIME / {page.toUpperCase()}</span>
            )}
            <h1>{pageTitle}</h1>
            {page === "today" && (
              <p className="header-date">
                {new Date(now).toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
              </p>
            )}
          </div>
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
              A
            </span>
          </div>
        </header>
        {page === "today" && (
          <TodayPage
            categories={categories}
            activeCategory={activeCategory}
              activeCategoryId={selectedCategoryId}
            setActiveCategoryId={setActiveCategoryId}
            running={running}
            dashboard={todayDashboard}
            now={now}
            start={start}
            pause={pause}
            resume={resume}
            stop={stop}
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
          <InsightsPage sessions={sessions} categories={categories} now={now} />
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
          focusedTodaySeconds={todayDashboard.activeCategory?.todaySeconds || 0}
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
  now,
  start,
  pause,
  resume,
  stop,
  registerFocus,
  openFocus,
}: {
  categories: Category[];
  activeCategory?: Category;
  activeCategoryId: string;
  setActiveCategoryId: (id: string) => void;
  running?: Session;
  dashboard: TodayDashboard;
  now: number;
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  registerFocus: (button: HTMLButtonElement) => void;
  openFocus: () => void;
}) {
  const active = dashboard.activeCategory;
  const todaySeconds = active?.todaySeconds || 0;
  const goalSeconds = active?.goalSeconds || 0;
  // Today’s primary timer is the selected category’s accumulated total.
  // Using only sessionSeconds(running) makes a stop/restart look like a reset.
  const timerSeconds = todaySeconds;
  const progress = active?.progressPercent || 0;
  const goalReached = goalSeconds > 0 && todaySeconds >= goalSeconds;
  const status = running
    ? running.status === "running"
      ? "Recording now"
      : "Paused"
    : goalReached
      ? "Goal reached"
      : todaySeconds
        ? "Ready to continue"
        : "Ready to focus";
  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );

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
                {goalReached
                  ? "Goal reached"
                  : `${Math.round(progress)}% of goal`}
              </span>
            </div>
            <label className="category-select">
              <span>{activeCategory?.icon || "✦"}</span>
              <select
                value={activeCategory?.id || ""}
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
            <div className="focus-summary">
              <span className="eyebrow">
                {activeCategory?.name || "Focus"} TODAY
              </span>
              <strong>{formatDuration(todaySeconds, true)}</strong>
              <span className="focus-goal-copy">
                {goalReached
                  ? `${formatGoal(goalSeconds)} goal · Goal reached`
                  : `${formatGoal(goalSeconds)} goal · ${formatGoal(active?.remainingSeconds || 0)} remaining`}
              </span>
              <ProgressBar value={progress} />
            </div>
            <div className="timer-actions">
              {!running ? (
                <button
                  className="primary-button"
                  onClick={start}
                  disabled={!activeCategory}
                >
                  <Play size={16} fill="currentColor" />
                  {todaySeconds
                    ? `Continue ${activeCategory?.name || "focus"}`
                    : `Start ${activeCategory?.name || "focus"}`}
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
          />
          <article className="card streak-card today-next-card">
            <span className="eyebrow">NEXT BEST ACTION</span>
            <strong>
              {running
                ? running.status === "paused"
                  ? "Resume when ready"
                  : "Keep focusing"
                : `Start ${activeCategory?.name || "a category"}`}
            </strong>
            <span className="metric-detail">
              {active?.remainingSeconds
                ? `${formatGoal(active.remainingSeconds)} left to reach today’s goal.`
                : "Choose a category and begin your next focused block."}
            </span>
          </article>
        </aside>
      </section>

      <section className="card category-overview">
        <div className="section-heading">
          <div>
            <span className="eyebrow">TODAY OVERVIEW</span>
            <h2>Every category, one clear view</h2>
          </div>
          <span className="muted">
            {dashboard.categorySnapshots.length} categories
          </span>
        </div>
        <div className="category-progress-grid">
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
        </div>
      </section>
    </div>
  );
}

function TodayHistory({
  snapshot,
  categoryName,
}: {
  snapshot: TodayCategorySnapshot | null;
  categoryName: string;
}) {
  const rows = [
    { label: "Today", seconds: snapshot?.todaySeconds || 0, current: true },
    { label: "Yesterday", seconds: snapshot?.yesterdaySeconds || 0 },
    {
      label: "Day before yesterday",
      seconds: snapshot?.dayBeforeYesterdaySeconds || 0,
    },
  ];
  return (
    <article className="card today-history-card">
      <div className="today-history-heading">
        <div>
          <span className="eyebrow">{categoryName} HISTORY</span>
          <b>Recent rhythm</b>
        </div>
        {snapshot?.trendSeconds !== null &&
          snapshot?.trendSeconds !== undefined && (
            <span
              className={`history-trend ${snapshot.trendSeconds >= 0 ? "is-positive" : "is-negative"}`}
            >
              {snapshot.trendSeconds >= 0 ? "+" : "−"}
              {formatDuration(Math.abs(snapshot.trendSeconds), true)} vs yesterday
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
            <small>{row.current ? `/ ${formatGoal(snapshot?.goalSeconds || 0)} goal` : ""}</small>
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
  focusedTodaySeconds,
  now,
  pause,
  resume,
  stop,
  close,
}: {
  running?: Session;
  category: Category;
  focusedTodaySeconds: number;
  now: number;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  close: () => void;
}) {
  const exitRef = useRef<HTMLButtonElement>(null);
  const elapsed = focusedTodaySeconds;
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
                  {summary.focusedSeconds > 0 && (
                    <>
                      <span className="day-total">
                        {formatDuration(summary.focusedSeconds, true)}
                      </span>
                      <span
                        className="day-intensity"
                        style={{ opacity: 0.18 + percent / 125 }}
                      />
                    </>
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
            return (
              <div className="session-row" key={session.id}>
                <span
                  className={`category-icon color-${category?.color || "amber"}`}
                >
                  {category?.icon || "✦"}
                </span>
                <div>
                  <b>{category?.name || "Unknown category"}</b>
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
                  aria-label={`Edit ${category?.name || "session"}`}
                  onClick={() => edit(session)}
                >
                  <Edit3 size={14} />
                </button>
                <button
                  className="icon-button compact danger-icon"
                  aria-label={`Delete ${category?.name || "session"}`}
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
  now,
}: {
  sessions: Session[];
  categories: Category[];
  now: number;
}) {
  const [range, setRange] = useState<7 | 30 | 90>(7);
  const days = periodDays(range, new Date(now));
  const previousDays = periodDays(range, addDays(new Date(now), -range));
  const summaries = days.map((date) =>
    summarizeDay(date, sessions, categories, now),
  );
  const previous = previousDays.reduce(
    (sum, date) =>
      sum + summarizeDay(date, sessions, categories, now).focusedSeconds,
    0,
  );
  const total = summaries.reduce(
    (sum, summary) => sum + summary.focusedSeconds,
    0,
  );
  const goal = summaries.reduce((sum, summary) => sum + summary.goalSeconds, 0);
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
      Math.max(summary.focusedSeconds, summary.goalSeconds),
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
              title={`${summary.date.toLocaleDateString()} · ${formatDuration(summary.focusedSeconds)} focused · ${formatGoal(summary.goalSeconds)} goal`}
            >
              <div className="chart-bars">
                <span
                  className="chart-goal"
                  style={{ height: `${(summary.goalSeconds / max) * 100}%` }}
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

function CategoriesPage({
  categories,
  sessions,
  today,
  setCategories,
  openManual,
  editCategory,
  deleteCategory,
}: {
  categories: Category[];
  sessions: Session[];
  today: DaySummary;
  setCategories: React.Dispatch<React.SetStateAction<Category[]>>;
  openManual: () => void;
  editCategory: (category: Category) => void;
  deleteCategory: (category: Category) => void;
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
    <div className="page-stack">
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

createRoot(document.getElementById("root")!).render(<App />);
