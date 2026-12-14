import { test, expect, type Page, type APIRequestContext } from "./browser-fixture";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
const name = `ASIS${Date.now()}`,
  password = "AttendanceLocal2026!";
let uid = "",
  date = "";
const root = "http://127.0.0.1:8085/v1/projects/demo-sanicenter/databases/(default)/documents";
function field(v: unknown): unknown {
  if (v === null) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return { integerValue: String(v) };
  if (typeof v === "string") return { stringValue: v };
  return {
    mapValue: {
      fields: Object.fromEntries(
        Object.entries(v as object).map(([k, value]) => [k, field(value)]),
      ),
    },
  };
}
async function seed(request: APIRequestContext, path: string, value: object) {
  const result = await request.patch(`${root}/${path}`, {
    headers: { Authorization: "Bearer owner" },
    data: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, field(v)])) },
  });
  expect(result.ok()).toBe(true);
}
async function login(page: Page, user: string, pass = "SaniDemo2026!") {
  await page.goto("/");
  await page.getByLabel("Nombre de usuario").fill(user);
  await page.getByLabel("Contraseña", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
}
test.beforeAll(async ({ request }) => {
  expect(await (await request.get("/api/local-health")).json()).toEqual({
    projectId: "demo-sanicenter",
    emulators: true,
  });
  const clock = await (await request.get("/api/workflow?clock=1")).json();
  date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(clock.serverTime);
  const account = await request.post(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-sanicenter-local-key",
    {
      data: {
        email: `${name.toLowerCase()}@auth.sanicenter.invalid`,
        password,
        returnSecureToken: true,
      },
    },
  );
  expect(account.ok()).toBe(true);
  uid = (await account.json()).localId;
  await seed(request, `users/${uid}`, {
    username: name,
    name,
    role: "trabajador",
    area: "Almacen",
    active: true,
  });
});
test.beforeEach(async ({ page, request }) => {
  expect(await (await request.get("/api/local-health")).json()).toEqual({
    projectId: "demo-sanicenter",
    emulators: true,
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      ["127.0.0.1", "localhost"].includes(url.hostname) ||
      !["http:", "https:"].includes(url.protocol)
    )
      return route.continue();
    return route.abort();
  });
});
test("attendance: assigned shift, four marks, reload, real pagination, correction and typed XLSX on mobile", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  await login(page, "JEFE");
  await page.goto("/asistencia?view=horarios");
  await page.getByLabel("Personal autorizado").selectOption(uid);
  await page.getByLabel("Vigente desde").fill(date);
  await page.getByLabel("Turno asignado").selectOption("turno2");
  await page.getByLabel("Motivo de asignación o cambio").fill("Horario de prueba aislada");
  const assigned = page.waitForResponse(
    (r) => r.url().endsWith("/api/workflow") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Guardar horario" }).click();
  expect((await assigned).ok()).toBe(true);
  await expect(page.getByRole("cell", { name: "Turno 2", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await login(page, name, password);
  await page.goto("/asistencia");
  await expect(page.getByText(/Turno 2: 08:00/)).toBeVisible();
  let saved: Record<string, unknown> = {};
  const serverRequestMs: number[] = [];
  for (const action of [
    "Registrar ingreso",
    "Registrar inicio de refrigerio",
    "Registrar fin de refrigerio",
    "Registrar salida",
  ]) {
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/api/workflow") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: action, exact: true }).click();
    const result = await response;
    const timing = /totalMs;dur=([\d.]+)/.exec(result.headers()["server-timing"] || "");
    if (timing) serverRequestMs.push(Number(timing[1]));
    expect(result.ok()).toBe(true);
    saved = await result.json();
    if (action === "Registrar ingreso") {
      await page.reload();
      await expect(
        page.getByRole("button", { name: "Registrar inicio de refrigerio", exact: true }),
      ).toBeEnabled();
    }
  }
  await expect(page.getByText("Jornada finalizada", { exact: true })).toBeVisible();
  const marks = (saved["day"] as { marks: { entry: string } }).marks;
  // Historical fixtures are seeded only through the isolated emulator owner endpoint.
  for (let i = 1; i <= 25; i++) {
    const day = `2025-04-${String(i).padStart(2, "0")}`;
    const id = `${createHash("sha256").update(uid).digest("hex")}_${day}`;
    await seed(request, `attendance/${id}`, {
      workerId: uid,
      workerName: name,
      username: name,
      area: "Almacen",
      date: day,
      workerRole: "trabajador",
      version: 1,
      marks: { entry: `${day}T08:00:00-05:00` },
      schedule: null,
      corrected: false,
      correctionReason: null,
      createdAt: `${day}T08:00:00-05:00`,
      updatedAt: `${day}T08:00:00-05:00`,
    });
  }
  await page.getByRole("tab", { name: "Registros", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await expect(page.getByRole("button", { name: "Exportar Excel" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Corregir", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(6);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await login(page, "JEFE");
  await page.goto("/asistencia?view=registros");
  const today = page.getByRole("row").filter({ hasText: name }).first();
  await today.getByRole("button", { name: "Corregir", exact: true }).click();
  await page
    .getByLabel("Nueva fecha y hora (Perú)")
    .fill(new Date(Date.parse(marks.entry) - 5 * 3600000).toISOString().slice(0, 16));
  await page
    .getByLabel("Motivo obligatorio", { exact: true })
    .fill("Regularización local con auditoría");
  await page.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(today).toContainText("Corregida");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar Excel" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("sanicenter-asistencia.xlsx");
  await file.saveAs("test-results/attendance-export.xlsx");
  const files = unzipSync(readFileSync("test-results/attendance-export.xlsx"));
  const xml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
  expect(xml).toContain(name);
  expect((xml.match(/<row /g) || []).length).toBeGreaterThan(21);
  expect(xml).not.toContain("<f>");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "Registros de asistencia" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/attendance-mobile.png", fullPage: true });
  mkdirSync(".netlify/reports", { recursive: true });
  writeFileSync(
    ".netlify/reports/attendance-http.json",
    JSON.stringify(
      {
        environment: "Local Node API + Authentication/Firestore Emulator; no Netlify cold start",
        serverRequestMs,
      },
      null,
      2,
    ),
  );
});
