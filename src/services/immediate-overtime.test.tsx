import { act, renderHook } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Overtime, User } from "../types";
const mock = vi.hoisted(() => ({
  callbacks: new Map<string, (snapshot: unknown) => void>(),
  token: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  firebaseAuth: { currentUser: { uid: "worker", getIdToken: mock.token } },
}));
vi.mock("@/lib/emulator-config", () => ({
  financialWritesEnabled: true,
  isEmulatorMode: false,
  isRealFirebaseEnabled: true,
  realFirebaseConfigurationError: null,
  requireLocalServices: async () => {},
}));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  doc: () => ({ name: "profile" }),
  where: () => ({}),
  query: (source: unknown) => source,
  onSnapshot: (source: { name: string }, callback: (snapshot: unknown) => void) => {
    mock.callbacks.set(source.name, callback);
    return () => mock.callbacks.delete(source.name);
  },
}));
import {
  acquireModuleData,
  addOvertimeFirestore,
  setAuthenticatedUser,
  useStore,
  useStoreSelector,
} from "./store";
let releaseData: () => void;
const worker: User = {
  id: "worker",
  name: "Worker",
  role: "trabajador",
  area: "Inventario",
  active: true,
};
const command = {
  workerId: "worker",
  date: "2026-11-01",
  start: "18:00",
  end: "19:00",
  reason: "Trabajo",
};
const record: Overtime = {
  ...command,
  id: "saved",
  code: "HE-000123",
  minutes: 60,
  status: "pendiente",
  createdAt: "2026-11-02",
  version: 1,
};
function emit(records: Overtime[], fromCache = false) {
  mock.callbacks.get("overtime")?.({
    docs: records.map(({ id, ...data }) => ({ id, data: () => data })),
    metadata: { fromCache, hasPendingWrites: false },
  });
}
beforeEach(() => {
  releaseData = acquireModuleData("horas");
  mock.token.mockResolvedValue("synthetic-test-value");
  setAuthenticatedUser(worker);
  emit([]);
});
afterEach(() => {
  releaseData();
  setAuthenticatedUser(null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it("adds only a backend-confirmed record immediately, suppresses duplicate submissions and reconciles stale snapshots", async () => {
  let finish!: (response: Response) => void;
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetch);
  const hook = renderHook(() => useStore());
  const a = addOvertimeFirestore(command),
    b = addOvertimeFirestore(command);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(hook.result.current.overtime).toHaveLength(0);
  await act(async () => {
    finish(Response.json({ ok: true, id: record.id, record }));
    await Promise.all([a, b]);
  });
  expect(hook.result.current.overtime).toEqual([record]);
  act(() => emit([], true));
  expect(hook.result.current.overtime).toEqual([record]);
  act(() => emit([{ ...record, version: 0 }], true));
  expect(hook.result.current.overtime[0]?.version).toBe(1);
  act(() => emit([record]));
  expect(hook.result.current.overtime).toHaveLength(1);
  act(() => emit([{ ...record, status: "aprobada", version: 2 }]));
  expect(hook.result.current.overtime[0]).toMatchObject({ status: "aprobada", version: 2 });
  hook.unmount();
});
it("does not add failed requests and retains the request ID for uncertain retries", async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(Response.json({ ok: true, id: record.id, record }));
  vi.stubGlobal("fetch", fetch);
  const hook = renderHook(() => useStore());
  await act(async () => {
    expect((await addOvertimeFirestore(command)).ok).toBe(false);
  });
  expect(hook.result.current.overtime).toHaveLength(0);
  await act(async () => {
    expect((await addOvertimeFirestore(command)).ok).toBe(true);
  });
  expect(fetch.mock.calls[0]?.[1].headers["X-Request-Id"]).toBe(
    fetch.mock.calls[1]?.[1].headers["X-Request-Id"],
  );
  expect(hook.result.current.overtime).toHaveLength(1);
  hook.unmount();
});
it("never injects a delayed reply into a different session", async () => {
  let finish!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((r) => {
          finish = r;
        }),
    ),
  );
  const hook = renderHook(() => useStore());
  const request = addOvertimeFirestore({ ...command, reason: "Delayed" });
  await vi.waitFor(() => expect(finish).toBeDefined());
  act(() => setAuthenticatedUser(null));
  await act(async () => {
    finish(Response.json({ ok: true, id: record.id, record }));
    await request;
  });
  expect(hook.result.current.overtime).toHaveLength(0);
  hook.unmount();
});
it("preserves the freshest snapshot when the listener wins the response race", async () => {
  let finish!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((r) => {
          finish = r;
        }),
    ),
  );
  const hook = renderHook(() => useStore());
  const request = addOvertimeFirestore({ ...command, reason: "Race" });
  await vi.waitFor(() => expect(finish).toBeDefined());
  act(() => emit([{ ...record, status: "aprobada", version: 2 }]));
  await act(async () => {
    finish(Response.json({ ok: true, id: record.id, record }));
    await request;
  });
  expect(hook.result.current.overtime).toHaveLength(1);
  expect(hook.result.current.overtime[0]?.status).toBe("aprobada");
  hook.unmount();
});
it("keeps module selectors stable when only another collection changes", () => {
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useStoreSelector((s) => s.users);
  });
  const before = renders;
  act(() => emit([record]));
  expect(renders).toBe(before);
  expect(hook.result.current).toHaveLength(1);
  hook.unmount();
});
