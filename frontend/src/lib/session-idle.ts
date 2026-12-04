const LAST_ACTIVITY_KEY = "iv.session.lastActivity";
const IDLE_MINUTES_KEY = "iv.session.idleMinutes";
const SESSION_ENDED_KEY = "iv.session.ended";
const NOTICE_KEY = "iv.session.notice";

const DEFAULT_IDLE_TIMEOUT_MINUTES = 60;

let idleTimeoutMinutes = DEFAULT_IDLE_TIMEOUT_MINUTES;

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private browsing; the in-memory fallback still works.
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage failures.
  }
}

export function getSessionIdleTimeoutMinutes(): number {
  return idleTimeoutMinutes;
}

export function setSessionIdleTimeoutMinutes(minutes: number): void {
  if (!Number.isFinite(minutes) || minutes <= 0) return;
  idleTimeoutMinutes = minutes;
  if (getLastActivityAt() !== null) writeStorage(IDLE_MINUTES_KEY, String(minutes));
}

export function getLastActivityAt(): number | null {
  const raw = readStorage(LAST_ACTIVITY_KEY);
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function markSessionActivity(now = Date.now()): void {
  writeStorage(LAST_ACTIVITY_KEY, String(now));
  writeStorage(IDLE_MINUTES_KEY, String(idleTimeoutMinutes));
}

export interface PersistedIdleState {
  lastActivityAt: number;
  timeoutMinutes: number;
}

export function readPersistedIdleState(): PersistedIdleState | null {
  const rawLastActivity = readStorage(LAST_ACTIVITY_KEY);
  const rawTimeout = readStorage(IDLE_MINUTES_KEY);
  if (!rawLastActivity || !rawTimeout) return null;

  const lastActivityAt = Number(rawLastActivity);
  const timeoutMinutes = Number(rawTimeout);
  if (!Number.isFinite(lastActivityAt) || !Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0) {
    return null;
  }
  return { lastActivityAt, timeoutMinutes };
}

/** Returns the persisted session state when it has already exceeded its idle timeout. */
export function getExpiredPersistedSession(now = Date.now()): PersistedIdleState | null {
  const state = readPersistedIdleState();
  if (!state) return null;
  return now - state.lastActivityAt >= state.timeoutMinutes * 60_000 ? state : null;
}

export function clearSessionIdleState(): void {
  removeStorage(LAST_ACTIVITY_KEY);
  removeStorage(IDLE_MINUTES_KEY);
}

export function setSessionNotice(message: string): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, message);
  } catch {
    // The notice is cosmetic; ignore storage failures.
  }
}

export function consumeSessionNotice(): string | null {
  try {
    const message = sessionStorage.getItem(NOTICE_KEY);
    if (message) sessionStorage.removeItem(NOTICE_KEY);
    return message;
  } catch {
    return null;
  }
}

/** Tells other tabs that the shared browser session has ended. */
export function broadcastSessionEnded(message: string | null): void {
  writeStorage(SESSION_ENDED_KEY, JSON.stringify({ at: Date.now(), message }));
}

export function clearSessionEndedMarker(): void {
  removeStorage(SESSION_ENDED_KEY);
}

export function parseSessionEnded(value: string | null): { message?: string | null } | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as { message?: string | null };
  } catch {
    return null;
  }
}

/** Returns the pending session-ended marker, if a sign-out has happened in this browser. */
export function getSessionEnded(): { message?: string | null } | null {
  return parseSessionEnded(readStorage(SESSION_ENDED_KEY));
}

export { SESSION_ENDED_KEY };
