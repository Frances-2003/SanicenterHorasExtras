import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Overtime } from "@/types";
const mock = vi.hoisted(() => ({
  save: vi.fn(),
  worker: { id: "worker", name: "Worker", active: true, role: "trabajador", area: "Inventario" },
  records: [] as Overtime[],
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("@/services/store", () => ({
  useCurrentUser: () => mock.worker,
  useStore: () => ({ overtime: mock.records, comps: [], users: [mock.worker] }),
  addOvertimeFirestore: mock.save,
}));
vi.mock("@/components/app/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Empty: ({ text }: { text: string }) => <p>{text}</p>,
}));
vi.mock("@/components/app/WorkflowActions", () => ({ WorkflowActions: () => null }));
import Page from "@/modules/horas/OvertimeRecords";
const record: Overtime = {
  id: "new",
  code: "HE-000099",
  workerId: "worker",
  date: "2026-11-15",
  start: "18:00",
  end: "19:00",
  minutes: 60,
  reason: "Nuevo trabajo",
  status: "pendiente",
  createdAt: "2026-11-15",
  version: 1,
};
beforeEach(() => {
  mock.records = [];
  mock.save.mockReset();
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) =>
    window.setTimeout(() => fn(performance.now()), 1),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function fill() {
  fireEvent.change(screen.getByLabelText("Fecha de realización"), {
    target: { value: record.date },
  });
  fireEvent.change(screen.getByLabelText("Motivo de las horas extras"), {
    target: { value: record.reason },
  });
}
it("blocks double submit, waits for confirmation and preserves the code filter when inserting the result", async () => {
  let finish!: (v: unknown) => void;
  mock.save.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = (value) => {
          mock.records = [record];
          resolve(value);
        };
      }),
  );
  render(<Page />);
  fill();
  const filter = screen.getByPlaceholderText("HE-000001");
  fireEvent.change(filter, { target: { value: record.code } });
  const form = screen.getByRole("button", { name: "Solicitar aprobación" }).closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(mock.save).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("cell", { name: record.code })).not.toBeInTheDocument();
  await act(async () => {
    finish({ ok: true, id: record.id, record });
  });
  expect(await screen.findByRole("cell", { name: record.code })).toBeInTheDocument();
  expect(filter).toHaveValue(record.code);
});
it("does not reset pagination or force a new row through the current view", async () => {
  mock.records = Array.from({ length: 12 }, (_, i) => ({
    ...record,
    id: `old-${i}`,
    date: "2026-01-01",
    code: `HE-${String(i + 1).padStart(6, "0")}`,
  }));
  mock.save.mockImplementation(async () => {
    mock.records = [record, ...mock.records];
    return { ok: true, id: record.id, record };
  });
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
  fill();
  fireEvent.submit(screen.getByRole("button", { name: "Solicitar aprobación" }).closest("form")!);
  await screen.findByRole("button", { name: "Solicitar aprobación" });
  expect(screen.queryByRole("cell", { name: record.code })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Anterior" })).toBeEnabled();
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("row").length).toBeGreaterThan(1);
});
it("keeps failed submissions out of the table", async () => {
  mock.save.mockResolvedValue({ ok: false, error: "Error controlado" });
  render(<Page />);
  fill();
  fireEvent.submit(screen.getByRole("button", { name: "Solicitar aprobación" }).closest("form")!);
  await vi.waitFor(() => expect(mock.save).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("cell", { name: record.code })).not.toBeInTheDocument();
});
it("combines date and unpadded case-insensitive code filters, and has no month filter", () => {
  mock.records = [
    record,
    { ...record, id: "other", date: "2026-11-16" },
    { ...record, id: "unrelated", code: "HE-000100" },
  ];
  const view = render(<Page />);
  expect(view.container.querySelector('input[type="month"]')).toBeNull();
  fireEvent.change(screen.getByLabelText("Código"), { target: { value: "he-99" } });
  expect(screen.getAllByRole("cell", { name: record.code })).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Fecha", { exact: true }), {
    target: { value: record.date },
  });
  expect(screen.getAllByRole("cell", { name: record.code })).toHaveLength(1);
  expect(screen.queryByRole("cell", { name: "HE-000100" })).not.toBeInTheDocument();
});
