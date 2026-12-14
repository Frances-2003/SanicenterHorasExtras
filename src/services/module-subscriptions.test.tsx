import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { User } from "@/types";
const mock = vi.hoisted(() => ({
  calls: [] as {
    source: { name: string; filters: unknown[] };
    next: (value: unknown) => void;
    fail: () => void;
    stop: ReturnType<typeof vi.fn>;
  }[],
}));
vi.mock("@/lib/firebase", () => ({ db: {}, firebaseAuth: { currentUser: null } }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => ({ name }),
  doc: () => ({}),
  where: (...clause: unknown[]) => clause,
  query: (source: { name: string }, ...filters: unknown[]) => ({ ...source, filters }),
  onSnapshot: (
    source: { name: string; filters: unknown[] },
    next: (value: unknown) => void,
    fail: () => void,
  ) => {
    const stop = vi.fn();
    mock.calls.push({ source, next, fail, stop });
    return stop;
  },
}));
import { acquireModuleData, setAuthenticatedUser, useModuleData, useStore } from "./store";
const worker: User = {
  id: "worker",
  name: "Worker",
  area: "Inventario",
  role: "trabajador",
  active: true,
};
const releases: (() => void)[] = [];
function demand(module: Parameters<typeof acquireModuleData>[0]) {
  const release = acquireModuleData(module);
  releases.push(release);
  return release;
}
function snapshot(items: { id: string }[]) {
  return {
    docs: items.map(({ id, ...data }) => ({ id, data: () => data })),
    metadata: { fromCache: false, hasPendingWrites: false },
  };
}
beforeEach(() => {
  mock.calls = [];
  setAuthenticatedUser(worker);
});
afterEach(async () => {
  releases.splice(0).forEach((release) => release());
  setAuthenticatedUser(null);
  await Promise.resolve();
});

it("loads no financial collection merely by authenticating or opening attendance", () => {
  expect(mock.calls).toEqual([]);
});
it("attendance schedule management loads only authorized profiles, never HE, CP or calendar", () => {
  demand("attendanceSchedules");
  expect(mock.calls).toEqual([]);
  setAuthenticatedUser({ ...worker, role: "jefe" });
  expect(mock.calls.map((call) => call.source.name)).toEqual(["users"]);
});
it("waits for every required initial snapshot before displaying balances", () => {
  demand("horas");
  const client = renderHook(() => useStore());
  expect(client.result.current.dataLoading).toBe(true);
  act(() => mock.calls[0]!.next(snapshot([])));
  expect(client.result.current.dataLoading).toBe(true);
  act(() => mock.calls[1]!.next(snapshot([])));
  expect(client.result.current.dataLoading).toBe(false);
  client.unmount();
});
it("clears a failed module's error when it is no longer requested", async () => {
  const release = demand("horas");
  const client = renderHook(() => useStore());
  act(() => mock.calls[1]!.fail());
  expect(client.result.current.dataError).not.toBeNull();
  await act(async () => {
    release();
    demand("calendario");
    await Promise.resolve();
  });
  expect(client.result.current.dataError).toBeNull();
  expect(client.result.current.overtime).toEqual([]);
  expect(client.result.current.comps).toEqual([]);
  client.unmount();
});
it("shares listeners and preserves HE/CP when navigating between financial modules", async () => {
  const hours = demand("horas");
  expect(mock.calls.map((c) => c.source.name)).toEqual(["overtime", "compensations"]);
  const duplicate = demand("horas");
  expect(mock.calls).toHaveLength(2);
  duplicate();
  hours();
  const comps = demand("compensaciones");
  await Promise.resolve();
  expect(mock.calls.map((c) => c.source.name)).toEqual(["overtime", "compensations", "calendar"]);
  expect(mock.calls.every((c) => c.stop.mock.calls.length === 0)).toBe(true);
  comps();
  await Promise.resolve();
  expect(mock.calls.every((c) => c.stop.mock.calls.length === 1)).toBe(true);
});
it("calendar alone keeps no financial history, and ignores callbacks queued after disposal", async () => {
  const release = demand("horas");
  const client = renderHook(() => useStore());
  const old = mock.calls.find((c) => c.source.name === "overtime")!;
  act(() => old.next(snapshot([{ id: "he" }])));
  expect(client.result.current.overtime).toHaveLength(1);
  await act(async () => {
    release();
    demand("calendario");
    await Promise.resolve();
  });
  act(() => old.next(snapshot([{ id: "stale" }])));
  expect(client.result.current.overtime).toEqual([]);
  expect(client.result.current.comps).toEqual([]);
  expect(client.result.current.users).toEqual([worker]);
  expect(mock.calls.at(-1)?.source.name).toBe("calendar");
  client.unmount();
});
it("admin requests only profiles; workers cannot subscribe to administration or team", () => {
  demand("admin");
  demand("equipo");
  expect(mock.calls).toEqual([]);
  setAuthenticatedUser({ ...worker, role: "admin" });
  // Existing demands are re-evaluated on a role change; admin+team need the union, not duplicates.
  expect(mock.calls.map((c) => c.source.name).sort()).toEqual([
    "compensations",
    "overtime",
    "users",
  ]);
});
it("opens only authorized area queries for bosses and cancels them on profile changes", () => {
  setAuthenticatedUser({ ...worker, role: "jefe", authorizedAreas: ["Inventario", "Ventas"] });
  demand("equipo");
  expect(mock.calls).toHaveLength(6);
  expect(mock.calls.every((c) => c.source.filters.length === 1)).toBe(true);
  expect(mock.calls.map((c) => c.source.filters[0])).toEqual([
    ["area", "==", "Inventario"],
    ["area", "==", "Ventas"],
    ["area", "==", "Inventario"],
    ["area", "==", "Ventas"],
    ["area", "==", "Inventario"],
    ["area", "==", "Ventas"],
  ]);
  const previous = [...mock.calls];
  setAuthenticatedUser({ ...worker, role: "jefe", active: false });
  expect(previous.every((c) => c.stop.mock.calls.length === 1)).toBe(true);
  expect(mock.calls).toHaveLength(6);
});
it("admin alone loads profiles, never financial or calendar data", () => {
  setAuthenticatedUser({ ...worker, role: "admin" });
  demand("admin");
  expect(mock.calls.map((c) => c.source.name)).toEqual(["users"]);
});
it("the hook releases unused subscriptions when its module changes or unmounts", async () => {
  const hook = renderHook(({ module }) => useModuleData(module), {
    initialProps: { module: "horas" as "horas" | "calendario" },
  });
  expect(mock.calls).toHaveLength(2);
  await act(async () => {
    hook.rerender({ module: "calendario" });
    await Promise.resolve();
  });
  expect(mock.calls).toHaveLength(3);
  expect(mock.calls[0]!.stop).toHaveBeenCalledOnce();
  expect(mock.calls[1]!.stop).toHaveBeenCalledOnce();
  await act(async () => {
    hook.unmount();
    await Promise.resolve();
  });
  expect(mock.calls[2]!.stop).toHaveBeenCalledOnce();
});
