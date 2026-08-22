import { afterEach, describe, expect, it } from "vitest";
import { loadCategories, loadSessions, STORAGE_KEYS } from "./storage";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

const storage = new MemoryStorage();

afterEach(() => {
  storage.removeItem(STORAGE_KEYS.categories);
  storage.removeItem(STORAGE_KEYS.sessions);
});

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: storage,
});

describe("defensive storage migration", () => {
  it("repairs legacy minute goals while preserving unknown fields", () => {
    storage.setItem(
      STORAGE_KEYS.categories,
      JSON.stringify([
        {
          id: "legacy",
          name: "Legacy",
          icon: "✦",
          goal: 90,
          customField: "keep me",
        },
      ]),
    );
    const [category] = loadCategories();
    expect(category.goalSeconds).toBe(5400);
    expect((category as CategoryWithUnknown).customField).toBe("keep me");
  });

  it("skips corrupt records without blocking valid sessions", () => {
    storage.setItem(
      STORAGE_KEYS.sessions,
      JSON.stringify([
        null,
        { id: "missing-start" },
        {
          id: "valid",
          categoryId: "legacy",
          startedAt: "2026-08-22T09:00:00.000Z",
          status: "completed",
          segments: [],
          customField: "keep me",
        },
      ]),
    );
    const sessions = loadSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe("valid");
    expect((sessions[0] as SessionWithUnknown).customField).toBe("keep me");
  });
});

type SessionWithUnknown = { customField?: string };
type CategoryWithUnknown = { customField?: string; goalSeconds?: number };
