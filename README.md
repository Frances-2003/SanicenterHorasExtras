# Sani Center Horas Extras

Aplicación React y TypeScript con TanStack Start, Firebase Authentication, Firestore y Netlify Functions.

El acceso de la interfaz se centraliza en `src/services/store.ts`. Las escrituras financieras pasan por `/api/workflow`; `server/workflow-store.ts` ejecuta permisos, validaciones, auditoría y consecutivos dentro de transacciones. `src/services/ledger.ts` contiene las reglas puras de saldo, en minutos enteros.

El perfil activo de Firestore determina los permisos por rol y área. No se autorizan escrituras financieras directas desde el navegador. La confirmación de los descansos es manual.

## Desarrollo y comprobaciones

Utilizar npm y `package-lock.json`. Producción se comprueba con Node 24.

```powershell
npm.cmd ci
npm.cmd run dev
```

`dev` conserva el login de Firebase real y los bloqueos financieros configurados. Para pruebas aisladas, `npm.cmd run local` inicia exclusivamente los emuladores de `demo-sanicenter`. No utilizar producción para crear datos de prueba.

```powershell
npx.cmd tsc --noEmit
npx.cmd tsc --noEmit -p tsconfig.server.json
npm.cmd test
npm.cmd run test:security
npm.cmd run lint
npm.cmd run build
```

Con los emuladores locales iniciados, se pueden ejecutar `npm.cmd run test:e2e` y `npm.cmd run test:netlify`. El build incluye la comprobación aislada del ZIP de workflow.

Configuración y activación: [NETLIFY_FIREBASE.md](NETLIFY_FIREBASE.md).
Resultados y límites de esta refactorización: [ops/ETAPA_1.md](ops/ETAPA_1.md).
Navegación modular, rutas y consultas por sección: [ops/ETAPA_2.md](ops/ETAPA_2.md).
Asistencia, fórmulas, permisos y activación pendiente: [ops/ETAPA_3_ASISTENCIA.md](ops/ETAPA_3_ASISTENCIA.md).
Informe final y procedimiento vigente de publicación/reversión: [ops/AUDITORIA_INTEGRAL.md](ops/AUDITORIA_INTEGRAL.md).
No incorporar credenciales, archivos `.env`, respaldos ni artefactos a Git.
