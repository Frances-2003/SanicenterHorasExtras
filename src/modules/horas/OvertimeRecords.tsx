import { Plus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Empty } from "@/components/app/AppShell";
import { Pager, StatusBadge, paginate } from "@/components/app/ui";
import { addOvertimeFirestore, useCurrentUser, useStore } from "@/services/store";
import { availableByOvertime } from "@/services/ledger";
import { diffMinutes, fmtDate, fmtMin, HOUR_OPTIONS, isWholeHours } from "@/lib/time";
import { WorkflowActions } from "@/components/app/WorkflowActions";
import { canRegisterOvertime } from "@/services/auth";
import { reportWorkflowTiming } from "@/services/workflow-performance";
import { matchesOvertimeCode } from "@/services/overtime-view";

const REASONS = [
  "Inventario general",
  "Cierre de reportes",
  "Validación de stock",
  "Recepción de mercadería",
  "Atención extraordinaria",
];

export default function Horas() {
  const user = useCurrentUser();
  const { overtime, comps, users } = useStore();
  const isWorker = user?.role === "trabajador";
  const isManager = user?.role === "jefe" || user?.role === "admin";
  const [scope, setScope] = useState<"personal" | "equipo">("personal");
  const isPersonal = isWorker || (user?.role === "jefe" && scope === "personal");
  const [form, setForm] = useState({ date: "", start: "18:00", end: "20:00", reason: "" });
  const [f, setF] = useState({ date: "", code: "", worker: "" });
  const [page, setPage] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [paint, setPaint] = useState<{ id: string; started: number; responded: number } | null>(
    null,
  );
  const minutes = diffMinutes(form.start, form.end);
  const crossesMidnight = form.start && form.end && form.end <= form.start;

  const ordered = useMemo(
    () =>
      [...overtime].sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code)),
    [overtime],
  );
  const remaining = useMemo(() => availableByOvertime(overtime, comps), [overtime, comps]);
  const rows = useMemo(
    () =>
      ordered
        .filter((o) =>
          isPersonal ? o.workerId === user?.id : !f.worker || o.workerId === f.worker,
        )
        .filter((o) => (!f.date || o.date === f.date) && matchesOvertimeCode(o.code, f.code)),
    [ordered, f, isPersonal, user],
  );
  useEffect(() => {
    if (!paint) return;
    const visible = paginate(rows, page, 10).some((row) => row.id === paint.id);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        reportWorkflowTiming({
          action: "addOvertime",
          visibility: visible ? "visible" : "filtered-or-other-page",
          ...(visible
            ? {
                visualAfterResponseMs: performance.now() - paint.responded,
                submitToVisibleMs: performance.now() - paint.started,
              }
            : {}),
        });
        setPaint(null);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [paint, rows, page]);

  if (!user) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    const started = performance.now();

    if (!form.date) {
      toast.error("Selecciona la fecha de realización de las horas extras.");
      return;
    }
    if (!isWholeHours(minutes)) {
      toast.error("Selecciona una duración en horas completas, con un mínimo de 1 hora.");
      return;
    }
    if (!form.reason.trim()) {
      toast.error("El motivo de las horas extras es obligatorio.");
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    try {
      const r = await addOvertimeFirestore({ workerId: user.id, ...form });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.id) setPaint({ id: r.id, started, responded: performance.now() });
      toast.success(
        `Solicitud enviada para aprobación${r.record ? ` ${r.record.code}` : ""}: ${fmtMin(minutes)}`,
      );
      setForm({ ...form, date: "", reason: "" });
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? "—";

  return (
    <>
      <h2 className="mb-4 text-lg font-semibold">
        {isPersonal ? "Mis horas extras" : "Horas extras del equipo"}
      </h2>
      {user.role === "jefe" && (
        <div className="mb-5 flex gap-2" role="group" aria-label="Ámbito de horas extras">
          {(["personal", "equipo"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              className={scope === value ? "btn-primary" : "btn-ghost"}
              onClick={() => {
                setScope(value);
                setF({ date: "", code: "", worker: "" });
                setPage(1);
              }}
            >
              {value === "personal" ? "Mis horas extras" : "Horas extras del equipo"}
            </button>
          ))}
        </div>
      )}
      {canRegisterOvertime(user) && isPersonal && (
        <form onSubmit={submit} className="card mb-6 grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="field-label">Código</label>
            <input className="field bg-muted font-mono" value="Se asigna al guardar" readOnly />
          </div>
          <div>
            <label className="field-label">Trabajador</label>
            <input className="field bg-muted" value={user.name} readOnly />
          </div>
          <div>
            <label className="field-label">Fecha de realización</label>
            <input
              type="date"
              aria-label="Fecha de realización"
              required
              className="field"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Hora de inicio</label>
            <select
              aria-label="Hora de inicio"
              required
              className="field"
              value={form.start}
              onChange={(e) => setForm({ ...form, start: e.target.value })}
            >
              {HOUR_OPTIONS.map((hour) => (
                <option key={hour} value={hour}>
                  {hour}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Hora de fin</label>
            <select
              aria-label="Hora de fin"
              required
              className="field"
              value={form.end}
              onChange={(e) => setForm({ ...form, end: e.target.value })}
            >
              {HOUR_OPTIONS.map((hour) => (
                <option key={hour} value={hour}>
                  {hour}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Duración calculada</label>
            <div className="field border-primary/30 bg-secondary font-semibold text-primary">
              {fmtMin(minutes)}
              {crossesMidnight && (
                <span className="ml-1 text-xs font-normal text-muted-foreground">(+1 día)</span>
              )}
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-5">
            <label className="field-label">Motivo obligatorio *</label>
            <input
              list="reasons"
              aria-label="Motivo de las horas extras"
              required
              className="field"
              placeholder="Ej. Inventario general, validación de stock..."
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
            />
            <datalist id="reasons">
              {REASONS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={isSubmitting || !isWholeHours(minutes)}
              className="btn-primary w-full disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {isSubmitting ? "Enviando..." : "Solicitar aprobación"}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          {!isPersonal && (
            <div>
              <label className="field-label">Trabajador</label>
              <select
                className="field"
                value={f.worker}
                onChange={(e) => {
                  setF({ ...f, worker: e.target.value });
                  setPage(1);
                }}
              >
                <option value="">Todos los trabajadores</option>
                {users
                  .filter((u) => u.role === "trabajador" || u.role === "jefe")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="overtime-filter-date" className="field-label">
              Fecha
            </label>
            <input
              id="overtime-filter-date"
              type="date"
              className="field"
              value={f.date}
              onChange={(e) => {
                setF({ ...f, date: e.target.value });
                setPage(1);
              }}
            />
          </div>
          <div className="relative">
            <label htmlFor="overtime-filter-code" className="field-label">
              Código
            </label>
            <Search className="absolute bottom-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <input
              id="overtime-filter-code"
              className="field pl-8 font-mono"
              placeholder="HE-000001"
              value={f.code}
              onChange={(e) => {
                setF({ ...f, code: e.target.value });
                setPage(1);
              }}
            />
          </div>
          {(f.date || f.code || f.worker) && (
            <button
              className="btn-ghost"
              onClick={() => {
                setF({ date: "", code: "", worker: "" });
                setPage(1);
              }}
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="p-4">
            <Empty text="No hay registros de horas extras que coincidan con los filtros." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="th">Código</th>
                  {!isPersonal && <th className="th">Trabajador</th>}
                  <th className="th">Fecha</th>
                  <th className="th">Horario</th>
                  <th className="th">Duración</th>
                  <th className="th">Saldo restante</th>
                  <th className="th">Motivo</th>
                  <th className="th">Estado</th>
                  {isManager && <th className="th">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {paginate(rows, page, 10).map((o) => (
                  <tr
                    key={o.id}
                    data-overtime-id={o.id}
                    className={o.status === "anulada" ? "text-muted-foreground opacity-60" : ""}
                  >
                    <td className="td font-mono text-xs">{o.code}</td>
                    {!isPersonal && <td className="td font-medium">{nameOf(o.workerId)}</td>}
                    <td className="td">{fmtDate(o.date)}</td>
                    <td className="td whitespace-nowrap">
                      {o.start} – {o.end}
                    </td>
                    <td className="td font-medium">{fmtMin(o.minutes)}</td>
                    <td className="td font-semibold text-primary">
                      {fmtMin(remaining.get(o.id) || 0)}
                    </td>
                    <td className="td">
                      {o.reason}
                      {o.voidReason && (
                        <div className="mt-0.5 text-xs text-destructive">
                          Motivo anulación: {o.voidReason}
                        </div>
                      )}
                    </td>
                    <td className="td">
                      <StatusBadge status={o.status} />
                      {o.reviewNote && (
                        <div className="text-xs text-muted-foreground">{o.reviewNote}</div>
                      )}
                    </td>
                    {isManager && (
                      <td className="td">
                        <WorkflowActions record={o} manager overtime />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} total={rows.length} size={10} onChange={setPage} />
      </div>
    </>
  );
}
