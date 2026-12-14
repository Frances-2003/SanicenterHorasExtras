import { z } from "zod";
import type { Compensation, Overtime, User } from "../types";
import { code, diffMinutes, isWholeHours } from "../lib/time";
import { canVoid, validateAllocations } from "./ledger";
import { canRegisterOvertime, canReviewRequestsFor } from "./auth";
import {
  overlaps,
  canAnnulBeforeStart,
  restHasEnded,
  compensationSourceIsEarlier,
  incompatibleSources,
} from "./workflow-time";
export {
  interval,
  overlaps,
  canAnnulBeforeStart,
  restHasEnded,
  compensationSourceIsEarlier,
  incompatibleSources,
  overlapDates,
} from "./workflow-time";

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\w-]+$/);
const note = z.string().trim().min(1).max(2000);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d && d >= "0100-01-01";
  }, "Fecha inválida");
const schedule = { date, start: time, end: time, reason: note };
const wholeSchedule = (s: { start: string; end: string }) =>
  isWholeHours(diffMinutes(s.start, s.end));
export const commandSchema = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("addOvertime"), ...schedule })
    .strict()
    .refine(wholeSchedule, "Solo se permiten horas completas."),
  z
    .object({
      action: z.literal("requestCompensation"),
      ...schedule,
      allocations: z
        .array(
          z
            .object({ overtimeId: id, minutes: z.number().int().min(60).max(1440).multipleOf(60) })
            .strict(),
        )
        .min(1)
        .max(50),
    })
    .strict()
    .refine(wholeSchedule, "Solo se permiten horas completas."),
  z.object({ action: z.literal("reviewOvertime"), id, approve: z.boolean(), note }).strict(),
  z.object({ action: z.literal("voidOvertime"), id, note }).strict(),
  z.object({ action: z.literal("reviewCompensation"), id, approve: z.boolean(), note }).strict(),
  z.object({ action: z.literal("requestCancellation"), id, note }).strict(),
  z
    .object({
      action: z.literal("reviewCancellation"),
      id,
      approve: z.boolean(),
      note,
      direct: z.boolean().optional(),
    })
    .strict(),
  z.object({ action: z.literal("confirmRest"), id, note }).strict(),
  z.object({ action: z.literal("markRestNotTaken"), id, note }).strict(),
]);
export type Command = z.infer<typeof commandSchema>;

export class WorkflowError extends Error {}
function requireThat(value: unknown, message: string): asserts value {
  if (!value) throw new WorkflowError(message);
}
export const reservingStatuses = ["pendiente", "aprobada", "cancelacion_pendiente", "efectuada"];
/** Pure transition; caller must hold the worker lock and write record + audit atomically. */
export function transition(
  command: Command,
  actor: User,
  worker: User,
  ots: Overtime[],
  comps: Compensation[],
  recordId: string,
  nextNumber: number,
  now: string,
): Overtime | Compensation {
  requireThat(
    actor.active && canRegisterOvertime(worker),
    "Usuario inactivo o trabajador inválido.",
  );
  const c = command;
  const own = actor.id === worker.id && canRegisterOvertime(actor);
  const manager = canReviewRequestsFor(actor, worker);
  if (c.action === "addOvertime" || c.action === "requestCompensation") {
    requireThat(own, "Solo puedes registrar solicitudes propias.");
    const minutes = diffMinutes(c.start, c.end);
    requireThat(
      isWholeHours(minutes) && minutes <= 1440,
      "Solo se permiten horas completas, con un mínimo de 1 hora.",
    );
    if (c.action === "addOvertime") {
      requireThat(
        !ots.some((o) => ["activo", "pendiente", "aprobada"].includes(o.status) && overlaps(c, o)),
        "El horario se superpone con otras horas extras del trabajador.",
      );
      return {
        ...c,
        id: recordId,
        code: code("HE", nextNumber),
        workerId: worker.id,
        minutes,
        status: "pendiente",
        createdAt: now,
      };
    }
    requireThat(
      !comps.some((x) => reservingStatuses.includes(x.status) && overlaps(c, x)),
      "El descanso se superpone con otra compensación.",
    );
    const err = validateAllocations(worker.id, minutes, c.allocations, ots, comps, true);
    requireThat(!err, err || "Asignación inválida.");
    requireThat(
      c.allocations.every((a) => {
        const source = ots.find((o) => o.id === a.overtimeId);
        return source && compensationSourceIsEarlier(source, c);
      }),
      "El descanso debe tener una fecha distinta y posterior a sus horas extras de origen; las horas deben haber terminado antes del descanso.",
    );
    const grouped = new Map<string, number>();
    c.allocations.forEach((a) =>
      grouped.set(a.overtimeId, (grouped.get(a.overtimeId) || 0) + a.minutes),
    );
    return {
      id: recordId,
      code: code("CP", nextNumber),
      workerId: worker.id,
      date: c.date,
      start: c.start,
      end: c.end,
      reason: c.reason,
      minutes,
      allocations: [...grouped].map(([overtimeId, minutes]) => ({ overtimeId, minutes })),
      status: "pendiente",
      createdAt: now,
    };
  }
  if (c.action === "reviewOvertime" || c.action === "voidOvertime") {
    requireThat(manager, "No tienes permiso para revisar este trabajador.");
    const o = ots.find((x) => x.id === c.id);
    requireThat(o, "Registro no encontrado.");
    if (c.action === "voidOvertime") {
      requireThat(canVoid(o, comps), "No se puede anular: estado inválido o saldo comprometido.");
      return { ...o, status: "anulada", voidReason: c.note, voidedAt: now, voidedBy: actor.id };
    }
    requireThat(o.status === "pendiente", "Las horas extras ya fueron revisadas.");
    return {
      ...o,
      status: c.approve ? "aprobada" : "rechazada",
      reviewedAt: now,
      reviewedBy: actor.id,
      reviewNote: c.note,
    };
  }
  const comp = comps.find((x) => x.id === c.id);
  requireThat(comp, "Solicitud no encontrada.");
  if (c.action === "requestCancellation") {
    requireThat(
      own && comp.status === "aprobada",
      "Solo puedes solicitar la cancelación de un descanso propio aprobado.",
    );
    requireThat(
      canAnnulBeforeStart(comp, Date.parse(now)),
      "Solo se puede solicitar o autorizar la anulación antes del inicio del descanso (hora de Perú).",
    );
    return {
      ...comp,
      status: "cancelacion_pendiente",
      cancellationRequestedAt: now,
      cancellationNote: c.note,
    };
  }
  requireThat(manager, "No tienes permiso para revisar este trabajador.");
  if (c.action === "reviewCompensation") {
    requireThat(comp.status === "pendiente", "La solicitud ya fue revisada.");
    if (c.approve) {
      requireThat(
        incompatibleSources(comp, ots).length === 0,
        "La compensación utiliza horas extras posteriores o incompatibles con el descanso. Requiere revisión; no se modificará el historial.",
      );
      const err = validateAllocations(
        worker.id,
        comp.minutes,
        comp.allocations,
        ots,
        comps.filter((x) => x.id !== comp.id),
      );
      requireThat(!err, err || "Saldo inválido.");
    }
    return {
      ...comp,
      status: c.approve ? "aprobada" : "rechazada",
      reviewedAt: now,
      reviewedBy: actor.id,
      reviewNote: c.note,
    };
  }
  if (c.action === "reviewCancellation") {
    if (c.direct)
      requireThat(
        c.approve && comp.status === "aprobada",
        "Solo se puede anular directamente una compensación aprobada.",
      );
    else requireThat(comp.status === "cancelacion_pendiente", "No hay una anulación pendiente.");
    if (c.approve)
      requireThat(
        canAnnulBeforeStart(comp, Date.parse(now)),
        "Solo se puede solicitar o autorizar la anulación antes del inicio del descanso (hora de Perú).",
      );
    return {
      ...comp,
      status: c.approve ? "anulada" : "aprobada",
      cancellationReviewedAt: now,
      cancellationReviewedBy: actor.id,
      cancellationReviewNote: c.note,
      ...(c.approve ? { voidedAt: now, voidedBy: actor.id, voidReason: c.note } : {}),
    };
  }
  if (c.action === "markRestNotTaken") {
    requireThat(
      ["aprobada", "cancelacion_pendiente"].includes(comp.status),
      "Solo puedes registrar como no realizado un descanso aprobado y todavía no confirmado.",
    );
    requireThat(restHasEnded(comp, Date.parse(now)), "El descanso todavía no ha terminado.");
    return {
      ...comp,
      status: "no_realizada",
      notTakenAt: now,
      notTakenBy: actor.id,
      notTakenReason: c.note,
    };
  }
  requireThat(
    comp.status === "aprobada",
    "Solo puedes confirmar descansos aprobados sin cancelación pendiente.",
  );
  // Schedules use Peru local time (UTC-5), including an overnight end.
  requireThat(restHasEnded(comp, Date.parse(now)), "El descanso todavía no ha terminado.");
  return {
    ...comp,
    status: "efectuada",
    confirmedAt: now,
    confirmedBy: actor.id,
    confirmationNote: c.note,
  };
}
