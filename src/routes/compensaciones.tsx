import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { AppShell, Empty } from "@/components/app/AppShell";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCurrentUser, useModuleData } from "@/services/store";
const Personal = lazy(() => import("@/modules/compensaciones/PersonalCompensations"));
const Team = lazy(() => import("@/modules/compensaciones/TeamCompensations"));
const Calendar = lazy(() => import("@/modules/compensaciones/RestCalendar"));
type View = "personal" | "equipo" | "calendario";
export const Route = createFileRoute("/compensaciones")({
  validateSearch: (search: Record<string, unknown>): { view?: View | undefined } => ({
    view: ["personal", "equipo", "calendario"].includes(String(search["view"]))
      ? (search["view"] as View)
      : undefined,
  }),
  head: () => ({ meta: [{ title: "Compensaciones — Sani Center" }] }),
  component: Compensaciones,
});
function Compensaciones() {
  const user = useCurrentUser();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const manager = user?.role === "jefe" || user?.role === "admin";
  const personal = user?.role === "trabajador" || user?.role === "jefe";
  const view = search["view"] ?? (user?.role === "admin" ? "equipo" : "personal");
  const allowed = view === "equipo" ? manager : view === "personal" ? personal : true;
  useModuleData(
    user && allowed
      ? view === "calendario"
        ? "calendario"
        : view === "equipo"
          ? "equipo"
          : "compensaciones"
      : null,
  );
  return (
    <AppShell title="Compensaciones" subtitle="Solicitudes, gestión y calendario de descansos.">
      {allowed ? (
        <Tabs
          value={view}
          onValueChange={(value) => void navigate({ search: { view: value as View } })}
        >
          <TabsList
            aria-label="Secciones de compensaciones"
            className="mb-4 flex h-auto w-fit flex-wrap justify-start"
          >
            {personal && <TabsTrigger value="personal">Mis compensaciones</TabsTrigger>}
            {manager && <TabsTrigger value="equipo">Equipo</TabsTrigger>}
            <TabsTrigger value="calendario">Calendario</TabsTrigger>
          </TabsList>
          <Suspense fallback={<p role="status">Cargando sección…</p>}>
            {personal && (
              <TabsContent value="personal">
                <Personal />
              </TabsContent>
            )}
            {manager && (
              <TabsContent value="equipo">
                <Team />
              </TabsContent>
            )}
            <TabsContent value="calendario">
              <Calendar />
            </TabsContent>
          </Suspense>
        </Tabs>
      ) : (
        <Empty text="No tienes acceso a esta sección con tu rol actual." />
      )}
    </AppShell>
  );
}
