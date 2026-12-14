import type { Compensation, Overtime } from "../types";
import { diffMinutes } from "../lib/time";

export function interval(record: { date: string; start: string; end: string }) {
  const [h = 0, m = 0] = record.start.split(":").map(Number);
  const start = Date.parse(`${record.date}T00:00:00Z`) / 60000 + h * 60 + m;
  return { start, end: start + diffMinutes(record.start, record.end) };
}
export function overlaps(
  a: { date: string; start: string; end: string },
  b: { date: string; start: string; end: string },
) {
  const x = interval(a),
    y = interval(b);
  return x.start < y.end && y.start < x.end;
}
export function canAnnulBeforeStart(
  comp: Pick<Compensation, "date" | "start" | "end"> & { status: string },
  now = Date.now(),
): boolean {
  return (
    ["aprobada", "cancelacion_pendiente"].includes(comp.status) &&
    now < (interval(comp).start + 300) * 60000
  );
}
export function restHasEnded(comp: Pick<Compensation, "date" | "start" | "end">, now = Date.now()) {
  return now / 60000 >= interval(comp).end + 300;
}
/** Keep the existing same-day exclusion and validate overnight HE completion. */
export function compensationSourceIsEarlier(
  overtime: Overtime,
  comp: Pick<Compensation, "date" | "start" | "end">,
) {
  return overtime.date < comp.date && interval(overtime).end <= interval(comp).start;
}
export function incompatibleSources(comp: Compensation, overtime: Overtime[]) {
  const sources = new Map(overtime.map((o) => [o.id, o]));
  return comp.allocations.filter((a) => {
    const source = sources.get(a.overtimeId);
    return !source || !compensationSourceIsEarlier(source, comp);
  });
}
/** Schedules last at most 24h; only these start dates can overlap them. */
export function overlapDates(date: string): string[] {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  return [-1, 0, 1].map((offset) =>
    new Date(midnight + offset * 86400000).toISOString().slice(0, 10),
  );
}
