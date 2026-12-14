import { createHash } from "node:crypto";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { attendanceCommandSchema } from "./attendance-command";
import { PolicyError } from "./runtime";
import { WorkflowError } from "../src/services/workflow";
import { canManageArea, isActiveWorkflowProfile } from "../src/services/auth";
import {
  chronological,
  limaDate,
  nextMark,
  SHIFTS,
  attendanceCalculations,
} from "../src/services/attendance-calculations";
import type { AttendanceDay, WorkSchedule } from "../src/types/attendance";
import type { User } from "../src/types";
import { canManageAttendance } from "../src/services/attendance-permissions";

export const attendanceWorkerKey = (uid: string) => createHash("sha256").update(uid).digest("hex");
export const attendanceDayId = (uid: string, date: string) => `${attendanceWorkerKey(uid)}_${date}`;
function decode<T>(id: string, raw: FirebaseFirestore.DocumentData): T {
  const copy = (value: unknown): unknown =>
    value instanceof Timestamp
      ? value.toDate().toISOString()
      : Array.isArray(value)
        ? value.map(copy)
        : value && typeof value === "object"
          ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, copy(v)]))
          : value;
  return { ...(copy(raw) as object), id } as T;
}
function encodeDay(day: AttendanceDay) {
  return {
    ...day,
    marks: Object.fromEntries(
      Object.entries(day.marks).map(([key, value]) => [key, Timestamp.fromDate(new Date(value))]),
    ),
    createdAt: Timestamp.fromDate(new Date(day.createdAt)),
    updatedAt: Timestamp.fromDate(new Date(day.updatedAt)),
    calculations: attendanceCalculations(day),
  };
}
export async function executeAttendance(
  uid: string,
  requestId: string,
  raw: unknown,
  options?: { authorize: () => void; now?: () => number },
) {
  if (process.env["WORKFLOW_EMULATOR_MODE"] !== "1" && process.env["ATTENDANCE_ENABLED"] !== "true")
    throw new PolicyError("Asistencia pendiente de activación autorizada.");
  if (!process.env["FIRESTORE_EMULATOR_HOST"] && !options?.authorize)
    throw new PolicyError("Asistencia requiere el endpoint autorizado.");
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new WorkflowError("Identificador inválido.");
  const parsed = attendanceCommandSchema.safeParse(raw);
  if (!parsed.success)
    throw new WorkflowError(
      "Solicitud de asistencia inválida. Revisa fecha, marcación, versión y motivo.",
    );
  const command = parsed.data;
  const own = command.action === "attendance.mark";
  const workerId = own ? uid : command.workerId;
  const db = getFirestore();
  const workerKey = attendanceWorkerKey(workerId);
  const auditRef = db.doc(`attendanceAudit/${requestId}`);
  const lockRef = db.doc(`attendanceWorkers/${workerKey}`);
  const rateRef = db.doc(`attendanceLimits/${attendanceWorkerKey(uid)}`);
  const ref =
    command.action === "attendance.assign"
      ? db.doc(`workSchedules/${workerKey}_${command.effectiveFrom}`)
      : db.doc(`attendance/${attendanceDayId(workerId, command.date)}`);
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  return db.runTransaction(
    async (tx) => {
      options?.authorize();
      const epoch = options?.now?.() ?? Date.now();
      const iso = new Date(epoch).toISOString();
      const [actorSnap, workerSnap, auditSnap, lockSnap, rateSnap, recordSnap] = await tx.getAll(
        db.doc(`users/${uid}`),
        db.doc(`users/${workerId}`),
        auditRef,
        lockRef,
        rateRef,
        ref,
      );
      if (!actorSnap || !workerSnap || !auditSnap || !lockSnap || !rateSnap || !recordSnap)
        throw new WorkflowError("Lectura de asistencia incompleta. Reintenta la operación.");
      const actor = { ...actorSnap.data(), id: uid } as User;
      const worker = { ...workerSnap.data(), id: workerId } as User;
      if (!isActiveWorkflowProfile(actor)) throw new WorkflowError("Perfil inactivo o inválido.");
      if (
        !isActiveWorkflowProfile({ ...worker, active: true }) ||
        !["trabajador", "jefe"].includes(worker.role)
      )
        throw new WorkflowError("Personal sin perfil válido.");
      if (own ? !worker.active : !canManageAttendance(actor, worker))
        throw new PolicyError("No tienes permiso para gestionar esta asistencia.", 403);
      if (recordSnap.exists && !own && !canManageArea(actor, recordSnap.get("area")))
        throw new PolicyError("No tienes permiso sobre el área original del registro.", 403);
      if (auditSnap.exists) {
        if (auditSnap.get("actorId") !== uid || auditSnap.get("fingerprint") !== fingerprint)
          throw new WorkflowError("Identificador de operación ya utilizado.");
        return { ok: true as const, ...auditSnap.get("result"), serverTime: epoch };
      }
      if ((recordSnap.get("version") ?? 0) !== command.expectedVersion)
        throw new WorkflowError(
          "El registro cambió en otro dispositivo. Actualiza antes de continuar.",
        );
      const rate = rateSnap.data();
      const rateWindow = Math.floor(epoch / 60000);
      const count = rate?.["window"] === rateWindow ? Number(rate["count"]) : 0;
      if (count >= 30) throw new PolicyError("Demasiadas solicitudes. Espera un minuto.", 429);
      let before: AttendanceDay | WorkSchedule | null = null;
      let result: { day?: AttendanceDay; assignment?: WorkSchedule };
      if (command.action === "attendance.assign") {
        if (!worker.active) throw new WorkflowError("El trabajador está inactivo.");
        // Effective-from keys define disjoint intervals [start, next start), with no overlapping periods.
        const later = await tx.get(
          db
            .collection("workSchedules")
            .where("workerId", "==", workerId)
            .where("effectiveFrom", ">", command.effectiveFrom)
            .orderBy("effectiveFrom")
            .limit(1),
        );
        let affected = db
          .collection("attendance")
          .where("workerId", "==", workerId)
          .where("date", ">=", command.effectiveFrom);
        if (!later.empty)
          affected = affected.where("date", "<", later.docs[0]!.get("effectiveFrom"));
        const existingDays = await tx.get(affected.orderBy("date").limit(1));
        if (!existingDays.empty)
          throw new WorkflowError(
            "La vigencia afecta jornadas existentes. Regulariza su horario mediante corrección con motivo, sin cambiar el historial.",
          );
        before = recordSnap.exists ? decode<WorkSchedule>(recordSnap.id, recordSnap.data()!) : null;
        const assignment: WorkSchedule = {
          id: ref.id,
          workerId,
          workerName: worker.name,
          username: worker.username || worker.id,
          area: worker.area,
          effectiveFrom: command.effectiveFrom,
          shift: { ...SHIFTS[command.shiftId] },
          version: command.expectedVersion + 1,
          updatedAt: iso,
          updatedBy: uid,
        };
        tx.set(ref, { ...assignment, updatedAt: Timestamp.fromMillis(epoch) });
        result = { assignment };
      } else {
        before = recordSnap.exists
          ? decode<AttendanceDay>(recordSnap.id, recordSnap.data()!)
          : null;
        let day: AttendanceDay;
        if (own) {
          if (command.date !== limaDate(epoch))
            throw new WorkflowError(
              "Cambió la fecha de Perú. Actualiza la jornada; una jornada anterior incompleta requiere regularización.",
            );
          if (nextMark(before as AttendanceDay | null) !== command.mark)
            throw new WorkflowError("Marcación duplicada o fuera de orden. Actualiza la jornada.");
          if (!before) {
            const schedule = await tx.get(
              db
                .collection("workSchedules")
                .where("workerId", "==", uid)
                .where("effectiveFrom", "<=", command.date)
                .orderBy("effectiveFrom", "desc")
                .limit(1),
            );
            const assignment = schedule.docs[0];
            day = {
              id: ref.id,
              workerId,
              username: worker.username || worker.id,
              workerName: worker.name,
              area: worker.area,
              date: command.date,
              workerRole: worker.role as "trabajador" | "jefe",
              marks: {},
              schedule: assignment
                ? { assignmentId: assignment.id, shift: assignment.get("shift") }
                : null,
              version: 0,
              corrected: false,
              correctionReason: null,
              createdAt: iso,
              updatedAt: iso,
            };
          } else day = before as AttendanceDay;
          day = { ...day, marks: { ...day.marks, [command.mark]: iso } };
        } else {
          if (!before)
            throw new WorkflowError(
              "La jornada no existe. No se crean jornadas ficticias mediante corrección.",
            );
          day = {
            ...(before as AttendanceDay),
            marks: { ...(before as AttendanceDay).marks },
            corrected: true,
            correctionReason: command.note,
          };
          if (command.action === "attendance.correct") {
            if (Date.parse(command.value) > epoch)
              throw new WorkflowError("La corrección no puede registrar una hora futura.");
            day.marks[command.mark] = new Date(command.value).toISOString();
          } else
            day.schedule = {
              assignmentId: `manual:${command.shiftId}`,
              shift: { ...SHIFTS[command.shiftId] },
            };
        }
        if (!chronological(day))
          throw new WorkflowError("Las marcaciones no respetan la fecha o el orden cronológico.");
        day = { ...day, version: command.expectedVersion + 1, updatedAt: iso };
        if (!own) {
          const [previousDays, nextDays] = await Promise.all([
            tx.get(
              db
                .collection("attendance")
                .where("workerId", "==", workerId)
                .where("date", "<", day.date)
                .orderBy("date", "desc")
                .limit(1),
            ),
            tx.get(
              db
                .collection("attendance")
                .where("workerId", "==", workerId)
                .where("date", ">", day.date)
                .orderBy("date", "asc")
                .limit(1),
            ),
          ]);
          const previous = previousDays.docs[0],
            next = nextDays.docs[0];
          const previousExit = previous?.exists
            ? decode<AttendanceDay>(previous.id, previous.data()!).marks.exit
            : null;
          const nextEntry = next?.exists
            ? decode<AttendanceDay>(next.id, next.data()!).marks.entry
            : null;
          if (
            (day.marks.entry &&
              previousExit &&
              Date.parse(day.marks.entry) < Date.parse(previousExit)) ||
            (day.marks.exit && nextEntry && Date.parse(day.marks.exit) > Date.parse(nextEntry))
          )
            throw new WorkflowError(
              "La corrección se superpone con una jornada adyacente. Regulariza los horarios reales sin duplicar tiempo.",
            );
        }
        tx.set(ref, encodeDay(day));
        result = { day };
      }
      tx.set(lockRef, {
        workerId,
        area: worker.area,
        touchedAt: Timestamp.fromMillis(epoch),
        revision: Number(lockSnap.get("revision") || 0) + 1,
      });
      tx.set(rateRef, { window: rateWindow, count: count + 1 });
      tx.create(auditRef, {
        actorId: uid,
        workerId,
        area: before?.area || worker.area,
        action: command.action,
        fingerprint,
        recordId: ref.id,
        at: Timestamp.fromMillis(epoch),
        reason: own ? null : command.note,
        before,
        after: result.day || result.assignment,
        result,
      });
      return { ok: true as const, ...result, serverTime: epoch };
    },
    { maxAttempts: 5 },
  );
}
