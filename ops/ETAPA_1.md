# Etapa 1: cierre local de la refactorización

Fecha: 13 de diciembre de 2026. Base: `f23a5f5`.

Se conservaron y completaron los cambios locales pendientes. No se modificaron
Firebase real, reglas publicadas, credenciales, variables de Netlify ni datos
históricos. No se realizó commit, push ni despliegue. Asistencia queda fuera de
esta etapa.

## Pendientes completados

- Registro de HE: perfil del actor reutilizado, seis documentos leídos en un
  lote, dos consultas independientes en paralelo. La búsqueda de superposición
  comprende las fechas anterior, actual y siguiente, conservando cruces de
  medianoche. Registrar HE no consulta compensaciones.
- Se mantienen el bloqueo por trabajador, transacción, contador, comprobación
  de colisión, límite de solicitudes, idempotencia y auditoría. Crear HE conserva
  cinco escrituras. Los demás comandos conservan el historial necesario para
  calcular reservas y saldos.
- El backend devuelve el registro HE persistido. La interfaz lo incorpora tras
  confirmar éxito, sin esperar otro snapshot. La conciliación por ID y versión
  evita duplicados y evita que un snapshot antiguo sustituya el resultado
  confirmado. Los documentos históricos sin versión se consideran versión cero;
  no se migran. Las solicitudes idénticas simultáneas comparten la promesa y los
  reintentos inciertos conservan la clave de idempotencia.
- Se conservan filtros y paginación después del registro. Se quitó Mes y se
  mantiene Fecha combinable con Código. Código acepta fragmentos, mayúsculas o
  minúsculas y números sin prefijo HE ni ceros iniciales.
- La tabla ordena y calcula disponibilidad una vez por cambio de datos. Los
  selectores permiten observar perfil y campos concretos del store sin volver a
  renderizar por cambios ajenos. Un snapshot idéntico del perfil no reconstruye
  todas las suscripciones.

## Compensaciones y saldos

- La anulación normal y su autorización solo son válidas **antes de la hora de
  inicio**. El trabajador solicita; el jefe autorizado o administrador resuelve
  o anula directamente con motivo. El backend vuelve a comprobar el plazo.
- Confirmar descanso realizado requiere estado aprobado y que haya terminado
  todo el intervalo, incluidos cruces de medianoche. Siempre es manual.
- Después del final, el responsable autorizado puede registrar **Descanso no
  realizado**, con motivo obligatorio, desde aprobada o cancelación pendiente.
  El estado terminal `no_realizada` conserva asignaciones y auditoría, libera
  saldo y retira el descanso del calendario. No permite otra devolución ni
  posterior confirmación. Se conservan permisos por área y autoaprobación
  autorizada del jefe.
- Una cancelación pendiente que alcanza el inicio ya no puede autorizarse por
  el proceso normal. Puede denegarse, volviendo a aprobada; después del final
  puede registrarse como no realizada. Si sí se descansó, primero se deniega la
  cancelación y luego se confirma. No hay resolución automática.
- La solicitud pendiente reserva minutos; aprobada y cancelación pendiente los
  mantienen comprometidos. Confirmar cambia a efectuada sin descontar otra vez.
  Rechazar, anular o registrar no realizada libera la reserva correspondiente.
  El saldo se deriva de los movimientos, sin editar un saldo desde el navegador.
- Se permiten solicitudes retroactivas justificadas, pero los orígenes HE deben
  tener fecha anterior al descanso y haber finalizado antes de su inicio. Se
  conserva la exclusión del mismo día. Se comprueba al solicitar y aprobar; los
  históricos incompatibles muestran advertencia, sin corrección automática.
- La interfaz usa un reloj compartido del servidor y `performance.now()`, con
  margen conservador por latencia. Actualiza cada cinco minutos visibles y
  caduca a los diez si falla la conexión. No consulta Firebase para obtener la
  hora ni usa la fecha modificable del navegador como autoridad. El backend
  decide con su propia hora y los horarios de Perú (UTC-5).

## Rendimiento comprobado

Comparación de la implementación base de `server/workflow-store.ts` en
`f23a5f5` con la actual. Tres muestras alternadas por versión, Firestore Emulator,
Node 24.22.2, historial local de 30 HE y las mismas reglas puras. El benchmark
requiere que el commit base esté disponible en el historial Git local.

| Medida                                               | Base                     | Actual                |
| ---------------------------------------------------- | ------------------------ | --------------------- |
| Tiempo de operación, muestras (ms)                   | 117,42 / 142,06 / 152,17 | 46,26 / 49,38 / 19,03 |
| Mediana (ms)                                         | 142,06                   | 46,26                 |
| Lecturas individuales de documentos                  | 7                        | 0                     |
| Lotes de lectura                                     | 0                        | 1, con 6 documentos   |
| Consultas                                            | 3                        | 2, en paralelo        |
| Documentos devueltos por consultas en estas muestras | 30 / 32 / 34             | 1 / 1 / 1             |
| Escrituras                                           | 5                        | 5                     |

Reducción aproximada del 67 % de la mediana local. La cantidad de documentos
depende del historial y de las coincidencias de fecha; no son menos lecturas
facturadas por el mero hecho de agruparlas. El ensayo no mide Authentication,
red entre regiones, arranque en frío, ni tiempo total en producción. No permite
prometer que los 4–5 segundos observados en producción bajarán a 46 ms.

Se eliminó el chunk cliente `workflow` de aproximadamente 88,74 kB que arrastraba
esquemas de comandos. Las pantallas importan el helper temporal de unos 0,65 kB;
no se incluye Zod en el cliente según el reporte de módulos. Otros cambios
añaden código, por lo que esto no equivale a 88 kB de reducción del total.
Firebase y Recharts siguen siendo las dependencias más voluminosas.

Los encabezados `Server-Timing` contienen autenticación, lecturas, transacción y
viaje de confirmación; los intentos son un contador, no una duración. El tiempo
de confirmación incluye el viaje del SDK y no aísla el motor de Firestore.
En el navegador, token, HTTP, actualización local, pintura y total se emiten
mediante `sanicenter:workflow-timing` y Performance. Los eventos indican si el
registro quedó visible o está fuera de filtros/página. No registran UID, tokens,
motivos ni contenido de documentos y no se envían a otro servicio.

## Limpieza y dependencias

- Eliminado `src/services/demoData.ts`: exportaciones sin consumidores directos,
  dinámicos ni durante build. Los fixtures aislados usados en pruebas permanecen
  en servidor y se excluyen del empaquetado productivo.
- Eliminado `bun.lock`: lockfile antiguo que no representaba Firebase ni el
  empaquetado actual. npm y `package-lock.json` son la referencia comprobada.
  Se conserva `bunfig.toml` por su protección de instalación y posible uso del
  editor. Se ignora la regeneración accidental del lock de Bun.
- Eliminados 43 logs antiguos de la raíz, con comprobación del directorio antes
  de borrarlos. Se conservan respaldos, credenciales locales, configuración,
  informes actuales y `node_modules` excluidos de Git. La lista de logs queda
  en el reporte local ignorado `.netlify/reports/cleanup.json`.
- Eliminados `@hookform/resolvers`, sin importaciones, y su dependencia huérfana
  `@standard-schema/utils`. React Hook Form se conserva.
- Actualizados `cross-spawn` y `ws`; overrides exactos para `tar@8.1.8` y
  `websocket-driver@0.8.3`. Se actualizó el lockfile y se probó empaquetado y
  extracción tar, además del transporte real faye-websocket. Estas correcciones
  resuelven los avisos altos/críticos encontrados sin actualizar frameworks,
  Firebase o Firebase Admin. La auditoría final conserva **22 avisos moderados,
  cero altos y cero críticos**; incluyen dependencias transitivas tanto de
  herramientas como de runtime. No se aplicó `audit fix --force`.
- Los reportes de módulos del cliente y ZIP verifican que tar, websocket-driver
  y cross-spawn no forman parte de esos artefactos. Esto no elimina por sí solo
  los restantes avisos moderados del árbol de dependencias.
- Se conservan Lovable y su configuración Vite porque participan en el build.
  No hay configuración Wrangler versionada que eliminar. Se mantienen sidebar,
  sheet, tabs, table, pagination y pruebas útiles para la siguiente etapa.
- `.gitignore` excluye cobertura, caché TypeScript y locks alternativos, además
  de secretos y artefactos ya protegidos. Prettier conserva los finales de línea
  existentes para no reescribir archivos Windows ajenos al cambio.

## Validación

- TypeScript de frontend y servidor: correcto.
- Unitarias: 125 pruebas, 16 archivos, correctas.
- Seguridad en Firestore Emulator: 54 pruebas, 12 archivos, correctas. Incluyen
  roles, áreas, cuentas futuras/inactivas, restricciones del navegador,
  concurrencia, códigos, superposición, saldos, retroactividad y resultados del
  descanso. Las pruebas de HTTP comprueban también los tiempos sin datos sensibles.
- Navegador: suite completa de 10 pruebas correcta; comprobación posterior del
  flujo no realizado tras ajustar el reloj. Una prueba nueva inicialmente no
  encontraba una fila fuera de la primera página: se corrigió la navegación de
  la prueba, conservando la paginación de la aplicación.
- Adaptador Netlify con Auth y Firestore Emulator: 23 solicitudes correctas.
- ESLint: cero errores; ocho advertencias existentes de Fast Refresh.
- `npm.cmd run build` con Node 24: correcto. Frontend, server y workflow
  empaquetados; cuatro comprobaciones del ZIP aislado retornan HTTP 503 con
  producción desactivada, sin red, credenciales ni compatibilidad experimental
  de require(ESM). No es una comprobación del despliegue actualmente publicado.
- El build inspecciona imports, módulos y ZIP para impedir fixtures/pruebas o
  emuladores en producción. Los reportes se generan bajo `.netlify/`, fuera de Git.

## Límites y siguiente etapa

No quedan fallos funcionales conocidos en las verificaciones ejecutadas. Quedan
22 avisos moderados, ocho advertencias de lint y advertencias de tamaño de bundle.
No se modificaron reglas, índices ni configuración productiva de Firebase/Netlify.
No se midió producción, no se alteró la región y no se garantizan tiempos de red
o de arranque en frío.

La base tiene helpers puros, conciliación versionada y selectores para aislar
renderizados por módulo. Las suscripciones autorizadas todavía conservan el
historial conjunto de HE/CP necesario para los saldos; no se implementó carga
Firestore exclusiva por ruta. Esa separación requerirá diseñar consultas que
conserven disponibilidad e históricos. No se implementó asistencia.

Esta etapa queda terminada localmente. La publicación requiere autorización.

## Inventario de archivos pendientes

- Modificado: `.gitignore`.
- Modificado: `.prettierrc`.
- Modificado: `README.md`.
- Eliminado: `bun.lock`.
- Modificado: `e2e/workflow.spec.ts`.
- Modificado: `package-lock.json`.
- Modificado: `package.json`.
- Modificado: `scripts/build-netlify.mjs`.
- Modificado: `scripts/check-workflow-package.mjs`.
- Modificado: `security/http-auth.test.ts`.
- Modificado: `security/production.test.ts`.
- Modificado: `server/http.ts`.
- Modificado: `server/workflow-store.ts`.
- Modificado: `src/components/app/AppShell.tsx`.
- Modificado: `src/components/app/WorkflowActions.tsx`.
- Modificado: `src/components/app/ui.tsx`.
- Modificado: `src/routes/compensaciones.tsx`.
- Modificado: `src/routes/horas.tsx`.
- Modificado: `src/routes/solicitudes.tsx`.
- Modificado: `src/services/dashboard.ts`.
- Eliminado: `src/services/demoData.ts`.
- Modificado: `src/services/financial-access.test.ts`.
- Modificado: `src/services/ledger.ts`.
- Modificado: `src/services/store.ts`.
- Modificado: `src/services/workflow.ts`.
- Modificado: `src/types/index.ts`.
- Modificado: `vite.config.ts`.
- Nuevo: `ops/ETAPA_1.md`.
- Nuevo: `security/dependency-compatibility.test.ts`.
- Nuevo: `security/final-workflow.test.ts`.
- Nuevo: `src/components/app/WorkflowActions.test.tsx`.
- Nuevo: `src/services/confirmed-records.ts`.
- Nuevo: `src/services/immediate-overtime.test.tsx`.
- Nuevo: `src/services/overtime-view.test.ts`.
- Nuevo: `src/services/overtime-view.ts`.
- Nuevo: `src/services/rest-outcome.test.ts`.
- Nuevo: `src/services/workflow-clock.test.tsx`.
- Nuevo: `src/services/workflow-clock.ts`.
- Nuevo: `src/services/workflow-performance.ts`.
- Nuevo: `src/services/workflow-time.ts`.
- Nuevo: `src/test/horas-view.test.tsx`.
