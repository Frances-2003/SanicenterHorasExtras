export const MARKS = ["entry", "breakStart", "breakEnd", "exit"] as const;
export type AttendanceMark = (typeof MARKS)[number];
export type ShiftId = "turno1" | "turno2" | "turno3";
export interface Shift {
  id: ShiftId;
  name: string;
  start: string;
  end: string;
  breakMinutes: number;
  plannedMinutes: number;
}
export interface WorkSchedule {
  id: string;
  workerId: string;
  workerName: string;
  username: string;
  area: string;
  effectiveFrom: string;
  shift: Shift;
  version: number;
  updatedAt: string;
  updatedBy: string;
}
export interface AttendanceDay {
  id: string;
  workerId: string;
  workerName: string;
  username: string;
  area: string;
  date: string;
  workerRole: "trabajador" | "jefe";
  marks: Partial<Record<AttendanceMark, string>>;
  schedule: { assignmentId: string; shift: Shift } | null;
  version: number;
  corrected: boolean;
  correctionReason: string | null;
  createdAt: string;
  updatedAt: string;
}
export const MARK_LABELS: Record<AttendanceMark, string> = {
  entry: "Ingreso",
  breakStart: "Inicio de refrigerio",
  breakEnd: "Fin de refrigerio",
  exit: "Salida",
};
export type AttendanceCommand =
  | { action: "attendance.mark"; date: string; mark: AttendanceMark; expectedVersion: number }
  | {
      action: "attendance.assign";
      workerId: string;
      effectiveFrom: string;
      shiftId: ShiftId;
      expectedVersion: number;
      note: string;
    }
  | {
      action: "attendance.correct";
      workerId: string;
      date: string;
      mark: AttendanceMark;
      value: string;
      expectedVersion: number;
      note: string;
    }
  | {
      action: "attendance.scheduleDay";
      workerId: string;
      date: string;
      shiftId: ShiftId;
      expectedVersion: number;
      note: string;
    };
