import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { attendanceMutation } from "@/services/store";
import { SHIFTS } from "@/services/attendance-calculations";
import {
  MARK_LABELS,
  MARKS,
  type AttendanceDay,
  type AttendanceMark,
  type ShiftId,
} from "@/types/attendance";
export function AttendanceCorrection({
  day,
  onClose,
  onSaved,
}: {
  day: AttendanceDay;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [field, setField] = useState<AttendanceMark | "schedule">("entry"),
    [value, setValue] = useState(""),
    [note, setNote] = useState(""),
    [shift, setShift] = useState<ShiftId>("turno1");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const base = { workerId: day.workerId, date: day.date, expectedVersion: day.version, note };
      const result = await attendanceMutation(
        field === "schedule"
          ? { ...base, action: "attendance.scheduleDay", shiftId: shift }
          : {
              ...base,
              action: "attendance.correct",
              mark: field,
              value: new Date(`${value}:00-05:00`).toISOString(),
            },
      );
      if (result.ok) {
        onSaved();
        onClose();
      } else setError(result.error);
    } catch {
      setError("Selecciona una fecha y hora válidas.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Corregir asistencia</DialogTitle>
          <DialogDescription>
            {day.workerName} · {day.username} · {day.date}. Se conservarán el valor anterior y el
            motivo en auditoría.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="field-label" htmlFor="correction-field">
              Marcación a corregir
            </label>
            <select
              id="correction-field"
              className="field"
              value={field}
              onChange={(e) => setField(e.target.value as typeof field)}
            >
              {MARKS.map((mark) => (
                <option key={mark} value={mark}>
                  {MARK_LABELS[mark]}
                </option>
              ))}
              <option value="schedule">Horario de esta jornada</option>
            </select>
          </div>
          {field === "schedule" ? (
            <div>
              <label className="field-label" htmlFor="correction-shift">
                Horario regularizado
              </label>
              <select
                id="correction-shift"
                className="field"
                value={shift}
                onChange={(e) => setShift(e.target.value as ShiftId)}
              >
                {Object.values(SHIFTS).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.start} – {s.end})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="field-label" htmlFor="correction-value">
                Nueva fecha y hora (Perú)
              </label>
              <input
                id="correction-value"
                type="datetime-local"
                className="field"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Valor original:{" "}
                {day.marks[field]
                  ? new Date(Date.parse(day.marks[field]!) - 5 * 3600000)
                      .toISOString()
                      .slice(0, 16)
                      .replace("T", " ")
                  : "Sin marcación"}
              </p>
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="correction-note">
              Motivo obligatorio
            </label>
            <textarea
              id="correction-note"
              className="field"
              required
              minLength={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? "Guardando…" : "Guardar corrección"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
