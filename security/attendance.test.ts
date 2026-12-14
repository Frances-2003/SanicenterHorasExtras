import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  documentId,
  getDocs,
  getDoc,
  doc,
  setDoc,
} from "firebase/firestore";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { securityEmulatorCredential } from "../server/emulator-safety";
import { executeAttendance, attendanceDayId } from "../server/attendance-store";
import type { AttendanceCommand, AttendanceMark } from "../src/types/attendance";
const app = initializeApp({
  projectId: "demo-sanicenter",
  credential: securityEmulatorCredential(),
});
const db = getFirestore(app);
let env: RulesTestEnvironment;
let financialBefore: string;
const time = (date: string, hh = "09:00") => Date.parse(`${date}T${hh}:00-05:00`);
async function run(
  uid: string,
  command: AttendanceCommand,
  now = time("2026-12-13", "20:00"),
  id = randomUUID(),
) {
  return executeAttendance(uid, id, command, { authorize: () => {}, now: () => now });
}
async function worker(area = "Inventario", role = "trabajador", active = true) {
  const id = `attendance-${randomUUID()}`;
  await db.doc(`users/${id}`).create({ name: id, username: id, role, area, active });
  return id;
}
async function mark(uid: string, date: string, field: AttendanceMark, hh: string, version: number) {
  return run(
    uid,
    { action: "attendance.mark", date, mark: field, expectedVersion: version },
    time(date, hh),
  );
}
async function assign(
  uid: string,
  effectiveFrom: string,
  shiftId: "turno1" | "turno2" | "turno3" = "turno3",
  version = 0,
) {
  return run("boss", {
    action: "attendance.assign",
    workerId: uid,
    effectiveFrom,
    shiftId,
    expectedVersion: version,
    note: "Asignación autorizada",
  });
}
const finance = async () =>
  JSON.stringify(
    await Promise.all(
      ["overtime", "compensations", "counters"].map(async (name) =>
        (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() })),
      ),
    ),
  );
beforeAll(async () => {
  if (
    process.env["FIRESTORE_EMULATOR_HOST"] !== "127.0.0.1:8095" ||
    process.env["GCLOUD_PROJECT"] !== "demo-sanicenter"
  )
    throw new Error("Only security emulator");
  vi.stubEnv("WORKFLOW_EMULATOR_MODE", "1");
  env = await initializeTestEnvironment({
    projectId: "demo-sanicenter",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
  await env.clearFirestore();
  for (const [id, role, area] of [
    ["boss", "jefe", "Inventario"],
    ["other", "jefe", "Ventas"],
    ["admin", "admin", "Admin"],
  ])
    await db.doc(`users/${id}`).create({ name: id, username: id, role, area, active: true });
  await db.doc("counters/overtime").create({ lastNumber: 777 });
  await db.doc("counters/compensations").create({ lastNumber: 666 });
  await db
    .doc("overtime/sentinel")
    .create({ minutes: 123, workerId: "unrelated", status: "aprobada" });
  financialBefore = await finance();
});
afterAll(async () => {
  expect(await finance()).toBe(financialBefore);
  await env?.cleanup();
  await deleteApp(app);
  vi.unstubAllEnvs();
});

it("records four real server timestamps, rebuilds a day, preserves schedule and audits every mutation", async () => {
  const uid = await worker(),
    date = "2026-05-10";
  await assign(uid, "2026-01-01");
  const readings = ["09:00", "12:00", "13:00", "19:40"];
  for (const [index, field] of (["entry", "breakStart", "breakEnd", "exit"] as const).entries()) {
    const saved = await mark(uid, date, field, readings[index]!, index);
    expect(saved.day!.marks[field]).toBe(new Date(time(date, readings[index]!)).toISOString());
  }
  const docSnap = await db.doc(`attendance/${attendanceDayId(uid, date)}`).get();
  expect(docSnap.get("marks.entry").toMillis()).toBe(time(date));
  expect(docSnap.get("calculations")).toMatchObject({
    worked: 580,
    extra: 40,
    planned: 540,
    complete: true,
  });
  expect(docSnap.get("schedule.shift.id")).toBe("turno3");
  expect(docSnap.get("version")).toBe(4);
  const audits = await db.collection("attendanceAudit").where("workerId", "==", uid).get();
  expect(audits.size).toBe(5);
});
it("is idempotent and serializes simultaneous clicks from multiple devices without generating financial IDs", async () => {
  const uid = await worker(),
    date = "2026-05-11",
    command: AttendanceCommand = {
      action: "attendance.mark",
      date,
      mark: "entry",
      expectedVersion: 0,
    };
  const started = performance.now();
  const outcomes = await Promise.allSettled([
    run(uid, command, time(date), randomUUID()),
    run(uid, command, time(date), randomUUID()),
  ]);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  expect((await db.doc(`attendance/${attendanceDayId(uid, date)}`).get()).get("version")).toBe(1);
  const id = randomUUID();
  const next: AttendanceCommand = {
    action: "attendance.mark",
    date,
    mark: "breakStart",
    expectedVersion: 1,
  };
  const replay = await run(uid, next, time(date, "12:00"), id);
  const again = await run(uid, next, time(date, "12:01"), id);
  expect(again.day).toEqual(replay.day);
  mkdirSync(".netlify/reports", { recursive: true });
  writeFileSync(
    ".netlify/reports/attendance-performance.json",
    JSON.stringify(
      {
        environment: "isolated Firestore Emulator",
        concurrentRaceAndReplayMs: performance.now() - started,
      },
      null,
      2,
    ),
  );
});
it("rejects out-of-order, forged timestamps, duplicate steps and incorrect dates", async () => {
  const uid = await worker(),
    date = "2026-05-12";
  await expect(mark(uid, date, "exit", "19:00", 0)).rejects.toThrow("orden");
  await mark(uid, date, "entry", "09:00", 0);
  await expect(mark(uid, date, "entry", "09:01", 1)).rejects.toThrow("duplicada");
  await expect(
    run(
      uid,
      { action: "attendance.mark", date, mark: "breakStart", expectedVersion: 1 },
      time("2026-05-13"),
    ),
  ).rejects.toThrow("fecha");
  await expect(
    executeAttendance(
      uid,
      randomUUID(),
      { action: "attendance.mark", date, mark: "breakStart", expectedVersion: 1, at: "2000-01-01" },
      { authorize: () => {}, now: () => time(date, "12:00") },
    ),
  ).rejects.toThrow("inválida");
});
it("allows an unassigned and unfinished prior day without inventing marks or blocking the new day", async () => {
  const uid = await worker();
  await mark(uid, "2026-05-13", "entry", "09:00", 0);
  const next = await mark(uid, "2026-05-14", "entry", "08:00", 0);
  expect(next.day!.schedule).toBeNull();
  const old = await db.doc(`attendance/${attendanceDayId(uid, "2026-05-13")}`).get();
  expect(old.get("marks.exit")).toBeUndefined();
  expect(old.get("calculations.extra")).toBeNull();
  await expect(
    run("boss", {
      action: "attendance.correct",
      workerId: uid,
      date: "2026-05-13",
      mark: "exit",
      value: new Date(time("2026-05-14", "10:00")).toISOString(),
      expectedVersion: 1,
      note: "No duplicar tiempo",
    }),
  ).rejects.toThrow("superpone");
  const gapWorker = await worker();
  await mark(gapWorker, "2026-05-20", "entry", "09:00", 0);
  await mark(gapWorker, "2026-05-23", "entry", "08:00", 0);
  await expect(
    run("boss", {
      action: "attendance.correct",
      workerId: gapWorker,
      date: "2026-05-20",
      mark: "exit",
      value: new Date(time("2026-05-23", "07:00")).toISOString(),
      expectedVersion: 1,
      note: "Regularización sin inventar refrigerio",
    }),
  ).resolves.toMatchObject({ ok: true });
  await expect(
    run("boss", {
      action: "attendance.correct",
      workerId: gapWorker,
      date: "2026-05-20",
      mark: "exit",
      value: new Date(time("2026-05-23", "10:00")).toISOString(),
      expectedVersion: 2,
      note: "Detectar siguiente jornada aunque haya días sin registro",
    }),
  ).rejects.toThrow("superpone");
});
it("uses different effective shifts, preserves snapshots, and prevents schedule edits affecting existing days", async () => {
  const uid = await worker();
  await assign(uid, "2026-01-01", "turno1");
  await mark(uid, "2026-05-15", "entry", "08:00", 0);
  await assign(uid, "2026-06-02", "turno2");
  await mark(uid, "2026-06-02", "entry", "08:00", 0);
  expect(
    (await db.doc(`attendance/${attendanceDayId(uid, "2026-05-15")}`).get()).get(
      "schedule.shift.plannedMinutes",
    ),
  ).toBe(510);
  expect(
    (await db.doc(`attendance/${attendanceDayId(uid, "2026-06-02")}`).get()).get(
      "schedule.shift.plannedMinutes",
    ),
  ).toBe(480);
  await expect(assign(uid, "2026-05-01", "turno3")).rejects.toThrow("jornadas existentes");
  const future = await assign(uid, "2026-07-01", "turno3");
  await assign(uid, "2026-07-01", "turno2", future.assignment!.version);
  expect(
    (await db.collection("attendanceAudit").where("workerId", "==", uid).get()).docs.some(
      (d) => d.get("before.shift.id") === "turno3",
    ),
  ).toBe(true);
});
it("permits real break marks outside the recommended range and duration", async () => {
  const uid = await worker(),
    date = "2026-05-16";
  await assign(uid, "2026-01-01");
  await mark(uid, date, "entry", "09:00", 0);
  await mark(uid, date, "breakStart", "16:30", 1);
  await mark(uid, date, "breakEnd", "18:00", 2);
  await mark(uid, date, "exit", "19:00", 3);
  expect(
    (await db.doc(`attendance/${attendanceDayId(uid, date)}`).get()).get("calculations"),
  ).toMatchObject({ breakExcess: 30, breakOutsideRange: true });
});
it("requires area authorization, active identity and an administrator to correct any jefe", async () => {
  const uid = await worker(),
    date = "2026-05-17";
  await mark(uid, date, "entry", "09:00", 0);
  const fix: AttendanceCommand = {
    action: "attendance.correct",
    workerId: uid,
    date,
    mark: "entry",
    value: new Date(time(date, "08:00")).toISOString(),
    expectedVersion: 1,
    note: "Ingreso olvidado",
  };
  await expect(run(uid, fix)).rejects.toThrow("permiso");
  await expect(run("other", fix)).rejects.toThrow("permiso");
  const fixed = await run("boss", fix);
  expect(fixed.day!.corrected).toBe(true);
  const audit = await db.collection("attendanceAudit").where("workerId", "==", uid).get();
  const correction = audit.docs.find((d) => d.get("action") === "attendance.correct")!;
  expect(correction.get("before.marks.entry")).toBe(new Date(time(date)).toISOString());
  expect(correction.get("after.marks.entry")).toBe(fix.value);
  await mark("boss", date, "entry", "09:00", 0);
  const bossFix = { ...fix, workerId: "boss" };
  await expect(run("boss", bossFix)).rejects.toThrow("permiso");
  await expect(run("admin", bossFix)).resolves.toMatchObject({ ok: true });
  const inactive = await worker("Inventario", "trabajador", false);
  await expect(mark(inactive, date, "entry", "09:00", 0)).rejects.toThrow("inactivo");
});
it("rejects incoherent corrections, missing reasons and accidental historical schedule replacement", async () => {
  const uid = await worker(),
    date = "2026-05-18";
  await mark(uid, date, "entry", "09:00", 0);
  await mark(uid, date, "breakStart", "12:00", 1);
  await expect(
    run("boss", {
      action: "attendance.correct",
      workerId: uid,
      date,
      mark: "entry",
      value: new Date(time(date, "13:00")).toISOString(),
      expectedVersion: 2,
      note: "Corrección",
    }),
  ).rejects.toThrow("cronológico");
  await expect(
    run("boss", {
      action: "attendance.scheduleDay",
      workerId: uid,
      date,
      shiftId: "turno2",
      expectedVersion: 2,
      note: "",
    }),
  ).rejects.toThrow("inválida");
  const fixed = await run("boss", {
    action: "attendance.scheduleDay",
    workerId: uid,
    date,
    shiftId: "turno2",
    expectedVersion: 2,
    note: "Regularización explícita",
  });
  expect(fixed.day!.schedule!.assignmentId).toBe("manual:turno2");
});
it("enforces Firestore privacy, bounded pagination, schedule restrictions and zero direct writes", async () => {
  const uid = await worker(),
    other = await worker("Ventas");
  for (let i = 1; i <= 25; i++)
    await db
      .doc(`attendance/${attendanceDayId(uid, `2026-04-${String(i).padStart(2, "0")}`)}`)
      .create({
        workerId: uid,
        area: "Inventario",
        date: `2026-04-${String(i).padStart(2, "0")}`,
        version: 1,
      });
  await mark(other, "2026-05-19", "entry", "09:00", 0);
  await assign(uid, "2026-05-01");
  const ownDb = env.authenticatedContext(uid).firestore(),
    bossDb = env.authenticatedContext("boss").firestore();
  const first = await assertSucceeds(
    getDocs(
      query(
        collection(ownDb, "attendance"),
        where("workerId", "==", uid),
        orderBy("date", "desc"),
        orderBy(documentId(), "desc"),
        limit(20),
      ),
    ),
  );
  expect(first.size).toBe(20);
  const last = first.docs.at(-1)!;
  const next = await getDocs(
    query(
      collection(ownDb, "attendance"),
      where("workerId", "==", uid),
      orderBy("date", "desc"),
      orderBy(documentId(), "desc"),
      startAfter(last),
      limit(20),
    ),
  );
  expect(next.size).toBe(5);
  expect(new Set([...first.docs, ...next.docs].map((d) => d.id)).size).toBe(25);
  await assertFails(getDocs(query(collection(ownDb, "attendance"), limit(20))));
  await assertFails(getDoc(doc(ownDb, "attendance", attendanceDayId(other, "2026-05-19"))));
  await assertSucceeds(
    getDocs(
      query(
        collection(bossDb, "attendance"),
        where("area", "in", ["Inventario"]),
        orderBy("date", "desc"),
        limit(20),
      ),
    ),
  );
  await assertFails(
    getDocs(query(collection(bossDb, "attendance"), where("area", "==", "Ventas"), limit(20))),
  );
  await assertFails(
    setDoc(doc(ownDb, "attendance", "forged"), { workerId: uid, area: "Inventario" }),
  );
  await assertFails(
    setDoc(doc(ownDb, "workSchedules", "forged"), { workerId: uid, area: "Inventario" }),
  );
  await assertFails(getDocs(query(collection(ownDb, "attendanceAudit"), limit(20))));
  await assertSucceeds(getDoc(doc(ownDb, "attendance", attendanceDayId(uid, "2026-12-13"))));
  await assertFails(getDoc(doc(ownDb, "attendance", attendanceDayId(other, "2026-12-13"))));
  await assertFails(getDoc(doc(ownDb, "workSchedules", attendanceDayId(other, "2026-12-13"))));
  await assertSucceeds(
    getDocs(
      query(
        collection(ownDb, "workSchedules"),
        where("workerId", "==", uid),
        orderBy("effectiveFrom", "desc"),
        limit(1),
      ),
    ),
  );
  await assertSucceeds(
    getDocs(
      query(
        collection(bossDb, "workSchedules"),
        where("workerId", "==", uid),
        where("area", "in", ["Inventario"]),
        orderBy("effectiveFrom", "desc"),
        limit(20),
      ),
    ),
  );
  await assertFails(
    getDocs(query(collection(bossDb, "workSchedules"), where("workerId", "==", other), limit(20))),
  );
});
