import { MARKS, type AttendanceDay, type Shift, type ShiftId } from "../types/attendance";

export const SHIFTS: Record<ShiftId, Shift> = {
  turno1: {
    id: "turno1",
    name: "Turno 1",
    start: "08:00",
    end: "17:30",
    breakMinutes: 60,
    plannedMinutes: 510,
  },
  turno2: {
    id: "turno2",
    name: "Turno 2",
    start: "08:00",
    end: "17:00",
    breakMinutes: 60,
    plannedMinutes: 480,
  },
  turno3: {
    id: "turno3",
    name: "Turno 3",
    start: "09:00",
    end: "19:00",
    breakMinutes: 60,
    plannedMinutes: 540,
  },
};
export function limaDate(epoch: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(epoch);
}
export const scheduledEpoch = (date: string, time: string) =>
  Date.parse(`${date}T${time}:00-05:00`);
export const minuteDifference = (end: string | number, start: string | number) =>
  ((typeof end === "number" ? end : Date.parse(end)) -
    (typeof start === "number" ? start : Date.parse(start))) /
  60000;
export function chronological(day: Pick<AttendanceDay, "date" | "marks">) {
  let previous = -Infinity;
  for (const key of MARKS) {
    const value = day.marks[key];
    if (!value) continue;
    const epoch = Date.parse(value);
    if (!Number.isFinite(epoch) || epoch < previous || epoch < scheduledEpoch(day.date, "00:00"))
      return false;
    previous = epoch;
  }
  return !day.marks.entry || limaDate(Date.parse(day.marks.entry)) === day.date;
}
export function nextMark(day: AttendanceDay | null) {
  if (!day) return "entry" as const;
  const index = MARKS.findIndex((mark) => !day.marks[mark]);
  if (index < 0 || MARKS.slice(index + 1).some((mark) => day.marks[mark])) return null;
  return MARKS[index]!;
}
export function attendanceState(day: AttendanceDay | null, today?: string) {
  if (!day) return "Jornada sin iniciar";
  const count = MARKS.filter((mark) => day.marks[mark]).length;
  if (count === 4) return "Jornada finalizada";
  if ((today && day.date < today) || nextMark(day) === null) return "Jornada incompleta";
  return count === 0
    ? "Jornada sin iniciar"
    : count === 1
      ? "Trabajando"
      : count === 2
        ? "En refrigerio"
        : "Trabajando después del refrigerio";
}
/** Actual worked intervals only; never synthesize a missing break or an exit. */
export function liveWorkedMinutes(day: AttendanceDay | null, now: number) {
  if (!day?.marks.entry) return null;
  const { entry, breakStart, breakEnd, exit } = day.marks;
  if (exit && (!breakStart || !breakEnd)) return null;
  if (!breakStart) return Math.max(0, minuteDifference(now, entry));
  const first = minuteDifference(breakStart, entry);
  if (!breakEnd) return Math.max(0, first);
  return Math.max(0, first + minuteDifference(exit || now, breakEnd));
}
export function attendanceCalculations(day: AttendanceDay) {
  const { entry, breakStart, breakEnd, exit } = day.marks;
  const complete = MARKS.every((mark) => !!day.marks[mark]) && chronological(day);
  const shift = day.schedule?.shift;
  const planned = shift
    ? minuteDifference(scheduledEpoch(day.date, shift.end), scheduledEpoch(day.date, shift.start)) -
      shift.breakMinutes
    : null;
  const worked = complete
    ? minuteDifference(breakStart!, entry!) + minuteDifference(exit!, breakEnd!)
    : null;
  const breakMinutes = breakStart && breakEnd ? minuteDifference(breakEnd, breakStart) : null;
  const late =
    shift && entry
      ? Math.max(0, minuteDifference(entry, scheduledEpoch(day.date, shift.start)))
      : null;
  const earlyEntry =
    shift && entry
      ? Math.max(0, minuteDifference(scheduledEpoch(day.date, shift.start), entry))
      : null;
  const earlyExit =
    shift && exit ? Math.max(0, minuteDifference(scheduledEpoch(day.date, shift.end), exit)) : null;
  const lateExit =
    shift && exit ? Math.max(0, minuteDifference(exit, scheduledEpoch(day.date, shift.end))) : null;
  const net = planned !== null && worked !== null ? worked - planned : null;
  let extra: number | null = null;
  if (net !== null && entry && breakStart && breakEnd && exit && shift) {
    const start = scheduledEpoch(day.date, shift.start),
      end = scheduledEpoch(day.date, shift.end);
    // Intersect actual working segments with each outside-schedule window, excluding break.
    const segments = [
      [Date.parse(entry), Date.parse(breakStart)],
      [Date.parse(breakEnd), Date.parse(exit)],
    ];
    const before = segments.reduce(
      (sum, [a = 0, b = 0]) => sum + Math.max(0, Math.min(b, start) - a) / 60000,
      0,
    );
    const after = segments.reduce(
      (sum, [a = 0, b = 0]) => sum + Math.max(0, b - Math.max(a, end)) / 60000,
      0,
    );
    const eligible = (before >= 30 ? before : 0) + (after >= 30 ? after : 0);
    const capped = Math.min(Math.max(0, net), eligible);
    extra = capped >= 30 ? capped : 0;
  }
  const breakOutsideRange =
    breakStart || breakEnd
      ? !!(
          (breakStart &&
            (Date.parse(breakStart) < scheduledEpoch(day.date, "12:00") ||
              Date.parse(breakStart) > scheduledEpoch(day.date, "15:00"))) ||
          (breakEnd && Date.parse(breakEnd) > scheduledEpoch(day.date, "16:00"))
        )
      : null;
  return {
    complete,
    pendingSchedule: !shift,
    worked,
    planned,
    late,
    earlyEntry,
    earlyExit,
    lateExit,
    net,
    extra,
    breakMinutes,
    breakExcess: breakMinutes === null ? null : Math.max(0, breakMinutes - 60),
    breakReduced: breakMinutes === null ? null : Math.max(0, 60 - breakMinutes),
    breakOutsideRange,
  };
}
export function attendanceDuration(minutes: number | null) {
  if (minutes === null) return "—";
  const total = Math.floor(Math.max(0, minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
export const attendanceTime = (iso?: string) =>
  iso
    ? new Intl.DateTimeFormat("es-PE", {
        timeZone: "America/Lima",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(iso))
    : "—";
