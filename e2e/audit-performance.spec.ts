import { test, expect, type Page } from "./browser-fixture";
import { mkdirSync, writeFileSync } from "node:fs";

test("audit: local module and mutation timings; export code is not loaded at login", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  expect(await (await request.get("/api/local-health")).json()).toEqual({
    projectId: "demo-sanicenter",
    emulators: true,
  });
  const requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ||
      !["http:", "https:"].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
  const user = `PERF${Date.now()}`,
    password = "LocalAuditOnly2026!";
  const created = await request.post(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-sanicenter-local-key",
    {
      data: {
        email: `${user.toLowerCase()}@auth.sanicenter.invalid`,
        password,
        returnSecureToken: true,
      },
    },
  );
  expect(created.ok()).toBe(true);
  const uid = (await created.json()).localId;
  expect(
    (
      await request.patch(
        `http://127.0.0.1:8085/v1/projects/demo-sanicenter/databases/(default)/documents/users/${uid}`,
        {
          headers: { Authorization: "Bearer owner" },
          data: {
            fields: {
              username: { stringValue: user },
              name: { stringValue: user },
              area: { stringValue: "Almacen" },
              role: { stringValue: "trabajador" },
              active: { booleanValue: true },
            },
          },
        },
      )
    ).ok(),
  ).toBe(true);
  const measurements: Record<string, number> = {};
  let started = performance.now();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeEnabled();
  measurements["loginScreenReadyMs"] = performance.now() - started;
  expect(requests.some((path) => /attendance-export|fflate/.test(path))).toBe(false);
  const login = async (name: string, pass: string) => {
    await page.getByLabel("Nombre de usuario").fill(name);
    await page.getByLabel("Contraseña", { exact: true }).fill(pass);
    const t = performance.now();
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Horas extras", exact: true })).toBeVisible();
    return performance.now() - t;
  };
  measurements["workerLoginToShellMs"] = await login(user, password);
  const records = page.locator("main");
  await page.getByLabel("Fecha de realización").fill("2024-02-01");
  await page.getByLabel("Motivo de las horas extras").fill("Local audit overtime");
  started = performance.now();
  const heResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workflow") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Solicitar aprobación" }).click();
  const he = await heResponse;
  expect(he.ok()).toBe(true);
  measurements["overtimeSubmitToResponseMs"] = performance.now() - started;
  const heData = await he.json();
  await expect(page.getByRole("row").filter({ hasText: "Local audit overtime" })).toBeVisible();
  measurements["overtimeSubmitToRowMs"] = performance.now() - started;
  const module = async (label: string, ready: () => Promise<void>) => {
    const t = performance.now();
    await page.getByRole("link", { name: label, exact: true }).click();
    await ready();
    return performance.now() - t;
  };
  measurements["attendanceModuleMs"] = await module("Asistencia", async () => {
    await expect(
      page.getByRole("button", { name: "Registrar ingreso", exact: true }),
    ).toBeEnabled();
  });
  started = performance.now();
  const markResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workflow") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Registrar ingreso", exact: true }).click();
  expect((await markResponse).ok()).toBe(true);
  measurements["attendanceSubmitToResponseMs"] = performance.now() - started;
  await expect(
    page.getByRole("button", { name: "Registrar inicio de refrigerio", exact: true }),
  ).toBeEnabled();
  measurements["attendanceSubmitToNextButtonMs"] = performance.now() - started;
  measurements["compensationsModuleMs"] = await module("Compensaciones", async () => {
    await expect(
      page.getByRole("heading", { name: "Nueva solicitud de compensación" }),
    ).toBeVisible();
  });
  measurements["overtimeModuleMs"] = await module("Horas extras", async () => {
    await expect(page.getByLabel("Fecha de realización")).toBeVisible();
  });
  // Approve the isolated worker's HE through the authenticated emulator adapter, not the browser SDK.
  const bossAuth = await request.post(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-sanicenter-local-key",
    {
      data: {
        email: "jefe@auth.sanicenter.invalid",
        password: "SaniDemo2026!",
        returnSecureToken: true,
      },
    },
  );
  const token = (await bossAuth.json()).idToken;
  expect(
    (
      await request.post("/api/workflow", {
        headers: { Authorization: `Bearer ${token}`, "X-Request-Id": crypto.randomUUID() },
        data: { action: "reviewOvertime", id: heData.id, approve: true, note: "Local audit" },
      })
    ).ok(),
  ).toBe(true);
  await page.getByRole("link", { name: "Compensaciones", exact: true }).click();
  await page.locator("input[type=date]").fill("2024-02-02");
  await page.locator('input[placeholder^="Ej. Cita"]').fill("Local audit compensation");
  await page
    .getByRole("checkbox", { name: `Seleccionar ${heData.record.code}`, exact: true })
    .check();
  started = performance.now();
  const cpResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/workflow") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  expect((await cpResponse).ok()).toBe(true);
  measurements["compensationSubmitToResponseMs"] = performance.now() - started;
  await expect(page.getByRole("row").filter({ hasText: "Local audit compensation" })).toBeVisible();
  measurements["compensationSubmitToRowMs"] = performance.now() - started;
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Nombre de usuario")).toBeVisible();
  measurements["adminLoginToShellMs"] = await login("ADMIN", "SaniDemo2026!");
  measurements["administrationModuleMs"] = await module("Administración", async () => {
    await expect(records.getByRole("row").filter({ hasText: user })).toBeVisible();
  });
  expect(await page.getByRole("switch").first().isDisabled()).toBe(true);
  mkdirSync(".netlify/reports", { recursive: true });
  writeFileSync(
    ".netlify/reports/audit-browser-performance.json",
    JSON.stringify(
      {
        environment:
          "Fresh Chromium context + warm Vite dev server + Auth/Firestore Emulator; Playwright action-to-observed-UI wall times",
        samplesPerFlow: 1,
        exportLoadedAtLogin: false,
        measurements,
      },
      null,
      2,
    ),
  );
});
