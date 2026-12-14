import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { securityEmulatorCredential } from "../server/emulator-safety";
import { execute } from "../server/workflow-store";
import { balanceOf } from "../src/services/ledger";
import type { Compensation, Overtime, WorkflowTimings } from "../src/types";
const app = initializeApp({
  projectId: "demo-sanicenter",
  credential: securityEmulatorCredential(),
});
const db = getFirestore(app);
let environment: RulesTestEnvironment;
const options = { enforceRateLimit: true, authorizeWorker: () => {} };
const he = (date: string) => ({
  action: "addOvertime",
  date,
  start: "18:00",
  end: "21:00",
  reason: "Trabajo local",
});
const call = (uid: string, command: unknown, id = randomUUID()) =>
  execute(uid, id, command, options);
let sourceId: string;
beforeAll(async () => {
  if (
    process.env["FIRESTORE_EMULATOR_HOST"] !== "127.0.0.1:8095" ||
    process.env["GCLOUD_PROJECT"] !== "demo-sanicenter"
  )
    throw new Error("Only isolated security emulator");
  environment = await initializeTestEnvironment({
    projectId: "demo-sanicenter",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
  await environment.clearFirestore();
  await db.doc("counters/overtime").create({ lastNumber: 400 });
  await db.doc("counters/compensations").create({ lastNumber: 500 });
  for (const [id, role, area] of [
    ["worker", "trabajador", "Inventario"],
    ["boss", "jefe", "Inventario"],
    ["other", "jefe", "Ventas"],
    ["admin", "admin", "Admin"],
    ["bench", "trabajador", "Inventario"],
  ])
    await db.doc(`users/${id}`).create({ username: id, name: id, role, area, active: true });
  const result = await call("worker", he("2026-01-01"));
  sourceId = result.id;
  await call("boss", { action: "reviewOvertime", id: sourceId, approve: true, note: "Revisada" });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await environment?.cleanup();
  await deleteApp(app);
});
it("revalidates current area and role before returning an idempotent financial receipt", async () => {
  for (const [id, role] of [
    ["replay-worker", "trabajador"],
    ["replay-boss", "jefe"],
  ])
    await db
      .doc(`users/${id}`)
      .create({ username: id, name: id, role, area: "Inventario", active: true });
  const created = await call("replay-worker", he("2030-01-20"));
  const requestId = randomUUID();
  const command = { action: "reviewOvertime", id: created.id, approve: true, note: "Autorizada" };
  await call("replay-boss", command, requestId);
  const savedVersion = (await db.doc(`overtime/${created.id}`).get()).get("version");
  try {
    await db.doc("users/replay-boss").update({ area: "Ventas" });
    await expect(call("replay-boss", command, requestId)).rejects.toThrow("acceso");
  } finally {
    await db.doc("users/replay-boss").update({ area: "Inventario" });
  }
  await expect(call("replay-boss", command, requestId)).resolves.toMatchObject({ ok: true });
  expect((await db.doc(`overtime/${created.id}`).get()).get("version")).toBe(savedVersion);
  const own = await call("replay-boss", he("2030-01-21"));
  const ownRequest = randomUUID();
  const selfReview = { ...command, id: own.id };
  await call("replay-boss", selfReview, ownRequest);
  try {
    await db.doc("users/replay-boss").update({ role: "trabajador" });
    await expect(call("replay-boss", selfReview, ownRequest)).rejects.toThrow("permiso actual");
  } finally {
    await db.doc("users/replay-boss").update({ role: "jefe" });
  }
});
async function rest(date: string, minutes = 60) {
  return call("worker", {
    action: "requestCompensation",
    date,
    start: "09:00",
    end: minutes === 60 ? "10:00" : "12:00",
    reason: "Registro retroactivo justificado",
    allocations: [{ overtimeId: sourceId, minutes }],
  });
}
async function balances() {
  const [o, c] = await Promise.all([
    db.collection("overtime").where("workerId", "==", "worker").get(),
    db.collection("compensations").where("workerId", "==", "worker").get(),
  ]);
  return balanceOf(
    "worker",
    o.docs.map((d) => ({ ...d.data(), id: d.id })) as Overtime[],
    c.docs.map((d) => ({ ...d.data(), id: d.id })) as Compensation[],
  );
}
it("resolves historical rest as not taken atomically and replays without double refund or losing history", async () => {
  const r = await rest("2026-01-07");
  await call("boss", { action: "reviewCompensation", id: r.id, approve: true, note: "Aprobada" });
  expect((await balances()).available).toBe(120);
  const command = { action: "markRestNotTaken", id: r.id, note: "Se trabajó por emergencia" };
  const id = randomUUID();
  await expect(call("worker", command)).rejects.toThrow("permiso");
  await expect(call("other", command)).rejects.toThrow("acceso");
  const beforeCounter = (await db.doc("counters/compensations").get()).get("lastNumber");
  const result = await call("boss", command, id);
  expect(await call("boss", command, id)).toEqual(result);
  const saved = await db.doc(`compensations/${r.id}`).get();
  expect(saved.get("status")).toBe("no_realizada");
  expect(saved.get("allocations")).toHaveLength(1);
  expect(saved.get("notTakenBy")).toBe("boss");
  expect((await balances()).available).toBe(180);
  expect((await db.doc(`calendar/${r.id}`).get()).get("active")).toBe(false);
  expect((await db.doc(`audit/${id}`).get()).get("afterStatus")).toBe("no_realizada");
  expect((await db.doc("counters/compensations").get()).get("lastNumber")).toBe(beforeCounter);
  await expect(call("boss", command)).rejects.toThrow("todavía no confirmado");
  await expect(call("boss", { action: "confirmRest", id: r.id, note: "Repetir" })).rejects.toThrow(
    "aprobados",
  );
});
it("serializes a simultaneous confirmation versus not-taken decision with exactly one terminal outcome", async () => {
  const r = await rest("2026-01-08");
  await call("boss", { action: "reviewCompensation", id: r.id, approve: true, note: "Aprobada" });
  const availableBefore = (await balances()).available;
  const results = await Promise.allSettled([
    call("boss", { action: "confirmRest", id: r.id, note: "Asistencia" }),
    call("admin", { action: "markRestNotTaken", id: r.id, note: "No ocurrió" }),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const status = (await db.doc(`compensations/${r.id}`).get()).get("status");
  expect(["efectuada", "no_realizada"]).toContain(status);
  expect((await balances()).available).toBe(availableBefore + (status === "no_realizada" ? 60 : 0));
});
it("does not change counters, audits or approved records when the source is later or the rest has not ended", async () => {
  const counter = await db.doc("counters/compensations").get();
  await expect(rest("2025-12-31")).rejects.toThrow("posterior");
  expect(
    (await db.doc("counters/compensations").get()).updateTime?.isEqual(counter.updateTime!),
  ).toBe(true);
  const r = await rest("2099-01-01");
  await call("boss", { action: "reviewCompensation", id: r.id, approve: true, note: "Futura" });
  const approved = await db.doc(`compensations/${r.id}`).get();
  for (const action of ["confirmRest", "markRestNotTaken"]) {
    const id = randomUUID();
    await expect(call("boss", { action, id: r.id, note: "Temprano" }, id)).rejects.toThrow(
      "terminado",
    );
    expect((await db.doc(`audit/${id}`).get()).exists).toBe(false);
  }
  expect(
    (await db.doc(`compensations/${r.id}`).get()).updateTime?.isEqual(approved.updateTime!),
  ).toBe(true);
});
it("benchmarks the previous implementation against the optimized transaction only in the emulator", async () => {
  const baselineSource = execFileSync("git", ["show", "f23a5f5:server/workflow-store.ts"], {
    encoding: "utf8",
  });
  mkdirSync(".netlify/reports", { recursive: true });
  const baselineFile = resolve(".netlify/reports/baseline-workflow.mjs");
  await build({
    stdin: {
      contents: baselineSource,
      resolveDir: resolve("server"),
      sourcefile: "baseline-workflow.ts",
      loader: "ts",
    },
    outfile: baselineFile,
    bundle: true,
    format: "esm",
    platform: "node",
    packages: "external",
    logLevel: "silent",
  });
  const baseline = (await import(pathToFileURL(baselineFile).href)).execute as typeof execute;
  for (let i = 0; i < 30; i++)
    await db.doc(`overtime/bench-${i}`).create({
      workerId: "bench",
      area: "Inventario",
      date: `2020-01-${String(i + 1).padStart(2, "0")}`,
      start: "08:00",
      end: "09:00",
      minutes: 60,
      status: "pendiente",
      code: `HE-OLD-${i}`,
      reason: "Histórico local",
      createdAt: "2020-01-01",
    });
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < 3; i++)
    for (const [name, fn] of [
      ["baseline", baseline],
      ["optimized", execute],
    ] as const) {
      const counts = {
        batchReads: 0,
        individualReads: 0,
        queryReads: 0,
        documentReads: 0,
        queryDocuments: 0,
      };
      const original = db.runTransaction.bind(db);
      const spy = vi.spyOn(db, "runTransaction").mockImplementation(((
        callback: Parameters<typeof db.runTransaction>[0],
        opts: Parameters<typeof db.runTransaction>[1],
      ) =>
        original(
          (tx) =>
            callback(
              new Proxy(tx, {
                get(target, key) {
                  if (key === "getAll")
                    return async (...refs: Parameters<typeof tx.getAll>) => {
                      counts.batchReads++;
                      counts.documentReads += refs.length;
                      return target.getAll(...refs);
                    };
                  if (key === "get")
                    return async (ref: Parameters<typeof tx.get>[0]) => {
                      const result = await target.get(ref);
                      if ("docs" in result && Array.isArray(result.docs)) {
                        counts.queryReads++;
                        counts.queryDocuments += result.docs.length;
                      } else {
                        counts.individualReads++;
                        counts.documentReads++;
                      }
                      return result;
                    };
                  const value = Reflect.get(target, key);
                  return typeof value === "function" ? value.bind(target) : value;
                },
              }),
            ),
          opts,
        )) as typeof db.runTransaction);
      const timings: WorkflowTimings = {};
      const started = performance.now();
      try {
        await fn(
          "bench",
          randomUUID(),
          he(`2025-02-${String(i * 2 + (name === "baseline" ? 1 : 2)).padStart(2, "0")}`),
          { ...options, timings },
        );
      } finally {
        spy.mockRestore();
      }
      rows.push({
        name,
        elapsedMs: Math.round((performance.now() - started) * 100) / 100,
        ...counts,
        ...timings,
      });
      if (name === "optimized") {
        expect(counts.batchReads).toBe(1);
        expect(counts.documentReads).toBe(6);
        expect(counts.queryReads).toBe(2);
        expect(counts.individualReads).toBe(0);
      }
    }
  writeFileSync(
    ".netlify/reports/workflow-benchmark.json",
    JSON.stringify(
      { environment: "Firestore Emulator, local, no Auth/network-region comparison", rows },
      null,
      2,
    ),
  );
  console.log("WORKFLOW_BENCHMARK", JSON.stringify(rows));
});
