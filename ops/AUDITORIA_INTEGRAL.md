# Sani Center: auditoría integral y publicación segura

Fecha: 13 de diciembre de 2026. Incluye las etapas 1–3 y la auditoría final
(Prompt 4). Este es el procedimiento vigente; las guías iniciales son antecedentes.

## Dictamen

**Código listo para revisión y publicación controlada. No se detectaron fallos
críticos abiertos en las verificaciones ejecutadas. Asistencia todavía no está
activada ni publicada en producción.**

Para operar la nueva versión faltan acciones externas autorizadas: publicación
aditiva de índices y reglas, despliegue conjunto frontend/backend y activación
explícita de Asistencia. No hay que recrear usuarios, contadores ni credenciales.
La aceptación final con cuentas reales y cuotas/latencia de Netlify se realiza
después de esa publicación autorizada; no se sustituyó por pruebas de emulador.

Administración conserva su alcance actual: **consulta de usuarios, roles, áreas
y estado**. Sus interruptores de activación están deshabilitados intencionalmente.
El alta, baja y edición de cuentas/perfiles sigue en Firebase Console con un
operador autorizado. No existe CRUD de usuarios desde la aplicación y no se
presenta como una funcionalidad probada. Si se exige ese CRUD dentro de Sani
Center, ese requisito sigue pendiente; no se añadió como parte de una auditoría.

## Trabajo recuperado y correcciones de esta auditoría

Se conservaron todos los cambios locales de las etapas anteriores. Se recuperaron
los resultados pendientes y se completaron integración Netlify, TypeScript/lint
y build. Al observar errores React en el registro acumulado del servidor de
desarrollo, se añadió una protección automática de navegador y se repitió la
suite completa: 13 escenarios correctos en 4,2 minutos. No se reprodujeron esos
errores en esa ejecución; no se atribuye una causa demostrada al registro anterior.
La protección hace fallar las pruebas ante errores JavaScript no controlados o
errores React detectados, incluso cuando un límite de errores recupera la pantalla.

1. **Autorización de reintentos financieros:** el recibo idempotente se devolvía
   antes de volver a validar el trabajador/área. Se trasladó la devolución después
   de comprobar permisos actuales y el permiso específico de la acción. Un jefe
   que perdió área o rol ya no puede recuperar un recibo por su autorización
   anterior. Se preservan UUID, fingerprint, saldo, auditoría y ausencia de doble
   escritura. La prueba retira permisos después de una aprobación y vuelve a
   intentar el mismo UUID.
2. **Carga inicial:** SidebarProvider se cargaba también en login. Se extrajo
   NavigationFrame y se carga con lazy/Suspense exclusivamente en rutas de la
   aplicación. Se mantiene un único contexto de menú entre módulos y una sola
   autenticación; no se quitaron controles de acceso.
3. **Modo normal:** `dev-normal.ts` fuerza Asistencia desactivada además del
   bloqueo financiero, conservando Authentication real de sanicenterdb. Se probó
   `npm.cmd run dev -- --check` con Node 24 sin iniciar sesión ni utilizar la
   contraseña de JBERNALES.
4. **Documentación:** se corrigieron instrucciones de piloto, listas de UID y
   creación repetida de recursos. El runtime admite disabled/enabled; no admite
   pilot. Se identifican como históricos los estados descritos en guías antiguas.
5. Se agregaron métricas reproducibles del grafo del bundle, tiempos de navegador
   y llamadas reales al SDK de Firestore en emuladores. No incluyen tokens,
   contraseñas, motivos, UID ni documentos de producción.

La primera prueba nueva de reintentos compartía un trabajador con otro caso de
saldos: se aislaron sus perfiles/datos ficticios. También se mantuvo el mensaje
de denegación compatible con las pruebas existentes. Las repeticiones afectadas
pasaron; no se relajaron las comprobaciones.

## Arquitectura y funciones verificadas

- Firebase Authentication y perfil Firestore activo/validado; email técnico de
  usuario existente y contraseña. El login real no se cambia a emuladores.
- Un AppShell, menú lateral adaptado a escritorio/móvil, rutas independientes y
  secciones lazy. Cierre de sesión, identidad y rol conservados.
- Store como fachada de datos con demanda por módulo y listeners compartidos.
  Al abandonar una sección se cierran las suscripciones innecesarias y se
  invalidan callbacks de sesiones o consultas anteriores.
- HE/CP: lógica pura en ledger/workflow y transacciones en workflow-store.
  Conserva horas completas nuevas, minutos históricos, consecutivos HE/CP,
  reservas, revisiones, anulaciones y auditoría. La interfaz incorpora HE tras
  confirmación y concilia snapshots sin duplicar.
- Asistencia: comandos/validación y transacciones independientes en
  attendance-store; cuatro marcaciones, reloj de servidor, contador local,
  horarios con vigencia/copia histórica, correcciones y exportación XLSX.
- Netlify: frontend en dist y funciones workflow/server. El build aísla el
  runtime productivo de emuladores, pruebas y fixtures; mantiene la solución ESM
  de Firebase Admin/jwks-rsa/jose y recursos externos de Firestore.

Se comprobaron ingreso/cierre de sesión, perfiles inactivos, accesos directos,
áreas, navegación lateral, marcaciones/refrigerio/salida, horarios diferentes e
históricos, cambios de fecha, correcciones auditadas, Excel, HE y CP completos,
aprobación/rechazo, origen de horas, saldos, anulación, descanso realizado/no
realizado y calendario. El descanso sigue requiriendo confirmación manual.

## Matriz definitiva de permisos

| Función                           | Trabajador                                                   | Jefe                                                               | Administrador                                                 |
| --------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------- |
| HE propias                        | Registrar y consultar                                        | Registrar, consultar y autoaprobar mediante revisión explícita     | Gestión según alcance administrativo, sin alta personal nueva |
| Revisar/anular HE                 | No                                                           | Personal de áreas autorizadas y propios conforme a reglas vigentes | Gestión autorizada                                            |
| CP propias                        | Solicitar con HE aprobadas y consultar                       | Igual, con autoaprobación financiera autorizada                    | Gestión autorizada del personal                               |
| Anulación CP                      | Solicitar antes del inicio con motivo                        | Autorizar/denegar o anular directamente antes del inicio           | Igual conforme a permisos                                     |
| Confirmar descanso / no realizado | No                                                           | Personal autorizado, después del fin                               | Personal autorizado, después del fin                          |
| Saldos / estadísticas             | Saldos propios; sin estadísticas del equipo                  | Áreas autorizadas                                                  | Alcance administrativo existente                              |
| Calendario                        | Proyección compartida mínima, sin razones ni saldos privados | Áreas autorizadas                                                  | Proyección permitida                                          |
| Marcación asistencia              | Propia                                                       | Propia                                                             | Sin nueva marcación administrativa propia                     |
| Historial asistencia              | Propio                                                       | Áreas autorizadas y propio                                         | Personal autorizado                                           |
| Horarios                          | Consulta propia                                              | Asignar trabajadores autorizados; consulta propia                  | Asignar trabajadores/jefes autorizados                        |
| Corrección asistencia             | No                                                           | Trabajadores autorizados, nunca asistencia de un jefe              | Personal autorizado, incluidos jefes                          |
| Excel asistencia                  | No                                                           | Historial autorizado por área                                      | Historial autorizado                                          |
| Administración usuarios           | No                                                           | No                                                                 | Consulta; modificaciones mediante Firebase Console            |

No se amplió la autoaprobación financiera del jefe a su asistencia. Los perfiles
actuales y futuros se autorizan por Firebase Authentication, rol, active y área;
no por listas fijas de UID. Un perfil inválido/inactivo no puede escribir.
JPAREDES conserva exclusivamente Inventario salvo autorización explícita de otras
áreas en su perfil. JBERNALES no se modificó ni se utilizó para pruebas reales.

## Seguridad

- Backend verifica ID token con comprobación de revocación/usuario deshabilitado;
  no acepta UID/rol del cuerpo como identidad del solicitante.
- Valida perfil actual dentro de la transacción, rol y área del trabajador y área
  original del registro para gestión. Los reintentos revalidan esa autorización.
- Todas las escrituras financieras, de asistencia, perfiles, saldos y contadores
  desde SDK de navegador están denegadas por reglas. Admin SDK omite esas reglas:
  por eso se prueban también las validaciones del backend y su cuenta de servicio.
- Desactivar una cuenta debe incluir `users/{uid}.active=false` para cortar las
  lecturas mediante reglas, además de la medida en Authentication. Deshabilitar
  solo Authentication no sustituye esa condición de perfil para tokens ya emitidos.
- Límite de cuerpo, origen exacto, UUID/fingerprint, límites de solicitudes,
  bloqueos por trabajador y transacciones conservados. No se quitaron validaciones
  ni verificación de revocación para mejorar tiempos.
- Marcación usa hora del servidor y fecha de Perú; un timestamp enviado por el
  trabajador se rechaza. Las correcciones llevan motivo, versión, orden temporal,
  control de fecha futura y comprobación de jornadas anterior/siguiente.
- Horario de cada jornada queda congelado. Una asignación simple no altera
  jornadas ya existentes; una regularización histórica es explícita y auditada.
- Reglas prueban privacidad aun para IDs deterministas de jornadas inexistentes.
- Exportación consulta áreas autorizadas por lotes; textos OOXML son inlineStr,
  no fórmulas, y fechas/duraciones/minutos se mantienen numéricos. No se carga la
  librería durante login. No genera solicitudes HE ni cambia saldos.
- Se escanearon **342 blobs del historial Git local**, incluyendo claves en JSON
  con saltos de línea escapados, sin hallazgos de patrones
  de clave privada/token ni nombres de respaldos/credenciales sensibles. La
  revisión del árbol pendiente también excluye credenciales, .env y respaldos.
  Es un escaneo por patrones y nombres, no una certificación de ausencia absoluta
  de secretos. Las claves reales no se leyeron ni se regeneraron.

Los registros de login/servidor exponen códigos de error y tiempos, no credenciales
o cuerpos financieros. Los reportes de rendimiento contienen únicamente nombres
de operación y números. Los fixtures de emuladores nunca forman parte del build.

## Resultados finales de pruebas

| Verificación                   | Resultado                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| TypeScript frontend y servidor | Correcto, Node 24                                                                         |
| Unitarias                      | 173 correctas, 22 archivos                                                                |
| Seguridad                      | 65 correctas, 14 archivos, Firestore Emulator aislado                                     |
| Navegador                      | 13 correctas; repetición final de 4,2 min con detección de errores JavaScript/React       |
| Integración adaptador Netlify  | 23 solicitudes correctas con Auth/Firestore Emulator, Node 24.22.2                        |
| Concurrencia/idempotencia      | Incluidas en seguridad y navegador: HE superpuestas, reservas, devoluciones y marcaciones |
| Backup/restore lógico          | Pruebas incluidas en seguridad; restauración solo a emuladores                            |
| ESLint                         | Cero errores; siete advertencias existentes de Fast Refresh                               |
| npm audit                      | 22 moderadas; cero altas y cero críticas; sin actualización forzada                       |
| Build producción               | npm.cmd run build correcto, Node 24.22.2                                                  |
| ZIP workflow aislado           | Cuatro comprobaciones con 503 controlado; sin red/credenciales y require(ESM) desactivado |

Las pruebas escribieron únicamente datos ficticios en demo-sanicenter. Seguridad
usa puerto 8095; UI/integración usa Auth 9099, Firestore 8085 y app 8080. No se
restauró el respaldo privado sobre los emuladores que las pruebas limpian.

Comandos comprobados: npm.cmd test, tsc --noEmit, tsc --noEmit -p
tsconfig.server.json, npm.cmd run test:security, npm.cmd run test:e2e,
npm.cmd run test:netlify, npm.cmd run lint y npm.cmd run build.

## Rendimiento medido

### Navegador local y emuladores

Un contexto Chromium nuevo, Vite en desarrollo ya caliente y API local Node 24;
una muestra por flujo. Los tiempos se miden desde antes del clic/navegación hasta
la respuesta o una aserción de UI visible: incluyen sobrecarga de Playwright y no
son medidas exactas del primer píxel pintado ni percentiles de producción.

| Flujo                             | ms observados |
| --------------------------------- | ------------: |
| Pantalla de login lista           |       1030,65 |
| Login trabajador → shell          |        371,70 |
| Login admin posterior → shell     |        223,42 |
| Apertura Asistencia               |        946,51 |
| Apertura Compensaciones           |        187,32 |
| Regreso a Horas extras ya cargado |        122,63 |
| Apertura Administración           |        139,40 |
| Marcación → respuesta             |        112,46 |
| Marcación → siguiente botón       |        124,21 |
| Solicitud HE → respuesta          |        195,45 |
| Solicitud HE → fila visible       |        248,08 |
| Solicitud CP → respuesta          |        226,30 |
| Solicitud CP → fila visible       |        255,71 |

El segundo login utiliza caché caliente; no demuestra que admin sea más rápido
por su rol. Los tiempos de apertura incluyen módulos diferidos y sus lecturas.
El contador de asistencia no genera consultas/escrituras por segundo.

### Llamadas al SDK de Firestore

Captura de transacciones reales con spies del SDK en el emulador, una operación
por fila y un intento por transacción. No equivale a lecturas facturadas: las
consultas vacías tienen reglas de facturación propias y los reintentos cambian
los costos. El historial del escenario es pequeño.

| Operación                      | Referencias puntuales distintas | Consultas | Docs devueltos por consultas | Escrituras |
| ------------------------------ | ------------------------------: | --------: | ---------------------------: | ---------: |
| Alta HE                        |                               6 |         2 |                            0 |          5 |
| Solicitud CP                   |                               7 |         3 |                            1 |          5 |
| Ingreso asistencia sin horario |                               5 |         1 |                            0 |          4 |
| Inicio refrigerio posterior    |                               5 |         0 |                            0 |          4 |

Cada fila comienza con un getAll. Asistencia solicita seis referencias, de las
cuales cinco son distintas al ser actor y trabajador la misma persona. La
comprobación de horario del primer ingreso es limitada a un resultado; no se
consulta el historial completo para marcar. HE comprueba fechas adyacentes; CP
conserva las lecturas históricas necesarias para validar saldo y reservas.

Las pruebas de suscripciones confirman una por colección/área compartida por
consumidores. Trabajador en HE: dos listeners de negocio; CP propias: tres;
calendario: uno sin HE/CP; reloj asistencia: documento actual y horario limitado
a uno. Administración solo carga perfiles. A ello se añade el observador del
perfil autenticado, separado de los datos de negocio. Estos conteos se prueban
con spies; no se afirmó medir streams o facturación de producción.

### Build productivo

| Grafo estático del entry cliente     |     Antes | Después |
| ------------------------------------ | --------: | ------: |
| JavaScript sin comprimir, bytes      | 1.111.055 | 989.677 |
| Suma gzip de chunks iniciales, bytes |   343.709 | 303.813 |

Se difirieron 121.378 bytes de JS, 39.896 bytes en la suma gzip. Es el grafo
estático del entry; no incluye todos los chunks dinámicos que una ruta pueda
solicitar, CSS ni sobrecarga de red. El menú se descarga después de login. La
exportación queda fuera de ese grafo y se verificó su ausencia en las peticiones
del navegador durante login. Los tamaños finales de cada módulo diferido se
guardan en .netlify/reports/client-bundle.json.

Firebase y gráficos siguen siendo dependencias voluminosas. No se cambió el SDK,
la autenticación o las validaciones para reducir artificialmente el bundle.

### Producción existente: solo HTTP público

Se realizaron dos GET sin sesión, tokens, datos privados o escrituras. Una muestra
por URL desde la conexión del entorno de auditoría:

- `/`: HTTP 200; cabeceras en 2087,59 ms; descarga total 2092,80 ms.
- `/api/workflow?clock=1`: HTTP 405; cabeceras en 2224,11 ms; total 2225,30 ms.

El 405 indica que el despliegue existente no admite ese GET; no es un 502 de carga
ESM. No verifica la versión local aún sin publicar. Estas muestras incluyen la
red y no distinguen CDN, arranque frío y ejecución; no permiten atribuir la
demora a Firebase ni medir el login/registro real. No se utilizaron contraseñas
reales ni se emitieron solicitudes financieras de prueba.

## Compatibilidad con producción y límites

No se cambiaron usuarios, UID, contraseñas, perfiles, registros históricos o
contadores reales. Las reglas financieras conservan su política; Asistencia
agrega colecciones y reglas de forma aditiva. No hay migración destructiva.

El decoder admite timestamps Firestore y fechas ISO. Los documentos históricos
sin version se consideran versión cero. Los estados antiguos activo/anulado se
conservan: **activo no equivale a aprobación** y no genera saldo utilizable.
Las consultas de un jefe requieren area en los documentos; el código no inventa
un área para históricos. No se convierte activo en aprobada ni se rellena area
sin autorización. Los minutos históricos no se redondean; las solicitudes nuevas
conservan la regla de horas completas aprobada previamente.

La compatibilidad se verificó mediante código/fixtures, sin descargar otra copia
del dataset real. La auditoría previa y el respaldo existentes son antecedentes;
no se afirma que representen todas las escrituras actuales. Cualquier reparación
de un histórico no conforme requeriría diagnóstico y autorización puntual.

Riesgos pendientes: 22 avisos moderados del árbol de dependencias, siete avisos
de lint, crecimiento del historial financiero y cuotas/latencia reales de
Firestore/Netlify no ensayadas bajo carga. Exportaciones grandes usan memoria del
navegador y varios lotes, no una instantánea transaccional global. Debe validarse
con la empresa la distribución semanal y el uso del indicador interno de extra;
no produce reconocimiento o rechazo automático de sobretiempo.

No hay evidencia en esta auditoría de un bloqueo por facturación para el diseño
actual: se reutilizan Firestore/Auth y las Functions existentes en Netlify, sin
Cloud Functions de Firebase. Eso no garantiza costo cero ni capacidad ilimitada.
Se deben respetar las cuotas y el plan contratado, sin habilitar facturación aquí.

## Configuración y recursos pendientes

### Firebase

- Conservar sanicenterdb, usuarios oficiales, Authentication email/password,
  dominios autorizados y mapeo de nombres existente. JBERNALES sigue trabajador
  de Inventario; JPAREDES solo gestiona Inventario según su perfil autorizado.
- Conservar counters/overtime.lastNumber y counters/compensations actuales.
  No ejecutar inicialización ni reiniciar CP porque ya existe según la activación
  previa. No generar cuentas ni duplicar documentos.
- Publicar, solo con autorización, los seis índices nuevos preparados para
  attendance/workSchedules, preservando cualquier índice remoto adicional.
- Publicar solo las reglas locales revisadas; no abrir escrituras de navegador.
- Las nuevas colecciones attendance, workSchedules, attendanceAudit,
  attendanceWorkers y attendanceLimits se crean al operar el backend autorizado;
  no hay seed de producción. El jefe/admin asigna los horarios reales con su
  vigencia; sin asignación se permite marcar y queda pendiente de horario.

### Netlify

| Variables                                         | Contexto / alcance                             | Tratamiento                                                                          |
| ------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| VITE_REAL_FIREBASE_ENABLED                        | Production, Builds                             | true para conservar login real                                                       |
| VITE_FIREBASE_PROJECT_ID                          | Production, Builds                             | sanicenterdb                                                                         |
| VITE_FIREBASE_API_KEY / AUTH_DOMAIN / APP_ID      | Production, Builds                             | Conservar configuración pública existente, con sus nombres VITE_FIREBASE_* completos |
| VITE_WORKFLOW_API_URL                             | Production, Builds                             | Vacío; mismo origen                                                                  |
| VITE_REAL_FINANCIAL_WRITES_ENABLED                | Production, Builds                             | Conservar valor financiero autorizado vigente                                        |
| WORKFLOW_PRODUCTION_ENABLED / WORKFLOW_WRITE_MODE | Production, Functions                          | Conservar autorización financiera vigente; modos válidos disabled/enabled            |
| GOOGLE_CLOUD_PROJECT                              | Production, Functions                          | sanicenterdb                                                                         |
| APP_ORIGIN                                        | Production, Functions                          | https://sanicenterhorasextras.netlify.app, sin barra final                           |
| FIREBASE_SERVICE_ACCOUNT_JSON                     | Production, Functions si el plan ofrece scopes | Conservar secreto actual fuera del código, sin regenerarlo                           |
| ATTENDANCE_ENABLED                                | Production, Functions                          | false durante publicación inicial; true solo tras autorización                       |
| VITE_ATTENDANCE_ENABLED                           | Production, Builds                             | false durante publicación inicial; true requiere nuevo build autorizado              |
| NODE_VERSION                                      | Build                                          | 24, conforme a netlify.toml y .nvmrc                                                 |

No configurar emuladores, ADC personal ni listas de UID en producción. La cuenta
de servicio existente necesita get/list/create/update de documentos y lectura
Auth para revocación, conforme al rol local preparado; no requiere permisos de
eliminación, modificación de usuarios, reglas o IAM. No se cambió ese rol.

El secreto jamás lleva prefijo VITE_. Las variables de netlify.toml no sustituyen
las variables de runtime de Functions. Verificar contextos/scopes permitidos por
la cuenta y reconstruir el despliegue cuando cambien:
[documentación Netlify](https://docs.netlify.com/build/functions/environment-variables/).
No publicar mediante arrastrar solo dist, pues faltaría el backend.

## Procedimiento de publicación: no ejecutado

1. Revisar y aprobar esta versión, sus cambios Git y el alcance administrativo.
   Conservar una referencia/artifactos recuperables. Si se autoriza commit/push,
   comprobar antes la publicación automática de main para no saltarse este orden.
2. Registrar el deploy vigente y las configuraciones actuales en ubicación privada,
   sin imprimir secretos. Confirmar el punto de recuperación. El respaldo anterior
   no cubre automáticamente escrituras posteriores: un nuevo checkpoint coherente,
   si se necesita, requiere autorización de respaldo y pausa de escritores. No se
   generó otro durante esta auditoría. La pausa debe abarcar todos los escritores
   y despliegues capaces de operar; no basta cambiar el indicador del frontend.
   Ensayar restauración solo en emulador
   privado, separado del emulador de tests que se limpia.
3. Comparar el inventario de índices autorizado con el local; conservar los remotos
   que no pertenezcan a esta entrega. Publicar primero índices aditivos y esperar
   READY. No usar --force ni aceptar eliminación de índices ajenos.
4. Publicar las reglas revisadas. Son compatibles con las lecturas financieras
   existentes y mantienen cerradas todas las escrituras directas. El frontend viejo
   no consulta Asistencia, de modo que el agregado no obliga a migrar datos.
5. Publicar conjuntamente frontend y funciones nuevas en el sitio existente, con
   ATTENDANCE_ENABLED=false y VITE_ATTENDANCE_ENABLED=false, **sin cambiar los
   indicadores financieros vigentes**. Dejar el login real habilitado. Usar el
   build completo de Netlify desde esta raíz: npm.cmd ci y npm.cmd run build;
   Netlify usa netlify.toml, dist y las funciones preparadas/internas de Nitro.
6. Con autorización de publicación, la CLI vinculada al sitio existente admite
   `netlify deploy --build --prod` desde la raíz, o el build conectado a Git sobre
   el commit aprobado. No crear otro sitio ni publicar solo archivos estáticos.
   El comando de deploy **no se ejecutó** en esta auditoría. Referencia:
   [CLI deploy de Netlify](https://cli.netlify.com/commands/deploy/).
7. Comprobar deploy ready, server disponible, workflow sin 502/ERR_REQUIRE_ESM y
   configuración de login. Un POST sin token debe rechazarse; no crear HE/CP ni
   asistencia reales para hacer smoke tests automáticos. Verificar que las reglas
   e índices publicados son los aprobados y preservar el resto de variables.
8. Tras la autorización específica para Asistencia, configurar sus dos indicadores
   en true y generar un nuevo build/deploy conjunto. Confirmar scopes/Production,
   funcionamiento de los roles y asignar horarios reales por responsables. El
   primer uso real lo realiza el personal autorizado, con auditoría conservada.

## Reversión segura

- Para un incidente de Asistencia, desactivar sus dos indicadores mediante un
  despliegue autorizado; conservar la versión financiera compatible. No cambiar
  login, usuarios, saldos o contadores. Mantener los índices y las reglas aditivas.
- Si el incidente afecta la parte financiera, autorizar la pausa de escrituras
  con WORKFLOW_WRITE_MODE=disabled y el indicador público financiero false, junto
  al despliegue necesario. La lectura/login pueden conservarse; advertir que las
  solicitudes ya iniciadas pueden terminar antes de la pausa efectiva.
- Cambiar una variable en la UI no garantiza que todos los deploys ya existentes
  queden actualizados. Verificar el deploy efectivamente publicado y el alcance
  de las variables, incluidos endpoints de despliegues históricos. Una pausa
  global requiere cerrar todas esas vías, no solo sustituir la página principal.
  En un incidente crítico, cualquier contención mediante IAM/credenciales requiere
  autorización específica; no se revocan ni rotan automáticamente como rollback.
- Revertir únicamente a código compatible con los estados nuevos y los datos ya
  escritos. No volver ciegamente a f23a5f5 si ya existen no_realizada u operaciones
  nuevas; preferir la entrega auditada con Asistencia cerrada o una versión de
  mantenimiento revisada. No degradar las reglas de área para recuperar un botón.
- No borrar las nuevas colecciones, auditorías, proyecciones ni registros. No
  rebobinar HE/CP y no restaurar todo el respaldo sobre la base activa: podría
  destruir operaciones legítimas posteriores.
- Recuperación de datos: comparar respaldo, auditoría y estado actual en emulador
  privado; preparar reparación puntual y autorizarla por separado. El restaurador
  incluido bloquea producción. El respaldo lógico de Firestore no sustituye una
  recuperación de contraseñas/credenciales de Authentication, que no se tocaron.

## Git y limpieza

Rama local main; HEAD f23a5f5. La entrega completa sigue sin commit. No se hizo
push, merge, rebase ni despliegue y no se actualizaron referencias remotas durante
esta auditoría. Se preservaron los cambios de las etapas 1–3.

Eliminados en la etapa 1: demoData.ts, sin consumidores comprobados, bun.lock
obsoleto, @hookform/resolvers y su dependencia huérfana, y 43 logs antiguos.
No se eliminan pruebas, respaldos, credenciales locales, node_modules ni componentes
reutilizables. Las rutas antiguas necesarias se conservan como redirecciones,
no como pantallas duplicadas. El calendario y los gráficos se trasladaron sin duplicarlos.

Los artefactos de build, reportes, Excel ficticio y trazas permanecen en carpetas
ignoradas. Se conservaron configuraciones de TypeScript, reglas/índices y scripts
de seguridad, respaldo y empaquetado. Los componentes UI de base con referencias
en su biblioteca se mantienen, aunque el tree shaking no los incluya en producción;
no se declaran código muerto solo por no aparecer en el bundle.

Se retiraron cuatro transformadores temporales de uso único sin referencias,
todos ignorados: .netlify/audit-replay.mjs, audit-test-isolation.mjs,
stage2-refactor.mjs y stage2-store.mjs. Se conservan los escáneres de solo lectura
y los reportes de esta auditoría. No se borró ningún archivo funcional adicional.

Reportes reproducibles locales: .netlify/reports/{audit-browser-performance,
integral-firestore-metrics,client-bundle,client-bundle-before,history-secret-scan,
audit-dependencies,audit-public-http}.json y .netlify/production-readiness.json.
No contienen contraseñas, tokens ni datos financieros reales.

El inventario de cambios respecto de HEAD se adjunta a continuación.

### Inventario completo respecto de HEAD

- Modificado: `.env.example`.
- Modificado: `.gitignore`.
- Modificado: `.prettierrc`.
- Modificado: `FIREBASE_WORKFLOW.md`.
- Modificado: `NETLIFY_FIREBASE.md`.
- Modificado: `PUBLICACION_FINAL.md`.
- Modificado: `README.md`.
- Eliminado: `bun.lock`.
- Modificado: `e2e/workflow.spec.ts`.
- Modificado: `firestore.indexes.json`.
- Modificado: `firestore.rules`.
- Modificado: `package-lock.json`.
- Modificado: `package.json`.
- Modificado: `scripts/build-netlify.mjs`.
- Modificado: `scripts/check-workflow-package.mjs`.
- Modificado: `scripts/dev-normal.ts`.
- Modificado: `security/http-auth.test.ts`.
- Modificado: `security/production.test.ts`.
- Modificado: `server/http.ts`.
- Modificado: `server/workflow-store.ts`.
- Modificado: `src/components/app/AppShell.tsx`.
- Modificado: `src/components/app/WorkflowActions.tsx`.
- Modificado: `src/components/app/ui.tsx`.
- Modificado: `src/components/ui/sidebar.tsx`.
- Modificado: `src/routeTree.gen.ts`.
- Modificado: `src/routes/__root.tsx`.
- Modificado: `src/routes/admin.tsx`.
- Modificado: `src/routes/compensaciones.tsx`.
- Modificado: `src/routes/dashboard.tsx`.
- Modificado: `src/routes/horas.tsx`.
- Modificado: `src/routes/index.tsx`.
- Modificado: `src/routes/resumen.tsx`.
- Modificado: `src/routes/solicitudes.tsx`.
- Modificado: `src/services/auth.ts`.
- Modificado: `src/services/dashboard.ts`.
- Eliminado: `src/services/demoData.ts`.
- Modificado: `src/services/financial-access.test.ts`.
- Modificado: `src/services/ledger.ts`.
- Modificado: `src/services/store.ts`.
- Modificado: `src/services/workflow.ts`.
- Modificado: `src/types/index.ts`.
- Modificado: `vite.config.ts`.
- Nuevo: `e2e/attendance.spec.ts`.
- Nuevo: `e2e/audit-performance.spec.ts`.
- Nuevo: `e2e/browser-fixture.ts`.
- Nuevo: `ops/AUDITORIA_INTEGRAL.md`.
- Nuevo: `ops/ETAPA_1.md`.
- Nuevo: `ops/ETAPA_2.md`.
- Nuevo: `ops/ETAPA_3_ASISTENCIA.md`.
- Nuevo: `security/attendance.test.ts`.
- Nuevo: `security/dependency-compatibility.test.ts`.
- Nuevo: `security/final-workflow.test.ts`.
- Nuevo: `security/integral-metrics.test.ts`.
- Nuevo: `server/attendance-command.ts`.
- Nuevo: `server/attendance-store.ts`.
- Nuevo: `src/components/app/NavigationFrame.tsx`.
- Nuevo: `src/components/app/WorkflowActions.test.tsx`.
- Nuevo: `src/components/attendance/AttendanceClock.test.tsx`.
- Nuevo: `src/components/attendance/AttendanceClock.tsx`.
- Nuevo: `src/components/attendance/AttendanceCorrection.tsx`.
- Nuevo: `src/components/attendance/AttendanceTable.tsx`.
- Nuevo: `src/components/attendance/ScheduleManager.tsx`.
- Nuevo: `src/modules/compensaciones/PersonalCompensations.tsx`.
- Nuevo: `src/modules/compensaciones/RestCalendar.tsx`.
- Nuevo: `src/modules/compensaciones/TeamCompensations.tsx`.
- Nuevo: `src/modules/horas/BalanceSummary.tsx`.
- Nuevo: `src/modules/horas/OvertimeRecords.tsx`.
- Nuevo: `src/modules/horas/OvertimeStatistics.tsx`.
- Nuevo: `src/routes/asistencia.tsx`.
- Nuevo: `src/services/attendance-calculations.test.ts`.
- Nuevo: `src/services/attendance-calculations.ts`.
- Nuevo: `src/services/attendance-data.test.ts`.
- Nuevo: `src/services/attendance-export.test.ts`.
- Nuevo: `src/services/attendance-export.ts`.
- Nuevo: `src/services/attendance-permissions.ts`.
- Nuevo: `src/services/attendance.ts`.
- Nuevo: `src/services/confirmed-records.ts`.
- Nuevo: `src/services/immediate-overtime.test.tsx`.
- Nuevo: `src/services/module-data.ts`.
- Nuevo: `src/services/module-subscriptions.test.tsx`.
- Nuevo: `src/services/overtime-view.test.ts`.
- Nuevo: `src/services/overtime-view.ts`.
- Nuevo: `src/services/rest-outcome.test.ts`.
- Nuevo: `src/services/workflow-clock.test.tsx`.
- Nuevo: `src/services/workflow-clock.ts`.
- Nuevo: `src/services/workflow-performance.ts`.
- Nuevo: `src/services/workflow-time.ts`.
- Nuevo: `src/test/horas-view.test.tsx`.
- Nuevo: `src/test/module-navigation.test.tsx`.
- Nuevo: `src/types/attendance.ts`.
