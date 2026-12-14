export function reportWorkflowTiming(metrics: Record<string, number | string>) {
  // Kept in the browser only. No analytics requests or financial/person data.
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("sanicenter:workflow-timing", { detail: metrics }));
  } catch {
    /* Diagnostics must never change the outcome of a financial request. */
  }
  for (const [key, value] of Object.entries(metrics)) {
    if (key === "attempts" || typeof value !== "number" || !Number.isFinite(value)) continue;
    try {
      performance.measure(`sanicenter:${key}`, {
        start: Math.max(0, performance.now() - value),
        duration: value,
      });
    } catch {
      /* Older browsers can still use the event without the Performance API. */
    }
  }
}
