import { useSyncExternalStore } from "react";

let epoch = 0,
  monotonic = 0,
  synchronizedAt = -Infinity;
let current: number | null = null;
let ticking: ReturnType<typeof setInterval> | undefined;
let refreshing: ReturnType<typeof setInterval> | undefined;
let busy = false;
let uncertaintyMs = 0;
const subscribers = new Set<() => void>();
const now = () => performance.now();
const REFRESH_MS = 5 * 60000;
const MAX_AGE_MS = 10 * 60000;
function publish() {
  // Expire the estimate rather than fall back to a possibly manipulated local clock.
  current = now() - synchronizedAt < MAX_AGE_MS ? epoch + now() - monotonic : null;
  subscribers.forEach((fn) => fn());
}
export async function refreshWorkflowClock() {
  if (busy || now() - synchronizedAt < REFRESH_MS || document.visibilityState === "hidden") return;
  busy = true;
  try {
    const started = now();
    const base = (import.meta.env["VITE_WORKFLOW_API_URL"] || "").replace(/\/$/, "");
    const response = await fetch(`${base}/api/workflow?clock=1`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (response.ok && Number.isFinite(data.serverTime)) {
      const ended = now();
      epoch = data.serverTime;
      monotonic = (started + ended) / 2;
      uncertaintyMs = (ended - started) / 2;
      synchronizedAt = ended;
      publish();
    }
  } catch {
    publish();
  } finally {
    busy = false;
  }
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  if (subscribers.size === 1) {
    publish();
    void refreshWorkflowClock();
    ticking = setInterval(publish, 1000);
    refreshing = setInterval(() => void refreshWorkflowClock(), REFRESH_MS);
    document.addEventListener("visibilitychange", refreshWorkflowClock);
  }
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size) {
      clearInterval(ticking);
      clearInterval(refreshing);
      document.removeEventListener("visibilitychange", refreshWorkflowClock);
    }
  };
}
/** Shared and cached clock, refreshed every five visible minutes, never per record. */
const inactive = () => () => {};
export const workflowClockUncertainty = () => uncertaintyMs;
export function useWorkflowClock(enabled = true) {
  return useSyncExternalStore(
    enabled ? subscribe : inactive,
    () => (enabled && now() - synchronizedAt < MAX_AGE_MS ? current : null),
    () => null,
  );
}
