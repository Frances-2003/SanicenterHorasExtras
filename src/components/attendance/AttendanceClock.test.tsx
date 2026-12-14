import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AttendanceDay } from "@/types/attendance";
const mock = vi.hoisted(() => ({
  now: Date.parse("2026-12-13T09:00:00-05:00"),
  day: null as AttendanceDay | null,
  listenDay: vi.fn(),
  listenSchedule: vi.fn(),
  save: vi.fn(),
  stopDay: vi.fn(),
  stopSchedule: vi.fn(),
}));
vi.mock("@/services/workflow-clock", () => ({ useWorkflowClock: () => mock.now }));
vi.mock("@/services/store", () => ({
  useCurrentUser: () => ({ id: "worker", name: "Worker", role: "trabajador" }),
  listenAttendanceDay: mock.listenDay,
  listenAssignedSchedule: mock.listenSchedule,
  attendanceMutation: mock.save,
}));
import AttendanceClock from "./AttendanceClock";
const day: AttendanceDay = {
  id: "d",
  workerId: "worker",
  workerName: "Worker",
  username: "WORKER",
  area: "Inventario",
  workerRole: "trabajador",
  date: "2026-12-13",
  marks: { entry: "2026-12-13T09:00:00-05:00" },
  schedule: null,
  version: 1,
  corrected: false,
  correctionReason: null,
  createdAt: "2026-12-13",
  updatedAt: "2026-12-13",
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.now = Date.parse("2026-12-13T09:00:00-05:00");
  mock.day = null;
  mock.listenDay.mockImplementation(async (_uid, _date, next) => {
    next(mock.day);
    return mock.stopDay;
  });
  mock.listenSchedule.mockImplementation(async (_uid, _date, next) => {
    next(null);
    return mock.stopSchedule;
  });
});
afterEach(cleanup);
it("does not display a mark before confirmation and prevents repeated clicks", async () => {
  let finish!: (value: unknown) => void;
  mock.save.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<AttendanceClock />);
  const button = await screen.findByRole("button", { name: "Registrar ingreso" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(mock.save).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Jornada sin iniciar")).toBeVisible();
  expect(screen.queryByText("09:00", { exact: true })).not.toBeInTheDocument();
  await act(async () => {
    mock.day = day;
    finish({ ok: true, day, serverTime: mock.now });
  });
  expect(screen.getByRole("button", { name: "Registrar inicio de refrigerio" })).toBeEnabled();
  expect(screen.getByText("09:00", { exact: true })).toBeVisible();
});
it("reconstructs a persisted day after remount and never queries again on counter ticks", async () => {
  mock.day = day;
  const view = render(<AttendanceClock />);
  await screen.findByRole("button", { name: "Registrar inicio de refrigerio" });
  for (let i = 1; i <= 30; i++) {
    mock.now += 1000;
    view.rerender(<AttendanceClock />);
  }
  expect(mock.listenDay).toHaveBeenCalledOnce();
  expect(mock.listenSchedule).toHaveBeenCalledOnce();
  view.unmount();
  expect(mock.stopDay).toHaveBeenCalledOnce();
  expect(mock.stopSchedule).toHaveBeenCalledOnce();
  render(<AttendanceClock />);
  expect(
    await screen.findByRole("button", { name: "Registrar inicio de refrigerio" }),
  ).toBeEnabled();
});
it("pauses during lunch, using only confirmed marks and server-based time", async () => {
  mock.day = {
    ...day,
    version: 2,
    marks: { ...day.marks, breakStart: "2026-12-13T12:00:00-05:00" },
  };
  mock.now = Date.parse("2026-12-13T12:30:00-05:00");
  const view = render(<AttendanceClock />);
  await screen.findByText("En refrigerio");
  expect(screen.getByLabelText("Tiempo trabajado")).toHaveTextContent("03:00:00");
  mock.now += 45 * 60000;
  view.rerender(<AttendanceClock />);
  expect(screen.getByLabelText("Tiempo trabajado")).toHaveTextContent("03:00:00");
  expect(mock.listenDay).toHaveBeenCalledOnce();
});
