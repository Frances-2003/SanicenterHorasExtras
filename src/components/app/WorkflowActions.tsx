import { useState } from "react";
import { toast } from "sonner";
import { ReasonDialog } from "./ReasonDialog";
import {
  confirmRest,
  markRestNotTaken,
  requestCancellation,
  reviewCancellation,
  reviewCompensation,
  reviewOvertime,
  voidOvertime,
  useCurrentUser,
  useStore,
  type Result,
} from "@/services/store";
import type { Compensation, Overtime } from "@/types";
import { canAnnulBeforeStart, restHasEnded } from "@/services/workflow-time";
import { useWorkflowClock, workflowClockUncertainty } from "@/services/workflow-clock";
import { canManageArea, canReviewRequestsFor } from "@/services/auth";

export function WorkflowActions({
  record,
  manager: requestedManager,
  overtime = false,
  owner = false,
}: {
  record: Overtime | Compensation;
  manager: boolean;
  overtime?: boolean;
  owner?: boolean;
}) {
  const [chosen, setChosen] = useState<{
    label: string;
    run: (note: string) => Promise<Result>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const actor = useCurrentUser();
  const { users } = useStore();
  const worker = users.find((user) => user.id === record.workerId);
  const manager = !!(
    requestedManager &&
    actor &&
    worker &&
    canReviewRequestsFor(actor, worker) &&
    (!record.area || canManageArea(actor, record.area))
  );
  const own =
    actor?.id === record.workerId &&
    actor.active &&
    (actor.role === "trabajador" ||
      (actor.role === "jefe" && (!record.area || canManageArea(actor, record.area))));
  const now = useWorkflowClock(
    !overtime && ["aprobada", "cancelacion_pendiente"].includes(record.status),
  );
  // Conservatively account for the clock request's round-trip uncertainty.
  const beforeStart =
    !overtime && now !== null && canAnnulBeforeStart(record, now + workflowClockUncertainty());
  const ended = !overtime && now !== null && restHasEnded(record, now - workflowClockUncertainty());
  const actions: { label: string; run: (note: string) => Promise<Result> }[] = [];
  if (manager && record.status === "pendiente") {
    const review = overtime ? reviewOvertime : reviewCompensation;
    actions.push(
      { label: "Aprobar", run: (note) => review(record.id, true, note) },
      { label: "Rechazar", run: (note) => review(record.id, false, note) },
    );
  }
  if (overtime && manager && record.status === "aprobada")
    actions.push({ label: "Anular", run: (note) => voidOvertime(record.id, note) });
  if (
    !overtime &&
    own &&
    (!requestedManager || owner) &&
    record.status === "aprobada" &&
    beforeStart
  )
    actions.push({
      label: "Solicitar anulación",
      run: (note) => requestCancellation(record.id, note),
    });
  if (!overtime && manager && record.status === "cancelacion_pendiente")
    actions.push(
      ...(beforeStart
        ? [
            {
              label: "Autorizar anulación",
              run: (note: string) => reviewCancellation(record.id, true, note),
            },
          ]
        : []),
      { label: "Denegar anulación", run: (note) => reviewCancellation(record.id, false, note) },
    );
  if (!overtime && manager && record.status === "aprobada" && beforeStart)
    actions.push({
      label: "Anular compensación",
      run: (note) => reviewCancellation(record.id, true, note, true),
    });
  if (!overtime && manager && record.status === "aprobada" && ended)
    actions.push({
      label: "Confirmar descanso realizado",
      run: (note) => confirmRest(record.id, note),
    });
  if (
    !overtime &&
    manager &&
    ["aprobada", "cancelacion_pendiente"].includes(record.status) &&
    ended
  )
    actions.push({
      label: "Descanso no realizado",
      run: (note) => markRestNotTaken(record.id, note),
    });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {!overtime && ["aprobada", "cancelacion_pendiente"].includes(record.status) && (
          <span className="text-xs text-muted-foreground">
            {now === null
              ? "Verificando horario del servidor…"
              : !beforeStart && !ended
                ? "Descanso en curso; espera a que termine para confirmar su resultado."
                : record.status === "cancelacion_pendiente" && !beforeStart
                  ? "Anulación normal fuera de plazo. Deniega la solicitud si el descanso se mantiene, o registra que no se realizó."
                  : ""}
          </span>
        )}
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            className="btn-ghost px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => setChosen(a)}
          >
            {a.label}
          </button>
        ))}
      </div>
      <ReasonDialog
        key={chosen?.label || "closed"}
        open={!!chosen}
        title={`${chosen?.label || ""} ${record.code}`}
        description="La operación quedará registrada con tu usuario, fecha y motivo. El saldo se verificará al guardar."
        confirmLabel={busy ? "Guardando..." : "Confirmar"}
        requireReason
        busy={busy}
        onClose={() => {
          if (!busy) setChosen(null);
        }}
        onConfirm={async (note) => {
          if (!chosen || busy) return;
          setBusy(true);
          try {
            const result = await chosen.run(note);
            if (result.ok) {
              toast.success("Operación registrada.");
              setChosen(null);
            } else toast.error(result.error);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
