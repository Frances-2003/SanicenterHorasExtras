import { expect, it, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
vi.mock("./store", () => ({ attendancePage: vi.fn() }));
import { attendanceExportRow, attendanceWorkbook, exportAttendance } from "./attendance-export";
import { SHIFTS } from "./attendance-calculations";
import type { AttendanceDay } from "@/types/attendance";
const day: AttendanceDay = {
  id: "d",
  workerId: "uid",
  username: '=HYPERLINK("bad")',
  workerName: "Roy & <Name>",
  area: "Inventario",
  workerRole: "trabajador",
  date: "2026-12-10",
  version: 4,
  marks: {
    entry: "2026-12-10T09:00:00-05:00",
    breakStart: "2026-12-10T12:00:00-05:00",
    breakEnd: "2026-12-10T13:00:00-05:00",
    exit: "2026-12-10T19:40:00-05:00",
  },
  schedule: { assignmentId: "a", shift: SHIFTS.turno3 },
  corrected: false,
  correctionReason: null,
  createdAt: "2026-12-10",
  updatedAt: "2026-12-10",
};
it("creates genuine OOXML with numeric dates, times, durations and safe literal text", async () => {
  const bytes = await attendanceWorkbook([day]),
    files = unzipSync(bytes);
  expect(bytes.slice(0, 2)).toEqual(new Uint8Array([80, 75]));
  expect(Object.keys(files)).toContain("xl/workbook.xml");
  const xml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
  expect(xml).toContain('t="inlineStr"');
  expect(xml).toContain("=HYPERLINK");
  expect(xml).not.toContain("<f>");
  expect(xml).toContain("Roy &amp; &lt;Name&gt;");
  expect(xml).toMatch(/r="A2" s="1"><v>\d+/);
  expect(xml).toMatch(/r="H2" s="2"><v>/);
  expect(xml).toMatch(/r="M2" s="3"><v>/);
  expect(attendanceExportRow(day)[23]).toBe(40);
});
it("denies a worker export before querying history", async () => {
  await expect(
    exportAttendance({
      id: "uid",
      name: "Worker",
      area: "Inventario",
      active: true,
      role: "trabajador",
    }),
  ).rejects.toThrow("permiso");
});
