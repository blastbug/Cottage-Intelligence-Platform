"use client";

import { useEffect } from "react";

// Shared by every tab of the dashboard in this browser, so using one tab keeps the others open too.
const LAST_ACTIVE_KEY = "cottage:last-active";
const NOTE_EVERY_MS = 5_000; // how often activity is written down, at most
const RENEW_EVERY_MS = 60_000; // how often the server is told about it, at most
const CHECK_EVERY_MS = 15_000;

const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Locks the dashboard after a period without activity (proxy.ts sets the period and enforces it).
 *
 * While the visitor uses the mouse or keyboard, the session is renewed about once a minute. When there
 * has been none for the whole period, the browser goes to /auth/lock, which ends the session and shows the
 * sign-in screen. Without a password set, the server reports no period and nothing here runs.
 */
export function useIdleLock() {
  useEffect(() => {
    let idleMs = 0;
    let lastRenewed = 0;
    let lastNoted = 0;
    let locked = false;

    const lastActive = () => {
      try {
        return Number(window.localStorage.getItem(LAST_ACTIVE_KEY)) || lastNoted;
      } catch {
        return lastNoted; // storage switched off: this tab keeps its own count
      }
    };

    const lock = () => {
      if (locked) return;
      locked = true;
      window.location.assign(`/auth/lock?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    };

    const renew = async () => {
      lastRenewed = Date.now();
      try {
        const res = await fetch("/auth/touch", { method: "POST" });
        if (res.status === 401) return lock(); // the server has already locked it
        if (res.ok) idleMs = (Number((await res.json()).idleSeconds) || 0) * 1000;
      } catch {
        // offline for a moment: the next check tries again
      }
    };

    const active = () => {
      const now = Date.now();
      if (now - lastNoted < NOTE_EVERY_MS) return;
      lastNoted = now;
      try {
        window.localStorage.setItem(LAST_ACTIVE_KEY, String(now));
      } catch {}
      if (idleMs && now - lastRenewed >= RENEW_EVERY_MS) void renew();
    };

    const check = () => {
      if (!idleMs || locked) return;
      const now = Date.now();
      const seen = lastActive();
      if (now - seen >= idleMs) return lock();
      // Activity in another tab, or since the last renewal: pass it on.
      if (seen > lastRenewed && now - lastRenewed >= RENEW_EVERY_MS) void renew();
    };

    active(); // opening the page is activity
    void renew();
    const timer = setInterval(check, CHECK_EVERY_MS);
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, active, { passive: true, capture: true });
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, active, { capture: true });
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
}
