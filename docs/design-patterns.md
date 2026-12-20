# Registro de patrones de diseño

Este documento registra las decisiones relacionadas con los patrones de diseño
del proyecto. Debe actualizarse cada vez que se aplique, modifique o descarte
un patrón después de analizar un problema concreto.

La arquitectura por capas, los controladores, los servicios, los modelos de
Sequelize y las migraciones no se registran automáticamente como patrones GoF.
Son decisiones arquitectónicas y herramientas del proyecto, pero no implican
por sí mismas la aplicación de Factory, Builder, Singleton, Adapter, Decorator,
Facade, Observer, Strategy o Command.

## Patrones aplicados

| Fecha      | Patrón   | Categoría      | Ubicación                               | Problema                               | Beneficios                                                       | Costos                                                |
| ---------- | -------- | -------------- | --------------------------------------- | -------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| 2026-11-11 | Strategy | Comportamiento | `backend/strategies/tournament-formats` | Cada formato necesita reglas distintas | Evita condicionales y permite ampliar formatos de manera aislada | Agrega interfaz, registro, implementaciones y pruebas |

### Strategy para formatos de torneo

- **Interfaz común:** `TournamentFormatStrategy` define
  `validate(tournament)` e `initialDraw(tournament, teamIds)`.
- **Estrategias aplicadas:** `LeagueTournamentStrategy` exige un mínimo de tres
  participantes para Liga y `SingleEliminationTournamentStrategy` exige un
  cupo potencia de dos para construir una llave completa.
  `GroupsPlayoffTournamentStrategy` valida lugares de playoff, cantidad de
  grupos, límite por grupo y cupo derivado. `SwissTournamentStrategy` valida el
  mínimo de cuatro participantes y una cantidad de rondas compatible con los
  rivales disponibles. `FreeForAllTournamentStrategy` exige al menos tres
  participantes para distinguirlo de un enfrentamiento uno contra uno.
  `GauntletTournamentStrategy` exige al menos dos participantes y determina
  el duelo inicial y el orden de entrada.
- **Selección:** `tournament-format-strategy.registry.js` obtiene la estrategia
  mediante el identificador `modality`.
- **Reglas compartidas:** las estrategias y los formularios de React reutilizan
  [los mínimos de cupo y los cálculos de formato](../shared/tournament-format-rules.ts).
  React da retroalimentación inmediata y el backend vuelve a validar cada petición
  mediante la estrategia correspondiente.
- **Sorteo inicial:** [el servicio](../backend/services/tournament-initial-draws.service.js)
  mezcla las inscripciones activas una sola vez y delega la distribución a la
  estrategia del formato. El registro guarda tanto los cruces como grupos,
  pases directos y orden de entrada. Cada formato puede evolucionar por separado.
  En un torneo individual se sortean IDs de inscripción y en un torneo por equipos
  se sortean IDs de equipo. Ambos usan las mismas estrategias.
  En Eliminación simple, la estrategia genera la llave al cerrar las
  inscripciones. El [ajuste manual](../backend/services/knockout-seeds.service.js)
  intercambia dos posiciones de la llave ya guardada. La confirmación comprueba
  la revisión para evitar que se inicie con un cambio que el organizador
  todavía no revisó.
  Liga y Grupos + Playoff reutilizan ese intercambio de posiciones bajo la
  misma transacción. La Strategy sigue generando los cruces obligatorios.
  El servicio [de calendario](../backend/services/league-results.service.js)
  conserva las referencias de las partidas y valida las revisiones antes de
  reprogramarlas. La misma lógica se usa en cada grupo, y la llave del playoff
  acepta intercambios entre clasificados mientras carezca de resultados.
  En Gauntlet se conserva el sorteo inicial de la estrategia como opción por
  defecto. El [ajuste de desafiantes](../backend/services/gauntlet-order.service.js)
  actualiza el orden pendiente dentro de la transacción del torneo. Así el
  cálculo compartido de los duelos conserva los resultados ya registrados.
  Suizo reutiliza el intercambio de posiciones y la confirmación por revisión
  de Eliminación simple para la primera ronda. Después del inicio, el
  [cálculo de cruces](../backend/strategies/tournament-formats/swiss-pairings.js)
  parte de los resultados. La [agenda](../backend/services/swiss-schedule.service.js)
  guarda fecha y motivo en el mismo sorteo bajo el bloqueo del torneo. Esto
  conserva la ronda del cruce y obliga a retirar sus fechas si la ronda se
  vuelve a generar al corregir un resultado.
  El costo es que una modalidad nueva debe definir su distribución inicial y
  ajustar sus pruebas. La tabla de partidas anterior representa duelos de dos
  equipos y queda disponible para el desarrollo de resultados.
- **Alternativas consideradas:** mantener las dos implementaciones requería
  actualizar ambas cada vez que cambiara una regla. Consultar las reglas a la
  API en cada formulario agregaba una dependencia de red para reglas fijas.
- **Decisión y costo:** compartir las reglas puras en TypeScript permite cambiar
  los límites y cálculos en un solo lugar. El frontend y el backend deben incluir
  el módulo al compilar o empaquetar. La API sigue informando todos los campos
  inválidos y conserva la compatibilidad con torneos anteriores que tienen una
  configuración incompleta.

## Decisiones evaluadas

### Facade para inscripciones de equipos

- **Fecha:** 2026-10-12.
- **Categoría:** estructural.
- **Ubicación evaluada:** flujo de inscripción en
  `backend/services/registrations.service.js`.
- **Problema considerado:** la inscripción coordina torneos, equipos, cupos,
  duplicados y transacciones.
- **Beneficio esperado:** ofrecer un único punto de entrada y ocultar la
  coordinación entre varios componentes.
- **Costo esperado:** agregar una clase y una capa adicional, junto con más
  pruebas y mantenimiento.
- **Decisión:** no aplicar por ahora. Solo existe un caso de uso y el servicio de
  inscripciones ya concentra el flujo de manera clara.
- **Reconsiderar cuando:** se incorporen pagos, aprobación manual,
  notificaciones, listas de espera u otros procesos que reutilicen la misma
  coordinación.

### Command para retirar equipos de torneos

- **Fecha:** 2026-10-12.
- **Categoría:** comportamiento.
- **Ubicación evaluada:** retiro de inscripciones en
  `backend/services/registrations.service.js`.
- **Problema considerado:** representar el retiro de un equipo como una acción
  independiente.
- **Beneficio esperado:** permitir encolar, auditar, reintentar o deshacer la
  operación.
- **Costo esperado:** agregar objetos de comando, ejecutores y pruebas para un
  flujo que actualmente es sincrónico y directo.
- **Decisión:** no aplicar por ahora. Una función transaccional expresa toda la
  operación sin perder claridad.
- **Reconsiderar cuando:** las acciones deban procesarse en segundo plano,
  conservar una auditoría detallada o admitir reintentos y deshacer.

## Strategy para completar el calendario de Liga

`LeagueTournamentStrategy` genera todas las fechas con el método de rotación
de todos contra todos. El servicio de sorteos conserva el contrato común de
los formatos y reconstruye las ligas anteriores a partir de su primera fecha.
Así puede reutilizarse el calendario de una liga existente para equipos o
para inscripciones individuales. El costo es guardar un cruce por cada pareja
de inscritos y compartir la misma numeración entre el calendario y los
marcadores.

El tablero calcula la tabla a partir de los marcadores guardados. Al corregir
o deshacer un marcador, la tabla se vuelve a calcular sin mantener una segunda
copia de las posiciones en la base. El servidor verifica el cierre y usa
el bloqueo del torneo para coordinar actualizaciones concurrentes.

### Permisos de administradores participantes

El middleware de acceso identifica al administrador que realiza una escritura
y conserva su ID en un contexto asíncrono limitado a esa solicitud. El
[servicio de participación](../backend/services/tournament-participation.service.js)
consulta la inscripción individual o el plantel activo bajo el mismo bloqueo
del torneo que usan las inscripciones. Así, una inscripción y una edición
simultáneas se resuelven en orden y se evita aplicar una modificación cuando
la cuenta ya está inscrita. Las operaciones de consulta siguen disponibles.

## Reutilización del calendario y la llave en Grupos + Playoff

`groups-playoff-fixtures.js` aplica la rotación de Liga a cada grupo del
sorteo guardado. `shared/league-results.ts` calcula la tabla con los mismos
criterios tanto para la pantalla como para la clasificación del servidor.
Al generar la llave, `groups-playoff.service.js` guarda los cruces iniciales
y las decisiones de desempate que afectaron el corte. El avance posterior
usa `shared/knockout-bracket.ts` y el servicio de resultados de Eliminación
simple. Esto mantiene las dos etapas en un mismo sorteo y evita duplicar
reglas. Corregir un marcador de grupos invalida una llave sin resultados
y su desempate guardado. El bloqueo del torneo coordina ambas etapas.

## Emparejamientos sucesivos del Suizo

`SwissTournamentStrategy` prepara la primera ronda. Después, el servicio de
resultados calcula la siguiente cuando quedan confirmados todos los cruces.
El emparejamiento parte de las combinaciones disponibles de todos contra
todos y busca acercar puntajes intercambiando pares entre rondas disponibles.
Cada cambio conserva una combinación válida para las rondas que faltan, lo
que evita repetir rivales o dejar cruces sin posibilidad de completarse.
El costo es que se puede enfrentar a participantes con puntos distintos
cuando la combinación más cercana se reservó o ya se jugó.

## Resolución de la partida de Free-for-All

`FreeForAllTournamentStrategy` genera una partida con todos los inscritos.
El formulario guarda el método de victoria y
`backend/services/free-for-all-results.service.js` aplica las dos reglas.
Puntos compara los puntajes y guarda el desempate con su motivo. Eliminación
guarda el orden de salida y obtiene el ganador de los inscritos que quedan.
`shared/free-for-all.ts` comparte ese cálculo con el tablero.

Ambos métodos comparten una revisión de resultado y el bloqueo del torneo.
Con dos decisiones sobre un mismo registro, el servicio reutiliza la
transacción y rechaza cambios basados en una revisión anterior.

## Posibles usos futuros

Estas posibilidades no representan patrones aplicados. Deben volver a
evaluarse cuando aparezca el problema correspondiente.

| Patrón   | Posible problema futuro                                          |
| -------- | ---------------------------------------------------------------- |
| Strategy | Incorporar formatos o reglas de avance que agregue el equipo.   |
| Factory  | Seleccionar la estrategia correspondiente al formato solicitado. |
| Observer | Actualizar posiciones, estadísticas y notificaciones.            |
| Facade   | Coordinar inscripciones con pagos, cupos y aprobaciones.         |
| Command  | Ejecutar acciones auditables, reintentables o en segundo plano.  |

## Criterio de decisión

Antes de incorporar un patrón se seguirá este proceso:

1. Identificar un problema real o una variación repetida.
2. Considerar primero una solución directa y más sencilla.
3. Comparar los beneficios del patrón con su complejidad y mantenimiento.
4. Acordar con el equipo si el costo está justificado.
5. Implementarlo y registrar aquí su ubicación y motivo.
