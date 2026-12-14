import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { AppShell, Empty } from "@/components/app/AppShell";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCurrentUser, useModuleData } from "@/services/store";
import OvertimeRecords from "@/modules/horas/OvertimeRecords";
const BalanceSummary = lazy(() => import("@/modules/horas/BalanceSummary"));
const Statistics = lazy(() => import("@/modules/horas/OvertimeStatistics"));
type View = "registros" | "saldos" | "estadisticas";
export const Route = createFileRoute("/horas")({
  validateSearch: (search: Record<string, unknown>): { view?: View | undefined } => ({
    view: ["registros", "saldos", "estadisticas"].includes(String(search["view"]))
      ? (search["view"] as View)
      : undefined,
  }),
  head: () => ({ meta: [{ title: "Horas extras — Sani Center" }] }),
  component: Horas,
});
function Horas() {
  const user = useCurrentUser();
  const { view = "registros" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const manager = user?.role === "jefe" || user?.role === "admin";
  const allowed = view !== "estadisticas" || manager;
  useModuleData(user && allowed ? "horas" : null);
  return (
    <AppShell title="Horas extras" subtitle="Registro, revisión y saldos de horas extras.">
      {allowed ? (
        <Tabs
          value={view}
          onValueChange={(value) => void navigate({ search: { view: value as View } })}
        >
          <TabsList
            aria-label="Secciones de horas extras"
            className="mb-4 flex h-auto w-fit flex-wrap justify-start"
          >
            <TabsTrigger value="registros">Registros</TabsTrigger>
            <TabsTrigger value="saldos">Saldos</TabsTrigger>
            {manager && <TabsTrigger value="estadisticas">Estadísticas</TabsTrigger>}
          </TabsList>
          <TabsContent value="registros">
            <OvertimeRecords />
          </TabsContent>
          <Suspense fallback={<p role="status">Cargando sección…</p>}>
            <TabsContent value="saldos">
              <BalanceSummary />
            </TabsContent>
            {manager && (
              <TabsContent value="estadisticas">
                <Statistics />
              </TabsContent>
            )}
          </Suspense>
        </Tabs>
      ) : (
        <Empty text="No tienes acceso a esta sección con tu rol actual." />
      )}
    </AppShell>
  );
}
