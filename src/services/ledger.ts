import type { Allocation, Balance, Compensation, MonthlyMovement, Overtime } from "../types";
import { isWholeHours } from "../lib/time";
const COMMITTED_STATUSES: Compensation["status"][] = [
  "pendiente",
  "aprobada",
  "cancelacion_pendiente",
  "efectuada",
];

/**
 * Pure balance & ledger rules — independent of storage so Firestore / Firebase
 * can reuse them verbatim in backend Cloud Functions and transactions.
 *
 * NOTA PARA INTEGRACIÓN CON FIREBASE:
 * En la siguiente etapa, las operaciones críticas (solicitud de compensación,
 * aprobación/rechazo y anulación de horas extras) deben validarse en el backend
 * ejecutando estas mismas reglas dentro de una transacción de Firestore (`runTransaction`)
 * para asegurar atomicidad y evitar condiciones de carrera o inconsistencias de saldo.
 */

/** Minutes committed to a specific overtime record across given compensation statuses. */
export function usedMinutes(
  overtimeId: string,
  comps: Compensation[],
  statuses: Compensation["status"][] = COMMITTED_STATUSES,
): number {
  return comps
    .filter((c) => statuses.includes(c.status))
    .reduce(
      (sum, c) =>
        sum +
        c.allocations.filter((a) => a.overtimeId === overtimeId).reduce((x, a) => x + a.minutes, 0),
      0,
    );
}

/** Remaining minutes available in a specific overtime record. */
export function availableFor(o: Overtime, comps: Compensation[]): number {
  if (o.status !== "aprobada") return 0;
  return Math.max(0, o.minutes - usedMinutes(o.id, comps));
}

/** Same balance rule as availableFor, computed once for a whole table. */
export function availableByOvertime(ots: Overtime[], comps: Compensation[]): Map<string, number> {
  const used = new Map<string, number>();
  for (const comp of comps) {
    if (!COMMITTED_STATUSES.includes(comp.status)) continue;
    for (const allocation of comp.allocations)
      used.set(allocation.overtimeId, (used.get(allocation.overtimeId) || 0) + allocation.minutes);
  }
  return new Map(
    ots.map((o) => [
      o.id,
      o.status === "aprobada" ? Math.max(0, o.minutes - (used.get(o.id) || 0)) : 0,
    ]),
  );
}

/**
 * Historical balance of a worker across all time.
 *
 * Saldo histórico: todas las horas extras válidas (activas) menos compensaciones aprobadas.
 * Horas reservadas: minutos comprometidos en compensaciones pendientes.
 * Saldo disponible: saldo histórico menos horas reservadas.
 *
 * El saldo histórico CONSERVA horas acumuladas de meses anteriores.
 */
export function balanceOf(workerId: string, ots: Overtime[], comps: Compensation[]): Balance {
  const accumulated = ots
    .filter((o) => o.workerId === workerId && o.status === "aprobada")
    .reduce((s, o) => s + o.minutes, 0);

  const mine = comps.filter((c) => c.workerId === workerId);
  const approved = mine
    .filter((c) => ["aprobada", "cancelacion_pendiente", "efectuada"].includes(c.status))
    .reduce((s, c) => s + c.minutes, 0);

  const reserved = mine.filter((c) => c.status === "pendiente").reduce((s, c) => s + c.minutes, 0);

  const available = Math.max(0, accumulated - approved - reserved);

  return { accumulated, approved, reserved, available };
}

/**
 * Movimientos mensuales: horas extras realizadas y compensaciones
 * correspondientes exclusivamente al mes seleccionado (YYYY-MM).
 */
export function monthlyMovementsOf(
  workerId: string,
  ots: Overtime[],
  comps: Compensation[],
  month: string,
): MonthlyMovement {
  const inMonth = (d: string) => d.startsWith(month);

  const accumulated = ots
    .filter((o) => o.workerId === workerId && o.status === "aprobada" && inMonth(o.date))
    .reduce((s, o) => s + o.minutes, 0);

  const mine = comps.filter((c) => c.workerId === workerId && inMonth(c.date));
  const approved = mine
    .filter((c) => ["aprobada", "cancelacion_pendiente", "efectuada"].includes(c.status))
    .reduce((s, c) => s + c.minutes, 0);

  const reserved = mine.filter((c) => c.status === "pendiente").reduce((s, c) => s + c.minutes, 0);

  return { accumulated, approved, reserved };
}

/**
 * Validates manual overtime allocations for a compensation request.
 * - Duration must be valid (> 0 min).
 * - Sum of allocated minutes must match total requested minutes.
 * - Allocations for the same overtimeId are grouped together before validating availability.
 * - Cannot exceed available balance of any origin record.
 * - Cannot use minutes from void records or records belonging to another worker.
 * - Allocations must be positive whole minutes.
 */
export function validateAllocations(
  workerId: string,
  total: number,
  allocs: Allocation[],
  ots: Overtime[],
  comps: Compensation[],
  wholeHoursOnly = false,
): string | null {
  if (wholeHoursOnly && (!isWholeHours(total) || allocs.some((a) => !isWholeHours(a.minutes))))
    return "La duración y cada asignación deben ser horas completas, con un mínimo de 1 hora.";
  if (!Number.isSafeInteger(total) || total <= 0)
    return "Indica un horario de descanso válido con duración mayor a 0 minutos.";
  if (allocs.some((a) => !Number.isInteger(a.minutes) || a.minutes <= 0)) {
    return "Los minutos asignados deben ser números enteros mayores a 0.";
  }
  const validAllocs = allocs;
  if (!validAllocs.length) return "Selecciona al menos un registro de horas extras de origen.";

  // Group duplicate allocations by overtimeId
  const grouped = new Map<string, number>();
  for (const a of validAllocs) {
    if (!Number.isInteger(a.minutes) || a.minutes <= 0) {
      return "Los minutos asignados deben ser números enteros mayores a 0.";
    }
    grouped.set(a.overtimeId, (grouped.get(a.overtimeId) ?? 0) + a.minutes);
  }

  for (const [overtimeId, allocatedMins] of grouped.entries()) {
    const o = ots.find((x) => x.id === overtimeId);
    if (!o) return "Registro de origen no encontrado.";
    if (o.workerId !== workerId) return `El registro ${o.code} no pertenece al trabajador.`;
    if (o.status !== "aprobada") return `El registro ${o.code} aún no está aprobado o fue anulado.`;

    const available = availableFor(o, comps);
    if (allocatedMins > available) {
      return `${o.code}: los minutos seleccionados (${allocatedMins} min) superan el saldo disponible del registro (${available} min).`;
    }
  }

  const sum = Array.from(grouped.values()).reduce((s, a) => s + a, 0);
  if (sum !== total) {
    return `La suma seleccionada (${sum} min) debe coincidir exactamente con la duración solicitada (${total} min).`;
  }

  return null;
}

/**
 * Overtime record can be voided only if active and has 0 minutes in pending or approved compensations.
 */
export function canVoid(o: Overtime, comps: Compensation[]): boolean {
  return o.status === "aprobada" && usedMinutes(o.id, comps) === 0;
}
