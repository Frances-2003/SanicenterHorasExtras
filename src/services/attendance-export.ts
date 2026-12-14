import type { AttendanceDay } from "@/types/attendance";
import type { User } from "@/types";
import { attendancePage } from "./store";
import { canExportAttendance } from "./attendance-permissions";
import { attendanceCalculations, attendanceState, limaDate } from "./attendance-calculations";
type Cell = string | number | null | { value: number; style: 1 | 2 | 3 };
const excelEpoch = Date.UTC(1899, 11, 30);
const dateValue = (iso: string, local = false) =>
  (Date.parse(iso) - (local ? 5 * 3600000 : 0) - excelEpoch) / 86400000;
const duration = (minutes: number | null): Cell =>
  minutes === null ? null : { value: minutes / 1440, style: 3 };
const time = (iso?: string): Cell => (iso ? { value: dateValue(iso, true), style: 2 } : null);
const escape = (text: string) =>
  [...text]
    .filter((char) => {
      const code = char.codePointAt(0)!;
      return (
        (code >= 32 || [9, 10, 13].includes(code)) &&
        !(code >= 0xd800 && code <= 0xdfff) &&
        code !== 0xfffe &&
        code !== 0xffff
      );
    })
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const headers = [
  "Fecha",
  "Código personal",
  "Nombre completo",
  "UID",
  "Área",
  "Ingreso programado",
  "Salida programada",
  "Ingreso real",
  "Inicio refrigerio",
  "Fin refrigerio",
  "Salida real",
  "Horas programadas",
  "Horas trabajadas",
  "Refrigerio",
  "Exceso refrigerio (min)",
  "Refrigerio reducido (min)",
  "Fuera de rango",
  "Tardanza (min)",
  "Ingreso anticipado (min)",
  "Salida anticipada (min)",
  "Salida posterior (min)",
  "Diferencia neta (min)",
  "Extra detectado",
  "Extra detectado (min)",
  "Trabajado (min)",
  "Programado (min)",
  "Refrigerio (min)",
  "Estado",
  "Observaciones",
  "Corregida",
  "Motivo corrección",
];
export function attendanceExportRow(day: AttendanceDay): Cell[] {
  const c = attendanceCalculations(day),
    shift = day.schedule?.shift;
  const plannedTime = (value?: string): Cell =>
    value ? { value: dateValue(`${day.date}T${value}:00Z`), style: 2 } : null;
  return [
    { value: dateValue(`${day.date}T00:00:00Z`), style: 1 },
    day.username,
    day.workerName,
    day.workerId,
    day.area,
    plannedTime(shift?.start),
    plannedTime(shift?.end),
    time(day.marks.entry),
    time(day.marks.breakStart),
    time(day.marks.breakEnd),
    time(day.marks.exit),
    duration(c.planned),
    duration(c.worked),
    duration(c.breakMinutes),
    c.breakExcess,
    c.breakReduced,
    c.breakOutsideRange === null ? null : c.breakOutsideRange ? "Sí" : "No",
    c.late,
    c.earlyEntry,
    c.earlyExit,
    c.lateExit,
    c.net,
    duration(c.extra),
    c.extra,
    c.worked,
    c.planned,
    c.breakMinutes,
    attendanceState(day, limaDate(Date.now())),
    [
      c.pendingSchedule ? "Pendiente de asignación" : "",
      !c.complete ? "Marcaciones incompletas" : "",
      c.breakOutsideRange ? "Refrigerio fuera de rango" : "",
    ]
      .filter(Boolean)
      .join("; "),
    day.corrected ? "Sí" : "No",
    day.correctionReason,
  ];
}
/** Minimal OOXML workbook: text is inlineStr, never a formula; dates/durations are numeric. */
export async function attendanceWorkbook(days: AttendanceDay[]) {
  const { zipSync, strToU8 } = await import("fflate");
  const rows: Cell[][] = [headers, ...days.map(attendanceExportRow)];
  const column = (index: number) => {
    let result = "";
    for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26))
      result = String.fromCharCode(65 + ((i - 1) % 26)) + result;
    return result;
  };
  const xml = rows
    .map(
      (row, index) =>
        `<row r="${index + 1}">${row
          .map((cell, col) => {
            const ref = `${column(col)}${index + 1}`;
            if (cell === null) return `<c r="${ref}"/>`;
            if (typeof cell === "string")
              return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
            return typeof cell === "number"
              ? `<c r="${ref}"><v>${cell}</v></c>`
              : `<c r="${ref}" s="${cell.style}"><v>${cell.value}</v></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  const files: Record<string, string> = {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Asistencia" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "xl/styles.xml":
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="[h]:mm"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" xfId="0"/><xf numFmtId="164" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="31" width="22" customWidth="1"/></cols><sheetData>${xml}</sheetData><autoFilter ref="A1:AE${rows.length}"/></worksheet>`,
  };
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])),
    { level: 6 },
  );
}
export async function exportAttendance(actor: User) {
  if (!canExportAttendance(actor)) throw new Error("No tienes permiso de exportación.");
  const days: AttendanceDay[] = [];
  let cursor: { date: string; id: string } | undefined;
  for (;;) {
    const batch = await attendancePage(actor, cursor, 200);
    days.push(...batch);
    const last = batch.at(-1);
    if (batch.length < 200 || !last) break;
    cursor = { date: last.date, id: last.id };
  }
  const bytes = await attendanceWorkbook(days);
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = "sanicenter-asistencia.xlsx";
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return days.length;
}
