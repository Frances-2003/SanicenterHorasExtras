import { describe, expect, it } from "vitest";
import type { AttendanceDay } from "@/types/attendance";
import {
  attendanceCalculations as calc,
  attendanceDuration,
  attendanceState,
  chronological,
  limaDate,
  liveWorkedMinutes,
  nextMark,
  SHIFTS,
} from "./attendance-calculations";
const stamp = (time: string) => `2026-12-10T${time}:00-05:00`;
function day(
  entry = "09:00",
  exit = "19:00",
  breakStart = "12:00",
  breakEnd = "13:00",
): AttendanceDay {
  return {
    id: "day",
    workerId: "worker",
    workerName: "Worker",
    username: "WORKER",
    area: "Inventario",
    date: "2026-12-10",
    workerRole: "trabajador",
    version: 4,
    marks: {
      entry: stamp(entry),
      breakStart: stamp(breakStart),
      breakEnd: stamp(breakEnd),
      exit: stamp(exit),
    },
    schedule: { assignmentId: "a", shift: SHIFTS.turno3 },
    corrected: false,
    correctionReason: null,
    createdAt: stamp(entry),
    updatedAt: stamp(exit),
  };
}
describe("detected extra is exact, per eligible working segment and capped by net excess", () => {
  it.each([
    ["08:50", "19:00", 0],
    ["08:40", "19:00", 0],
    ["08:25", "19:00", 35],
    ["08:00", "19:00", 60],
    ["09:00", "19:40", 40],
    ["08:00", "18:00", 0],
    ["10:00", "20:00", 0],
    ["08:00", "20:00", 120],
    ["08:40", "19:20", 0],
    ["08:31", "19:00", 0],
    ["08:30", "19:00", 30],
    ["08:01", "19:00", 59],
    ["07:45", "19:00", 75],
  ])("%s – %s => %s minutes", (entry, exit, extra) => {
    expect(calc(day(entry, exit)).extra).toBe(extra);
  });
  it("preserves all actual excess and independent incidents", () => {
    expect(calc(day("08:40", "19:20"))).toMatchObject({
      net: 40,
      earlyEntry: 20,
      lateExit: 20,
      extra: 0,
    });
    expect(calc(day("08:00", "18:00"))).toMatchObject({
      net: 0,
      earlyExit: 60,
      earlyEntry: 60,
      extra: 0,
    });
    expect(calc(day("10:00", "20:00"))).toMatchObject({ net: 0, late: 60, lateExit: 60, extra: 0 });
  });
  it("does not round seconds or count reduced lunch as outside-schedule work", () => {
    const d = day("08:25", "19:00");
    d.marks.entry = "2026-12-10T08:24:45-05:00";
    expect(calc(d).extra).toBe(35.25);
    expect(calc(day("09:00", "19:00", "12:00", "12:30"))).toMatchObject({
      net: 30,
      extra: 0,
      breakReduced: 30,
    });
  });
  it("excludes lunch from outside-schedule eligible segments", () => {
    expect(calc(day("08:00", "20:00", "08:15", "09:15"))).toMatchObject({ net: 120, extra: 60 });
  });
});
it.each(Object.values(SHIFTS))("preserves scheduled effective minutes for $name", (shift) => {
  const d = day(shift.start, shift.end);
  d.schedule = { assignmentId: "a", shift };
  expect(calc(d)).toMatchObject({
    worked: shift.plannedMinutes,
    planned: shift.plannedMinutes,
    net: 0,
    extra: 0,
  });
});
it("reports excess/reduced/outside lunch without refusing the actual time", () => {
  expect(calc(day("09:00", "19:00", "15:00", "16:00"))).toMatchObject({
    breakOutsideRange: false,
    breakMinutes: 60,
  });
  expect(calc(day("09:00", "19:00", "15:30", "17:00"))).toMatchObject({
    breakOutsideRange: true,
    breakMinutes: 90,
    breakExcess: 30,
  });
  expect(calc(day("09:00", "19:00", "11:00", "12:00"))).toMatchObject({ breakOutsideRange: true });
});
it("does not invent an unassigned shift or final totals for an incomplete day", () => {
  const d = day();
  d.schedule = null;
  expect(calc(d)).toMatchObject({
    worked: 540,
    planned: null,
    late: null,
    extra: null,
    pendingSchedule: true,
  });
  delete d.marks.breakEnd;
  expect(calc(d)).toMatchObject({ worked: null, extra: null, breakMinutes: null, complete: false });
  expect(attendanceDuration(null)).toBe("—");
});
it("rebuilds states and pauses the live counter during break, without database ticks", () => {
  const d = day();
  d.marks = { entry: stamp("09:00") };
  expect(nextMark(null)).toBe("entry");
  expect(attendanceState(null)).toBe("Jornada sin iniciar");
  expect(nextMark(d)).toBe("breakStart");
  expect(liveWorkedMinutes(d, Date.parse(stamp("12:00")))).toBe(180);
  d.marks.breakStart = stamp("12:00");
  expect(attendanceState(d)).toBe("En refrigerio");
  expect(liveWorkedMinutes(d, Date.parse(stamp("12:50")))).toBe(180);
  d.marks.breakEnd = stamp("13:00");
  expect(liveWorkedMinutes(d, Date.parse(stamp("14:00")))).toBe(240);
  expect(attendanceState(d, "2026-12-11")).toBe("Jornada incompleta");
  d.marks.exit = stamp("19:00");
  expect(attendanceState(d)).toBe("Jornada finalizada");
  expect(nextMark(d)).toBeNull();
});
it("validates chronological corrections and uses the Lima date across UTC midnight", () => {
  const d = day();
  d.marks.breakEnd = stamp("11:00");
  expect(chronological(d)).toBe(false);
  expect(limaDate(Date.parse("2026-12-11T02:00:00Z"))).toBe("2026-12-10");
  d.marks = { exit: stamp("19:00") };
  expect(nextMark(d)).toBeNull();
  expect(attendanceState(d)).toBe("Jornada incompleta");
});
