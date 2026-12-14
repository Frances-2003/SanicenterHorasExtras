import { useState } from "react";
import { overlaps } from "@/services/workflow-time";
import { Empty } from "@/components/app/AppShell";
import { StatusBadge } from "@/components/app/ui";
import { useStore } from "@/services/store";
import { fmtDate, fmtMin, fmtMonth } from "@/lib/time";
const DOW = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
export default function RestCalendar() {
  const { calendar } = useStore();
  const [month, setMonth] = useState(
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      timeZone: "America/Lima",
    })
      .format(new Date())
      .slice(0, 7),
  );
  const [worker, setWorker] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const workers = [...new Map(calendar.map((c) => [c.workerId, c.workerName])).entries()];
  const onDay = (c: { date: string; start: string; end: string }, date: string) =>
    overlaps(c, { date, start: "00:00", end: "00:00" });
  const monthComps = calendar.filter(
    (c) =>
      (c.date.startsWith(month) || onDay(c, `${month}-01`)) && (!worker || c.workerId === worker),
  );

  const [y = 2026, m = 1] = month.split("-").map(Number);
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  const cells = [
    ...Array(first).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  const dayComps = day ? monthComps.filter((c) => onDay(c, day)) : [];
  const dotColor = {
    pendiente: "bg-warning",
    aprobada: "bg-primary",
    rechazada: "bg-destructive",
    cancelacion_pendiente: "bg-warning",
    efectuada: "bg-primary",
  } as const;

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <div>
          <label className="field-label" htmlFor="calendar-month">
            Mes a consultar
          </label>
          <input
            id="calendar-month"
            type="month"
            className="field"
            value={month}
            onChange={(e) => {
              if (e.target.value) {
                setMonth(e.target.value);
                setDay(null);
              }
            }}
          />
        </div>
        <div>
          <label className="field-label" htmlFor="calendar-worker">
            Descansos de
          </label>
          <select
            id="calendar-worker"
            className="field"
            value={worker}
            onChange={(e) => setWorker(e.target.value)}
          >
            <option value="">Todos los descansos autorizados</option>
            {workers.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="card max-w-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Calendario de compensaciones</h2>
          <span className="text-xs font-medium text-muted-foreground">{fmtMonth(month)}</span>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {DOW.map((d) => (
            <div key={d} className="py-1 font-medium text-muted-foreground">
              {d}
            </div>
          ))}
          {cells.map((d, i) => {
            if (!d) return <div key={i} />;
            const list = monthComps.filter((c) => onDay(c, d));
            return (
              <button
                key={d}
                type="button"
                onClick={() => setDay(d)}
                className={`flex aspect-square flex-col items-center justify-center rounded-lg transition ${
                  day === d
                    ? "bg-primary text-primary-foreground font-bold shadow-sm"
                    : list.length
                      ? "bg-secondary font-semibold text-secondary-foreground hover:bg-secondary/70"
                      : "hover:bg-muted"
                }`}
              >
                {+d.slice(8)}
                {list.length > 0 && (
                  <span className="mt-0.5 flex gap-0.5">
                    {list.slice(0, 3).map((c) => (
                      <span
                        key={c.id}
                        className={`h-1.5 w-1.5 rounded-full ${dotColor[c.status]}`}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 border-t border-border pt-3">
          {!day ? (
            <p className="text-xs text-muted-foreground">
              Selecciona una fecha del calendario para ver el detalle.
            </p>
          ) : dayComps.length === 0 ? (
            <Empty text={`Sin descansos compensatorios programados para el ${fmtDate(day)}.`} />
          ) : (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">
                Compensaciones para el {fmtDate(day)} ({dayComps.length}):
              </div>
              {dayComps.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-border bg-card p-3 text-sm shadow-2xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">{c.workerName}</span>
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono">{c.code}</span>
                    <span>•</span>
                    <span>
                      {c.start} – {c.end}
                    </span>
                    <span>•</span>
                    <span className="font-semibold text-foreground">{fmtMin(c.minutes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
