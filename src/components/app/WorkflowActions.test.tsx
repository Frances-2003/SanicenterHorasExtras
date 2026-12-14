import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Compensation, User } from "@/types";
const mock = vi.hoisted(() => ({
  now: 0 as number | null,
  actor: {} as User,
  users: [] as User[],
  action: vi.fn(),
}));
vi.mock("@/services/workflow-clock", () => ({
  useWorkflowClock: () => mock.now,
  workflowClockUncertainty: () => 0,
}));
vi.mock("@/services/store", () => ({
  useCurrentUser: () => mock.actor,
  useStore: () => ({ users: mock.users }),
  confirmRest: mock.action,
  markRestNotTaken: mock.action,
  requestCancellation: mock.action,
  reviewCancellation: mock.action,
  reviewCompensation: mock.action,
  reviewOvertime: mock.action,
  voidOvertime: mock.action,
}));
import { WorkflowActions } from "./WorkflowActions";
const worker: User = {
  id: "w",
  name: "Worker",
  role: "trabajador",
  area: "Inventario",
  active: true,
};
const boss: User = { ...worker, id: "boss", role: "jefe" };
const comp: Compensation = {
  id: "cp",
  code: "CP-000001",
  workerId: "w",
  area: "Inventario",
  date: "2026-11-07",
  start: "09:00",
  end: "12:00",
  minutes: 180,
  reason: "Descanso",
  allocations: [],
  status: "aprobada",
  createdAt: "2026-11-01",
};
beforeEach(() => {
  mock.actor = boss;
  mock.users = [worker, boss];
  mock.now = Date.parse("2026-11-07T13:59:59Z");
  mock.action.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("shows annulment before start and neither outcome while in progress", () => {
  const view = render(<WorkflowActions record={comp} manager />);
  expect(screen.getByRole("button", { name: "Anular compensación" })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Confirmar descanso realizado" }),
  ).not.toBeInTheDocument();
  mock.now = Date.parse("2026-11-07T14:00:00Z");
  view.rerender(<WorkflowActions record={comp} manager />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText(/Descanso en curso/)).toBeInTheDocument();
});
it("shows manual outcomes after end and requires a note for not taken", async () => {
  mock.now = Date.parse("2026-11-07T17:00:00Z");
  render(<WorkflowActions record={comp} manager />);
  expect(screen.getByRole("button", { name: "Confirmar descanso realizado" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Descanso no realizado" }));
  expect(screen.getByRole("button", { name: "Confirmar" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Se trabajó por emergencia" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
  await vi.waitFor(() =>
    expect(mock.action).toHaveBeenCalledWith("cp", "Se trabajó por emergencia"),
  );
});
it("does not offer manager actions to workers, foreign areas or when the server clock is unknown", () => {
  mock.actor = worker;
  const view = render(<WorkflowActions record={comp} manager={false} owner />);
  expect(screen.getByRole("button", { name: "Solicitar anulación" })).toBeInTheDocument();
  mock.actor = { ...boss, area: "Ventas" };
  view.rerender(<WorkflowActions record={comp} manager />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  mock.actor = boss;
  mock.now = null;
  view.rerender(<WorkflowActions record={comp} manager />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
it("resolves expired pending cancellation explicitly and keeps terminal states immutable", () => {
  mock.now = Date.parse("2026-11-07T17:00:00Z");
  const view = render(
    <WorkflowActions record={{ ...comp, status: "cancelacion_pendiente" }} manager />,
  );
  expect(screen.getByRole("button", { name: "Denegar anulación" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Descanso no realizado" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Autorizar anulación" })).not.toBeInTheDocument();
  for (const status of ["no_realizada", "efectuada", "anulada"] as const) {
    view.rerender(<WorkflowActions record={{ ...comp, status }} manager />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  }
});
