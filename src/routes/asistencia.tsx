import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { AppShell } from "@/components/app/AppShell";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { attendanceEnabled, useCurrentUser, useModuleData } from "@/services/store";
import { canMarkAttendance } from "@/services/attendance-permissions";
const Clock = lazy(() => import("@/components/attendance/AttendanceClock"));
const Records = lazy(() => import("@/components/attendance/AttendanceTable"));
const Schedules = lazy(() => import("@/components/attendance/ScheduleManager"));
type View = "marcacion" | "registros" | "horarios";
export const Route = createFileRoute("/asistencia")({
  validateSearch: (search: Record<string, unknown>): { view?: View | undefined } => ({
    view: ["marcacion", "registros", "horarios"].includes(String(search["view"]))
      ? (search["view"] as View)
      : undefined,
  }),
  head: () => ({ meta: [{ title: "Asistencia — Sani Center" }] }),
  component: Asistencia,
});
function Asistencia() {
  const user = useCurrentUser();
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  const view = search.view ?? (user?.role === "admin" ? "registros" : "marcacion");
  useModuleData(
    attendanceEnabled && view === "horarios" && user && user.role !== "trabajador"
      ? "attendanceSchedules"
      : null,
  );
  return (
    <AppShell title="Asistencia" subtitle="Marcación, registros y horarios laborales.">
      {!attendanceEnabled ? (
        <p className="card p-5">
          Asistencia está implementada y pendiente de activación autorizada de reglas, índices y
          backend. No se realizan consultas ni marcaciones de asistencia en este entorno.
        </p>
      ) : (
        <Tabs
          value={view}
          onValueChange={(value) => void navigate({ search: { view: value as View } })}
        >
          <TabsList
            aria-label="Secciones de asistencia"
            className="mb-4 flex h-auto w-fit flex-wrap"
          >
            <TabsTrigger value="marcacion">Marcación</TabsTrigger>
            <TabsTrigger value="registros">Registros</TabsTrigger>
            <TabsTrigger value="horarios">Horarios</TabsTrigger>
          </TabsList>
          {user && (
            <Suspense fallback={<p role="status">Cargando asistencia…</p>}>
              <TabsContent value="marcacion">
                {canMarkAttendance(user) ? (
                  <Clock key={user.id} />
                ) : (
                  <p className="card p-5">
                    Tu perfil administrativo consulta y gestiona la asistencia desde Registros y
                    Horarios.
                  </p>
                )}
              </TabsContent>
              <TabsContent value="registros">
                <Records key={user.id} />
              </TabsContent>
              <TabsContent value="horarios">
                <Schedules key={user.id} />
              </TabsContent>
            </Suspense>
          )}
        </Tabs>
      )}
    </AppShell>
  );
}
