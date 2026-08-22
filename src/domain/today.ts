import { addDays, goalSecondsFor, startOfDay, summarizeDay } from "./time";
import type { Category, Session, TodayDashboard } from "./types";

export const buildTodayDashboard = (
  categories: Category[],
  sessions: Session[],
  activeCategoryId: string,
  now = Date.now(),
): TodayDashboard => {
  const todayDate = startOfDay(new Date(now));
  const today = summarizeDay(todayDate, sessions, categories, now);
  const yesterday = summarizeDay(
    addDays(todayDate, -1),
    sessions,
    categories,
    now,
  );
  const dayBeforeYesterday = summarizeDay(
    addDays(todayDate, -2),
    sessions,
    categories,
    now,
  );
  const activeCategories = categories.filter((category) => !category.archived);
  const categorySnapshots = activeCategories.map((category) => {
    const goalSeconds = goalSecondsFor(category);
    const todaySeconds = today.byCategory[category.id] || 0;
    const yesterdaySeconds = yesterday.byCategory[category.id] || 0;
    const dayBeforeYesterdaySeconds =
      dayBeforeYesterday.byCategory[category.id] || 0;
    return {
      categoryId: category.id,
      todaySeconds,
      yesterdaySeconds,
      dayBeforeYesterdaySeconds,
      goalSeconds,
      remainingSeconds: Math.max(0, goalSeconds - todaySeconds),
      progressPercent: Math.min(100, (todaySeconds / goalSeconds) * 100),
      trendSeconds:
        todaySeconds || yesterdaySeconds
          ? todaySeconds - yesterdaySeconds
          : null,
    };
  });

  return {
    activeCategory:
      categorySnapshots.find(
        (snapshot) => snapshot.categoryId === activeCategoryId,
      ) ||
      categorySnapshots[0] ||
      null,
    totalTodaySeconds: today.focusedSeconds,
    totalGoalSeconds: today.goalSeconds,
    categorySnapshots,
  };
};
