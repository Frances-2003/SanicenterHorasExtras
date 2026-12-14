import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  role: "trabajador",
  view: undefined as string | undefined,
  demand: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => ({ view: mock.view }),
    useNavigate: () => mock.navigate,
  }),
}));
vi.mock("@/services/store", () => ({
  useCurrentUser: () => ({ id: "actor", role: mock.role, active: true }),
  useModuleData: mock.demand,
}));
vi.mock("@/components/app/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Empty: ({ text }: { text: string }) => <p>{text}</p>,
}));
vi.mock("@/modules/horas/OvertimeRecords", () => ({ default: () => <p>Registros HE</p> }));
vi.mock("@/modules/horas/BalanceSummary", () => ({ default: () => <p>Saldos HE</p> }));
vi.mock("@/modules/horas/OvertimeStatistics", () => ({
  default: () => <p>Estadísticas autorizadas</p>,
}));
vi.mock("@/modules/compensaciones/PersonalCompensations", () => ({
  default: () => <p>CP propias</p>,
}));
vi.mock("@/modules/compensaciones/TeamCompensations", () => ({
  default: () => <p>CP del equipo</p>,
}));
vi.mock("@/modules/compensaciones/RestCalendar", () => ({
  default: () => <p>Calendario compartido</p>,
}));
import { Route as HoursRoute } from "@/routes/horas";
import { Route as CompRoute } from "@/routes/compensaciones";
const Hours = HoursRoute.options.component as () => React.ReactNode;
const Comps = CompRoute.options.component as () => React.ReactNode;
beforeEach(() => {
  mock.role = "trabajador";
  mock.view = undefined;
  mock.demand.mockClear();
});
afterEach(cleanup);
it("workers get records and balances, without team statistics", () => {
  render(<Hours />);
  expect(screen.getByRole("tab", { name: "Registros" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "Saldos" })).toBeVisible();
  expect(screen.queryByRole("tab", { name: "Estadísticas" })).not.toBeInTheDocument();
  expect(mock.demand).toHaveBeenLastCalledWith("horas");
});
it("a direct statistics URL does not acquire data for a worker", () => {
  mock.view = "estadisticas";
  render(<Hours />);
  expect(screen.getByText(/No tienes acceso/)).toBeVisible();
  expect(mock.demand).toHaveBeenLastCalledWith(null);
});
it("a direct team URL does not acquire data for a worker", () => {
  mock.view = "equipo";
  render(<Comps />);
  expect(screen.getByText(/No tienes acceso/)).toBeVisible();
  expect(mock.demand).toHaveBeenLastCalledWith(null);
});
it("bosses keep personal requests, team review and calendar", async () => {
  mock.role = "jefe";
  render(<Comps />);
  expect(screen.getByRole("tab", { name: "Mis compensaciones" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "Equipo" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "Calendario" })).toBeVisible();
  expect(await screen.findByText("CP propias")).toBeVisible();
  expect(mock.demand).toHaveBeenLastCalledWith("compensaciones");
});
it("administrators default to team review, without a new self-request permission", async () => {
  mock.role = "admin";
  render(<Comps />);
  expect(screen.queryByRole("tab", { name: "Mis compensaciones" })).not.toBeInTheDocument();
  expect(await screen.findByText("CP del equipo")).toBeVisible();
  expect(mock.demand).toHaveBeenLastCalledWith("equipo");
});
it("the calendar requests only its projection", async () => {
  mock.view = "calendario";
  render(<Comps />);
  expect(await screen.findByText("Calendario compartido")).toBeVisible();
  expect(mock.demand).toHaveBeenLastCalledWith("calendario");
});
