# Análisis y decisiones de diseño: torneos, equipos e inscripciones

Documento preparado para la evaluación del bloque de torneos, equipos e
inscripciones. Su objetivo es permitir que cualquier integrante del grupo pueda
ubicar el código, explicar el diagnóstico, comparar alternativas y defender las
decisiones tomadas.

## Base de la revisión

La primera revisión del flujo de inscripciones se hizo el 13 de octubre
de 2026. Esta guía toma como base `dev` después de integrar los permisos
del organizador (`e62b639`) y las reglas compartidas (`2672f2b`).
[Repositorio de la entrega](https://github.com/NikolasRamos/Proyecto-final-TUP/tree/main).

| Requisito                           | Evidencia                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Proyecto y repositorio accesibles   | Rama de entrega `main` y [TorneX en producción](https://www.tornex.com.ar/). |
| Análisis de código real             | Secciones 1 a 5 de este documento, con diagnóstico, alternativas, decisiones y costos.                 |
| Código y documentación localizables | Referencias a servicios, migraciones y pruebas. [Índice de documentación](../README.md#documentación). |

## Resumen ejecutivo

El problema más delicado del bloque no es el CRUD, sino mantener las reglas de
negocio cuando varios equipos intentan inscribirse en un torneo:

- solo se admiten inscripciones cuando el torneo está `open`;
- el equipo debe existir;
- el cupo máximo no puede superarse;
- un equipo no puede estar inscrito dos veces en el mismo torneo;
- un retiro debe liberar cupo sin borrar el historial;
- un equipo con historial de inscripciones no puede eliminarse;
- dos solicitudes concurrentes no deben ocupar el último cupo simultáneamente.

La solución conserva servicios pequeños, validaciones en el borde de la API,
restricciones en PostgreSQL y transacciones de Sequelize. La inscripción se
coordina en el servicio. En los formatos, Strategy separa las validaciones
según la modalidad elegida.

## 1. Código analizado

### Flujo principal

| Ubicación                                                                                                                        | Responsabilidad                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [`backend/services/registrations.service.js`](../backend/services/registrations.service.js#L8)                                   | Inscribir, retirar y listar equipos en torneos. Contiene las reglas de negocio y las transacciones. |
| [`backend/controllers/registrations.controller.js`](../backend/controllers/registrations.controller.js#L13)                      | Traducir los resultados del servicio a respuestas HTTP `201`, `400`, `404`, `409` y `500`.          |
| [`backend/schemas/registration.schema.js`](../backend/schemas/registration.schema.js#L5)                                         | Validar identificadores, estado y paginación antes de ejecutar el servicio.                         |
| [`backend/models/TournamentRegistration.js`](../backend/models/TournamentRegistration.js#L5)                                     | Representar una inscripción con estados `registered` y `withdrawn`.                                 |
| [`backend/migrations/004-create-tournament-registrations.cjs`](../backend/migrations/004-create-tournament-registrations.cjs#L3) | Crear claves foráneas, unicidad e índices en PostgreSQL.                                            |
| [`backend/routes/tournaments.routes.js`](../backend/routes/tournaments.routes.js#L25)                                            | Exponer los endpoints de creación, retiro y listado.                                                |

### Código relacionado

- Estados y eliminación de torneos:
  [`backend/services/tournaments.service.js`](../backend/services/tournaments.service.js#L3).
- Creación transaccional de equipo y capitán, integrantes y eliminación
  protegida:
  [`backend/services/teams.service.js`](../backend/services/teams.service.js#L6).
- Migración de integrantes y unicidad por equipo:
  [`backend/migrations/003-create-team-members.cjs`](../backend/migrations/003-create-team-members.cjs#L3).
- Pruebas de servicios y rutas:
  [`registrations.service.test.js`](../backend/tests/registrations.service.test.js#L48),
  [`registrations.routes.test.js`](../backend/tests/registrations.routes.test.js#L19),
  [`teams.service.test.js`](../backend/tests/teams.service.test.js#L46) y
  [`teams.routes.test.js`](../backend/tests/teams.routes.test.js#L35).

## 2. Diagnóstico

### 2.1 Integridad y concurrencia del cupo

Una implementación que solamente cuente inscripciones y luego inserte puede
fallar ante dos peticiones simultáneas. Ambas podrían leer que queda un lugar y
crear dos registros, superando `maxParticipants`.

Para evitarlo, `registerTeamInTournament` ejecuta la operación dentro de una
transacción y bloquea la fila del torneo con `LOCK.UPDATE`. Las solicitudes para
el mismo torneo quedan serializadas durante la sección crítica: se comprueba el
estado, el equipo, el duplicado y el cupo antes de crear o reactivar la
inscripción.

Conceptos aplicados:

- transacción atómica;
- bloqueo pesimista de la fila compartida;
- validación de reglas en la capa de servicio;
- restricción única en base de datos como defensa final.

La transacción y el bloqueo son mecanismos de persistencia, no patrones GoF.

### 2.2 Duplicados

La aplicación consulta si ya existe la combinación `tournamentId + teamId` para
devolver un resultado entendible. PostgreSQL también posee un índice único para
esa combinación. La segunda protección cubre una colisión concurrente que
pudiera ocurrir después de la consulta inicial.

El servicio convierte `SequelizeUniqueConstraintError` en el resultado de
negocio `already_registered`, que el controlador traduce a `409 Conflict`.

### 2.3 Conservación del historial

Retirar un equipo no elimina la fila. Cambia el estado de `registered` a
`withdrawn`. Esto permite:

- auditar que el equipo estuvo inscrito;
- consultar equipos retirados;
- liberar el cupo sin perder información;
- reactivar el mismo registro si vuelve a inscribirse y todavía hay lugar.

La contrapartida es que la tabla conserva más filas y todas las consultas de
cupo deben filtrar explícitamente `status: "registered"`.

### 2.4 Eliminación de equipos y torneos

Las claves foráneas de `tournament_registrations` usan `ON DELETE RESTRICT`.
Además, `deleteTeam` consulta el historial y devuelve `has_registrations` antes
de destruir el equipo. El controlador responde `409 Conflict` con un mensaje de
negocio en lugar de exponer un error de PostgreSQL.

Los torneos solo pueden eliminarse en estado `draft`. Una vez abiertos,
iniciados, finalizados o cancelados se conservan como historial.

### 2.5 Separación de responsabilidades

- **Schemas:** validan datos externos.
- **Controladores:** manejan HTTP y códigos de respuesta.
- **Servicios:** contienen las reglas y coordinan modelos/transacciones.
- **Modelos y migraciones:** representan y protegen la persistencia.

Esta separación favorece la responsabilidad única y permite probar las reglas
sin levantar un servidor real. No se afirma que el proyecto aplique todos los
principios SOLID; solo se identifica la separación concreta presente.

### 2.6 Propiedad de los torneos

Los torneos del prototipo guardaban el `organizerId` ingresado en el formulario.
Como ese número podía coincidir con el ID de una cuenta creada después,
reutilizarlo como prueba de propiedad podía otorgar permisos sobre otro torneo.

La [migración 017](../backend/migrations/017-link-tournament-organizer-accounts.cjs)
agrega una columna opcional que el servidor completa a partir de la sesión.
Los datos anteriores siguen disponibles para los administradores. La decisión
evita asignaciones incorrectas y requiere una columna adicional y una consulta
de permisos por operación del organizador.

El [middleware de acceso](../backend/middlewares/tournament-access.middleware.js)
se reutiliza en edición, estado, eliminación, inscripciones y reportes. Esto
mantiene la misma regla aunque la petición venga de Postman o del navegador.
Las [pruebas de acceso](../backend/tests/guest-access.routes.test.js) cubren
cuentas ajenas, torneos del prototipo y el filtro de Mis torneos.

## 3. Alternativas consideradas

| Problema                                   | Alternativas                                                         | Decisión                                    | Motivo y costo                                                                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Evitar exceder el cupo                     | Contar sin transacción; bloqueo transaccional; trigger en PostgreSQL | Transacción y bloqueo de la fila del torneo | Mantiene la regla visible en el servicio y evita carreras. Reduce temporalmente la concurrencia sobre el mismo torneo.                  |
| Evitar inscripciones duplicadas            | Solo consulta previa; solo índice único; ambas defensas              | Consulta previa más índice único            | La consulta mejora el mensaje y la restricción garantiza integridad. Hay una consulta adicional.                                        |
| Retirar un equipo                          | Borrar la fila; conservarla con estado; tabla de auditoría separada  | Estado `withdrawn`                          | Es suficiente para el historial actual. Requiere filtrar las inscripciones activas.                                                     |
| Eliminar un equipo inscrito                | Borrado en cascada; permitir borrado y dejar referencia; restringir  | `RESTRICT` más respuesta `409`              | Prioriza integridad e historial. Impide borrar equipos usados incluso si la inscripción fue retirada.                                   |
| Coordinar el caso de inscripción           | Función de servicio directa; patrón **Facade**                       | Servicio directo                            | Ya existe un único punto de entrada. Una Facade adicional duplicaría esa función y agregaría archivos/pruebas.                          |
| Modelar inscripción y retiro como acciones | Funciones directas; patrón **Command**                               | Funciones directas                          | No existen cola, reintentos, deshacer ni auditoría de comandos. Command agregaría objetos sin beneficio actual.                         |
| Crear entidades                            | Sequelize directo; **Factory**; **Builder**                          | Sequelize más schemas de Zod                | Hay una sola forma de crear cada entidad y el cuerpo completo llega en una petición. Factory/Builder no resolverían variaciones reales. |
| Comunicar reglas esperables                | Lanzar excepciones para todo; devolver resultados `outcome`          | Resultados explícitos                       | El controlador distingue estados esperables sin depender del texto de excepciones. El costo es más ramificación explícita.              |

### Patrones aplicados, revisados y pendientes

- **Facade (estructural):** reconsiderar si una inscripción coordina pagos,
  aprobación, lista de espera y notificaciones.
- **Command (comportamiento):** reconsiderar si las acciones deben encolarse,
  reintentarse, auditarse o deshacerse.
- **Strategy (comportamiento):** aplicado a las reglas de creación de Liga,
  Eliminación simple, Grupos + Playoff, Suizo, Free-for-all y Gauntlet, y a
  sus sorteos iniciales.
- **Factory (creacional):** el registro selecciona una estrategia existente.
  Evaluar una factoría si la creación de las estrategias pasa a requerir
  dependencias o distinta configuración.
- **Observer (comportamiento):** candidato para actualizar posiciones,
  estadísticas y notificaciones después de registrar resultados.
- **Builder (creacional):** no es necesario mientras cada entidad tenga un
  único formulario de creación validado por Zod.
- **Singleton (creacional):** el módulo de base de datos exporta una instancia
  compartida, pero no se presenta como una implementación formal del patrón
  Singleton; se aprovecha el sistema de módulos de JavaScript.

No aplicar un patrón también es una decisión de diseño válida. La consigna no
exige una cantidad mínima de patrones y prioriza que cada decisión esté
fundamentada.

## 4. Decisión

Se decidió mantener la solución actual con estas reglas:

1. Controladores HTTP delgados y servicios responsables del negocio.
2. Validaciones de entrada con Zod antes de acceder a persistencia.
3. Transacción y bloqueo del torneo para crear o retirar inscripciones.
4. Restricciones únicas y claves foráneas como última defensa de integridad.
5. Retiro lógico mediante `withdrawn`, conservando el historial.
6. Resultados `outcome` para situaciones esperables y excepciones para fallas
   inesperadas.
7. Strategy encapsula las validaciones y el sorteo inicial de las seis
   modalidades disponibles.

La decisión evita sobreingeniería y cubre las reglas actuales. Si el flujo
incorpora pagos, aprobaciones, eventos o procesamiento en segundo plano, deberá
revisarse el límite del servicio y reconsiderar Facade, Command u Observer.

## 5. Evidencia y trade-offs

### Evidencia directa

- Transacción y bloqueo de inscripción:
  [`registrations.service.js`, líneas 8-68](../backend/services/registrations.service.js#L8).
- Retiro lógico transaccional:
  [`registrations.service.js`, líneas 72-106](../backend/services/registrations.service.js#L72).
- Listado paginado con datos básicos del equipo:
  [`registrations.service.js`, líneas 110-156](../backend/services/registrations.service.js#L110).
- Claves foráneas `RESTRICT` e índice único:
  [`004-create-tournament-registrations.cjs`, líneas 13-62](../backend/migrations/004-create-tournament-registrations.cjs#L13).
- Eliminación protegida del equipo:
  [`teams.service.js`, líneas 44-69](../backend/services/teams.service.js#L44).
- Transiciones y eliminación protegida del torneo:
  [`tournaments.service.js`, líneas 3-81](../backend/services/tournaments.service.js#L3).
- Registro ampliado de patrones evaluados:
  [`docs/design-patterns.md`](design-patterns.md).

### Trade-offs asumidos

| Beneficio                                                        | Costo aceptado                                                                            |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| El cupo no se supera con solicitudes concurrentes.               | Las inscripciones del mismo torneo se procesan secuencialmente durante la transacción.    |
| Se conserva el historial de retiros.                             | Las consultas deben filtrar el estado y la tabla crece con el historial.                  |
| La base impide duplicados y referencias rotas.                   | Algunas eliminaciones dejan de estar permitidas y requieren respuestas `409`.             |
| Los resultados `outcome` hacen explícitas las reglas esperables. | Los controladores contienen varias ramas de traducción a HTTP.                            |
| No hay abstracciones GoF prematuras.                             | Si el caso de uso crece mucho, el servicio deberá refactorizarse.                         |
| Se mantienen los datos históricos de demostración.               | La capitanía y la propiedad de torneos requieren vínculos explícitos con cuentas activas. |

## Pruebas y comprobaciones

### Evolución del listado de torneos (21 de octubre de 2026)

El listado incorporó búsqueda por nombre o descripción, filtros combinables,
paginación y ordenamiento mediante una lista cerrada de campos permitidos. El
ID se utiliza como segundo criterio de orden para que dos registros con el
mismo valor principal mantengan una posición estable entre páginas.

Se consideró encapsular cada criterio mediante **Strategy** o **Specification**,
pero no se aplicaron: actualmente solo existen tres filtros simples que
Sequelize puede combinar directamente. Introducir clases para cada criterio
agregaría archivos y pruebas sin resolver una variación compleja. Esta decisión
deberá revisarse si aparecen búsquedas reutilizables, rangos dinámicos o reglas
distintas según el rol del usuario.

El beneficio de la solución actual es un contrato pequeño y seguro, ya que el
cliente no puede enviar nombres arbitrarios de columnas para ordenar. El costo
es que cada nuevo campo de búsqueda u ordenamiento debe agregarse de forma
explícita al schema y al servicio.

El frontend conserva búsqueda, filtros, orden, página y límite en los
parámetros de la URL. Esto permite recargar, compartir el enlace y utilizar la
navegación anterior o siguiente sin perder el estado del listado. El costo es
validar esos parámetros también en el cliente y corregir automáticamente una
página que deje de existir después de aplicar filtros o eliminar registros.

El detalle de un torneo separa la visualización del modo de edición y exige
una confirmación visible antes de eliminar. La interfaz solo ofrece el borrado
para torneos en estado `draft`, pero la API continúa siendo la autoridad final
y puede responder `409` si el estado cambió en otra sesión. Esta duplicación
intencional mejora la experiencia sin trasladar la regla de negocio al
frontend.

Las pantallas de equipos reutilizan el mismo criterio: búsqueda y paginación
quedan representadas en la URL, mientras que creación, edición y eliminación
consumen la API existente. La interfaz confirma el borrado, pero no intenta
reproducir la regla del historial de inscripciones: si el equipo ya participó,
la API responde `409` y la pantalla explica el conflicto. Así se evita que dos
implementaciones distintas decidan si un equipo puede eliminarse.

El detalle del torneo incorpora la apertura de inscripciones, el listado de
equipos activos y las acciones de alta y retiro. La pantalla oculta las
acciones cuando el estado no las permite y excluye del selector los equipos ya
inscritos, pero la API sigue validando estado, cupo y duplicados. Después de
cada cambio se vuelve a consultar el servidor en lugar de asumir el resultado;
esto mantiene visible el estado confirmado por la base ante operaciones
simultáneas, a cambio de una petición adicional.

Se mantuvo el servicio de inscripciones como punto único de coordinación y no
se agregó una **Facade**: el frontend solamente consume tres operaciones ya
cohesivas y una capa adicional duplicaría la interfaz sin simplificarla. Esta
decisión deberá revisarse si el flujo incorpora pagos, aprobaciones o
notificaciones.

El reporte exportable se genera en el backend con los datos completos del
torneo y todas sus inscripciones activas. No se construye a partir de la tabla
visible en React, porque esa vista puede estar paginada o desactualizada. El PDF
se produce en memoria y se envía como descarga, evitando archivos temporales en
el servidor. El beneficio es que la API conserva el control del contenido; el
costo es incorporar PDFKit como dependencia de producción y utilizar memoria
proporcional al tamaño del reporte.

No se aplicó **Builder** para el documento: actualmente existe un único formato
con secciones fijas y funciones pequeñas de composición. Si se agregan varios
tipos de informe o diseños configurables, Builder permitiría separar la
construcción de cada variante y deberá reconsiderarse.

Los datos de demostración se concentran en un seeder transaccional y reversible.
Sequelize registra su ejecución en `SequelizeData`, evitando duplicados, y el
`down` identifica únicamente los nombres definidos por la carga. Se eligió un
seeder en lugar de incluir datos en las migraciones porque el esquema es
obligatorio, mientras que la demostración debe poder agregarse y retirarse sin
alterar la estructura. Los identificadores históricos de esa carga se conservan
junto con los nuevos vínculos a cuentas reales
[descritos en el modelo de datos](database.md#identificadores-y-cuentas-de-usuario).

### Identificadores del prototipo (25 de octubre de 2026)

Se evaluaron UUID, enteros autoincrementales y un UUID interno acompañado por
un código público corto. Para el prototipo se eligieron enteros
autoincrementales porque simplifican URLs, formularios, pruebas manuales e
integración con el `idUsuario` entero del módulo de autenticación.

La decisión exige reconstruir las tablas de torneos, equipos, integrantes e
inscripciones. Se aceptó eliminar sus datos porque eran exclusivamente de
prueba. El costo futuro es necesitar una migración si el proyecto adopta UUID.
Para limitar ese costo, la validación y el tipo de identificador se
centralizaron y el resto del sistema no realiza operaciones aritméticas con los
IDs.

No se aplicó un patrón GoF: la variación es un contrato de datos transversal,
no una familia de algoritmos ni un proceso de construcción intercambiable.

El estado local revisado ejecuta:

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

Resultado histórico del 25/10/2026: **15 archivos de prueba y 175 pruebas
aprobadas**, incluidas las pruebas del frontend de esa revisión.

Casos importantes cubiertos:

- inscripción válida;
- torneo inexistente o no abierto;
- equipo inexistente;
- inscripción duplicada y colisión de unicidad;
- torneo sin cupo;
- reactivación de una inscripción retirada;
- retiro válido, inexistente o repetido;
- listado de activas y retiradas;
- protección al eliminar equipos con historial;
- validación de identificadores y paginación;
- errores internos sin exponer detalles sensibles.

### Catálogo definitivo de formatos (11 de noviembre de 2026)

#### Código analizado

- Catálogo y validación del backend:
  [`backend/models/Tournament.js`](../backend/models/Tournament.js) y
  [`backend/schemas/tournament.schema.js`](../backend/schemas/tournament.schema.js).
- Contrato y etiquetas del frontend:
  [`frontend/src/types/tournament.ts`](../frontend/src/types/tournament.ts).
- Formularios, detalle y filtros:
  [`CreateTournamentPage.tsx`](../frontend/src/pages/CreateTournamentPage.tsx),
  [`TournamentDetailPage.tsx`](../frontend/src/pages/TournamentDetailPage.tsx) y
  [`TournamentsPage.tsx`](../frontend/src/pages/TournamentsPage.tsx).
- Compatibilidad de datos anteriores:
  [`011-rename-group-stage-format.cjs`](../backend/migrations/011-rename-group-stage-format.cjs).

#### Diagnóstico

El catálogo anterior solo distinguía Liga, Eliminación directa y Fase de
grupos. Ese contrato no alcanzaba para representar todos los formatos que el
producto necesita ni proporcionaba claves estables para seleccionar futuras
reglas intercambiables.

Se definieron seis identificadores internos:

| Identificador        | Nombre visible     |
| -------------------- | ------------------ |
| `league`             | Liga               |
| `single_elimination` | Eliminación simple |
| `groups_playoff`     | Grupos + Playoff   |
| `swiss`              | Suizo              |
| `free_for_all`       | Free-for-all       |
| `gauntlet`           | Gauntlet           |

Los valores internos no dependen del idioma ni del texto mostrado al usuario.
Esto permite cambiar una etiqueta sin modificar datos persistidos, URLs o la
selección futura de estrategias.

#### Alternativas consideradas

| Alternativa                                                        | Beneficio                                    | Costo o problema                                           |
| ------------------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------- |
| Guardar directamente el nombre visible                             | Implementación inmediata                     | Acopla la base al idioma y dificulta renombrar etiquetas   |
| Mantener `group_stage` y cambiar solo su texto                     | Evita una migración                          | El identificador no expresa que el formato incluye playoff |
| Crear los seis identificadores estables y migrar el valor anterior | Contrato explícito y preparado para Strategy | Exige migración, actualización transversal y más pruebas   |

Se eligió la tercera alternativa. La migración `011` cambia únicamente
`group_stage` por `groups_playoff`; no elimina torneos ni modifica sus demás
datos.

#### Decisión

El catálogo forma parte del modelo, schemas, frontend, filtros, reportes, datos
de demostración, documentación y colección de Postman. Strategy ya se aplica a
las seis modalidades mediante una interfaz común,
`LeagueTournamentStrategy`, `SingleEliminationTournamentStrategy`,
`GroupsPlayoffTournamentStrategy`, `SwissTournamentStrategy`,
`FreeForAllTournamentStrategy`, `GauntletTournamentStrategy` y un registro que
selecciona la implementación usando `modality`.

Liga exige un mínimo de tres participantes, sean personas o equipos. No se
exige paridad ni potencia de dos porque todos contra todos puede programarse con
cualquier cantidad mayor o igual a tres. Eliminación simple acepta cupos de 2,
4, 8, 16 y sucesivos. Si al iniciar hay menos inscripciones que el cupo,
la llave usa pases libres para cubrir la potencia de dos más pequeña que
admite a todos los inscritos.

Grupos + Playoff define `playoffSpots`, `groupCount` y
`maxParticipantsPerGroup`. Los lugares del playoff deben ser potencia de dos y
divisibles por la cantidad de grupos. Los clasificados por grupo se derivan de
esa división y el cupo total se calcula multiplicando grupos por máximo del
grupo. Las posiciones usan puntos, diferencia y tantos a favor. Cuando los
criterios empatan en el corte, el coordinador define quién pasa y registra
el motivo. La creación y la edición en borrador calculan el
cupo automáticamente, y la configuración queda bloqueada al abrir
inscripciones. Los registros anteriores con configuración vacía conservan
compatibilidad para editar datos no estructurales.

Suizo admite cupos pares o impares desde cuatro participantes. Define
`swissRounds`, con un mínimo de una ronda y un máximo de
`maxParticipants - 1`, porque cada participante solo posee esa cantidad de
rivales distintos. La interfaz recomienda `ceil(log2(maxParticipants))`, pero
no la impone: el coordinador mantiene la decisión deportiva. Las rondas pueden
ajustarse mientras el torneo está en `draft` u `open` y se bloquean desde
`in_progress`. El tablero genera las rondas sucesivas según el puntaje, asigna
descansos cuando corresponde y evita repetir rivales. Free-for-All exige
un mínimo de tres participantes. El organizador elige por puntos o por
eliminación y cada método resuelve un ganador para la partida única.
Gauntlet exige al menos dos participantes. Aunque
este límite coincide con el mínimo general, su Strategy propia permite agregar
el orden de entrada y la permanencia del ganador sin condicionar otros formatos.

#### Evidencia y trade-offs

- Las rutas aceptan los seis valores y rechazan cualquier otro mediante Zod.
- El formulario de creación y la edición utilizan el mismo catálogo de tipos y
  etiquetas, reduciendo inconsistencias dentro del frontend.
- Los listados pueden filtrar por cualquiera de los seis formatos.
- Los reportes traducen los identificadores al nombre visible.
- `tournament-format-strategies.test.js` verifica el contrato, el registro y las
  reglas de las seis modalidades.
- Las pruebas de rutas comprueban que la API rechaza una Liga con cupo 2, una
  Eliminación simple con cupo 6, Grupos + Playoff sin configuración y Suizo sin
  rondas, además de un Free-for-all con cupo 2, aunque la petición no provenga
  del formulario.
- La suite completa aprobó **24 archivos y 313 pruebas** después de completar
  las Strategies de las seis modalidades en esa etapa.

El [registro de patrones](design-patterns.md) documenta el avance de las
partidas y sus decisiones posteriores al catálogo inicial.

El beneficio principal es extender cada formato sin modificar un bloque
central de condicionales. El costo es agregar clases, un registro y pruebas por
estrategia, además de reflejar en React la regla necesaria para una respuesta
inmediata. El backend continúa siendo la autoridad final. Más adelante se puede
exponer un endpoint de metadatos si las reglas dinámicas necesitan evitar esa
duplicación.

### Permisos, membresías y notificaciones

El rol habilita acciones generales y la propiedad o la capitanía determina
el recurso sobre el que se puede actuar. La creación de un torneo toma su
organizador de la sesión. Vincularlo con la columna de cuenta conserva los
identificadores históricos sin convertirlos en permisos.
[Middleware de acceso al torneo](../backend/middlewares/tournament-access.middleware.js) ·
[Pruebas por rol y propiedad](../backend/tests/guest-access.routes.test.js).

Las solicitudes e invitaciones guardan un trámite por equipo y cuenta. La
aceptación confirma la membresía en la misma transacción. La bandeja deriva
los avisos de esos trámites y guarda una lectura por evento y destinatario.
La unicidad y las transacciones mantienen los datos consistentes. La bandeja
requiere consultar las solicitudes visibles en cada carga.
[Servicio de membresías](../backend/services/team-membership-requests.service.js) ·
[Servicio de avisos](../backend/services/team-notifications.service.js).

### Evidencia de la revisión actual

El commit `2672f2b` pasó **429 pruebas** y compiló el frontend y las imágenes
de Docker. Se verificó que Vite y la imagen de la API carguen las reglas
compartidas. La migración `017` y la separación entre cuentas organizadoras se
verificaron con PostgreSQL local antes del despliegue de `e62b639`. En el
dominio público se comprobaron salud, catálogos y autenticación de **Mis
torneos**. El [recorrido manual](development.md#pruebas-manuales-del-prototipo)
permite repetir esas verificaciones con las cuentas de la entrega.

## Guion sugerido para la explicación grupal

### Demostración breve

1. Mostrar esta documentación y señalar los cinco apartados obligatorios.
2. Abrir `registerTeamInTournament` y explicar la transacción y el bloqueo.
3. Abrir la migración de inscripciones y mostrar `RESTRICT` y el índice único.
4. Abrir una prueba de cupo, duplicado o reactivación.
5. Explicar por qué el retiro cambia el estado en lugar de borrar la fila.
6. Explicar por qué Facade y Command se evaluaron pero no se aplicaron.
7. Mostrar cómo la propiedad del torneo y la capitanía se vinculan a cuentas.
8. Abrir el módulo compartido y señalar qué regla se cambia una sola vez.

### Diagnóstico en una frase

> El riesgo principal era perder integridad por inscripciones concurrentes o
> borrar historial; se resolvió con transacciones, bloqueo, restricciones de
> base de datos y retiro lógico, sin agregar patrones que todavía no aportan un
> beneficio concreto.

### Preguntas individuales probables

**¿Por qué usan una transacción?**
Porque validar cupo y crear o reactivar la inscripción debe ser una operación
atómica. Si falla un paso, no debe quedar un estado parcial.

**¿Por qué bloquean la fila del torneo?**
Para que dos solicitudes simultáneas no lean el mismo último cupo como
disponible.

**¿Por qué hay consulta de duplicado e índice único?**
La consulta permite responder con claridad; el índice garantiza la integridad
incluso si ocurre una carrera entre solicitudes.

**¿Por qué no borran una inscripción retirada?**
Porque el historial es información del dominio y permite auditar o reactivar la
inscripción.

**¿Por qué no usaron Facade?**
El servicio ya es el único punto de entrada del caso de uso. Otra capa no
ocultaría complejidad adicional en el estado actual.

**¿Por qué no usaron Command?**
Las acciones son sincrónicas y no necesitan cola, reintento, deshacer ni
auditoría de comandos.

**¿Qué patrón utilizan para los formatos?**
Strategy encapsula las reglas de cada formato. Las seis modalidades poseen una
implementación concreta y un registro selecciona la correspondiente mediante
`modality`. Esa implementación valida el torneo y genera su sorteo inicial.

**¿Por qué el identificador anterior no otorga permisos de organizador?**

El identificador anterior podía ingresarse a mano. La API toma la cuenta de
la sesión y usa `organizerAccountId` para comprobar quién puede gestionar
ese torneo.

**¿Cuál es el costo del bloqueo?**
Las operaciones sobre el mismo torneo esperan mientras la transacción está
activa. Se acepta porque prioriza no exceder el cupo.

## Preparación antes de la evaluación

### En la computadora que se presentará

```powershell
git switch main
git pull --ff-only origin main
npm.cmd ci
docker compose up -d postgres
npm.cmd run db:migrate
npm.cmd test
npm.cmd run dev
```

Si PowerShell bloquea `npm.ps1`, utilizar `npm.cmd`, como en los comandos
anteriores.

### Lista de control del grupo

- [ ] Confirmar que los integrantes pueden abrir `main` y la documentación en GitHub.
- [ ] Verificar la URL pública y las cuentas de prueba que usará el grupo.
- [ ] Abrir Docker Desktop antes de iniciar la demostración.
- [ ] Ejecutar migraciones y pruebas en la computadora de presentación.
- [ ] Tener Postman preparado con los endpoints de torneos, equipos e
      inscripciones.
- [ ] Repartir quién explica código, diagnóstico, alternativas, decisión y
      trade-offs.
- [ ] Repasar preguntas de las clases 4 a 7, aunque el patrón consultado no esté
      implementado.
- [ ] Cada integrante debe poder abrir una función propia y explicar por qué
      está diseñada de esa manera.

## Para la evaluación

Abrí el código del flujo de inscripción, su migración y una prueba de cupo o
duplicados. Mostrá el registro de [Strategy y reglas compartidas](design-patterns.md)
para explicar el problema de duplicación que se corrigió. Usá el
[alcance funcional](product-scope.md) para identificar qué está disponible en la
demostración y qué sigue en desarrollo.
