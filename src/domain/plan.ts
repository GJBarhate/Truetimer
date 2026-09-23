import { dayKey } from "./time";
import { WEEKDAYS } from "./types";
import type { PlanCompletion, Weekday, WeeklyPlanItem } from "./types";

export const weekdayLabel: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export const weekdayFor = (date = new Date()): Weekday =>
  WEEKDAYS[(date.getDay() + 6) % 7];

export const planItemsForDay = (
  items: WeeklyPlanItem[],
  weekday: Weekday,
) =>
  items
    .filter((item) => item.weekday === weekday)
    .slice()
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));

export const normalizePlanOrder = (items: WeeklyPlanItem[]) => {
  const ordered = WEEKDAYS.flatMap((weekday) => planItemsForDay(items, weekday));
  return ordered.map((item, index, all) => {
    const dayIndex = all
      .slice(0, index)
      .filter((candidate) => candidate.weekday === item.weekday).length;
    return { ...item, order: dayIndex };
  });
};

export const movePlanItem = (
  items: WeeklyPlanItem[],
  id: string,
  direction: "up" | "down",
) => {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return items;
  const dayItems = planItemsForDay(items, item.weekday);
  const index = dayItems.findIndex((candidate) => candidate.id === id);
  const destination = direction === "up" ? index - 1 : index + 1;
  if (destination < 0 || destination >= dayItems.length) return items;
  const reordered = dayItems.slice();
  [reordered[index], reordered[destination]] = [
    reordered[destination],
    reordered[index],
  ];
  const orderById = new Map(reordered.map((candidate, itemIndex) => [candidate.id, itemIndex]));
  return items.map((candidate) =>
    candidate.weekday === item.weekday
      ? { ...candidate, order: orderById.get(candidate.id) ?? candidate.order }
      : candidate,
  );
};

export const isCompleteOn = (
  item: WeeklyPlanItem,
  completions: PlanCompletion[],
  date = new Date(),
) => completions.some((completion) => completion.planItemId === item.id && completion.dayKey === dayKey(date));

export const plannedSecondsFor = (items: WeeklyPlanItem[]) =>
  items.reduce((total, item) => total + Math.max(0, item.plannedSeconds || 0), 0);

