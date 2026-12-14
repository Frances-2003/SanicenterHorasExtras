# Etapa 2: navegación modular de jornada laboral

## Resultado y alcance

Se reorganizó la aplicación existente sobre los cambios locales de la etapa 1.
Una autenticación, un AppShell reutilizado por las páginas y un proveedor de
navegación compartido. No se crearon aplicaciones ni servicios independientes.
No hay cambios de datos, usuarios, reglas, credenciales ni variables de producción.
No se realizó commit, push o despliegue.

El menú tiene Asistencia, Horas extras, Compensaciones y Administración para
administradores. Mantiene nombre, perfil y cierre de sesión. El botón superior
izquierdo contrae/expande el sidebar en escritorio. En móvil utiliza el Sheet
existente, con cierre al seleccionar un módulo, botón Cerrar menú, Escape y
superposición. Las funciones se abren como páginas y secciones de esas páginas.

## Rutas definitivas

| Ruta                               | Función                                                                 | Acceso                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `/`                                | Login existente; al ingresar abre Horas extras                          | Público                                                                  |
| `/asistencia`                      | Aviso explícito de módulo todavía no disponible                         | Autenticados                                                             |
| `/horas` o `/horas?view=registros` | Registro propio, listados y acciones existentes                         | Todos los perfiles activos, según rol/área                               |
| `/horas?view=saldos`               | Saldos históricos, movimientos mensuales y tabla de trabajadores        | Trabajador propio; jefe áreas autorizadas; admin según permisos actuales |
| `/horas?view=estadisticas`         | Gráficos, indicadores, tabla y filtros del dashboard existente          | Jefe y admin                                                             |
| `/compensaciones`                  | Solicitudes propias para trabajador/jefe; equipo por defecto para admin | Autenticados                                                             |
| `/compensaciones?view=personal`    | Formulario, orígenes, saldos, avisos de compañeros e historial propio   | Trabajador y jefe                                                        |
| `/compensaciones?view=equipo`      | Revisión, anulaciones, confirmación y no realizado                      | Jefe y admin                                                             |
| `/compensaciones?view=calendario`  | Calendario de descansos existente, extraído sin duplicarlo              | Proyección compartida autorizada                                         |
| `/admin`                           | Pantalla administrativa existente                                       | Admin                                                                    |

Las rutas antiguas se conservan como redirecciones con reemplazo del historial:

- `/solicitudes` → `/compensaciones?view=equipo`.
- `/resumen` → `/horas?view=saldos`; su calendario está en Compensaciones.
- `/dashboard` → `/horas?view=estadisticas`.

Los accesos directos a una sección restringida muestran acceso denegado y no
adquieren las consultas de esa sección. Las secciones válidas pueden enlazarse
directamente y funcionan al recargar la página. Asistencia solo describe sus
futuras secciones Marcación, Registros y Horarios; no hay botones de marcación,
cálculos, colecciones ni escrituras de asistencia.

## Funcionalidad conservada

- Registro en horas completas, búsqueda por Fecha/Código, paginación, estados,
  aprobación/rechazo, anulación autorizada de HE y auditoría.
- Solicitudes de compensación con selección manual de orígenes, reserva,
  aprobación/rechazo, anulación, confirmación manual y descanso no realizado.
- Gráficos de trabajadores, estados y evolución mensual, con filtros de área y
  período. Se trasladó el dashboard completo a Estadísticas, porque contiene
  funciones útiles que los listados no sustituyen.
- Saldos históricos y movimientos mensuales del antiguo Resumen trasladados a
  Saldos; calendario trasladado a Compensaciones. Ambos inician en el mes actual
  de Perú, en lugar de mantener noviembre de 2026 como mes fijo.
- La autoaprobación autorizada del jefe y sus operaciones propias se mantienen.
  Las acciones destructivas siguen siendo las anulaciones auditadas existentes;
  no se agregó borrado físico de registros.
- Administración conserva su comportamiento previo, incluidos controles de
  activación de usuarios deshabilitados. No se amplían permisos administrativos.

## Lecturas y suscripciones

`src/services/store.ts` centraliza todas las consultas. `module-data.ts` define
las necesidades de cada sección. `useModuleData` y `acquireModuleData` mantienen
una demanda con contador de consumidores; cada colección/área se observa una
sola vez. Un consumidor adicional no abre listeners duplicados.

| Sección                   | Colecciones solicitadas                  |
| ------------------------- | ---------------------------------------- |
| Login / Asistencia        | Ninguna colección de negocio             |
| Administración            | users                                    |
| HE, Saldos y Estadísticas | users, overtime, compensations           |
| CP propias                | users, overtime, compensations, calendar |
| Equipo CP                 | users, overtime, compensations           |
| Calendario                | calendar                                 |

El listener del perfil individual de sesión permanece separado y activo. Un
trabajador no consulta la colección users: utiliza su propio perfil. Sus HE y CP
se filtran por workerId. El jefe consulta cada área autorizada mediante igualdad;
el administrador conserva el alcance permitido previamente. El calendario usa
la proyección segura existente, sin importar saldos ni motivos privados de otros
trabajadores.

La liberación se consolida en una microtarea: al pasar entre módulos se conservan
los listeners comunes y se cierran los que dejan de necesitarse. Los callbacks
en cola se invalidan al cerrar una colección y al cambiar de sesión/perfil. Los
datos descartados se vacían; no se retienen perfiles de otra sesión. Una respuesta
HE que llega después de salir no vuelve a poblar una colección ya cerrada.

Mientras se reciben los snapshots iniciales requeridos se muestra carga. Si una
consulta falla, no se muestran saldos calculados con un conjunto incompleto.
Los errores dejan de mostrarse al abandonar la sección que los necesita.

HE y CP mantienen el historial completo **autorizado** en las vistas que calculan
disponibilidad. No se limitaron por mes las consultas contables: eso perdería
reservas y saldos históricos. No se cambiaron índices ni reglas publicadas.

## Componentes y archivos

Reutilizados: sidebar, SidebarProvider, SidebarMenu/Button y Sheet móvil, además
de Tabs, Pager, Stat, StatusBadge, WorkflowActions y ReasonDialog existentes.
No se agregó una dependencia de diseño. Las secciones de CP, Saldos y Estadísticas
se cargan con React.lazy/Suspense; TanStack sigue dividiendo las rutas.

Nuevos componentes extraídos:

- `src/modules/horas/OvertimeRecords.tsx`.
- `src/modules/horas/BalanceSummary.tsx`.
- `src/modules/horas/OvertimeStatistics.tsx`.
- `src/modules/compensaciones/PersonalCompensations.tsx`.
- `src/modules/compensaciones/TeamCompensations.tsx`.
- `src/modules/compensaciones/RestCalendar.tsx`.

También se añadieron la ruta Asistencia, el plan `module-data.ts` y pruebas de
navegación/permisos y ciclo de vida de suscripciones. Se modificaron AppShell,
el proveedor raíz, las rutas existentes, el destino posterior al login, store,
la utilidad de acceso a rutas y las pruebas afectadas por el traslado. Sidebar
solo cambia los textos accesibles del panel a español. `routeTree.gen.ts` se
regeneró mediante el plugin TanStack; no se editó manualmente.

**No se eliminaron archivos adicionales en esta etapa.** Las eliminaciones de
demoData, bun.lock y logs pertenecen a la etapa 1 y se conservan sin commit.

## Validación y límites

- TypeScript de frontend y servidor: correcto.
- Unitarias: **140 pruebas correctas, 18 archivos**. Incluyen el plan de consultas,
  listeners compartidos, cancelación, cambios de perfil, invalidación de callbacks,
  carga inicial completa y permisos de acceso directo a las nuevas secciones.
- Seguridad: **54 pruebas correctas, 12 archivos**, en Firestore Emulator aislado.
- Navegador: **10 casos de regresión correctos** en la suite completa y **un caso
  adicional de navegación modular correcto** en ejecución separada. Se cubren
  escritorio/móvil, roles, calendario compartido, jefe con varias áreas,
  autoaprobación, anulaciones, no realizado, consecutivos, concurrencia y saldos.
  El nuevo caso verifica expansión/contracción, navegación interna, cierre móvil
  y Asistencia sin operaciones. Se actualizaron selectores de la navegación
  antigua y se corrigió una prueba que esperaba conservar el sidebar al hacer
  una recarga completa en vez de navegación interna. La repetición pasó sin
  cambios funcionales adicionales.
- ESLint: **cero errores, siete advertencias** de Fast Refresh.
- Build final con **Node 24.22.2**: frontend y funciones server/workflow correctos.
  Cuatro comprobaciones del ZIP workflow retornan HTTP 503 de forma controlada
  con producción desactivada, sin red ni credenciales y sin require(ESM).
  Las reglas, índices y configuración Firebase/Netlify permanecen intactos.
- Inspección visual de capturas de escritorio y móvil: conserva blanco/verde;
  menú y calendario se adaptan a 390 px. Las capturas locales regenerables están
  bajo `test-results/` y se excluyen de Git.

Todas las escrituras de pruebas utilizan exclusivamente demo-sanicenter en
emuladores, con comprobación de salud y bloqueo de solicitudes externas a Firebase.

No se midió la velocidad de producción en esta etapa. La reducción de consultas
se comprueba con pruebas de listeners y su ciclo de vida; no se afirma que cambie
la latencia externa de Netlify o Firebase. Persisten los avisos moderados de
dependencias documentados en la etapa 1. El siguiente módulo de asistencia no
se ha implementado.
