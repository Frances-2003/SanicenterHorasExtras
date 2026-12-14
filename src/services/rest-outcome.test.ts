import { describe, expect, it } from "vitest";
import {
  transition,
  restHasEnded,
  compensationSourceIsEarlier,
  incompatibleSources,
  overlapDates,
  overlaps,
  commandSchema,
  type Command,
} from "./workflow";
import { balanceOf, availableFor, availableByOvertime } from "./ledger";
import type { Compensation, Overtime, User } from "../types";
const worker: User = {
  id: "worker",
  name: "Worker",
  area: "Inventario",
  role: "trabajador",
  active: true,
};
const boss: User = { ...worker, id: "boss", role: "jefe" };
const ot: Overtime = {
  id: "ot",
  code: "HE-000001",
  workerId: worker.id,
  date: "2026-11-01",
  start: "18:00",
  end: "21:00",
  minutes: 180,
  reason: "Trabajo",
  status: "aprobada",
  createdAt: "2026-11-01",
};
const comp: Compensation = {
  id: "cp",
  code: "CP-000001",
  workerId: worker.id,
  date: "2026-11-07",
  start: "09:00",
  end: "12:00",
  minutes: 180,
  reason: "Retroactivo justificado",
  status: "aprobada",
  allocations: [{ overtimeId: ot.id, minutes: 180 }],
  createdAt: "2026-11-10",
};
const finish = "2026-11-07T17:00:00.000Z";
const run = (command: Command, record = comp, actor = boss, now = finish) =>
  transition(command, actor, worker, [ot], [record], "unused", 1, now) as Compensation;
const notTaken: Command = {
  action: "markRestNotTaken",
  id: comp.id,
  note: "Trabajó por emergencia",
};
describe("Manual outcomes and retroactive compensation", () => {
  it("calculates table balances identically without repeatedly scanning compensation history", () => {
    const sources = [ot, { ...ot, id: "other", status: "pendiente" as const }];
    for (const status of [
      "pendiente",
      "aprobada",
      "cancelacion_pendiente",
      "efectuada",
      "anulada",
      "rechazada",
      "no_realizada",
    ] as const) {
      const comps = [{ ...comp, status }];
      const map = availableByOvertime(sources, comps);
      for (const source of sources) expect(map.get(source.id)).toBe(availableFor(source, comps));
    }
  });
  it("returns the committed balance exactly once, retains history and cannot later confirm", () => {
    expect(balanceOf(worker.id, [ot], [comp]).available).toBe(0);
    const result = run(notTaken);
    expect(result).toMatchObject({
      status: "no_realizada",
      notTakenBy: boss.id,
      notTakenAt: finish,
      notTakenReason: "Trabajó por emergencia",
    });
    expect(result.allocations).toEqual(comp.allocations);
    expect(availableFor(ot, [result])).toBe(180);
    expect(() => run(notTaken, result)).toThrow();
    expect(() => run({ action: "confirmRest", id: comp.id, note: "Repetir" }, result)).toThrow();
    expect(ot.status).toBe("aprobada");
  });
  it("resolves an expired cancellation explicitly without an early refund", () => {
    const pending = { ...comp, status: "cancelacion_pendiente" as const };
    expect(availableFor(ot, [pending])).toBe(0);
    expect(() => run(notTaken, pending, boss, "2026-11-07T16:59:59.999Z")).toThrow("terminado");
    expect(run(notTaken, pending).status).toBe("no_realizada");
    expect(() =>
      run({ action: "reviewCancellation", id: comp.id, approve: true, note: "Tarde" }, pending),
    ).toThrow("antes del inicio");
  });
  it("uses exact Peru end time including the next day, never auto-confirms", () => {
    const overnight = { ...comp, start: "23:00", end: "02:00" };
    expect(restHasEnded(overnight, Date.parse("2026-11-08T06:59:59.999Z"))).toBe(false);
    expect(restHasEnded(overnight, Date.parse("2026-11-08T07:00:00Z"))).toBe(true);
    expect(() => run(notTaken, overnight, boss, "2026-11-08T06:59:59Z")).toThrow("terminado");
    expect(
      run(
        { action: "confirmRest", id: comp.id, note: "Asistencia verificada" },
        overnight,
        boss,
        "2026-11-08T07:00:00Z",
      ).status,
    ).toBe("efectuada");
    expect(overnight.status).toBe("aprobada");
  });
  it.each([worker, { ...boss, active: false }, { ...boss, area: "Ventas" }])(
    "denies an unauthorized actor",
    (actor) => expect(() => run(notTaken, comp, actor)).toThrow(),
  );
  it("allows admin and jefe self-management, but not changing an already effected record", () => {
    expect(run(notTaken, comp, { ...boss, role: "admin", area: "Otra" }).status).toBe(
      "no_realizada",
    );
    const own = { ...worker, role: "jefe" as const };
    expect(transition(notTaken, own, own, [ot], [comp], "unused", 0, finish).status).toBe(
      "no_realizada",
    );
    expect(() => run(notTaken, { ...comp, status: "efectuada" })).toThrow();
    expect(commandSchema.safeParse({ ...notTaken, note: " " }).success).toBe(false);
    expect(commandSchema.safeParse({ ...notTaken, status: "no_realizada" }).success).toBe(false);
  });
  it("retains whole-hour partial allocations without a second deduction at approval/confirmation", () => {
    const partial = {
      ...comp,
      minutes: 60,
      end: "10:00",
      status: "pendiente" as const,
      allocations: [{ overtimeId: ot.id, minutes: 60 }],
    };
    expect(availableFor(ot, [partial])).toBe(120);
    const approved = run(
      { action: "reviewCompensation", id: comp.id, approve: true, note: "Aprobada" },
      partial,
    );
    const done = run({ action: "confirmRest", id: comp.id, note: "Realizado" }, approved);
    expect(availableFor(ot, [approved])).toBe(120);
    expect(availableFor(ot, [done])).toBe(120);
  });
  it("allows justified retroactive requests only from earlier completed overtime", () => {
    const request: Command = {
      action: "requestCompensation",
      date: comp.date,
      start: comp.start,
      end: comp.end,
      reason: comp.reason,
      allocations: comp.allocations,
    };
    expect(
      transition(request, worker, worker, [ot], [], "new", 2, "2026-11-10T12:00:00Z").status,
    ).toBe("pendiente");
    expect(commandSchema.safeParse({ ...request, reason: " " }).success).toBe(false);
    for (const source of [
      { ...ot, date: "2026-11-08" },
      { ...ot, date: comp.date },
      { ...ot, date: "2026-11-06", start: "23:00", end: "10:00" },
    ]) {
      expect(compensationSourceIsEarlier(source, comp)).toBe(false);
      expect(() => transition(request, worker, worker, [source], [], "new", 2, finish)).toThrow(
        "posterior",
      );
      expect(incompatibleSources(comp, [source])).toHaveLength(1);
      expect(() =>
        transition(
          { action: "reviewCompensation", id: comp.id, approve: true, note: "Revisada" },
          boss,
          worker,
          [source],
          [{ ...comp, status: "pendiente" }],
          "unused",
          0,
          finish,
        ),
      ).toThrow("incompatibles");
    }
  });
  it("limits overlap candidates without losing adjacent-day or full-day intervals", () => {
    expect(overlapDates("2026-01-01")).toEqual(["2025-12-31", "2026-01-01", "2026-01-02"]);
    const schedule = { date: "2026-11-07", start: "23:00", end: "23:00" };
    expect(overlaps(schedule, { date: "2026-11-08", start: "22:00", end: "00:00" })).toBe(true);
    expect(overlaps(schedule, { date: "2026-11-08", start: "23:00", end: "00:00" })).toBe(false);
  });
});
