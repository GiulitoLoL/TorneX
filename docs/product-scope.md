# Alcance funcional de TorneX

El Grupo 16 desarrolla una aplicación para organizar torneos, administrar equipos e inscripciones y consultar la información de cada competencia.

## Acceso y permisos

El registro público crea una cuenta con rol participante. La API usa la cuenta de la sesión y consulta su rol actual antes de ejecutar una operación protegida.

| Perfil        | Acciones disponibles                                                                                                                                                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitado      | Buscar y consultar torneos abiertos, en preparación o en curso, y consultar el catálogo de equipos. |
| Participante  | Además de consultar los catálogos, puede inscribirse en torneos individuales abiertos, crear un equipo como capitán, pedir ingreso a otro equipo y responder sus invitaciones. |
| Organizador   | Crea torneos a nombre de su cuenta y ve sus torneos privados junto con los torneos públicos del catálogo. Puede gestionar sus propios torneos, sus inscripciones y su reporte. El rol también habilita la edición de equipos y la gestión directa de integrantes. |
| Administrador | Puede gestionar torneos y equipos, vincular capitanes a cuentas activas, asignar roles y competir individualmente o como integrante de un plantel inscrito. La gestión de un torneo en el que participa queda a cargo de otra cuenta habilitada. |

Cualquier cuenta con sesión puede usar **Mis equipos**, **Solicitudes** y **Notificaciones**. El capitán vinculado puede enviar invitaciones y responder pedidos de ingreso. Solo el capitán vinculado o un administrador puede eliminar un equipo, y el historial de inscripciones bloquea esa operación.

El nombre de la cuenta en el encabezado abre un menú desplegable con **Mis equipos**, **Mis torneos**, **Administración** y **Cerrar sesión**, según el rol. Ranking, Torne-xitos y las notificaciones tienen accesos directos.

Desde **Administración → Usuarios y roles**, un administrador puede dar de baja a participantes y organizadores. La baja revoca el acceso y conserva las inscripciones y los resultados. Las cuentas administradoras están protegidas de esa acción.

**Mis torneos** muestra los torneos que creó la cuenta autenticada. Los torneos de demostración sin organizador vinculado quedan bajo gestión administrativa. La [referencia de la API](api.md) detalla los permisos por operación.

## Funcionalidades disponibles

| Módulo             | Implementación                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Torneos            | Búsqueda, filtros, orden, paginación, detalle, creación, edición y eliminación de borradores. Seis formatos con validaciones específicas. |
| Equipos            | Catálogo, detalle, creación, edición, eliminación, integrantes y asignación de capitanes. El catálogo admite búsqueda y paginación.       |
| Membresías         | Solicitudes e invitaciones con aceptación o rechazo. **Mis equipos** muestra las membresías vinculadas a la cuenta.                       |
| Notificaciones     | Bandeja privada con avisos de solicitudes, invitaciones y torneos vencidos, estado de lectura y acceso al detalle correspondiente. |
| Inscripciones      | Alta, listado y retiro de equipos con selección de plantel. En torneos individuales, cada participante gestiona su inscripción. |
| Partidas           | Sorteo, tablero, resultados, avance y cierre para los seis formatos. |
| Reportes           | PDF con datos del torneo, ocupación e inscripciones activas, individuales o por equipos. |
| Ranking            | Tablas públicas por títulos de jugadores y equipos, con buscador y filtro para jugadores de planteles campeones. |
| Ocupación          | Gráfico en el inicio con inscripciones activas y cupos de torneos abiertos. Cada barra lleva al detalle del torneo. |
| Usuarios           | Registro con verificación de correo, inicio y cierre de sesión, recuperación de contraseña, consulta de cuenta, solicitudes de organizador y administración de roles y bajas. |
| Entorno de entrega | [TorneX en producción](https://www.tornex.com.ar/) con Vercel y PostgreSQL administrado en Neon. |

## Reglas del dominio

- Los torneos comienzan en borrador. El organizador puede eliminar sus propios borradores. El administrador puede retirar un torneo en cualquier estado con un motivo y restaurarlo desde Torneos retirados.
- Liga, Eliminación simple, Grupos + Playoff, Suizo, Free-for-all y Gauntlet validan sus cupos y su configuración mediante [Strategy y reglas compartidas](design-patterns.md).
- Grupos + Playoff deriva el cupo total de la cantidad de grupos y su tamaño. Suizo limita las rondas a la cantidad de rivales distintos.
- Las inscripciones de equipos se gestionan mientras el torneo está abierto. Un retiro libera el cupo y conserva la fila con estado `withdrawn`.
- El organizador a cargo y los administradores pueden iniciar torneos individuales o por equipos. Liga, Grupos + Playoff, Eliminación simple, Suizo y Gauntlet permiten cerrar las inscripciones, sortear y ajustar los cruces antes de confirmar el inicio. Free-for-All inicia directamente. El detalle enlaza al tablero (`/tournaments/:id/matches`).
- Los pedidos e invitaciones pendientes son únicos por cuenta y equipo. La aprobación registra o vincula la membresía.
- Una cuenta participante puede inscribirse o retirarse de un torneo individual mientras esté abierto. Su inscripción ocupa un cupo y se incluye en el sorteo si sigue activa.
- Una cuenta administradora también puede inscribirse individualmente. Si está inscrita o forma parte del plantel guardado de un equipo inscrito, conserva la consulta del torneo y pierde sus permisos de modificación sobre esa competencia durante la inscripción activa.
- En Eliminación simple, el organizador a cargo o un administrador anota los puntos y confirma el marcador de cada cruce. La llave hace avanzar al participante con mayor puntaje. Si hay empate, se elige al ganador y se registra el motivo. Se puede deshacer un resultado mientras el cruce siguiente siga pendiente. Con un ganador confirmado en la final, se puede cerrar el torneo desde el tablero.
- En Liga, el organizador a cargo o un administrador puede cargar, corregir o deshacer marcadores. La tabla se recalcula con cada cambio. Cerrar la Liga requiere todos los resultados y bloquea la edición de marcadores.
- En Liga, el organizador a cargo o un administrador puede intercambiar dos posiciones del calendario durante la preparación. Puede mover una partida pendiente a otra jornada o a una fecha de recuperación tanto durante la preparación como en curso. Cada pareja conserva su único cruce.
- En Grupos + Playoff, el organizador puede intercambiar posiciones dentro de un grupo o entre grupos durante la preparación. Los cupos se mantienen. Cada partida pendiente puede moverse de jornada dentro de su grupo antes y durante el torneo. Al completar los grupos se genera la llave con los clasificados y se justifican los empates que afectan el último cupo. Se pueden intercambiar clasificados antes de registrar resultados del playoff, que avanza por Eliminación simple.
- En Suizo, el organizador a cargo o un administrador puede confirmar los cruces sorteados o intercambiar posiciones de la primera ronda antes de iniciar. Durante el torneo puede programar o reprogramar un cruce pendiente dentro de su ronda. Cada victoria o descanso suma un punto. Todos los inscritos siguen jugando. Cada ronda completada habilita los cruces siguientes sin repetir rivales. La clasificación final desempata por tantos a favor. Si ambos criterios coinciden, el puesto se comparte o el organizador puede ordenar el grupo con una justificación antes del cierre.
- En Gauntlet, el organizador a cargo o un administrador puede conservar el sorteo o elegir el duelo inicial. Tras confirmar un ganador, puede mantener el próximo desafiante o elegir a otro de la fila de espera. En caso de empate, el organizador elige al ganador y registra el motivo. El último ganador se queda con el torneo y el organizador puede finalizarlo.
- Cuando pasa la fecha de fin en Argentina, el torneo deja de aparecer en el inicio. El organizador recibe un aviso que lo lleva al detalle para extender el plazo o confirmar el cierre sin campeón. El cierre conserva las partidas y excluye el torneo del ranking de títulos.
- Free-for-All reúne a todos los inscritos en una partida. El método se elige al crear el torneo. Por puntos gana el puntaje más alto y los empates en el primer puesto requieren una decisión justificada. Por eliminación gana la última inscripción en juego. Los torneos anteriores usan eliminación.

## Funcionalidades pendientes

- Control en la interfaz para cancelar un torneo por motivos distintos al vencimiento. La transición está disponible por API.
- Incorporar marcadores y clasificaciones al reporte PDF.
