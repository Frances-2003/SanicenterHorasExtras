# Etapa 3: módulo de Asistencia

Implementación local sobre las etapas 1 y 2, sin modificar Firebase real,
credenciales, usuarios, variables de producción ni saldos. No se realizó commit,
push o despliegue. La activación real queda pendiente de autorización y validación
integral.

## Arquitectura y rutas

Una autenticación y el AppShell existente. `/asistencia` contiene Marcación,
Registros y Horarios mediante `?view=marcacion`, `registros` u `horarios`.
El administrador abre Registros por defecto; trabajador y jefe, Marcación.
Las secciones se importan de forma diferida. No se agregaron gráficos, GPS,
fotos, reconocimiento facial, notificaciones ni dependencias de diseño.

Las consultas pasan por `src/services/store.ts`. La marcación escucha solamente
un documento de jornada y una consulta de horario aplicable con límite 1.
Registros utiliza cursores de Firestore y 20 filas por página. La exportación
lee lotes de 200 exclusivamente al descargar. Para jefes con más de 30 áreas,
se dividen los filtros autorizados y se fusionan los resultados por fecha/ID;
no se amplía el alcance de lectura.

El POST existente `/api/workflow` reconoce `attendance.*` y llama al servicio
independiente `server/attendance-store.ts`. Conserva autenticación Firebase con
revocación, límites de cuerpo, origen, UUID de operación y protecciones del
runtime. No utiliza las transacciones ni los contadores financieros.

## Colecciones y campos

| Colección           | Documento y datos principales                                                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attendance`        | ID determinista `SHA256(uid)_YYYY-MM-DD`. workerId, username, workerName, workerRole, area, date de Perú, marks.entry/breakStart/breakEnd/exit, schedule, version, corrected, correctionReason, createdAt, updatedAt, calculations |
| `workSchedules`     | ID `SHA256(uid)_effectiveFrom`. Identidad/área, effectiveFrom, copia completa de shift, version, updatedAt, updatedBy                                                                                                              |
| `attendanceAudit`   | UUID idempotente. Actor, trabajador, área, acción, fingerprint, registro, fecha, motivo, before y after, resultado confirmado                                                                                                      |
| `attendanceWorkers` | SHA256(uid). Bloqueo transaccional por trabajador, revisión y última actualización                                                                                                                                                 |
| `attendanceLimits`  | SHA256(actor). Contador de solicitudes por minuto                                                                                                                                                                                  |

Las marcaciones y fechas de creación/actualización se guardan como Timestamp de
Firestore construido con la hora del servidor. La API devuelve ISO UTC; la
interfaz y Excel presentan horas de America/Lima. Las fechas civiles y vigencias
se conservan como YYYY-MM-DD para ordenar y consultar. Los indicadores conservan
minutos numéricos, incluidos segundos fraccionarios, sin redondear a bloques.

Cada escritura guarda auditoría y comprueba una versión esperada. El documento
de coordinación serializa operaciones y cambios de horario del mismo trabajador.
Solicitudes concurrentes sobre la misma versión permiten una sola transición.
El UUID y fingerprint permiten repetir una solicitud incierta sin duplicarla.
También hay protección contra doble clic en el frontend y máximo de 30
solicitudes de asistencia por actor/minuto en backend.

## Permisos

| Operación                              | Trabajador | Jefe                                    | Administrador                                |
| -------------------------------------- | ---------- | --------------------------------------- | -------------------------------------------- |
| Marcar                                 | Propio     | Propio                                  | No se agrega marcación administrativa propia |
| Consultar jornada/historial            | Propio     | Áreas autorizadas y propio              | Alcance administrativo existente             |
| Consultar horario                      | Propio     | Personal autorizado y propio            | Personal autorizado                          |
| Asignar/cambiar horario                | No         | Trabajadores de áreas autorizadas       | Trabajadores y jefes                         |
| Corregir marcaciones/horario congelado | No         | Trabajadores autorizados; nunca un jefe | Personal autorizado, incluidos jefes         |
| Exportar                               | No         | Historial de áreas autorizadas          | Historial permitido al administrador         |

Las correcciones de cualquier jefe requieren administrador, también cuando otro
jefe comparte el área. La misma medida de control se aplica a la gestión de
horarios de los jefes. Backend comprueba perfil activo y válido del actor, perfil
del afectado, rol y área original del registro además del área actual. Permite
regularizar históricos de trabajadores inactivos, pero no que un inactivo marque
ni que se le asigne un nuevo horario.

Las reglas locales agregan lectura privada para attendance/workSchedules,
límites de consulta, auditoría solo para responsables y denegación absoluta de
escrituras desde el navegador. Locks y límites son privados del servidor.
Las reglas y permisos financieros existentes se conservan.

La lectura de una jornada inexistente se autoriza al dueño verificando el prefijo
SHA256 de su UID, o al administrador; no permite inferir jornadas ajenas por sus
errores de existencia. El jefe consulta vigencias del personal mediante consultas
acotadas a su área, también si todavía no hay asignación. La normalización del
hash se probó en emuladores; referencia: [hashing en reglas Firebase](https://firebase.google.com/docs/reference/rules/rules.hashing).

Se prepararon seis índices compuestos: attendance por workerId/date descendente,
workerId/date ascendente y area/date descendente; workSchedules por
workerId/effectiveFrom en ambos sentidos y workerId/area/effectiveFrom descendente.
Las consultas administrativas de fechas usan los índices automáticos existentes.
**Ninguna regla ni índice se publicó.**

## Vigencias y conservación del historial

Los tres turnos son exactamente los solicitados:

| Turno | Ingreso | Salida | Refrigerio | Minutos efectivos |
| ----- | ------- | ------ | ---------- | ----------------- |
| 1     | 08:00   | 17:30  | 60         | 510               |
| 2     | 08:00   | 17:00  | 60         | 480               |
| 3     | 09:00   | 19:00  | 60         | 540               |

Cada vigencia abarca desde effectiveFrom, inclusive, hasta la siguiente, exclusiva.
Una clave única por trabajador/fecha evita dos turnos simultáneos para el mismo
inicio. Los reemplazos de una vigencia se versionan y conservan el valor anterior
en auditoría. No existe una restricción al día 4.

Al iniciar la jornada se guarda referencia de asignación y copia completa del
turno. Cambios posteriores no alteran esa copia. El backend rechaza una asignación
que afecte jornadas ya existentes dentro de su intervalo. Si no había horario,
la jornada conserva schedule=null; se registran horas reales y no se inventan
tardanza, jornada programada ni extra.

Una regularización histórica de horario requiere la acción de corrección de esa
jornada, motivo y auditoría explícitos. No se modifica el pasado mediante una
simple asignación. No se asumió distribución semanal ni jornada universal de
ocho horas; la empresa debe validarlas.

## Marcación, fechas y jornadas incompletas

Un único botón avanza Ingreso → Inicio de refrigerio → Fin de refrigerio → Salida.
No se marca éxito antes de una confirmación. Una copia confirmada de mayor versión
no se sustituye por un snapshot anterior. Recargar o entrar desde otro dispositivo
reconstruye el estado desde Firestore.

El reloj compartido usa hora de servidor y performance.now. El contador calcula
intervalos reales localmente, se pausa en refrigerio y no consulta Firebase cada
segundo. La sincronización horaria GET se comparte y actualiza cada cinco minutos
visibles; una estimación caducada no se sustituye por la hora del dispositivo.

Se utiliza una jornada por fecha civil de Perú. Al cambiar la fecha se abre la
jornada del nuevo día. Una solicitud con fecha anterior al servidor se rechaza;
no se asocia silenciosamente a otro día. Una jornada olvidada no se cierra ni
bloquea el ingreso del siguiente día: se regulariza por un responsable. Las
correcciones permiten conservar una salida que cruza medianoche, respetando el
orden y las jornadas adyacentes. No se agregaron turnos nocturnos ni cierres
automáticos.

El refrigerio registra la hora real incluso fuera de 12:00–16:00 o de los 60
minutos. El rango recomendado para iniciar una hora completa es 12:00–15:00.
Se muestran duración, exceso, reducción e incumplimiento de rango por separado.

## Fórmulas

- Trabajado: (inicio refrigerio − ingreso) + (salida − fin refrigerio).
- Programado: salida programada − ingreso programado − 60 minutos.
- Tardanza: max(0, ingreso real − ingreso programado), sin tolerancia.
- Ingreso anticipado: max(0, ingreso programado − ingreso real).
- Salida anticipada: max(0, salida programada − salida real).
- Salida posterior: max(0, salida real − salida programada).
- Diferencia neta: trabajado − programado.
- Extra interno: se intersectan los dos intervalos realmente trabajados con los
  tramos anterior/posterior al horario. Cada tramo debe alcanzar 30 minutos por
  separado. Se suma únicamente lo elegible y se limita al exceso neto positivo.
  Si el resultado final es menor a 30 minutos, el indicador es cero.

El refrigerio nunca cuenta como tiempo efectivamente trabajado fuera de horario.
Un refrigerio reducido no genera extra por sí mismo. Sin horario o con marcaciones
incompletas, los totales que no puedan determinarse se dejan pendientes, no en
cero. Los minutos originales se conservan aunque no sean elegibles para el
indicador.

Ejemplos con turno 09:00–19:00 y 60 minutos de refrigerio:

| Ingreso/salida | Neto | Extra interno | Incidencia conservada             |
| -------------- | ---- | ------------- | --------------------------------- |
| 08:25 / 19:00  | +35  | 35            | Anticipación 35                   |
| 09:00 / 19:40  | +40  | 40            | Salida posterior 40               |
| 08:40 / 19:20  | +40  | 0             | Dos tramos de 20, no acumulables  |
| 08:00 / 18:00  | 0    | 0             | Salida anticipada 60              |
| 10:00 / 20:00  | 0    | 0             | Tardanza 60 y salida posterior 60 |
| 08:00 / 20:00  | +120 | 120           | Ambos tramos elegibles            |

El indicador no reconoce ni deniega derechos laborales automáticamente. No crea
solicitudes HE, códigos, saldo ni compensaciones y no cambia la regla de horas
completas del módulo financiero.

## Excel

XLSX real en formato OOXML, con todas las columnas solicitadas, fechas y horas
numéricas con formato, duraciones numéricas [h]:mm e indicadores en minutos para
Excel/Power BI. Los datos ausentes son celdas vacías. Los textos se escriben como
inlineStr, nunca como fórmulas. El XML se escapa y se eliminan caracteres inválidos.
Referencias de formato: [celdas OOXML](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.cell)
y [formatos numéricos](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.numberingformat).

Se reutiliza fflate, que ya estaba instalado, y se importa solo al generar el
archivo. El servicio de exportación también es diferido. No se agregó otra
librería pesada. El historial se consulta por lotes y solo al solicitarlo; el
archivo final se construye en memoria del navegador. No es una instantánea global
transaccional de todos los lotes; cambios concurrentes pueden aparecer según el
momento de lectura. Historiales muy grandes requieren considerar memoria del
dispositivo y límites de filas de Excel antes de una exportación masiva.

## Archivos

Nuevos: `src/types/attendance.ts`; servicios attendance, attendance-calculations,
attendance-permissions, attendance-export y sus pruebas; componentes
AttendanceClock, AttendanceTable, AttendanceCorrection, ScheduleManager y prueba
del reloj; `server/attendance-command.ts`, `server/attendance-store.ts`;
`security/attendance.test.ts`; `e2e/attendance.spec.ts` y este informe.

Modificados: ruta Asistencia, fachada store, plan module-data, http compartido,
reglas e índices locales, ejemplo de variables, build Netlify y pruebas de
navegación/suscripciones afectadas. No se eliminan archivos ni funcionalidades de
las etapas anteriores.

## Activación pendiente, sin ejecutar

El módulo está habilitado automáticamente solo en emuladores. En real requiere
ATTENDANCE_ENABLED=true en servidor y VITE_ATTENDANCE_ENABLED=true en build,
además de las protecciones existentes del runtime. Ambos valores están false en
el ejemplo; no se cambió el entorno real. Los previews fuerzan el indicador
público a false. Credenciales siguen exclusivamente en el servidor.

Tras autorización y validación integral harán falta publicar las reglas/índices
revisados, esperar índices listos y publicar frontend/backend con sus indicadores
autorizados. La cuenta de servicio existente utiliza sus permisos de lectura,
creación y actualización de documentos; no se agregaron permisos IAM ni se creó
otra credencial. Los turnos no requieren una migración ni un seed de producción:
las asignaciones reales las realiza el responsable autorizado desde Horarios.

## Verificaciones y límites

- TypeScript de frontend y servidor: correcto.
- Unitarias: 173 pruebas correctas en 22 archivos.
- Seguridad: suite de 63 pruebas correcta; se repitieron las nueve pruebas de
  Asistencia después de endurecer las lecturas privadas y regularizaciones entre
  fechas. Incluyen identidad, roles, área, inactivos, idempotencia, simultaneidad,
  auditoría, horarios, cronología, paginación y comparación de HE/CP/contadores
  antes y después sin ninguna modificación financiera.
- Navegador: 12 escenarios verificados entre ejecuciones. La suite principal pasó
  11 y se adaptó la comprobación antigua de Asistencia no disponible. La repetición
  final de Asistencia completa y navegación móvil pasó los dos casos con Node 24,
  backend reiniciado y reglas finales. No se presenta la primera ejecución como
  una suite completamente correcta.
- Marcación sin éxito anticipado, persistencia al remontar y contador sin nuevas
  consultas por cada tick: pruebas de componente correctas.
- XLSX: estructura ZIP/OOXML, celdas numéricas/formatos, ausencia de fórmulas y
  exportación de 26 jornadas autorizadas frente a las 20 filas de la página.
- ESLint: cero errores, siete advertencias existentes de Fast Refresh.
- `npm.cmd run build`, Node 24.22.2: correcto. Server y workflow empaquetados;
  cuatro comprobaciones del ZIP aislado responden 503 con producción desactivada,
  sin red, credenciales o require(ESM). No se probó ni modificó el despliegue real.
- Inspección de la captura móvil: tabla con desplazamiento interno horizontal,
  identidad blanca/verde y sin desbordamiento del documento a 390 px.

Las cuatro solicitudes POST reales contra el API local con Authentication y
Firestore Emulator midieron **112,15 / 72,13 / 43,75 / 65,13 ms** en servidor,
mediana **68,63 ms**. Incluyen autenticación y transacción dentro del handler;
excluyen arranque en frío de Netlify, red real y renderizado. Son cuatro muestras
locales, no una garantía de latencia en producción. El ensayo de concurrencia con
dos dispositivos y replay también mide el retroceso/reintento del SDK, por lo
que no se interpreta como la latencia normal de una sola marcación. Los reportes
locales ignorados quedan en `.netlify/reports/attendance-http.json` y
`attendance-performance.json`, sin datos identificables ni tokens.

No quedan fallos funcionales conocidos en las verificaciones ejecutadas.
No se midió producción. Las lecturas de reglas y suscripciones, páginas y lotes
consumen cuotas de Firestore; no se habilitó facturación ni se contrataron servicios.
Se mantienen los avisos moderados de dependencias documentados en la etapa 1.
