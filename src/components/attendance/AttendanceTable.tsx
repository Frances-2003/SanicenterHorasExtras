import { useEffect, useRef, useState } from "react";
import { attendancePage, useCurrentUser, type AttendanceCursor } from "@/services/store";
import {
  attendanceCalculations,
  attendanceDuration,
  attendanceTime,
} from "@/services/attendance-calculations";
import { canExportAttendance } from "@/services/attendance-permissions";
import type { AttendanceDay } from "@/types/attendance";
import { fmtDate } from "@/lib/time";
import { AttendanceCorrection } from "./AttendanceCorrection";
export default function AttendanceTable() {
  const user = useCurrentUser()!;
  const [rows, setRows] = useState<AttendanceDay[]>([]),
    [cursors, setCursors] = useState<AttendanceCursor[]>([]);
  const [busy, setBusy] = useState(true),
    [more, setMore] = useState(false),
    [error, setError] = useState(""),
    [reload, setReload] = useState(0),
    [correct, setCorrect] = useState<AttendanceDay | null>(null);
  const [exporting, setExporting] = useState(false),
    [exportMessage, setExportMessage] = useState("");
  const exportLock = useRef(false);
  useEffect(() => {
    let live = true;
    setBusy(true);
    setError("");
    void attendancePage(user, cursors.at(-1))
      .then((items) => {
        if (!live) return;
        setRows(items);
        setMore(items.length === 20);
      })
      .catch(() => {
        if (live) {
          setRows([]);
          setError(
            "No se pudo cargar la página. Revisa conexión, permisos e índices de Asistencia.",
          );
        }
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [user, cursors, reload]);
  const download = async () => {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    setExportMessage("");
    try {
      const { exportAttendance } = await import("@/services/attendance-export");
      const count = await exportAttendance(user);
      setExportMessage(`${count} jornadas exportadas.`);
    } catch {
      setExportMessage("No se completó la exportación. Revisa la conexión y tus permisos.");
    } finally {
      exportLock.current = false;
      setExporting(false);
    }
  };
  return (
    <section aria-label="Registros de asistencia">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Registros de asistencia</h2>
        {canExportAttendance(user) && (
          <button className="btn-ghost" disabled={exporting} onClick={download}>
            {exporting ? "Preparando Excel…" : "Exportar Excel"}
          </button>
        )}
      </div>
      {exportMessage && (
        <p role="status" className="mb-3 text-sm">
          {exportMessage}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full whitespace-nowrap text-sm">
          <thead className="bg-muted">
            <tr>
              {[
                "Fecha",
                "Personal",
                "Ingreso",
                "Inicio break",
                "Fin break",
                "Salida",
                "Trabajado",
                "Tardanza",
                "Extra",
              ].map((text) => (
                <th key={text} className="th">
                  {text}
                </th>
              ))}
              {canExportAttendance(user) && <th className="th">Acción</th>}
            </tr>
          </thead>
          <tbody>
            {!busy &&
              rows.map((day) => {
                const c = attendanceCalculations(day);
                const canCorrect =
                  user.role === "admin" ||
                  (user.role === "jefe" &&
                    day.workerRole === "trabajador" &&
                    day.workerId !== user.id);
                return (
                  <tr key={day.id}>
                    <td className="td">
                      {fmtDate(day.date)}
                      {!c.complete && (
                        <span className="block text-xs text-muted-foreground">Incompleta</span>
                      )}
                      {c.pendingSchedule && (
                        <span className="block text-xs text-muted-foreground">Sin horario</span>
                      )}
                      {day.corrected && (
                        <span className="block text-xs text-muted-foreground">Corregida</span>
                      )}
                    </td>
                    <td className="td">
                      <span className="font-medium">{day.workerName}</span>
                      <span className="block text-xs text-muted-foreground">{day.username}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground">
                        {day.workerId}
                      </span>
                    </td>
                    {["entry", "breakStart", "breakEnd", "exit"].map((mark) => (
                      <td key={mark} className="td">
                        {attendanceTime(day.marks[mark as keyof typeof day.marks])}
                      </td>
                    ))}
                    <td className="td">{attendanceDuration(c.worked)}</td>
                    <td className="td">{c.late === null ? "—" : Number(c.late.toFixed(2))}</td>
                    <td
                      className="td"
                      title="Indicador interno; no genera horas extras ni limita su reconocimiento"
                    >
                      {attendanceDuration(c.extra)}
                    </td>
                    {canExportAttendance(user) && (
                      <td className="td">
                        {canCorrect && (
                          <button
                            className="btn-ghost px-2 py-1 text-xs"
                            onClick={() => setCorrect(day)}
                          >
                            Corregir
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
          </tbody>
        </table>
        {busy ? (
          <p role="status" className="p-4 text-sm">
            Cargando página…
          </p>
        ) : (
          !rows.length && (
            <p className="p-4 text-sm text-muted-foreground">No hay jornadas en esta página.</p>
          )
        )}
        <div className="flex items-center justify-between gap-3 border-t border-border p-3 text-sm">
          <span>Página {cursors.length + 1} · hasta 20 registros</span>
          <div className="flex gap-2">
            <button
              className="btn-ghost"
              disabled={busy || !cursors.length}
              onClick={() => setCursors((p) => p.slice(0, -1))}
            >
              Anterior
            </button>
            <button
              className="btn-ghost"
              disabled={busy || !more}
              onClick={() => {
                const last = rows.at(-1);
                if (last) setCursors((p) => [...p, { date: last.date, id: last.id }]);
              }}
            >
              Siguiente
            </button>
            <button className="btn-ghost" disabled={busy} onClick={() => setReload((v) => v + 1)}>
              Actualizar
            </button>
          </div>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Extra es un indicador interno independiente de las horas extras aprobadas. No genera
        solicitudes ni altera saldos. Las jornadas incompletas no muestran totales definitivos.
      </p>
      {correct && (
        <AttendanceCorrection
          day={correct}
          onClose={() => setCorrect(null)}
          onSaved={() => setReload((v) => v + 1)}
        />
      )}
    </section>
  );
}
