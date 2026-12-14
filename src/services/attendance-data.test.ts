import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  reads: vi.fn(),
  snapshot: vi.fn<(...args: unknown[]) => () => void>(() => () => {}),
  token: vi.fn(async () => "synthetic-token"),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  firebaseAuth: { currentUser: { uid: "worker", getIdToken: mock.token } },
}));
vi.mock("@/lib/emulator-config", () => ({
  financialWritesEnabled: false,
  isEmulatorMode: true,
  isRealFirebaseEnabled: false,
  realFirebaseConfigurationError: null,
  requireLocalServices: async () => {},
}));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => ({ name }),
  doc: (_: unknown, name: string, id: string) => ({ name, id }),
  query: (source: object, ...clauses: unknown[]) => ({ ...source, clauses }),
  where: (...args: unknown[]) => ["where", ...args],
  orderBy: (...args: unknown[]) => ["order", ...args],
  limit: (value: number) => ["limit", value],
  startAfter: (...args: unknown[]) => ["cursor", ...args],
  documentId: () => "__name__",
  getDocsFromServer: mock.reads,
  getDocFromServer: vi.fn(),
  onSnapshot: mock.snapshot,
}));
import {
  attendancePage,
  listenAttendanceDay,
  listenAssignedSchedule,
  attendanceMutation,
} from "./store";
const worker = {
  id: "worker",
  name: "Worker",
  role: "trabajador" as const,
  active: true,
  area: "Inventario",
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.reads.mockResolvedValue({ docs: [] });
});
it("loads only the requested page with deterministic cursor and no financial collections", async () => {
  await attendancePage(worker, { date: "2026-12-10", id: "last" });
  expect(mock.reads).toHaveBeenCalledOnce();
  expect(mock.reads.mock.calls[0]![0]).toEqual({
    name: "attendance",
    clauses: [
      ["where", "workerId", "==", "worker"],
      ["order", "date", "desc"],
      ["order", "__name__", "desc"],
      ["cursor", "2026-12-10", "last"],
      ["limit", 20],
    ],
  });
});
it("queries only authorized area groups for a boss and keeps exports bounded to batches", async () => {
  await attendancePage({ ...worker, role: "jefe", authorizedAreas: ["Ventas"] }, undefined, 200);
  expect(mock.reads.mock.calls[0]![0]).toMatchObject({
    name: "attendance",
    clauses: expect.arrayContaining([
      ["where", "area", "in", ["Inventario", "Ventas"]],
      ["limit", 200],
    ]),
  });
});
it("clock opens only one day document and one applicable schedule query", async () => {
  await listenAttendanceDay(
    "worker",
    "2026-12-10",
    () => {},
    () => {},
  );
  await listenAssignedSchedule(
    "worker",
    "2026-12-10",
    () => {},
    () => {},
  );
  expect(mock.reads).not.toHaveBeenCalled();
  expect(mock.snapshot).toHaveBeenCalledTimes(2);
  expect(mock.snapshot.mock.calls[0]![0]).toMatchObject({
    name: "attendance",
    id: expect.stringMatching(/^[a-f0-9]{64}_2026-12-10$/),
  });
  expect(mock.snapshot.mock.calls[1]![0]).toMatchObject({
    name: "workSchedules",
    clauses: expect.arrayContaining([["limit", 1]]),
  });
});
it("deduplicates concurrent clicks and reuses an uncertain request ID, without relying on financial write flags", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: "Temporal" }), { status: 503 }),
    );
  vi.stubGlobal("fetch", fetcher);
  const command = {
    action: "attendance.mark" as const,
    date: "2026-12-10",
    mark: "entry" as const,
    expectedVersion: 0,
  };
  const first = attendanceMutation(command),
    second = attendanceMutation(command);
  expect(second).toBe(first);
  await first;
  const original = fetcher.mock.calls[0]![1].headers["X-Request-Id"];
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ ok: true, serverTime: 1 }), { status: 200 }),
  );
  await attendanceMutation(command);
  expect(fetcher.mock.calls[1]![1].headers["X-Request-Id"]).toBe(original);
  expect(fetcher).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});
