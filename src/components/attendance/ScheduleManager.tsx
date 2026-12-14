import { useEffect, useRef, useState } from "react";
import {
  assignedSchedules,
  scheduleOnDate,
  attendanceMutation,
  useCurrentUser,
  useStore,
} from "@/services/store";
import { canManageAttendance } from "@/services/attendance-permissions";
import { SHIFTS } from "@/services/attendance-calculations";
import type { ShiftId, WorkSchedule } from "@/types/attendance";
import { fmtDate } from "@/lib/time";
export default function ScheduleManager() {
  const actor = useCurrentUser()!,
    { users } = useStore();
  const [selected, setSelected] = useState(actor.id),
    [date, setDate] = useState(""),
    [shift, setShift] = useState<ShiftId>("turno1"),
    [note, setNote] = useState("");
  const [history, setHistory] = useState<WorkSchedule[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const [known, setKnown] = useState<WorkSchedule | null>(null),
    [checking, setChecking] = useState(false),
    [scheduleError, setScheduleError] = useState(false);
  const locked = useRef(false);
  const worker = users.find((u) => u.id === selected) ?? (selected === actor.id ? actor : null);
  const allowed =
    worker && ["trabajador", "jefe"].includes(worker.role) && canManageAttendance(actor, worker);
  const candidates = users.filter((u) => ["trabajador", "jefe"].includes(u.role));
  useEffect(() => {
    let live = true;
    setHistory([]);
    setError("");
    setMore(false);
    void assignedSchedules(selected)
      .then((items) => {
        if (live) {
          setHistory(items);
          setMore(items.length === 20);
        }
      })
      .catch(() => {
        if (live)
          setError("No se pudieron cargar los horarios. Revisa conexión, permisos e índices.");
      });
    return () => {
      live = false;
    };
  }, [selected, revision]);
  useEffect(() => {
    let live = true;
    setKnown(null);
    setScheduleError(false);
    if (!date || !allowed) {
      setChecking(false);
      return;
    }
    setChecking(true);
    void scheduleOnDate(selected, date)
      .then((value) => {
        if (live) setKnown(value);
      })
      .catch(() => {
        if (live) {
          setError("No se pudo verificar la vigencia seleccionada.");
          setScheduleError(true);
        }
      })
      .finally(() => {
        if (live) setChecking(false);
      });
    return () => {
      live = false;
    };
  }, [selected, date, allowed, revision]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked.current || !allowed || checking || scheduleError) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await attendanceMutation({
        action: "attendance.assign",
        workerId: selected,
        effectiveFrom: date,
        shiftId: shift,
        expectedVersion: known?.version ?? 0,
        note,
      });
      if (result.ok) {
        setNote("");
        setRevision((v) => v + 1);
      } else setError(result.error);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const loadMore = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const items = await assignedSchedules(selected, history.at(-1)?.effectiveFrom);
      setHistory((p) => [...p, ...items]);
      setMore(items.length === 20);
    } catch {
      setError("No se pudo cargar el historial de horarios.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-5" aria-label="Horarios laborales">
      <h2 className="text-lg font-semibold">Horarios laborales</h2>
      {actor.role !== "trabajador" && (
        <div>
          <label htmlFor="schedule-worker" className="field-label">
            Personal autorizado
          </label>
          <select
            id="schedule-worker"
            disabled={busy}
            className="field max-w-md"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value={actor.id}>Mi horario</option>
            {candidates
              .filter((u) => u.id !== actor.id)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.username || u.id} · {u.area}
                </option>
              ))}
          </select>
        </div>
      )}
      {allowed ? (
        <form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="schedule-start" className="field-label">
              Vigente desde
            </label>
            <input
              id="schedule-start"
              type="date"
              required
              className="field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="schedule-shift" className="field-label">
              Turno asignado
            </label>
            <select
              id="schedule-shift"
              className="field"
              value={shift}
              onChange={(e) => setShift(e.target.value as ShiftId)}
            >
              {Object.values(SHIFTS).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}: {s.start} – {s.end} ({s.plannedMinutes} min efectivos)
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="schedule-note" className="field-label">
              Motivo de asignación o cambio
            </label>
            <textarea
              id="schedule-note"
              className="field"
              required
              minLength={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {checking
              ? "Verificando vigencia…"
              : known
                ? `Se modificará la asignación ${known.shift.name} de esta fecha; el valor original quedará auditado.`
                : "Se agregará una nueva vigencia, hasta la siguiente asignación."}{" "}
            No se alteran jornadas existentes. Los cambios no están restringidos al día 4.
          </p>
          <button
            type="submit"
            className="btn-primary w-fit"
            disabled={busy || checking || scheduleError || !date}
          >
            {busy ? "Guardando…" : "Guardar horario"}
          </button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          Consulta tu horario asignado. La asistencia y los horarios del jefe se regularizan por un
          administrador.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted">
            <tr>
              <th className="th">Vigente desde</th>
              <th className="th">Hasta</th>
              <th className="th">Turno</th>
              <th className="th">Ingreso / salida</th>
              <th className="th">Refrigerio</th>
              <th className="th">Jornada efectiva</th>
            </tr>
          </thead>
          <tbody>
            {history.map((s, index) => (
              <tr key={s.id}>
                <td className="td">{fmtDate(s.effectiveFrom)}</td>
                <td className="td">
                  {index === 0
                    ? "Siguiente cambio"
                    : `Antes del ${fmtDate(history[index - 1]!.effectiveFrom)}`}
                </td>
                <td className="td">{s.shift.name}</td>
                <td className="td whitespace-nowrap">
                  {s.shift.start} – {s.shift.end}
                </td>
                <td className="td">{s.shift.breakMinutes} min</td>
                <td className="td">{s.shift.plannedMinutes} min</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!history.length && (
          <p className="p-4 text-sm text-muted-foreground">Sin asignaciones registradas.</p>
        )}
      </div>
      {more && (
        <button className="btn-ghost" disabled={busy} onClick={loadMore}>
          Ver más horarios
        </button>
      )}
      <p className="text-xs text-muted-foreground">
        La distribución semanal y el cumplimiento laboral deben validarse con la empresa. Estas
        vigencias no crean automáticamente jornadas ni suponen una jornada universal de ocho horas.
      </p>
    </section>
  );
}
