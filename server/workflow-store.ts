import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
import {
  commandSchema,
  transition,
  overlapDates,
  WorkflowError,
  type Command,
} from "../src/services/workflow";
import type { Compensation, Overtime, User, WorkflowTimings } from "../src/types";
import {
  canManageArea,
  canRegisterOvertime,
  canReviewRequestsFor,
  isActiveWorkflowProfile,
} from "../src/services/auth";
import { PolicyError } from "./runtime";

/** All database mutations are centralized here, behind store.ts's authenticated API. */
export async function execute(
  uid: string,
  requestId: string,
  raw: unknown,
  options?: {
    authorizeWorker: (workerId: string) => void;
    enforceRateLimit: boolean;
    timings?: WorkflowTimings;
  },
) {
  if (!process.env["FIRESTORE_EMULATOR_HOST"] && !options)
    throw new PolicyError("La ejecución real requiere el control de acceso del endpoint.");
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success)
    throw new WorkflowError(
      "Solicitud inválida: revisa horarios, motivo y horas completas (mínimo 1 hora).",
    );
  const command = parsed.data as Command;
  const db = getFirestore();
  const creates = command.action === "addOvertime" || command.action === "requestCompensation";
  const overtime =
    command.action === "addOvertime" ||
    command.action === "reviewOvertime" ||
    command.action === "voidOvertime";
  const collection = overtime ? "overtime" : "compensations";
  const recordRef = db
    .collection(collection)
    .doc(creates ? requestId : (command as { id: string }).id);
  const auditRef = db.collection("audit").doc(requestId);
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  const actorRef = db.doc(`users/${uid}`);
  const rateRef = db.doc(`workflowLimits/${uid}`);
  const counterRef = db.doc(`counters/${collection === "overtime" ? "overtime" : "compensations"}`);
  const started = performance.now();
  let attempts = 0,
    readPhaseMs = 0,
    callbackEnded = started;
  const response = await db.runTransaction(
    async (tx) => {
      attempts++;
      const readStarted = performance.now();
      const refs = [actorRef, auditRef, recordRef];
      if (options?.enforceRateLimit) refs.push(rateRef);
      if (creates) refs.push(db.doc(`workflowLocks/${uid}`), counterRef);
      // One BatchGet starts the transaction and acquires the same locks as individual gets.
      const initial = await tx.getAll(...refs);
      const actorSnap = initial[0]!;
      const replay = initial[1]!;
      const recordSnap = initial[2]!;
      const rateSnapshot = options?.enforceRateLimit ? initial[3]! : null;
      const actor = { ...actorSnap.data(), id: uid } as User;
      if (!actorSnap.exists || !isActiveWorkflowProfile(actor))
        throw new WorkflowError("Perfil inactivo, inválido o inexistente.");
      if (creates && recordSnap.exists && !replay.exists)
        throw new WorkflowError("Registro ya existente.");
      if (!creates && !recordSnap.exists) throw new WorkflowError("Registro no encontrado.");
      const workerId = creates ? uid : recordSnap.get("workerId");
      // Firebase UIDs are not restricted to letters/digits; require a single safe document ID.
      if (
        typeof workerId !== "string" ||
        workerId.length < 1 ||
        workerId.length > 128 ||
        workerId.includes("/") ||
        workerId === "." ||
        workerId === ".."
      )
        throw new WorkflowError("Trabajador inválido.");
      options?.authorizeWorker(workerId);
      const workerSnap = workerId === uid ? actorSnap : await tx.get(db.doc(`users/${workerId}`));
      const worker = { ...workerSnap.data(), id: workerId } as User;
      if (!workerSnap.exists || !isActiveWorkflowProfile(worker) || !canRegisterOvertime(worker))
        throw new WorkflowError("Trabajador inactivo, inválido o inexistente.");
      const own = uid === workerId && canRegisterOvertime(actor);
      const manager = canReviewRequestsFor(actor, worker);
      if (!own && !manager) throw new WorkflowError("No tienes acceso a este trabajador.");
      if (manager && recordSnap.exists && !canManageArea(actor, recordSnap.get("area")))
        throw new WorkflowError("No tienes acceso al área original de esta solicitud.");
      // Receipts are authorized against the current profile, not historical permissions.
      const personalAction = creates || command.action === "requestCancellation";
      if (personalAction ? !own : !manager)
        throw new WorkflowError("No tienes permiso actual para realizar esta operación.");
      if (replay.exists) {
        options?.authorizeWorker(replay.get("workerId"));
        if (replay.get("actorId") !== uid || replay.get("fingerprint") !== fingerprint)
          throw new WorkflowError("Identificador de operación ya utilizado.");
        if (replay.get("recordId") !== recordRef.id || !recordSnap.exists)
          throw new WorkflowError("El registro confirmado requiere revisión.");
        readPhaseMs += performance.now() - readStarted;
        callbackEnded = performance.now();
        return {
          ok: true as const,
          id: replay.get("recordId") as string,
          ...(command.action === "addOvertime"
            ? { record: { ...recordSnap.data(), id: recordSnap.id } as Overtime }
            : {}),
        };
      }
      const calendarRef = db.doc(`calendar/${recordRef.id}`);
      const calendarSnapshot = !overtime ? await tx.get(calendarRef) : null;
      if (calendarSnapshot?.exists) {
        const publicKeys = new Set([
          "active",
          "workerId",
          "workerName",
          "area",
          "code",
          "date",
          "start",
          "end",
          "minutes",
          "status",
          "archivedAt",
        ]);
        if (
          calendarSnapshot.get("workerId") !== workerId ||
          Object.keys(calendarSnapshot.data()!).some((key) => !publicKeys.has(key))
        )
          throw new WorkflowError(
            "Proyección de calendario incompatible: requiere revisión sin sobrescribir datos.",
          );
      }
      const minuteBucket = Math.floor(Date.now() / 60000);
      const calls =
        rateSnapshot?.get("bucket") === minuteBucket ? Number(rateSnapshot.get("calls")) || 0 : 0;
      if (calls >= 30) throw new PolicyError("Límite de operaciones por minuto alcanzado.", 429);
      // Every operation reads AND writes this lock: serializes phantom inserts as well as balance changes.
      const lockRef = db.doc(`workflowLocks/${workerId}`);
      if (!creates) await tx.get(lockRef);
      let next = 0;
      if (creates) {
        const counter = initial[initial.length - 1]!;
        const last = counter.get("lastNumber");
        if (
          !counter.exists ||
          !Number.isSafeInteger(last) ||
          last < 0 ||
          last >= Number.MAX_SAFE_INTEGER
        )
          throw new WorkflowError(
            "Contador ausente o inválido. Solicita su revisión; no se reiniciará automáticamente.",
          );
        next = last + 1;
      }
      const overtimeQuery = db.collection("overtime").where("workerId", "==", workerId);
      // Equality + IN uses automatic equality indexes; no range/orderBy or new production index.
      // Include previous/next dates so overnight shifts (up to 24h) cannot evade overlap checks.
      const [otsSnap, compsSnap, collisions] = await Promise.all([
        tx.get(
          command.action === "addOvertime"
            ? overtimeQuery.where("date", "in", overlapDates(command.date))
            : overtimeQuery,
        ),
        command.action === "addOvertime"
          ? Promise.resolve(null)
          : tx.get(db.collection("compensations").where("workerId", "==", workerId)),
        creates
          ? tx.get(
              db
                .collection(collection)
                .where("code", "==", `${overtime ? "HE" : "CP"}-${String(next).padStart(6, "0")}`)
                .limit(1),
            )
          : Promise.resolve(null),
      ]);
      const ots = otsSnap.docs.map((d) => ({ ...d.data(), id: d.id })) as Overtime[];
      const comps = compsSnap
        ? (compsSnap.docs.map((d) => ({ ...d.data(), id: d.id })) as Compensation[])
        : [];
      if (collisions && !collisions.empty)
        throw new WorkflowError(
          "El contador está atrasado. Requiere revisión manual sin reiniciarlo.",
        );
      readPhaseMs += performance.now() - readStarted;
      const now = new Date().toISOString();
      const result = transition(command, actor, worker, ots, comps, recordRef.id, next, now);
      const { id: ignored, ...data } = result;
      // Commands are never persisted as record fields.
      delete (data as Record<string, unknown>)["action"];
      data.version =
        (Number.isSafeInteger(recordSnap.get("version")) ? Number(recordSnap.get("version")) : 0) +
        1;
      if (creates) tx.create(recordRef, { ...data, area: worker.area });
      else {
        const allowed = [
          "status",
          "reviewedAt",
          "reviewedBy",
          "reviewNote",
          "voidedAt",
          "voidedBy",
          "voidReason",
          "cancellationRequestedAt",
          "cancellationReviewedAt",
          "cancellationReviewedBy",
          "cancellationNote",
          "cancellationReviewNote",
          "confirmedAt",
          "confirmedBy",
          "confirmationNote",
          "notTakenAt",
          "notTakenBy",
          "notTakenReason",
          "version",
        ];
        const patch = Object.fromEntries(
          allowed
            .filter(
              (key) =>
                (data as Record<string, unknown>)[key] !== undefined &&
                (data as Record<string, unknown>)[key] !== recordSnap.get(key),
            )
            .map((key) => [key, (data as Record<string, unknown>)[key]]),
        );
        tx.update(recordRef, patch);
      }
      if (rateSnapshot) tx.set(rateRef, { bucket: minuteBucket, calls: calls + 1 });
      tx.set(lockRef, { updatedAt: FieldValue.serverTimestamp() });
      if (creates) tx.update(counterRef, { lastNumber: next });
      tx.create(auditRef, {
        actorId: uid,
        actorRole: actor.role,
        selfReview:
          uid === workerId &&
          actor.role === "jefe" &&
          ["reviewOvertime", "reviewCompensation"].includes(command.action),
        workerId,
        area: worker.area,
        action: command.action,
        directCancellation: command.action === "reviewCancellation" && command.direct === true,
        recordId: recordRef.id,
        collection,
        fingerprint,
        beforeStatus: recordSnap.exists ? recordSnap.get("status") : null,
        afterStatus: result.status,
        note: "note" in command ? command.note : command.reason,
        at: FieldValue.serverTimestamp(),
      });
      if (!overtime) {
        if (["aprobada", "cancelacion_pendiente", "efectuada"].includes(result.status)) {
          tx.set(
            calendarRef,
            {
              active: true,
              workerId,
              workerName: worker.name,
              area: worker.area,
              code: result.code,
              date: result.date,
              start: result.start,
              end: result.end,
              minutes: result.minutes,
              status: result.status,
            },
            { merge: true },
          );
        } else if (calendarSnapshot?.exists)
          tx.update(calendarRef, {
            active: false,
            status: result.status,
            archivedAt: FieldValue.serverTimestamp(),
          });
      }
      callbackEnded = performance.now();
      return {
        ok: true as const,
        id: recordRef.id,
        ...(command.action === "addOvertime"
          ? { record: { ...data, area: worker.area, id: recordRef.id } as Overtime }
          : {}),
      };
    },
    { maxAttempts: 3 },
  );
  if (options?.timings)
    Object.assign(options.timings, {
      readPhaseMs,
      transactionMs: performance.now() - started,
      commitRoundTripMs: performance.now() - callbackEnded,
      attempts,
    });
  return response;
}
