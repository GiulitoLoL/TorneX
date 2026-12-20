# API REST

Referencia del comportamiento implementado por la API. Debe actualizarse junto
con las rutas, validaciones y respuestas del backend.

La colección importable se encuentra en
[`postman/Gestion-Torneos.postman_collection.json`](../postman/Gestion-Torneos.postman_collection.json)
y su guía de uso en [`postman/README.md`](../postman/README.md).

## Convenciones

- URL local: `http://localhost:3000`.
- URL de producción en [TorneX](https://www.tornex.com.ar/). También disponible en el [dominio de Vercel](https://proyecto-final-tup.vercel.app/).
- Prefijo actual: `/api`.
- Solicitudes y respuestas: JSON.
- Identificadores: enteros positivos autoincrementales.
- Fechas de negocio: `AAAA-MM-DD`.
- Los listados devuelven `data` y `pagination`.
- Los errores devuelven al menos `message`; las validaciones pueden incluir
  `errors` con `field` y `message`.

Ejemplo paginado:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 0,
    "totalPages": 0
  }
}
```

## Salud

### `GET /api/health`

Comprueba que Express responde.

```json
{
  "status": "ok",
  "service": "gestion-torneos-api"
}
```

## Torneos

### Ocupación de inscripciones

`GET /api/tournaments/occupancy?page=1` es público y devuelve hasta seis torneos
abiertos, sin retirar y con fecha de fin vigente, ordenados por el cierre de
inscripción. La fecha de fin incluye todo ese día en Argentina.
Cada fila incluye `id`, `name`, `isTeamTournament`, `maxParticipants` y
`registrationCount`. Se cuentan equipos inscritos en torneos por equipos y
cuentas con inscripción activa en torneos individuales. `hasMore` indica si
hay otra página. El inicio calcula el porcentaje de ocupación con estos datos.

### Acceso por rol

Invitados y participantes pueden consultar torneos abiertos (`open`), en
preparación (`preparing`) o en curso (`in_progress`). El organizador también puede consultar sus propios torneos en
cualquier estado y el administrador puede consultar todos. La API aplica el
alcance al listado paginado y al detalle. Un detalle fuera del alcance responde
`404`.

Para crear torneos se requiere rol organizador o administrador. La edición, los
cambios de estado, la eliminación, el reporte y las inscripciones requieren ser
organizador del torneo o administrador. Las operaciones protegidas requieren
`Authorization: Bearer <token>`.

Una cuenta administradora puede inscribirse en un torneo individual o integrar
el plantel inscrito de un equipo. Mientras tenga una inscripción activa, las
operaciones de gestión sobre ese torneo responden `403 Forbidden`, incluidos
los cambios de estado, ajustes de cruces, resultados, inscripciones, retiros y
restauraciones. Conserva acceso de lectura y los permisos sobre otros torneos.
El detalle solicitado con una sesión de administrador devuelve
`data.viewerIsParticipating`, que indica si la cuenta tiene participación activa.
Retirar la inscripción individual mientras está abierta libera la restricción;
en torneos por equipos se considera el plantel guardado en la inscripción activa.

### Listar

`GET /api/tournaments`

| Parámetro  | Valores                                                                               | Predeterminado |
| ---------- | ------------------------------------------------------------------------------------- | -------------- |
| `search`   | Texto en nombre o descripción                                                         | Sin búsqueda   |
| `status`   | `draft`, `open`, `preparing`, `in_progress`, `finished`, `cancelled`                  | Todos los visibles para la cuenta |
| `modality` | `league`, `single_elimination`, `groups_playoff`, `swiss`, `free_for_all`, `gauntlet` | Todas          |
| `page`     | Entero mayor o igual a 1                                                              | `1`            |
| `limit`    | Entero entre 1 y 100                                                                  | `10`           |
| `sortBy`   | `createdAt`, `name`, `startDate`                                                      | `createdAt`    |
| `order`    | `asc`, `desc`                                                                         | `desc`         |
| `currentOnly` | `true` limita a torneos cuya fecha de fin es hoy o posterior en Argentina | Sin filtro |

La búsqueda no distingue mayúsculas de minúsculas. El identificador funciona como
segundo criterio de orden para mantener resultados estables entre páginas.

Formatos disponibles:

| Valor interno        | Nombre visible     |
| -------------------- | ------------------ |
| `league`             | Liga               |
| `single_elimination` | Eliminación simple |
| `groups_playoff`     | Grupos + Playoff   |
| `swiss`              | Suizo              |
| `free_for_all`       | Free-for-all       |
| `gauntlet`           | Gauntlet           |

Las restricciones particulares se incorporan mediante Strategy. Actualmente
Liga exige al menos 3 participantes. Eliminación simple admite cupos potencia
de dos desde 2 participantes (`2`, `4`, `8`, `16`, etc.) para formar una llave
completa. Grupos + Playoff configura lugares de playoff, cantidad de grupos y
máximo por grupo. Suizo requiere al menos 4 participantes y una cantidad de
rondas entre 1 y `maxParticipants - 1`. Free-for-all exige al menos 3
participantes y Gauntlet al menos 2. La estrategia del formato también define
el [sorteo inicial](#consultar-el-sorteo-inicial) para los torneos por equipos.

```http
GET /api/tournaments?search=apertura&status=open&page=1&limit=10&sortBy=name&order=asc
```

Invitados y participantes ven torneos abiertos y en curso. Un organizador
también ve sus propios torneos en cualquier estado. Los administradores pueden
consultar todos los torneos.

`GET /api/tournaments/mine` devuelve solo los torneos vinculados a la cuenta
de sesión. Admite los mismos filtros y paginación. Requiere rol de organizador
o administrador.

### Exportar listados de torneos

| Ruta `GET` | Alcance |
| --- | --- |
| `/api/tournaments/export` | Los mismos torneos que puede consultar la cuenta o el invitado en el listado general. |
| `/api/tournaments/mine/export` | Torneos propios de la cuenta organizadora o administradora autenticada. |
| `/api/tournaments/archived/export` | Torneos retirados. Requiere administrador. |

Enviar `format=pdf` o `format=csv`. Se aplican los mismos filtros
`search`, `status`, `modality`, `sortBy` y `order` que en el listado. La
descarga incluye todos los resultados, con sus fechas y cupo. La paginación
solo se usa en pantalla. Un formato inválido devuelve `400`.

### Consultar

`GET /api/tournaments/:id`

- `200`: devuelve `{ "data": torneo }`.
- `400`: el identificador no es un entero positivo.
- `404`: el torneo no existe.

### Crear

`POST /api/tournaments`

```json
{
  "name": "Torneo de apertura",
  "description": "Competencia inicial de la temporada",
  "modality": "league",
  "maxParticipants": 16,
  "isTeamTournament": true,
  "minTeamMembers": 2,
  "maxTeamMembers": 5,
  "registrationDeadline": "2026-11-01",
  "startDate": "2026-11-05",
  "endDate": "2026-12-10"
}
```

Reglas principales:

- el nombre tiene entre 3 y 120 caracteres;
- el cupo mínimo es 2;
- si el formato es `league`, el cupo mínimo es 3;
- si el formato es `single_elimination`, el cupo debe ser potencia de dos;
- si el formato es `groups_playoff`, se requieren `playoffSpots`, `groupCount`
  y `maxParticipantsPerGroup`;
- en Grupos + Playoff, `playoffSpots` debe ser potencia de dos y divisible por
  `groupCount`;
- el máximo por grupo debe superar los clasificados por grupo y
  `maxParticipants` debe ser `groupCount * maxParticipantsPerGroup`;
- si el formato es `swiss`, se requiere `swissRounds`, un entero entre 1 y la
  cantidad de rivales distintos disponibles (`maxParticipants - 1`);
- si el formato es `free_for_all`, el cupo mínimo es 3. Al crearlo se requiere
  `freeForAllWinMethod` con `points` o `elimination`;
- si el formato es `gauntlet`, el cupo mínimo es 2;
- el cierre de inscripción no puede ser posterior al inicio;
- la finalización no puede ser anterior al inicio;
- el servidor asigna como organizador a la cuenta de sesión;
- el servidor genera el identificador y el estado inicial `draft`.

Respuesta correcta: `201 Created`.

Solo un organizador del torneo o un administrador puede editarlo, cambiar su
estado, eliminarlo, gestionar inscripciones y exportar el reporte. La gestión
de un torneo ajeno visible devuelve `403`. Los torneos ajenos fuera del
catálogo público devuelven `404` para el organizador.

Ejemplo de configuración de Grupos + Playoff:

```json
{
  "modality": "groups_playoff",
  "maxParticipants": 20,
  "playoffSpots": 8,
  "groupCount": 4,
  "maxParticipantsPerGroup": 5
}
```

En este caso clasifican 2 participantes por grupo. Al iniciar, la API reparte
las inscripciones al azar en grupos equilibrados. La fase usa los criterios de
Liga y pide una decisión justificada cuando un empate afecta el corte.

Ejemplo de configuración del sistema Suizo:

```json
{
  "modality": "swiss",
  "maxParticipants": 16,
  "swissRounds": 5
}
```

La interfaz recomienda `ceil(log2(maxParticipants))` rondas, pero el coordinador
puede elegir otra cantidad válida. El tablero empareja según el puntaje,
evita repetir rivales y asigna descansos cuando la cantidad es impar.

La misma configuración puede modificarse mediante `PUT` mientras el torneo esté
en `draft`. Una vez abiertas las inscripciones, cambiar formato, cupo, grupos o
lugares del playoff responde con conflicto. Los torneos anteriores que aún
tengan los tres campos en `null` pueden seguir actualizando datos no
estructurales. Las rondas Suizas pueden ajustarse en `draft` y `open`; quedan
bloqueadas desde `in_progress` para no invalidar partidas generadas. El método
de victoria de Free-for-All se puede ajustar en esos mismos estados.

### Actualizar datos

`PUT /api/tournaments/:id`

Recibe los campos editables del torneo según su formato y estado. El
identificador, el organizador y el estado se gestionan por separado. En un
Free-for-All existente, omitir `freeForAllWinMethod` conserva su método.

### Actualizar estado

`PATCH /api/tournaments/:id/status`

```json
{
  "status": "open"
}
```

| Estado actual | Siguientes estados         |
| ------------- | -------------------------- |
| `draft`       | `open`, `cancelled`        |
| `open`        | `preparing` en Liga, Grupos + Playoff, Eliminación simple, Suizo y Gauntlet; `in_progress` en los formatos con inicio directo; o `cancelled` |
| `preparing`   | `in_progress`, `cancelled` |
| `in_progress` | `finished`, `cancelled`    |
| `finished`    | Ninguno                    |
| `cancelled`   | Ninguno                    |

Enviar el mismo estado es válido y no reescribe el registro. Una transición no
permitida responde `409 Conflict`.

Para iniciar un torneo con sorteo directo, incluido Gauntlet, el organizador a cargo o un administrador
envía `{ "status": "in_progress" }`. La API usa las inscripciones activas,
sortea el inicio según el formato y guarda el resultado junto con el cambio de
estado. Desde ese momento se cierran las inscripciones. Si la configuración o
la cantidad de inscritos impiden hacer el sorteo, devuelve `409 Conflict` y el
torneo se mantiene abierto. Repetir la solicitud conserva el sorteo guardado.
Para finalizar se exige completar el calendario o las rondas en Liga y Suizo,
o confirmar el ganador en Eliminación simple, Grupos + Playoff, Gauntlet y
Free-for-All.

### Preparar la llave de Eliminación simple

1. El organizador a cargo o un administrador envía `{ "status": "preparing" }`.
   La API cierra las inscripciones y guarda el sorteo aleatorio en la misma
   transacción. El torneo queda abierto a consultas y los cruces aparecen como
   provisionales. Si el sorteo no es posible, conserva el estado `open`.
2. En `PATCH /api/tournaments/:id/draw/knockout-seeds`, se pueden intercambiar dos
   lugares de la primera ronda con `{ "entrantIds": [21, 22], "expectedRevision": 0 }`.
   Usá IDs de equipos o de inscripciones individuales según el sorteo. Si uno
   ocupa un pase libre, quien queda en ese lugar recibe el pase.
3. Para confirmar la llave e iniciar, enviá
   `{ "status": "in_progress", "expectedDrawRevision": 1 }` a la ruta de estado.
   Usá la revisión mostrada por el sorteo, que es `0` si no hubo intercambios.
   A partir del inicio se habilitan los marcadores y se bloquean los intercambios.

Cada intercambio devuelve el sorteo actualizado. `knockoutAdjustment` registra
`revision`, `updatedBy` y `updatedAt` del último ajuste manual. Una edición o
confirmación con una revisión anterior devuelve `409`. Consultá la llave de nuevo.

### Preparar Liga y Grupos + Playoff

1. Enviá `{"status":"preparing"}` a la ruta de estado para cerrar las inscripciones y guardar el sorteo.
2. Con `PATCH /api/tournaments/:id/draw/round-robin-positions`, enviá
   `{"entrantIds":[21,22],"expectedRevision":0}`. En Liga, los dos inscritos intercambian
   todas sus posiciones del fixture. En Grupos + Playoff, intercambian sus posiciones
   dentro de un grupo o entre grupos, manteniendo los cupos. Cada pareja del mismo
   grupo o liga sigue teniendo un único cruce. Las jornadas ya asignadas conservan
   su posición en el calendario.
3. Reprogramá los cruces pendientes desde el calendario si hace falta.
4. Confirmá el inicio con `{"status":"in_progress","expectedDrawRevision":1}`.
   Tomá la revisión vigente de `roundRobinAdjustment.revision` (inicialmente 0).
   Cada intercambio o reprogramación durante la preparación incrementa esa revisión.
   Los marcadores se habilitan al iniciar y los intercambios de integrantes quedan bloqueados.

### Consultar el sorteo inicial

`GET /api/tournaments/:id/draw`

Aplica los mismos permisos de lectura que el detalle del torneo. Devuelve
`{ "data": null }` si el torneo es visible y todavía no tiene un sorteo.
Si existe, `data` incluye `format`, `createdAt`, los equipos sorteados en
`teams` (ID y nombre), y `sections`. Cada sección tiene `title` y `slots`.
Cada posición usa `teamIds` y un `kind`: `match`, `bye`, `group` o `queue`.
Si el torneo es individual, la respuesta usa `participants` y `participantIds`
en esos lugares. Los IDs individuales identifican inscripciones. El correo de
la cuenta no forma parte del sorteo.

En Eliminación simple, Suizo, Gauntlet y la llave de Grupos + Playoff, `data.results` enumera los
ganadores confirmados con `roundIndex`, `matchIndex` y `winnerId`. Los
marcadores nuevos incluyen `score` y, si hubo empate, `tieBreakReason`. Los
ganadores confirmados con la versión anterior siguen siendo válidos.
Liga devuelve `leagueResults`, Grupos + Playoff devuelve `groupFixtures` y
`groupResults` para la fase de grupos, y Free-for-All devuelve
`freeForAllResult` cuando se registra un resultado.

| Formato | Sorteo inicial |
| --- | --- |
| Liga | Calendario de todos contra todos a una vuelta. Con un total impar, cada inscrito tiene una fecha libre. Las ligas anteriores conservan sus cruces de apertura. |
| Eliminación simple | Primera ronda con pases directos para completar la llave más chica que admite a todos los inscritos. |
| Grupos + Playoff | Grupos equilibrados identificados con letras y fechas de todos contra todos. Las inscripciones activas deben cubrir los cupos del playoff. |
| Suizo | Cruces de la primera ronda. Los marcadores confirmados habilitan las rondas sucesivas, hasta el límite configurado. |
| Free-for-all | Una partida inicial con todas las inscripciones activas. |
| Gauntlet | Primer duelo y orden de entrada de los demás participantes o equipos. |

### Confirmar o deshacer un marcador

`PATCH /api/tournaments/:id/draw/results`

El organizador a cargo o un administrador puede actualizar un cruce de
Eliminación simple, Suizo, Gauntlet o la llave de Grupos + Playoff mientras el torneo está en curso. Las rondas y cruces se
numeran desde cero. `entrantIds` contiene los dos identificadores que se
mostraron al confirmar el cruce, en el mismo orden. `expectedWinnerId`
indica el resultado que la persona tenía a la vista. `score` contiene dos
enteros no negativos en el mismo orden que `entrantIds`. Con puntajes
distintos, `winnerId` debe corresponder a quien obtuvo más puntos. Si hay
empate, elegí uno de los dos IDs y completá `tieBreakReason` con el motivo.

```json
{
  "roundIndex": 0,
  "matchIndex": 0,
  "entrantIds": [21, 22],
  "expectedWinnerId": null,
  "winnerId": 21,
  "score": [3, 1]
}
```

Para deshacer, enviá `winnerId: null` y el ID del ganador actual en
`expectedWinnerId`. Omití el marcador y el motivo. El servidor devuelve el sorteo actualizado. Una selección
desactualizada o un cruce siguiente con resultado responde `409 Conflict`.
Los pases directos se resuelven automáticamente. El ganador de la final
aparece en la llave y el torneo conserva el estado `in_progress` para permitir
corregir el resultado antes del cierre. Con la final resuelta, el organizador a
cargo o un administrador puede confirmar **Finalizar torneo** desde el tablero.
La ruta de cambio de estado acepta `finished` cuando la llave tiene un ganador
válido en la final. Una vez cerrado, los resultados se conservan y la llave
queda en modo de lectura.

En Gauntlet, `roundIndex` es el número del duelo desde cero y
`matchIndex` es siempre `0`. El ganador confirmado ocupa el primer lugar
del siguiente duelo frente al próximo desafiante, que puede conservarse del sorteo
o elegirse de la fila de espera. Cuando ambos
puntajes coinciden, se elige ganador con una justificación. Para corregir un
duelo que ya habilitó otro con resultado, primero hay que deshacer el
resultado del duelo siguiente. El ganador del último duelo gana el torneo.
Con ese resultado confirmado, se puede finalizar desde el tablero.

En Suizo, el sistema guarda los cruces de la siguiente ronda cuando todos los
resultados de la actual están confirmados. Una victoria o ronda libre suma un
punto. La diferencia de marcador se muestra en el cruce. El emparejamiento
usa los puntos acumulados para acercar rivales, evitando cruces y descansos
repetidos. Un empate requiere elegir ganador y explicar el motivo. Se puede
deshacer un resultado anterior mientras las rondas posteriores carezcan de
resultados. Al deshacer, el servidor retira los cruces pendientes para
volver a calcularlos. El cierre requiere completar las rondas configuradas.

### Seleccionar duelos de Gauntlet

`PATCH /api/tournaments/:id/draw/gauntlet-order` requiere el rol administrador
o ser el organizador a cargo. Para preparar el inicio, el cambio de estado a
`preparing` cierra las inscripciones y genera un sorteo aleatorio.

En preparación se puede conservar el duelo sorteado o cambiar los participantes
del inicio con `{ "kind": "opening", "entrantIds": [21, 24], "expectedRevision": 0 }`.
Los demás inscritos conservan su orden relativo. Para iniciar desde preparación,
enviá `{ "status": "in_progress", "expectedDrawRevision": 1 }` a la ruta de estado
con la revisión vigente.

Con el torneo en curso y un ganador confirmado, la siguiente partida puede
conservar su desafiante o seleccionar a alguien de la fila de espera.

```json
{ "kind": "challenger", "roundIndex": 1, "entrantId": 23, "expectedIncumbentId": 21, "expectedRevision": 1 }
```

`roundIndex` identifica el próximo duelo. La revisión empieza en `0` y se
consulta en `gauntletAdjustment.revision` después de un ajuste. Si cambió el ganador,
la revisión o el duelo pendiente, la API rechaza la operación con `409`.

### Preparar y programar partidas del Suizo

El organizador a cargo o un administrador puede enviar `{ "status": "preparing" }`
a `PATCH /api/tournaments/:id/status` para cerrar inscripciones y generar
el sorteo. Durante esa etapa, `PATCH /api/tournaments/:id/draw/swiss-opening`
intercambia dos posiciones de la primera ronda, incluido un pase libre.

```json
{ "entrantIds": [21, 22], "expectedRevision": 0 }
```

Usá IDs de equipos o de inscripciones individuales según el sorteo. La revisión
se consulta en `swissAdjustment.revision` y vale `0` con el sorteo original.
Para iniciar, enviá `{ "status": "in_progress", "expectedDrawRevision": 0 }`
a la ruta de estado con la revisión vigente. El inicio directo desde `open`
sigue disponible para los clientes que usan el sorteo automático.

En curso, `PATCH /api/tournaments/:id/draw/swiss-schedule` permite asignar fecha
y hora a un cruce pendiente ya generado.

```json
{
  "roundIndex": 0,
  "matchIndex": 1,
  "entrantIds": [21, 22],
  "scheduledAt": "2099-01-02T17:00:00-03:00",
  "expectedRevision": 0,
  "reason": "Cambio de horario acordado con ambos participantes"
}
```

Los índices empiezan en cero. Enviá los IDs en el orden del cruce. La hora se
guarda en UTC y la revisión de cada partida figura en `swissSchedule` a partir
del primer cambio. Un cruce completado, un cambio de rivales o una revisión
desactualizada devuelven `409`. La fecha es visible al consultar el tablero.
El motivo y los datos de edición son visibles para el organizador a cargo y
los administradores.

Reprogramar conserva los rivales y la ronda original. La ronda siguiente se
genera al completar todos los cruces de la actual. Si al deshacer un resultado
se retiran rondas posteriores, también se retiran las fechas de esos cruces.

### Desempatar posiciones finales del Suizo

`PATCH /api/tournaments/:id/draw/swiss-tie-breaks`

Al completar todas las rondas, la clasificación ordena por puntos del Suizo
y luego por tantos a favor acumulados en las partidas. Los descansos dan
un punto del Suizo y cero tantos. El emparejamiento durante el torneo sigue
usando los puntos del Suizo.

Si ambos criterios coinciden, los inscritos comparten puesto. Antes de
finalizar, el organizador a cargo o un administrador puede ordenar cualquier
grupo empatado si registra una justificación. La decisión se guarda en
`data.swissTieBreaks` y se puede quitar para volver al puesto compartido.

```json
{
  "entrantIds": [21, 23],
  "points": 3,
  "scoredPoints": 17,
  "expected": null,
  "tieBreak": { "order": [23, 21], "reason": "Ganó el enfrentamiento directo." }
}
```

El orden debe contener a todos los integrantes del empate una sola vez.
`expected` representa el desempate que muestra la pantalla. Usá
`tieBreak: null` para volver al puesto compartido. Deshacer un resultado
elimina los desempates finales porque la clasificación se recalcula.

### Cargar resultados de Liga

`PATCH /api/tournaments/:id/draw/league-results`

El organizador a cargo o un administrador puede guardar, corregir o deshacer
el marcador de una Liga en curso. `roundIndex` y `matchIndex` identifican la jornada
original y la posición dentro de `slots`, desde cero. `score` contiene dos enteros no
negativos en el orden del cruce. Usá `null` para deshacer un marcador y
`expectedScore` para indicar el marcador que estaba visible antes del cambio.

```json
{ "roundIndex": 0, "matchIndex": 1, "score": [2, 1], "expectedScore": null }
```

La respuesta devuelve el sorteo actualizado con los marcadores en
`data.leagueResults`. Una fecha libre o un marcador desactualizado devuelve
`409 Conflict`. La tabla suma 3, 1 y 0 puntos por victoria, empate y derrota.
Se ordena por puntos, diferencia de marcador y tantos a favor. Si esos
criterios coinciden, la tabla no designa un ganador único.

El organizador a cargo o un administrador puede pasar la Liga a `finished`
desde la ruta de cambio de estado cuando todos los cruces tienen resultado.
Después del cierre, la tabla queda disponible según los permisos de lectura
del torneo y se bloquean los cambios de marcadores.

### Reprogramar una partida de Liga

`PATCH /api/tournaments/:id/draw/league-schedule`

El organizador a cargo o un administrador puede mover una partida pendiente a
otra jornada de la misma Liga en preparación o en curso. `roundIndex` y `matchIndex` identifican
el cruce en el sorteo original. `dateIndex` indica la jornada de destino, desde
cero. Usá la longitud de `sections` para la fecha de recuperación.

```json
{ "roundIndex": 0, "matchIndex": 1, "dateIndex": 3, "expectedRevision": 0, "reason": "Un equipo pidió más tiempo" }
```

La primera reprogramación usa `expectedRevision: 0`. Para un cambio posterior
usá la revisión de esa partida en `data.leagueSchedule`. La API devuelve
`409` si la revisión quedó desactualizada o ya hay un resultado. Los pases
libres carecen de partido para reprogramar.

Durante la preparación, agregá `expectedDrawRevision` con la revisión vigente de
`roundRobinAdjustment` para evitar modificar un cruce que haya cambiado de integrantes.

### Reprogramar una partida de grupos

`PATCH /api/tournaments/:id/draw/group-schedule`

Usa el mismo cuerpo que la reprogramación de Liga con un `groupIndex` adicional.
Las jornadas y la fecha de recuperación pertenecen al grupo elegido. Los cambios
se guardan en `data.groupSchedule` y se pueden realizar durante la preparación
o en curso mientras el cruce esté pendiente.

El calendario mantiene los cruces y las referencias que usan los marcadores y las
posiciones. Una jornada puede contener más de un cruce del mismo participante.
El tablero público muestra la jornada asignada. El motivo, el autor y el momento
del último cambio son visibles para las cuentas que gestionan el torneo.

### Avanzar Grupos + Playoff

`PATCH /api/tournaments/:id/draw/group-results`

Usa el mismo cuerpo de Liga con un `groupIndex` adicional. Los índices
empiezan en cero, incluidas las posiciones de descanso en `groupFixtures`.
El sorteo devuelve las fechas por grupo en `data.groupFixtures` y los
marcadores guardados en `data.groupResults`.

`PATCH /api/tournaments/:id/draw/playoff`

Se habilita cuando todos los cruces de grupos tienen resultado. Cada grupo
aporta `playoffSpots / groupCount` clasificados según los criterios de Liga.
Enviá `{"tieBreaks":[]}` cuando la tabla alcanza para decidir los cupos.
Si hay un empate exacto en el corte, la lista incluye una decisión por cada
grupo afectado. Elegí tantos IDs como cupos queden en ese grupo e incluí el
motivo usado por la organización.

```json
{
  "tieBreaks": [
    {
      "groupIndex": 0,
      "entrantIds": [21],
      "reason": "Ganó el desempate presencial."
    }
  ]
}
```

La respuesta guarda `data.playoffSections` y `data.groupTieBreaks`. Con dos
grupos y cuatro cupos, el primero de cada grupo cruza con el segundo del otro.
Cualquier corrección de grupos invalida la llave pendiente. Una vez jugado
un cruce de playoff, primero hay que deshacer los resultados de la llave.

Antes de cargar resultados del playoff, el organizador o administrador puede
intercambiar dos clasificados con `PATCH /api/tournaments/:id/draw/playoff-positions`.
Enviá `{"entrantIds":[21,22],"expectedRevision":1}` con la revisión vigente
de `playoffAdjustment` (0 para una llave anterior al ajuste). Solo se admiten
IDs presentes en la llave. La clasificación de grupos se conserva.
Para avanzar el playoff se usa `/draw/results`. El cierre requiere un
ganador en la final. Ambos cambios requieren permiso de gestión del torneo.

### Confirmar el resultado de Free-for-All

`PATCH /api/tournaments/:id/draw/free-for-all-result`

El organizador a cargo o un administrador carga el resultado de la partida
única mientras el torneo está en curso. El método se elige al crear el torneo
y se puede editar hasta el inicio. Los torneos anteriores usan eliminación.
La revisión inicial es cero. En cada solicitud, `expectedRevision` lleva
la revisión visible de `data.freeForAllResult`. Una revisión desactualizada
devuelve `409 Conflict`.

- Por puntos, enviá `kind: "scores"` y un objeto `{ entrantId, points }`
  en `scores` por cada inscripción sorteada. Los valores son enteros no
  negativos. Gana el puntaje mayor. Si hay empate en el primer puesto,
  incluí `tieBreak: { winnerId, reason }` y elegí entre quienes empataron.
- Por eliminación, enviá `kind: "eliminate"` con el `entrantId` que sale.
  Gana el último que quede en juego. `kind: "undo_elimination"` revierte
  la eliminación más reciente.

La respuesta devuelve el sorteo actualizado. Se pueden corregir puntajes o
revertir eliminaciones hasta el cierre. El estado `finished` requiere un
ganador confirmado.

### Eliminar

`DELETE /api/tournaments/:id`

Solo elimina físicamente torneos `draft`. Los demás estados se conservan como
historial y responden `409 Conflict`.

### Retirar o restaurar

`PATCH /api/tournaments/:id/archive` · Solo administradores.

Enviá un `reason` con el motivo para retirar el torneo en cualquier estado.
El retiro lo excluye del listado y bloquea las operaciones del torneo.
Se conserva el estado, las inscripciones y los resultados. La fecha, el
motivo y el ID de quien lo retiró quedan en el registro del último retiro.
Enviá `{ "reason": null }` para restaurarlo en su estado anterior.

`GET /api/tournaments/archived` · Solo administradores.

Devuelve el listado paginado de torneos retirados con los filtros habituales.
El administrador puede consultar los datos del retiro desde el detalle.

### Descargar reporte

`GET /api/tournaments/:id/report`

Genera un PDF con los datos generales, fechas, estado, modalidad, ocupación y
las inscripciones activas, de equipos o de participantes individuales. La respuesta utiliza
`Content-Type: application/pdf` y propone un nombre de archivo con el ID del
torneo y la fecha de generación.

- `404`: torneo inexistente.
- `500`: no se pudo reunir la información o generar el documento.

## Ranking

`GET /api/ranking` devuelve una tabla pública basada en resultados de torneos
finalizados y no retirados. Cada campeonato válido suma un título. En Liga, los
equipos o jugadores empatados en todos los criterios de la tabla comparten el
primer puesto. En Suizo, se respeta el desempate guardado o el primer puesto
compartido.

| Parámetro | Uso |
| --- | --- |
| `category` | `players` para títulos individuales (por defecto), `team-players` para jugadores de planteles campeones o `teams` para títulos de equipos. |
| `search` | Búsqueda por nombre. Conserva el puesto de la tabla completa. |
| `page` | Página, desde 1. Por defecto 1. |
| `limit` | Resultados por página, de 1 a 100. Por defecto 10. |

Cada fila contiene `id`, `name`, `rank` y `titles`. Las filas con igual
cantidad de títulos comparten puesto. En `team-players`, el dato corresponde
al plantel inscrito en el torneo campeón y se suma una vez por jugador y torneo.
Cuando una inscripción antigua carece de plantel, el título del equipo sigue
contando y no se atribuye a sus integrantes. La respuesta incluye `pagination`
y puede devolver una lista vacía.

## Equipos

### Permisos de equipos

El listado y el detalle son públicos. Cualquier cuenta con un rol base puede
crear equipos. El organizador y el administrador pueden actualizar equipos y
gestionar integrantes mediante las rutas directas. El capitán vinculado usa las
rutas de solicitudes e invitaciones para incorporar integrantes con su
consentimiento. El borrado corresponde al capitán vinculado o a un administrador.

### Listar

`GET /api/teams?search=halcones&page=1&limit=10`

- `search`: texto opcional en nombre o descripción.
- `page`: entero mayor o igual a 1; predeterminado `1`.
- `limit`: entero entre 1 y 100; predeterminado `10`.
- Orden actual: creación descendente.

### Exportar el listado de equipos

`GET /api/teams/export?format=pdf&search=halcones`

Disponible para cualquier visitante, igual que el listado público. Acepta
`format=pdf` o `format=csv` y el filtro opcional `search`. Devuelve todos los
equipos que coinciden, con descripción y capitán cuando está vinculado.

Para abrir el CSV en una hoja de cálculo que usa otro separador por defecto,
importalo como UTF-8 y seleccioná la coma como delimitador.

### Consultar

`GET /api/teams/:id`

Devuelve el equipo por su identificador numérico o responde `404`.

### Crear

`POST /api/teams`

Con el token de participante:

```json
{
  "name": "Los Halcones",
  "description": "Equipo de la categoría principal"
}
```

La API toma el capitán de la sesión. Si el participante incluye `captainId`, la
petición devuelve `400`. Con el token de un organizador o administrador, el
cuerpo incluye `captainId`:

```json
{
  "name": "Los Halcones",
  "description": "Equipo de la categoría principal",
  "captainId": 1
}
```

El identificador se genera automáticamente. El capitán debe tener una cuenta
activa. Su cuenta se vincula y se registra como primer integrante dentro de la
misma transacción. Si la cuenta indicada no está activa, se devuelve `404`.

### Actualizar

`PUT /api/teams/:id`

```json
{
  "name": "Los Halcones renovados",
  "description": "Nueva descripción"
}
```

No permite cambiar el identificador ni el capitán.

### Asignar capitán

`PATCH /api/teams/:id/captain` requiere un token de administrador. Recibe
`{"captainId": 7}` con el ID de una cuenta activa. Si la asignación se completa,
devuelve `200` con los datos del equipo y garantiza que la cuenta figure como
integrante. Repetir la asignación conserva una sola membresía.

La migración `014` agrega `captainAccountId` a las respuestas de equipos. El
campo queda inicialmente vacío para los equipos preexistentes. El administrador
puede vincularlos desde el detalle del equipo. La API usa el vínculo para
comprobar el permiso de borrado del capitán.

### Eliminar

`DELETE /api/teams/:id`

Requiere una sesión del capitán del equipo o de un administrador. La API
comprueba el capitán registrado mediante el ID de la sesión. Un usuario
autenticado sin ese permiso recibe `403`. Si el equipo tiene alguna inscripción
activa o retirada, la API responde `409 Conflict`.

## Integrantes de equipos

### Solicitudes, invitaciones y Mis equipos

Estas rutas usan el token de la cuenta que realiza la acción.

| Método y ruta                                             | Uso                                                                                                                                           |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/teams/mine`                                     | Lista los equipos de la cuenta por membresía vinculada, con `page` y `limit`.                                                                 |
| `GET /api/teams/:teamId/membership`                       | Indica si la cuenta ya integra el equipo, tiene un trámite pendiente o puede pedir ingreso.                                                   |
| `POST /api/teams/:teamId/join-requests`                   | Crea la solicitud de la cuenta participante al capitán del equipo.                                                                            |
| `POST /api/teams/:teamId/invitations`                     | El capitán invita a una cuenta activa mediante `{ "email": "participante@example.test" }`.                                                    |
| `GET /api/teams/membership-requests`                      | Lista trámites de la cuenta con `box=received` o `box=sent`, `page` y `limit`. El filtro opcional `requestId` abre un trámite desde su aviso. |
| `PATCH /api/teams/:teamId/membership-requests/:requestId` | El destinatario envía `{ "status": "accepted" }` o `{ "status": "rejected" }`.                                                                |

Aceptar vincula la membresía a una cuenta activa en la misma transacción. Puede
haber un solo trámite pendiente entre un equipo y una cuenta. Un `403` indica
falta de permiso y un `409` indica duplicación o un trámite ya respondido.
Repetir la misma respuesta devuelve el resultado original. Las invitaciones ya
emitidas pertenecen al equipo y pueden responderse aunque cambie su capitán.

La migración `015` vincula las membresías previas respaldadas por una asignación
de capitán. Las demás membresías numéricas se vinculan al aceptar una solicitud
o invitación. En **Mis equipos** se consultan membresías vinculadas vigentes.

### Notificaciones

Todas las cuentas con sesión pueden abrir su bandeja. Una solicitud de ingreso
avisa al capitán y una invitación avisa a la cuenta invitada. La respuesta se
muestra a quien inició el trámite. Los avisos se calculan a partir de los
trámites existentes y la migración `016` guarda la lectura por cuenta.

- `GET /api/notifications?page=1&limit=10` devuelve `data`, `pagination` y el
  total `unread` de la cuenta. Los avisos de equipo incluyen `requestId`,
  `teamId`, `teamName`, `kind`, `status`, `event`, `createdAt` e `isRead`.
- El organizador a cargo recibe un aviso `kind: "tournament_expired"` con
  `tournamentId`, `tournamentName`, `endDate`, `createdAt` e `isRead` cuando
  pasa la fecha de fin de un torneo activo. El aviso requiere atención y se
  retira cuando el organizador amplía el plazo o el torneo deja de estar activo.
- `PATCH /api/notifications/:requestId/read` registra la lectura del aviso
  visible para la cuenta y devuelve `{ "data": { "isRead": true } }`. Si el
  aviso no está disponible para esa cuenta, devuelve `404`.

### Resolver el vencimiento de un torneo

`PATCH /api/tournaments/:id/deadline` permite al organizador a cargo o a un
administrador resolver un vencimiento. La fecha de fin incluye todo ese día
en la zona horaria de Argentina. El inicio consulta `currentOnly=true` y la
ocupación aplica el mismo corte antes de paginar.

- Enviar `{ "action": "extend", "expectedEndDate": "2026-12-10", "endDate": "2026-12-20" }`
  para actualizar la fecha de fin. La nueva fecha debe ser hoy o posterior.
- Enviar `{ "action": "close", "expectedEndDate": "2026-12-10" }` para cerrar
  sin campeón. La migración `022` registra `closedForDeadline: true` junto con
  el estado `cancelled`. Se conservan los resultados y el torneo queda fuera
  del ranking de títulos.
- Si cambió la fecha indicada o el torneo ya dejó de estar vencido, el
  endpoint responde `409`.

### Listar integrantes

`GET /api/teams/:teamId/members`

Cada elemento indica el identificador numérico del usuario, la fecha de ingreso y
`isCaptain`.

### Agregar integrante

`POST /api/teams/:teamId/members`

```json
{
  "userId": 2
}
```

Un usuario no puede pertenecer dos veces al mismo equipo.

### Eliminar integrante

`DELETE /api/teams/:teamId/members/:userId`

- `404`: equipo o integrante inexistente.
- `409`: se intentó eliminar al capitán.

## Inscripciones

### Listar equipos inscritos

`GET /api/tournaments/:tournamentId/registrations`

| Parámetro | Valores                   | Predeterminado |
| --------- | ------------------------- | -------------- |
| `status`  | `registered`, `withdrawn` | `registered`   |
| `page`    | Entero mayor o igual a 1  | `1`            |
| `limit`   | Entero entre 1 y 100      | `10`           |

Cada elemento incluye la inscripción, los datos básicos del equipo y
`memberIds`, con los usuarios elegidos para representar al equipo.

### Inscribir equipo

`POST /api/tournaments/:tournamentId/registrations`

```json
{
  "teamId": 1,
  "memberIds": [1, 2]
}
```

El torneo debe existir, estar `open` y tener cupo. El equipo debe existir y no
puede mantener dos inscripciones activas en el mismo torneo. Si estaba
`withdrawn`, la operación reactiva el registro y reemplaza su plantel anterior.
Todos los valores de `memberIds` deben pertenecer al equipo y la cantidad
seleccionada debe respetar `minTeamMembers` y `maxTeamMembers` del torneo.

### Retirar equipo

`DELETE /api/tournaments/:tournamentId/registrations/:teamId`

Cambia el estado a `withdrawn` sin borrar la fila. Solo se permite mientras el
torneo está `open`.

## Autenticación

- `POST /api/auth/register` recibe `nombre`, `email`, `password` y, cuando el
  CAPTCHA está activo, `recaptchaToken`. Devuelve `201` con los datos de la
  cuenta. El servidor asigna el rol `participante`. Un correo ya registrado
  devuelve `409`.
- Cuando están configurados Resend y `APP_PUBLIC_URL`, el registro devuelve
  `data.requiresEmailVerification: true` y envía un enlace de confirmación.
  La cuenta queda pendiente hasta confirmar el correo. Si el envío falla,
  el usuario puede pedir otro enlace.
- `POST /api/auth/login` recibe `email`, `password` y, cuando el CAPTCHA está
  activo, `recaptchaToken`. Devuelve `200` con `token` (JWT con vigencia de 8
  horas) y `data` con la cuenta. Credenciales incorrectas devuelven `401`.
  Una cuenta pendiente con credenciales correctas devuelve `403`.
- Si `RECAPTCHA_SECRET_KEY` está configurada, ambos endpoints exigen un token
  válido y responden `400` cuando falta o no supera la verificación con Google.
  Sin esa variable la verificación queda desactivada.
- `GET /api/auth/me` recibe `Authorization: Bearer <token>` y devuelve la cuenta
  autenticada con `idUsuario`, `nombre`, `email`, `idRol` y `role`. El nombre del
  rol se lee de la base y refleja las asignaciones posteriores al login. Si la
  sesión falta o ya no es válida, devuelve `401`. Si la cuenta carece de un rol
  disponible, devuelve `403`.
- El registro y el inicio de sesión normalizan el correo y excluyen la
  contraseña de la respuesta.
  Para emitir tokens, el servidor necesita configurar `JWT_SECRET`.

### Verificar el correo y recuperar una contraseña

| Ruta `POST` | Cuerpo JSON | Resultado |
| --- | --- | --- |
| `/api/auth/resend-verification` | `email` y `recaptchaToken` cuando está activo | `202` con un mensaje genérico. Envía un nuevo enlace a una cuenta pendiente. |
| `/api/auth/verify-email` | `token` y `password` del registro | `200` al confirmar la cuenta. Devuelve `400` si el enlace o la contraseña son inválidos. |
| `/api/auth/forgot-password` | `email` y `recaptchaToken` cuando está activo | `202` con un mensaje genérico. Envía el enlace si encuentra la cuenta. |
| `/api/auth/reset-password` | `token` y la nueva `password` | `200` al guardar la contraseña y revocar las sesiones anteriores. Devuelve `400` si el enlace es inválido. |

Los enlaces son de un solo uso. El de verificación vence en 24 horas y el de
recuperación en 30 minutos. Se admite un envío por cuenta y por tipo de enlace
cada minuto. La API devuelve `503` al pedir un enlace si falta configurar
el envío. La migración `users-auth-email.cjs` se ejecuta después de `user.cjs`,
preserva el acceso de las cuentas existentes y completa las claves foráneas
de las solicitudes de organizador en instalaciones nuevas.

### Asignar un rol a una cuenta nueva

`PATCH /api/users/:id/role`

Enviar `Authorization: Bearer <token>` de un administrador y un cuerpo JSON
como `{"role":"organizador"}`. También se admite `administrador`. El servidor
consulta el rol actual de quien realiza la operación en la base.

La cuenta de destino debe tener el rol `participante`. El endpoint devuelve
`200` con su identificador y nuevo rol. Repetir la misma asignación devuelve
`200`. Si la cuenta ya tiene otro rol elevado o cambió durante la solicitud,
devuelve `409`. La edición general de perfil queda separada de esta operación.

Las rutas de usuarios y las operaciones que modifican roles requieren una
sesión de administrador. Los tres roles base se conservan como parte de la
configuración del sistema.

### Solicitudes para ser organizador

| Método y ruta | Acceso y operación |
| --- | --- |
| `GET /api/organizer-requests/mine` | Cuenta autenticada. Devuelve `state` con el estado de su solicitud. |
| `POST /api/organizer-requests` | Participante. Recibe `message` de 10 a 1000 caracteres. Devuelve `201` con el pedido o `409` si ya hay uno pendiente. |
| `GET /api/organizer-requests` | Administrador. Lista pedidos con `page`, `limit` y `status` opcional (`pending`, `accepted` o `rejected`). |
| `PATCH /api/organizer-requests/:requestId` | Administrador. Recibe `status` con `accepted` o `rejected`. Devuelve `200` y, al aprobar, otorga el rol de organizador. |

### Consultar y administrar cuentas y roles

| Método y ruta | Acceso y operación |
| --- | --- |
| `GET /api/users?page=1&limit=10` | Administrador. Lista cuentas activas con paginación. |
| `GET /api/users/:id` | Administrador. Consulta una cuenta activa. |
| `PUT /api/users/:id` | Administrador. Actualiza `nombre` o `email`. |
| `DELETE /api/users/:id` | Administrador. Da de baja a un participante u organizador y revoca sus sesiones. Conserva el historial. Devuelve `403` para una cuenta administradora. |
| `GET /api/roles` y `GET /api/roles/:id` | Consultas públicas del catálogo de roles. |
| `POST /api/roles` | Administrador. Crea un rol con `nombre`. |
| `PUT /api/roles/:id` | Administrador. Actualiza el `nombre` de un rol adicional. |
| `DELETE /api/roles/:id` | Administrador. Elimina un rol adicional. |

Modificar o eliminar `administrador`, `organizador` o `participante` devuelve
`409`. Los permisos de la aplicación se definen a partir de esos roles base.

#### Primera cuenta administradora

Después de desplegar esta versión, registrar una cuenta del grupo y habilitarla
desde una consola con acceso autorizado a PostgreSQL. Reemplazar el correo de
ejemplo por el de la cuenta registrada, en minúsculas.

```sql
UPDATE usuario AS cuenta
SET "idRol" = rol_admin."idRol", "updatedAt" = NOW()
FROM rol AS rol_admin
WHERE cuenta.email = 'cuenta-del-grupo@example.test'
  AND cuenta."deletedAt" IS NULL
  AND rol_admin.nombre = 'administrador'
  AND NOT EXISTS (
    SELECT 1 FROM usuario AS admin
    WHERE admin."idRol" = rol_admin."idRol"
      AND admin."deletedAt" IS NULL
  )
RETURNING cuenta."idUsuario";
```

La operación debe devolver una fila. A partir de ahí, usar la API de asignación
con la cuenta administradora para habilitar otras cuentas del equipo.

## Códigos de error

| Código | Uso general                                |
| ------ | ------------------------------------------ |
| `400`  | Identificador, parámetro o cuerpo inválido |
| `401`  | Credenciales incorrectas o sesión inválida |
| `403`  | Permisos insuficientes                     |
| `404`  | Recurso inexistente                        |
| `409`  | Conflicto con una regla de negocio         |
| `500`  | Error interno sin detalles sensibles       |

## Inscripciones individuales

| Método y ruta | Acceso y respuesta |
| --- | --- |
| `GET /api/tournaments/:id/individual-registrations` | Con la visibilidad del detalle. Devuelve `data.count` y `data.isRegistered`. El organizador a cargo y los administradores reciben también `data.participants` con el ID de inscripción y el nombre. |
| `PUT /api/tournaments/:id/individual-registrations/me` | Una cuenta con rol `participante` o `administrador` se inscribe a sí misma. El cuerpo puede quedar vacío. Devuelve el conteo y el estado de la inscripción. |
| `DELETE /api/tournaments/:id/individual-registrations/me` | Una cuenta autenticada retira su propia inscripción. Devuelve el nuevo conteo y el estado de la inscripción. |

Las escrituras son idempotentes. Solo se aceptan mientras el torneo individual
está abierto. El cupo lleno y el inicio del torneo responden `409 Conflict`.
La cancelación libera el cupo y conserva el registro para futuras inscripciones.
El sorteo toma las inscripciones activas de cuentas habilitadas.

## Colección de Postman

La colección reúne los endpoints montados por Express y ofrece ejemplos de
las operaciones con cuerpos alternativos. [Importar la colección](../postman/README.md).
