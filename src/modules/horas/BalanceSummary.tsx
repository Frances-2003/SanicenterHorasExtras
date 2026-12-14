import { CalendarCheck, CheckCircle2, History, Hourglass, TrendingUp, Wallet } from "lucide-react";
import { useState } from "react";

import { Stat } from "@/components/app/ui";
import { useCurrentUser, useStore } from "@/services/store";
import { balanceOf, monthlyMovementsOf } from "@/services/ledger";
import { fmtMin, fmtMonth } from "@/lib/time";

export default function BalanceSummary() {
  const user = useCurrentUser();
  const { users, overtime, comps } = useStore();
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

  const isWorker = user?.role === "trabajador";
  const workers = users.filter(
    (u) =>
      (u.role === "trabajador" || u.role === "jefe") &&
      (isWorker ? u.id === user?.id : !worker || u.id === worker),
  );

  // Separate monthly movements from historical balance
  const rows = workers.map((w) => ({
    w,
    m: monthlyMovementsOf(w.id, overtime, comps, month),
    all: balanceOf(w.id, overtime, comps),
  }));

  const totMonth = rows.reduce(
    (s, r) => ({
      acc: s.acc + r.m.accumulated,
      ap: s.ap + r.m.approved,
      res: s.res + r.m.reserved,
    }),
    { acc: 0, ap: 0, res: 0 },
  );

  const totHistorical = rows.reduce(
    (s, r) => ({
      acc: s.acc + r.all.accumulated,
      ap: s.ap + r.all.approved,
      res: s.res + r.all.reserved,
      av: s.av + r.all.available,
    }),
    { acc: 0, ap: 0, res: 0, av: 0 },
  );

  return (
    <>
      <h2 className="mb-4 text-lg font-semibold">Saldos y movimientos</h2>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <label className="field-label">Mes a consultar</label>
          <input
            type="month"
            className="field"
            value={month}
            onChange={(e) => {
              if (e.target.value) {
                setMonth(e.target.value);
              }
            }}
          />
        </div>
        {!isWorker && (
          <div>
            <label className="field-label">Filtrar por trabajador</label>
            <select className="field" value={worker} onChange={(e) => setWorker(e.target.value)}>
              <option value="">Todo el equipo</option>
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
      </div>

      {/* Indicadores separados: Movimientos del mes vs Saldos históricos */}
      <div className="mb-6 space-y-4">
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <TrendingUp className="h-3.5 w-3.5 text-primary" />
            Movimientos del mes ({fmtMonth(month)})
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat
              label="Horas extras realizadas en el mes"
              value={fmtMin(totMonth.acc)}
              icon={CalendarCheck}
            />
            <Stat
              label="Compensadas aprobadas en el mes"
              value={fmtMin(totMonth.ap)}
              icon={CheckCircle2}
            />
            <Stat
              label="Compensaciones pendientes en el mes"
              value={fmtMin(totMonth.res)}
              icon={Hourglass}
            />
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <History className="h-3.5 w-3.5 text-primary" />
            Balance acumulado histórico (conserva saldos de meses anteriores)
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Total horas extras acumuladas"
              value={fmtMin(totHistorical.acc)}
              icon={CalendarCheck}
            />
            <Stat
              label="Total compensadas aprobadas"
              value={fmtMin(totHistorical.ap)}
              icon={CheckCircle2}
            />
            <Stat
              label="Total reservadas (pendientes)"
              value={fmtMin(totHistorical.res)}
              icon={Hourglass}
            />
            <Stat
              label="Saldo disponible actual"
              value={fmtMin(totHistorical.av)}
              icon={Wallet}
              tone="primary"
            />
          </div>
        </div>
      </div>

      <div className="grid gap-6">
        <div className="card overflow-x-auto">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-semibold">Detalle de horas y saldos por trabajador</h2>
            <p className="text-xs text-muted-foreground">
              Movimientos correspondientes a {fmtMonth(month)} y saldo acumulado total disponible a
              la fecha.
            </p>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="th">Trabajador</th>
                <th className="th">HE del mes</th>
                <th className="th">Comp. mes</th>
                <th className="th">Pend. mes</th>
                <th className="th">Total histórico</th>
                <th className="th">Saldo disponible</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ w, m: mov, all: hist }) => (
                <tr key={w.id}>
                  <td className="td font-medium">
                    {w.name}
                    <div className="text-xs text-muted-foreground">{w.area}</div>
                  </td>
                  <td className="td">{fmtMin(mov.accumulated)}</td>
                  <td className="td">{fmtMin(mov.approved)}</td>
                  <td className="td">{fmtMin(mov.reserved)}</td>
                  <td className="td font-medium text-muted-foreground">
                    {fmtMin(hist.accumulated)}
                  </td>
                  <td className="td font-bold text-primary">{fmtMin(hist.available)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            * El saldo disponible actual incluye todas las horas acumuladas históricas menos
            compensaciones aprobadas y reservadas.
          </p>
        </div>
      </div>
    </>
  );
}
