import { useEffect, useSyncExternalStore } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  type Query,
  type DocumentData,
} from "firebase/firestore";
import { db, firebaseAuth } from "@/lib/firebase";
import {
  financialWritesEnabled,
  isEmulatorMode,
  isRealFirebaseEnabled,
  realFirebaseConfigurationError,
  requireLocalServices,
} from "@/lib/emulator-config";
import type { Allocation, CalendarEntry, Compensation, Overtime, User } from "@/types";
import type { Command } from "./workflow";
import { collectionsForModule, type DataModule, type DataCollection } from "./module-data";
import { authorizedAreasOf } from "./auth";
import { reconcileOvertime, recordVersion } from "./confirmed-records";
import { reportWorkflowTiming } from "./workflow-performance";
import type { AttendanceCommand, AttendanceDay, WorkSchedule } from "@/types/attendance";

interface State {
  users: User[];
  overtime: Overtime[];
  comps: Compensation[];
  calendar: CalendarEntry[];
  currentUserId: string | null;
  authLoading: boolean;
  dataError: string | null;
  dataLoading: boolean;
}
const initialState: State = {
  users: [],
  overtime: [],
  comps: [],
  calendar: [],
  currentUserId: null,
  authLoading: true,
  dataError: null,
  dataLoading: false,
};
let state: State = initialState;
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useStore = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => initialState,
  );
/** Module selectors must return a stored reference or primitive, never a fresh object. */
export const useStoreSelector = <T>(selector: (s: Readonly<State>) => T) =>
  useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(initialState),
  );
const currentUserOf = (s: Readonly<State>) => s.users.find((u) => u.id === s.currentUserId) ?? null;
export const useCurrentUser = () => useStoreSelector(currentUserOf);
let stopAuth: (() => void) | undefined;
let stopProfile: (() => void) | undefined;
let generation = 0;
const confirmedOvertime = new Map<string, Overtime>();
const serverOvertimeVersions = new Map<string, number>();
let activeProfile: User | null = null;
const demands = new Map<DataModule, number>();
type Observation = { stops: (() => void)[]; pending: Set<symbol> };
const observations = new Map<DataCollection, Observation>();
const collectionErrors = new Map<DataCollection, string>();
function updateDataLoading() {
  const dataLoading = [...observations.values()].some((entry) => entry.pending.size > 0);
  if (state.dataLoading !== dataLoading) set({ dataLoading });
}
function resetCollection(name: DataCollection) {
  if (name === "users") set({ users: activeProfile ? [activeProfile] : [] });
  else if (name === "compensations") set({ comps: [] });
  else if (name === "calendar") set({ calendar: [] });
  else {
    confirmedOvertime.clear();
    serverOvertimeVersions.clear();
    set({ overtime: [] });
  }
}
function stopCollection(name: DataCollection) {
  const entry = observations.get(name);
  observations.delete(name); // Invalidate queued callbacks before unsubscribing.
  entry?.stops.forEach((stop) => stop());
  collectionErrors.delete(name);
  resetCollection(name);
  updateDataLoading();
}
function stopData() {
  generation++;
  for (const name of [...observations.keys()]) stopCollection(name);
  confirmedOvertime.clear();
  serverOvertimeVersions.clear();
  set({ overtime: [], comps: [], calendar: [], dataError: null });
}
function startCollection(name: DataCollection, user: User) {
  const entry: Observation = { stops: [], pending: new Set() };
  collectionErrors.delete(name);
  observations.set(name, entry);
  const session = generation;
  function observe<T extends { id: string }>(
    source: Query<DocumentData>,
    accept: (items: T[], serverIds: Set<string>) => void,
  ) {
    const pending = Symbol(name);
    entry.pending.add(pending);
    entry.stops.push(
      onSnapshot(
        source,
        (snapshot) => {
          if (session !== generation || observations.get(name) !== entry) return;
          entry.pending.delete(pending);
          const items = snapshot.docs.map((d) => {
            const data = d.data();
            for (const key of Object.keys(data))
              if (data[key]?.toDate instanceof Function)
                data[key] = data[key].toDate().toISOString();
            return { ...data, id: d.id } as T;
          });
          accept(
            items,
            new Set(
              !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites
                ? items.map((item) => item.id)
                : [],
            ),
          );
          updateDataLoading();
        },
        () => {
          if (session !== generation || observations.get(name) !== entry) return;
          // A failed area query must not leave a partial financial view showing a false balance.
          stopCollection(name);
          collectionErrors.set(
            name,
            "Tu sesión está iniciada, pero no se pudieron leer algunos módulos. Revisa los permisos de Firestore; esto no indica un error de contraseña.",
          );
          set({ dataError: [...collectionErrors.values()][0] ?? null });
        },
      ),
    );
  }
  function scoped<T extends { id: string }>(accept: (items: T[], serverIds: Set<string>) => void) {
    if (user.role !== "jefe") {
      observe<T>(
        user.role === "trabajador"
          ? query(collection(db, name), where("workerId", "==", user.id))
          : query(collection(db, name)),
        accept,
      );
      return;
    }
    const groups = new Map<string, T[]>();
    for (const area of authorizedAreasOf(user))
      observe<T>(query(collection(db, name), where("area", "==", area)), (items, ids) => {
        groups.set(area, items);
        accept(
          [...new Map([...groups.values()].flat().map((item) => [item.id, item])).values()],
          ids,
        );
      });
  }
  if (name === "overtime")
    scoped<Overtime>((records, ids) => {
      for (const record of records)
        if (ids.has(record.id)) serverOvertimeVersions.set(record.id, recordVersion(record));
      set({ overtime: reconcileOvertime(records, confirmedOvertime, ids) });
    });
  else if (name === "compensations") scoped<Compensation>((comps) => set({ comps }));
  else if (name === "users") {
    if (user.role !== "trabajador")
      scoped<User>((users) => set({ users: [...users.filter((u) => u.id !== user.id), user] }));
  } else if (user.role === "jefe") {
    const groups = new Map<string, CalendarEntry[]>();
    for (const area of authorizedAreasOf(user))
      observe<CalendarEntry>(
        query(collection(db, "calendar"), where("active", "==", true), where("area", "==", area)),
        (entries) => {
          groups.set(area, entries);
          set({
            calendar: [...new Map([...groups.values()].flat().map((e) => [e.id, e])).values()],
          });
        },
      );
  } else
    observe<CalendarEntry>(
      query(collection(db, "calendar"), where("active", "==", true)),
      (calendar) => set({ calendar }),
    );
}
function syncModuleData() {
  const wanted = new Set<DataCollection>();
  if (activeProfile?.active)
    for (const [module, count] of demands)
      if (count > 0)
        for (const name of collectionsForModule(module, activeProfile)) wanted.add(name);
  for (const name of [...observations.keys()]) if (!wanted.has(name)) stopCollection(name);
  for (const name of [...collectionErrors.keys()])
    if (!wanted.has(name)) collectionErrors.delete(name);
  if (activeProfile?.active)
    for (const name of wanted) if (!observations.has(name)) startCollection(name, activeProfile);
  set({ dataError: [...collectionErrors.values()][0] ?? null });
  updateDataLoading();
}
/** Reference-counted demand: one authorized listener per collection/area, shared by all consumers. */
export function acquireModuleData(module: DataModule) {
  demands.set(module, (demands.get(module) ?? 0) + 1);
  syncModuleData();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (demands.get(module) ?? 1) - 1;
    if (count) demands.set(module, count);
    else demands.delete(module);
    queueMicrotask(syncModuleData);
  };
}
export function useModuleData(module: DataModule | null) {
  useEffect(() => (module ? acquireModuleData(module) : undefined), [module]);
}
export function setAuthenticatedUser(user: User | null) {
  stopData();
  activeProfile = user?.active ? user : null;
  collectionErrors.clear();
  set({
    users: activeProfile ? [activeProfile] : [],
    currentUserId: activeProfile?.id ?? null,
    authLoading: false,
    dataError: null,
  });
  syncModuleData();
}
export function startAuthObserver() {
  if (!isEmulatorMode && (!isRealFirebaseEnabled || realFirebaseConfigurationError)) {
    setAuthenticatedUser(null);
    return;
  }
  if (typeof window === "undefined" || stopAuth) return;
  stopAuth = onAuthStateChanged(firebaseAuth, (fbUser) => {
    stopProfile?.();
    stopProfile = undefined;
    setAuthenticatedUser(null);
    if (!fbUser) return;
    set({ authLoading: true });
    stopProfile = onSnapshot(
      doc(db, "users", fbUser.uid),
      (snap) => {
        if (firebaseAuth.currentUser?.uid !== fbUser.uid) return;
        const data = snap.data();
        if (
          !data ||
          data["active"] !== true ||
          !["trabajador", "jefe", "admin"].includes(data["role"])
        ) {
          setAuthenticatedUser(null);
          return;
        }
        const profile = { ...data, id: fbUser.uid } as User;
        const sameProfile = (value: User | null) =>
          value &&
          JSON.stringify([
            value.id,
            value.username,
            value.name,
            value.role,
            value.area,
            value.authorizedAreas,
            value.active,
          ]);
        // Metadata-only/unrelated profile updates must not tear down every data listener.
        if (sameProfile(currentUserOf(state)) !== sameProfile(profile))
          setAuthenticatedUser(profile);
      },
      () => setAuthenticatedUser(null),
    );
  });
}
export const auth = {
  async signOut() {
    await signOut(firebaseAuth);
    setAuthenticatedUser(null);
  },
};
export type Result = { ok: true; id?: string; record?: Overtime } | { ok: false; error: string };
// Keep the same id after an uncertain network result. The server's atomic audit record makes retries idempotent.
const pendingRequests = new Map<string, string>();
const inflight = new Map<string, Promise<Result>>();
async function mutate(command: Command): Promise<Result> {
  if (!financialWritesEnabled)
    return {
      ok: false,
      error:
        "Las operaciones financieras reales están bloqueadas hasta su activación autorizada. Tu inicio de sesión continúa habilitado.",
    };
  const user = firebaseAuth.currentUser;
  if (!user) return { ok: false, error: "Inicia sesión para continuar." };
  const key = `${user.uid}:${JSON.stringify(command)}`;
  const existing = inflight.get(key);
  if (existing) return existing;
  const work = performMutation(command, key, user, generation);
  inflight.set(key, work);
  try {
    return await work;
  } finally {
    if (inflight.get(key) === work) inflight.delete(key);
  }
}
async function performMutation(
  command: Command,
  key: string,
  user: NonNullable<typeof firebaseAuth.currentUser>,
  session: number,
): Promise<Result> {
  const requestId = pendingRequests.get(key) || crypto.randomUUID();
  pendingRequests.set(key, requestId);
  try {
    await requireLocalServices();
    const base = isEmulatorMode
      ? ""
      : (import.meta.env["VITE_WORKFLOW_API_URL"] || "").replace(/\/$/, "");
    const started = performance.now();
    const token = await user.getIdToken();
    const tokenDone = performance.now();
    const response = await fetch(`${base}/api/workflow`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Request-Id": requestId,
      },
      body: JSON.stringify(command),
    });
    const result = (await response.json()) as Result;
    const httpDone = performance.now();
    const metrics: Record<string, number | string> = {
      action: command.action,
      tokenMs: tokenDone - started,
      httpMs: httpDone - tokenDone,
    };
    for (const entry of (response.headers.get("Server-Timing") || "").split(",")) {
      const match =
        /^(authMs|readPhaseMs|transactionMs|commitRoundTripMs|totalMs);dur=([\d.]+)$/.exec(
          entry.trim(),
        );
      if (match) metrics[match[1]!] = Number(match[2]);
      const attempts = /^attempts;desc="(\d+)"$/.exec(entry.trim());
      if (attempts) metrics["attempts"] = Number(attempts[1]);
    }
    if (
      result.ok &&
      response.ok &&
      command.action === "addOvertime" &&
      result.record &&
      result.record.id === result.id &&
      result.record.workerId === user.uid &&
      firebaseAuth.currentUser?.uid === user.uid &&
      session === generation &&
      observations.has("overtime")
    ) {
      const record = result.record;
      const known = state.overtime.find((o) => o.id === record.id);
      if (
        (serverOvertimeVersions.get(record.id) ?? -1) < recordVersion(record) &&
        (!known || recordVersion(known) <= recordVersion(record))
      )
        confirmedOvertime.set(record.id, record);
      set({ overtime: reconcileOvertime(state.overtime, confirmedOvertime) });
      metrics["localUpdateMs"] = performance.now() - httpDone;
    }
    reportWorkflowTiming(metrics);
    if (!response.ok && result.ok)
      return { ok: false, error: "El servidor no confirmó el guardado." };
    if (result.ok || response.status === 400) pendingRequests.delete(key);
    return result;
  } catch {
    return {
      ok: false,
      error:
        "No se pudo confirmar la operación con el servicio seguro. Reintenta la misma solicitud. Si el servicio aún no está configurado, solicita su activación.",
    };
  }
}
export const nextOvertimeCode = () => "Se asigna al guardar";
export const nextCompCode = () => "Se asigna al guardar";
export const addOvertimeFirestore = (i: {
  workerId: string;
  date: string;
  start: string;
  end: string;
  reason: string;
}) => {
  const { workerId, ...data } = i;
  if (workerId !== firebaseAuth.currentUser?.uid)
    return Promise.resolve<Result>({ ok: false, error: "Trabajador inválido." });
  return mutate({ action: "addOvertime", ...data });
};
export const addOvertime = addOvertimeFirestore;
export const requestCompensation = (i: {
  workerId: string;
  date: string;
  start: string;
  end: string;
  reason: string;
  allocations: Allocation[];
}) => {
  const { workerId, ...data } = i;
  if (workerId !== firebaseAuth.currentUser?.uid)
    return Promise.resolve<Result>({ ok: false, error: "Trabajador inválido." });
  return mutate({ action: "requestCompensation", ...data });
};
export const reviewOvertime = (id: string, approve: boolean, note: string) =>
  mutate({ action: "reviewOvertime", id, approve, note });
export const voidOvertime = (id: string, note: string) =>
  mutate({ action: "voidOvertime", id, note });
export const reviewCompensation = (id: string, approve: boolean, note = "") =>
  mutate({ action: "reviewCompensation", id, approve, note });
export const requestCancellation = (id: string, note: string) =>
  mutate({ action: "requestCancellation", id, note });
export const reviewCancellation = (id: string, approve: boolean, note: string, direct = false) =>
  mutate({ action: "reviewCancellation", id, approve, note, direct });
export const confirmRest = (id: string, note: string) =>
  mutate({ action: "confirmRest", id, note });
export const markRestNotTaken = (id: string, note: string) =>
  mutate({ action: "markRestNotTaken", id, note });
// User lifecycle needs coordinated Authentication administration; never pretend a local toggle persisted.
export const toggleUserActive = async (_id: string): Promise<Result> => ({
  ok: false,
  error: "Administra la activación en Firebase; esta pantalla no modifica perfiles ni roles.",
});
export function resetStore() {
  stopData();
  setAuthenticatedUser(null);
}
// Attendance is independent of the financial ledger; these reads share only auth and Firestore.
export const attendanceEnabled =
  isEmulatorMode ||
  (isRealFirebaseEnabled && import.meta.env["VITE_ATTENDANCE_ENABLED"] === "true");
export async function attendanceKey(uid: string, date: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid));
  return `${Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("")}_${date}`;
}
function attendanceDecode<T>(id: string, raw: DocumentData): T {
  const copy = (v: unknown): unknown =>
    v && typeof (v as { toDate?: unknown }).toDate === "function"
      ? (v as { toDate: () => Date }).toDate().toISOString()
      : Array.isArray(v)
        ? v.map(copy)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, value]) => [k, copy(value)]))
          : v;
  return { ...(copy(raw) as object), id } as T;
}
export interface AttendanceCursor {
  date: string;
  id: string;
}
export async function attendancePage(
  actor: User,
  after?: AttendanceCursor,
  batchSize = 20,
): Promise<AttendanceDay[]> {
  await requireLocalServices();
  if (!actor.active) throw new Error("Perfil inactivo.");
  const groups =
    actor.role === "jefe"
      ? authorizedAreasOf(actor).reduce<string[][]>((all, area, index) => {
          if (index % 30 === 0) all.push([]);
          all.at(-1)!.push(area);
          return all;
        }, [])
      : [[]];
  const pages = await Promise.all(
    groups.map(async (areas) => {
      const filters =
        actor.role === "trabajador"
          ? [where("workerId", "==", actor.id)]
          : actor.role === "jefe"
            ? [where("area", "in", areas)]
            : [];
      const result = await getDocsFromServer(
        query(
          collection(db, "attendance"),
          ...filters,
          orderBy("date", "desc"),
          orderBy(documentId(), "desc"),
          ...(after ? [startAfter(after.date, after.id)] : []),
          limit(Math.min(200, Math.max(1, batchSize))),
        ),
      );
      return result.docs.map((d) => attendanceDecode<AttendanceDay>(d.id, d.data()));
    }),
  );
  return [...new Map(pages.flat().map((day) => [day.id, day])).values()]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, batchSize);
}
export async function listenAttendanceDay(
  uid: string,
  date: string,
  next: (day: AttendanceDay | null) => void,
  error: () => void,
) {
  await requireLocalServices();
  const id = await attendanceKey(uid, date);
  return onSnapshot(
    doc(db, "attendance", id),
    (snapshot) =>
      next(
        snapshot.exists() ? attendanceDecode<AttendanceDay>(snapshot.id, snapshot.data()) : null,
      ),
    error,
  );
}
export async function listenAssignedSchedule(
  uid: string,
  date: string,
  next: (schedule: WorkSchedule | null) => void,
  error: () => void,
) {
  await requireLocalServices();
  return onSnapshot(
    query(
      collection(db, "workSchedules"),
      where("workerId", "==", uid),
      where("effectiveFrom", "<=", date),
      orderBy("effectiveFrom", "desc"),
      limit(1),
    ),
    (snapshot) => {
      const d = snapshot.docs[0];
      next(d ? attendanceDecode<WorkSchedule>(d.id, d.data()) : null);
    },
    error,
  );
}
export async function assignedSchedules(workerId: string, after?: string) {
  await requireLocalServices();
  const actor = currentUserOf(state);
  if (!actor?.active) throw new Error("Inicia sesión.");
  const groups =
    actor.role === "jefe" && workerId !== actor.id
      ? authorizedAreasOf(actor).reduce<string[][]>((all, area, index) => {
          if (index % 30 === 0) all.push([]);
          all.at(-1)!.push(area);
          return all;
        }, [])
      : [null];
  const pages = await Promise.all(
    groups.map(async (areas) => {
      const result = await getDocsFromServer(
        query(
          collection(db, "workSchedules"),
          where("workerId", "==", workerId),
          ...(areas ? [where("area", "in", areas)] : []),
          orderBy("effectiveFrom", "desc"),
          ...(after ? [startAfter(after)] : []),
          limit(20),
        ),
      );
      return result.docs.map((d) => attendanceDecode<WorkSchedule>(d.id, d.data()));
    }),
  );
  return [...new Map(pages.flat().map((row) => [row.id, row])).values()]
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    .slice(0, 20);
}
export async function scheduleOnDate(workerId: string, date: string) {
  await requireLocalServices();
  const actor = currentUserOf(state);
  if (!actor?.active) throw new Error("Inicia sesión.");
  if (actor.role === "jefe" && actor.id !== workerId) {
    const areas = authorizedAreasOf(actor);
    const groups: string[][] = [];
    for (let i = 0; i < areas.length; i += 30) groups.push(areas.slice(i, i + 30));
    const snapshots = await Promise.all(
      groups.map((group) =>
        getDocsFromServer(
          query(
            collection(db, "workSchedules"),
            where("workerId", "==", workerId),
            where("area", "in", group),
            where("effectiveFrom", "==", date),
            orderBy("effectiveFrom", "desc"),
            limit(1),
          ),
        ),
      ),
    );
    const existing = snapshots.flatMap((snapshot) => snapshot.docs)[0];
    return existing ? attendanceDecode<WorkSchedule>(existing.id, existing.data()) : null;
  }
  const id = await attendanceKey(workerId, date),
    snapshot = await getDocFromServer(doc(db, "workSchedules", id));
  return snapshot.exists() ? attendanceDecode<WorkSchedule>(snapshot.id, snapshot.data()) : null;
}
export type AttendanceResult =
  | { ok: true; day?: AttendanceDay; assignment?: WorkSchedule; serverTime: number }
  | { ok: false; error: string };
const attendancePending = new Map<string, string>();
const attendanceInflight = new Map<string, Promise<AttendanceResult>>();
export function attendanceMutation(command: AttendanceCommand): Promise<AttendanceResult> {
  const user = firebaseAuth.currentUser;
  if (!attendanceEnabled)
    return Promise.resolve({ ok: false, error: "Asistencia pendiente de activación autorizada." });
  if (!user) return Promise.resolve({ ok: false, error: "Inicia sesión." });
  const key = `${user.uid}:${JSON.stringify(command)}`;
  const existing = attendanceInflight.get(key);
  if (existing) return existing;
  const run = async (): Promise<AttendanceResult> => {
    const id = attendancePending.get(key) || crypto.randomUUID();
    attendancePending.set(key, id);
    try {
      await requireLocalServices();
      const token = await user.getIdToken();
      const base = isEmulatorMode
        ? ""
        : (import.meta.env["VITE_WORKFLOW_API_URL"] || "").replace(/\/$/, "");
      const response = await fetch(`${base}/api/workflow`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-Request-Id": id,
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(30000),
      });
      const result = (await response.json()) as AttendanceResult;
      if ((response.ok && result.ok) || response.status === 400) attendancePending.delete(key);
      if (!response.ok && result.ok)
        return { ok: false, error: "El servidor no confirmó el guardado." };
      return result;
    } catch {
      return {
        ok: false,
        error: "Sin confirmación del servidor. Reintenta la misma marcación; no se duplicará.",
      };
    } finally {
      attendanceInflight.delete(key);
    }
  };
  const work = run();
  attendanceInflight.set(key, work);
  return work;
}
