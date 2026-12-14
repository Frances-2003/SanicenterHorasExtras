import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { securityEmulatorCredential } from "../server/emulator-safety";
import { execute } from "../server/workflow-store";
import { executeAttendance } from "../server/attendance-store";
const app = initializeApp({
    projectId: "demo-sanicenter",
    credential: securityEmulatorCredential(),
  }),
  db = getFirestore(app);
let env: RulesTestEnvironment;
beforeAll(async () => {
  if (
    process.env["GCLOUD_PROJECT"] !== "demo-sanicenter" ||
    process.env["FIRESTORE_EMULATOR_HOST"] !== "127.0.0.1:8095"
  )
    throw Error("Isolated emulator only");
  vi.stubEnv("WORKFLOW_EMULATOR_MODE", "1");
  env = await initializeTestEnvironment({
    projectId: "demo-sanicenter",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
  await env.clearFirestore();
  for (const [id, role] of [
    ["metric-worker", "trabajador"],
    ["metric-boss", "jefe"],
  ])
    await db
      .doc(`users/${id}`)
      .create({ name: id, username: id, area: "Inventario", active: true, role });
  await db.doc("counters/overtime").create({ lastNumber: 0 });
  await db.doc("counters/compensations").create({ lastNumber: 0 });
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await env?.cleanup();
  await deleteApp(app);
});
it("measures actual SDK operations for isolated HE, CP and attendance transactions", async () => {
  const rows: object[] = [];
  async function measure<T>(name: string, work: () => Promise<T>) {
    const counts = {
      attempts: 0,
      batchGetCalls: 0,
      pointReferences: 0,
      uniquePointReferences: 0,
      queryCalls: 0,
      queryDocumentsReturned: 0,
      writeCalls: 0,
    };
    const original = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, "runTransaction").mockImplementation(((callback, options) =>
      original(async (tx) => {
        counts.attempts++;
        const proxy = new Proxy(tx, {
          get(target, key) {
            const method = Reflect.get(target, key);
            if (typeof method !== "function") return method;
            if (key === "getAll")
              return async (...args: FirebaseFirestore.DocumentReference[]) => {
                counts.batchGetCalls++;
                counts.pointReferences += args.length;
                counts.uniquePointReferences += new Set(args.map((ref) => ref.path)).size;
                return method.apply(target, args);
              };
            if (key === "get")
              return async (source: unknown) => {
                const snapshot = await method.call(target, source);
                if (Array.isArray(snapshot.docs)) {
                  counts.queryCalls++;
                  counts.queryDocumentsReturned += snapshot.size;
                } else {
                  counts.pointReferences++;
                  counts.uniquePointReferences++;
                }
                return snapshot;
              };
            if (["set", "create", "update", "delete"].includes(String(key)))
              return (...args: unknown[]) => {
                counts.writeCalls++;
                return method.apply(target, args);
              };
            return method.bind(target);
          },
        });
        return callback(proxy);
      }, options)) as typeof db.runTransaction);
    const started = performance.now();
    let value: T;
    try {
      value = await work();
    } finally {
      spy.mockRestore();
    }
    rows.push({ name, elapsedMs: performance.now() - started, ...counts });
    return value;
  }
  const options = { enforceRateLimit: true, authorizeWorker: () => {} };
  const he = await measure("addOvertime", () =>
    execute(
      "metric-worker",
      randomUUID(),
      {
        action: "addOvertime",
        date: "2026-01-01",
        start: "18:00",
        end: "21:00",
        reason: "Local measurement",
      },
      options,
    ),
  );
  await execute(
    "metric-boss",
    randomUUID(),
    { action: "reviewOvertime", id: he.id, approve: true, note: "Verified" },
    options,
  );
  await measure("requestCompensation", () =>
    execute(
      "metric-worker",
      randomUUID(),
      {
        action: "requestCompensation",
        date: "2026-01-02",
        start: "08:00",
        end: "09:00",
        reason: "Local measurement",
        allocations: [{ overtimeId: he.id, minutes: 60 }],
      },
      options,
    ),
  );
  for (const [mark, version, hour] of [
    ["entry", 0, "09:00"],
    ["breakStart", 1, "12:00"],
  ] as const)
    await measure(`attendance.${mark}`, () =>
      executeAttendance(
        "metric-worker",
        randomUUID(),
        { action: "attendance.mark", date: "2026-01-03", mark, expectedVersion: version },
        { authorize: () => {}, now: () => Date.parse(`2026-01-03T${hour}:00-05:00`) },
      ),
    );
  expect(rows).toHaveLength(4);
  mkdirSync(".netlify/reports", { recursive: true });
  writeFileSync(
    ".netlify/reports/integral-firestore-metrics.json",
    JSON.stringify(
      {
        environment:
          "Firestore Emulator; actual SDK calls, not billable-read measurement or production latency",
        rows,
      },
      null,
      2,
    ),
  );
});
