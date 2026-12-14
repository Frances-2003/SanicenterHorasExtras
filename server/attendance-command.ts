import { z } from "zod";
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value,
  );
const uid = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => !value.includes("/") && value !== "." && value !== "..");
const version = z.number().int().nonnegative();
const mark = z.enum(["entry", "breakStart", "breakEnd", "exit"]);
const shiftId = z.enum(["turno1", "turno2", "turno3"]);
const note = z.string().trim().min(3).max(1000);
export const attendanceCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("attendance.mark"), date, mark, expectedVersion: version }).strict(),
  z
    .object({
      action: z.literal("attendance.assign"),
      workerId: uid,
      effectiveFrom: date,
      shiftId,
      expectedVersion: version,
      note,
    })
    .strict(),
  z
    .object({
      action: z.literal("attendance.correct"),
      workerId: uid,
      date,
      mark,
      value: z.string().datetime({ offset: true }),
      expectedVersion: version,
      note,
    })
    .strict(),
  z
    .object({
      action: z.literal("attendance.scheduleDay"),
      workerId: uid,
      date,
      shiftId,
      expectedVersion: version,
      note,
    })
    .strict(),
]);
export type AttendanceCommand = z.infer<typeof attendanceCommandSchema>;
