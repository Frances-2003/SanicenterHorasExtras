import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWorkflowClock } from "./workflow-clock";
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("shares one server clock, ignores the local date and expires on failed synchronization", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  const epoch = Date.parse("2026-11-07T17:00:00Z");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ serverTime: epoch }))
    .mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetch);
  const a = renderHook(() => useWorkflowClock()),
    b = renderHook(() => useWorkflowClock());
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(a.result.current).toBe(epoch);
  expect(b.result.current).toBe(epoch);
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2099-01-01"));
  act(() => vi.advanceTimersByTime(1000));
  expect(a.result.current).toBe(epoch + 1000);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(600000);
  });
  expect(a.result.current).toBeNull();
  a.unmount();
  b.unmount();
});
