import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import type { Category, PlanCompletion, Preferences, Session, WeeklyPlanItem } from "./domain/types";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

export const firebaseConfigured = Object.values(config).every(Boolean);
const app = firebaseConfigured
  ? getApps().length ? getApp() : initializeApp(config)
  : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? (() => {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    return getFirestore(app);
  }
})() : null;
export type AuthUser = User;
export const googleProvider = new GoogleAuthProvider();

export const signInWithEmail = (email: string, password: string) => {
  if (!auth) throw new Error("Firebase is not configured. Add the VITE_FIREBASE_* values.");
  return signInWithEmailAndPassword(auth, email, password);
};
export const signInWithGoogle = () => {
  if (!auth) throw new Error("Firebase is not configured. Add the VITE_FIREBASE_* values.");
  return signInWithPopup(auth, googleProvider);
};
export const createAccountWithEmail = (email: string, password: string) => {
  if (!auth) throw new Error("Firebase is not configured. Add the VITE_FIREBASE_* values.");
  return createUserWithEmailAndPassword(auth, email, password);
};
export const resetPasswordForEmail = (email: string) => {
  if (!auth) throw new Error("Firebase is not configured. Add the VITE_FIREBASE_* values.");
  return sendPasswordResetEmail(auth, email);
};
export const signOutUser = () => auth ? signOut(auth) : Promise.resolve();

export type CloudTimer = {
  sessions: Session[];
  activeSessionId: string | null;
  categories: Category[];
  weeklyPlan: WeeklyPlanItem[];
  planCompletions: PlanCompletion[];
  preferences: Preferences;
  missingFields?: { categories?: boolean; weeklyPlan?: boolean; planCompletions?: boolean; preferences?: boolean };
};

const decodeSessions = (value: unknown): Session[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const item = candidate as Partial<Session>;
    if (
      typeof item.id !== "string" ||
      typeof item.categoryId !== "string" ||
      typeof item.startedAt !== "string" ||
      !Array.isArray(item.segments) ||
      !["running", "paused", "completed"].includes(String(item.status))
    ) return [];
    const segments = item.segments.flatMap((segment) => {
      if (!segment || typeof segment !== "object") return [];
      const part = segment as { start?: unknown; end?: unknown };
      return typeof part.start === "string" && typeof part.end === "string"
        ? [{ start: part.start, end: part.end }]
        : [];
    });
    return [{ ...item, segments } as Session];
  });
};

const decodeTimer = (data: Record<string, unknown> | undefined): CloudTimer | null => {
  if (!data) return null;
  return {
    sessions: decodeSessions(data.sessions),
    activeSessionId: typeof data.activeSessionId === "string" ? data.activeSessionId : null,
    categories: Array.isArray(data.categories) ? data.categories as Category[] : [],
    weeklyPlan: Array.isArray(data.weeklyPlan) ? data.weeklyPlan as WeeklyPlanItem[] : [],
    planCompletions: Array.isArray(data.planCompletions) ? data.planCompletions as PlanCompletion[] : [],
    preferences: data.preferences && typeof data.preferences === "object"
      ? data.preferences as Preferences
      : { theme: "system", showFestivals: true, marathiLabels: true, reducedMotion: false },
    missingFields: {
      categories: !("categories" in data),
      weeklyPlan: !("weeklyPlan" in data),
      planCompletions: !("planCompletions" in data),
      preferences: !("preferences" in data),
    },
  };
};

const timerRef = (uid: string) => {
  if (!db) throw new Error("Firebase is not configured.");
  return doc(db, "users", uid, "timer", "current");
};

export const subscribeToTimer = (
  uid: string,
  onData: (data: CloudTimer | null) => void,
  onError: (error: Error) => void,
): Unsubscribe => onSnapshot(timerRef(uid), (snapshot) => {
  onData(decodeTimer(snapshot.data() as Record<string, unknown> | undefined));
}, onError);

export const readTimer = async (uid: string) => {
  const snapshot = await getDoc(timerRef(uid));
  return decodeTimer(snapshot.data() as Record<string, unknown> | undefined);
};

export const saveTimer = (uid: string, data: CloudTimer) =>
  setDoc(timerRef(uid), { ...data, updatedAt: serverTimestamp() }, { merge: true });

export const onUserChanged = (callback: (user: AuthUser | null) => void) =>
  auth ? onAuthStateChanged(auth, callback) : () => undefined;

export const waitForAuthState = async () => {
  if (!auth) return null;
  await auth.authStateReady();
  return auth.currentUser;
};
