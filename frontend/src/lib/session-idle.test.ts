import { beforeEach, describe, expect, it } from "vitest";
import {
  broadcastSessionEnded,
  clearSessionEndedMarker,
  clearSessionIdleState,
  consumeSessionNotice,
  getExpiredPersistedSession,
  getLastActivityAt,
  getSessionEnded,
  markSessionActivity,
  parseSessionEnded,
  readPersistedIdleState,
  setSessionIdleTimeoutMinutes,
  setSessionNotice,
} from "./session-idle";

describe("session idle tracking", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setSessionIdleTimeoutMinutes(60);
  });

  it("persists the last activity and timeout", () => {
    const now = Date.now();
    setSessionIdleTimeoutMinutes(30);
    markSessionActivity(now);

    expect(getLastActivityAt()).toBe(now);
    expect(readPersistedIdleState()).toEqual({ lastActivityAt: now, timeoutMinutes: 30 });
  });

  it("reports only sessions that passed the idle timeout", () => {
    const now = Date.now();
    setSessionIdleTimeoutMinutes(10);
    markSessionActivity(now);

    expect(getExpiredPersistedSession(now + 9 * 60_000)).toBeNull();
    expect(getExpiredPersistedSession(now + 10 * 60_000)).toEqual({
      lastActivityAt: now,
      timeoutMinutes: 10,
    });
  });

  it("clears idle state without touching unrelated keys", () => {
    markSessionActivity();
    localStorage.setItem("unrelated", "value");
    clearSessionIdleState();

    expect(getLastActivityAt()).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("value");
  });

  it("stores a one-shot sign-out notice", () => {
    setSessionNotice("Signed out");
    expect(consumeSessionNotice()).toBe("Signed out");
    expect(consumeSessionNotice()).toBeNull();
  });

  it("broadcasts and reads a cross-tab sign-out", () => {
    broadcastSessionEnded("Session ended");
    expect(getSessionEnded()).toMatchObject({ message: "Session ended" });
    expect(parseSessionEnded("not-json")).toBeNull();

    clearSessionEndedMarker();
    expect(getSessionEnded()).toBeNull();
  });
});
