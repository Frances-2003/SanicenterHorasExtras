import { useRef, useState } from "react";
import { useWorkflowClock } from "@/services/workflow-clock";
import { useAttendanceToday } from "@/services/attendance";
import { attendanceMutation, useCurrentUser } from "@/services/store";
import {
  attendanceDuration,
  attendanceState,
  attendanceTime,
  limaDate,
  liveWorkedMinutes,
  nextMark,
} from "@/services/attendance-calculations";
import { MARKS, MARK_LABELS } from "@/types/attendance";
import { fmtDate } from "@/lib/time";
export default function AttendanceClock() {
  const user = useCurrentUser()!;
  const now = useWorkflowClock();
  const date = now === null ? null : limaDate(now);
  const { day, schedule, loading, error, confirm } = useAttendanceToday(user.id, date);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const locked = useRef(false);
  const mark = nextMark(day);
  const shift = day ? day.schedule?.shift : schedule?.shift;
  const worked = now === null ? null : liveWorkedMinutes(day, now);
  const seconds = worked === null ? null : Math.floor(Math.max(0, worked) * 60) % 60;
  const submit = async () => {
    if (locked.current || !date || !mark || loading || error) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await attendanceMutation({
        action: "attendance.mark",
        date,
        mark,
        expectedVersion: day?.version ?? 0,
      });
      if (result.ok && result.day) {
        confirm(result.day);
        setMessage(`${MARK_LABELS[mark]} confirmado por el servidor.`);
      } else
        setMessage(
          result.ok ? "Respuesta incompleta. Actualiza antes de continuar." : result.error,
        );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="card max-w-3xl p-5" aria-label="Marcación diaria">
      <h2 className="text-lg font-semibold">
        {date ? fmtDate(date) : "Sincronizando fecha del servidor…"}
      </h2>
      <p className="mt-2 text-sm">
        {shift
          ? `${shift.name}: ${shift.start} – ${shift.end}; refrigerio 60 min; jornada ${attendanceDuration(shift.plannedMinutes)}.`
          : "Pendiente de asignación de horario. Se registrarán las horas reales sin indicadores programados."}
      </p>
      <p className="mt-4 font-semibold">{attendanceState(day, date ?? undefined)}</p>
      <p className="my-4 font-mono text-3xl" aria-label="Tiempo trabajado">
        {worked === null
          ? "—"
          : `${attendanceDuration(worked)}:${String(seconds).padStart(2, "0")}`}
      </p>
      {error && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn-primary w-full sm:w-auto"
        disabled={busy || loading || !!error || !date || !mark}
        onClick={submit}
      >
        {busy
          ? "Confirmando…"
          : loading
            ? "Cargando jornada…"
            : mark
              ? `Registrar ${MARK_LABELS[mark].toLowerCase()}`
              : "Jornada finalizada o pendiente de regularización"}
      </button>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {MARKS.map((key) => (
          <div key={key}>
            <dt className="text-xs text-muted-foreground">{MARK_LABELS[key]}</dt>
            <dd className="mt-1 font-mono">{attendanceTime(day?.marks[key])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 text-xs text-muted-foreground">
        Refrigerio permitido: 60 minutos entre 12:00 y 16:00. Se registra siempre la hora real,
        incluso fuera del rango. Las jornadas anteriores incompletas se regularizan por un
        responsable; no se cierran automáticamente.
      </p>
    </section>
  );
}
