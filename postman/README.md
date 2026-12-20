# Colección de Postman

La colección entregable cubre la API de TorneX e incluye ejemplos para los seis
formatos. El JSON versionado deja vacíos los tokens y las contraseñas.

## Archivos

- `Gestion-Torneos.postman_collection.json`: colección de la API para importar y entregar.
- `Local.postman_environment.json`: ambiente local con la URL y los campos de prueba, sin credenciales ni tokens precargados.
- `../docs/api.md`: referencia escrita de parámetros, reglas y respuestas.

## Importar en Postman

1. Abrí **Import** y seleccioná [la colección JSON v2.1](Gestion-Torneos.postman_collection.json).
2. Para iniciar sesión y usar las peticiones protegidas, importá también el
   [ambiente local](Local.postman_environment.json) y seleccionalo en Postman.
3. Abrí **Gestión de torneos - API** y ejecutá **01 - Salud → Comprobar API**.
4. Probá el listado de torneos o el de equipos para verificar la consulta a PostgreSQL.

Sin un ambiente seleccionado, las consultas públicas usan el `baseUrl` de
la colección. Para probar Vercel, duplicá el ambiente local, cambiá `baseUrl` a
`https://www.tornex.com.ar` e iniciá sesión con cuentas de ese entorno.
La variable debe contener el dominio y omitir el sufijo `/api`.
[Guía de verificación](../docs/deployment-vercel.md#8-desplegar-y-validar).

## Variables utilizadas

| Variable              | Uso                                                                         |
| --------------------- | --------------------------------------------------------------------------- |
| `baseUrl`             | Dominio de la API. El ambiente seleccionado tiene prioridad. |
| `tournamentId`        | Torneo utilizado en consultas, cambios e inscripciones                      |
| `expectedTournamentEndDate` | Fecha de fin actual del torneo vencido (`AAAA-MM-DD`). |
| `newTournamentEndDate` | Nueva fecha de fin al extender un torneo (`AAAA-MM-DD`). |
| `teamId`              | Equipo utilizado en consultas y operaciones                                 |
| `captainId`           | ID del capitán al crear o vincular un equipo y al preparar un plantel |
| `userId`              | Usuario utilizado para agregar o retirar integrantes                        |
| `teamActorToken`      | Token de la cuenta que pide ingreso, invita, responde o consulta sus avisos |
| `membershipRequestId` | ID del trámite o `requestId` del aviso que querés marcar como leído         |
| `accountId`, `roleId` | Cuenta o rol que se quiere consultar o administrar. |
| `authRecaptchaToken` | Token nuevo de Google para una solicitud de login, registro o envío de enlace. |
| `authVerificationToken`, `authPasswordResetToken` | Valor `token` del enlace de cada correo recibido. |
| `authNewPassword` | Contraseña nueva para completar la recuperación. |
| `organizerRequestId`, `organizerRequestDecision` | Solicitud de organizador y decisión administrativa (`accepted` o `rejected`). |
| `groupIndex`, `roundIndex`, `matchIndex` | Posiciones numeradas desde cero. Usá el sorteo para elegirlas. |
| `entrantAId`, `entrantBId`, `entrantCId`, `winnerId` | IDs del sorteo. En torneos individuales son IDs de inscripción. |
| `freeForAllRevision` | Revisión de Free-for-All. Se actualiza al ver el sorteo o guardar un resultado. |
| `knockoutRevision` | Revisión de la llave de Eliminación simple. Ejecutá **Ver sorteo y resultados** antes de editar o confirmar la llave. |
| `gauntletRevision` | Revisión del orden de Gauntlet. Ejecutá **Ver sorteo y resultados** antes de editar el duelo inicial, confirmarlo o cambiar al próximo desafiante. |
| `leagueDateIndex`, `leagueScheduleRevision` | Jornada de destino desde cero y revisión del cruce a reprogramar. Consultá `leagueSchedule` en el sorteo. |
| `roundRobinRevision` | Revisión de preparación de Liga o Grupos + Playoff. Consultá el sorteo después de cada edición. |
| `playoffRevision` | Revisión de la llave de los clasificados. Consultá el sorteo antes de intercambiar posiciones. |

Las peticiones de creación guardan `tournamentId` y `teamId` según la
respuesta. Completá los demás identificadores en **Variables** de la colección
con datos del ambiente que estás probando. Los campos numéricos se insertan
sin comillas.

## Pruebas de autenticación y roles

Con la API local iniciada, cargar en el ambiente activo `authName`, `authEmail`
y `authPassword` para una cuenta nueva de prueba. Completar `authAdminEmail` y
`authAdminPassword` con una cuenta administradora de ese mismo ambiente. Los
roles y las cuentas ficticias locales se cargan con `npm run db:seed`. Para un
despliegue nuevo, la [guía de la API](../docs/api.md#primera-cuenta-administradora)
explica cómo habilitar la primera cuenta administradora.

Ejecutar **06 - Autenticación y roles** en este orden:

1. Registrar participante y obtener su ID (`201`). Si la respuesta incluye
   `requiresEmailVerification: true`, confirmá el correo antes del paso 2.
2. Iniciar sesión como participante y guardar su token (`200`).
3. Consultar la sesión del participante (`200`).
4. Intentar asignar el rol de organizador con ese token (`403`).
5. Iniciar sesión como administrador y guardar su token (`200`).
6. Asignar el rol de organizador a la cuenta del paso 1 (`200`).

Los scripts guardan `authUserId`, `authParticipantToken` y `authAdminToken`
en el ambiente activo. Usar un correo nuevo para repetir la prueba desde el
registro. Para compartir el ambiente, usar el JSON versionado con las
credenciales y tokens vacíos.

Para probar la creación de un equipo propio, después de iniciar sesión con una
cuenta participante ejecutá **03 - Equipos → Crear mi equipo como participante**
mientras esa cuenta siga teniendo ese rol.

### Verificar correo y recuperar contraseña

En **06 - Autenticación y roles → Verificación de correo y recuperación** están
las cuatro peticiones. Usá un correo de prueba al que tengas acceso y el ambiente
donde está configurado Resend. Si registraste la cuenta recién, aprovechá el
primer correo. El reenvío tiene una espera de un minuto por cuenta.

Para confirmar o restablecer, copiá el valor que sigue a `#token=` en el enlace
recibido, sin la URL completa, y guardalo en la variable del ambiente
correspondiente. Usá `authPassword` para confirmar el registro y
`authNewPassword` al restablecer. Después de cambiarla, usá la clave nueva en
`authPassword` para volver a iniciar sesión.

Con reCAPTCHA activo, los formularios web sirven para generar el desafío de
registro, inicio de sesión y envío de enlaces. Si ya tenés un token válido para
una petición de Postman, cargalo en `authRecaptchaToken` y reemplazalo en cada
envío. Para probar estas rutas directamente con Postman sin resolver desafíos,
usá un entorno local con ambas variables de reCAPTCHA vacías.

### Solicitar el rol de organizador

En **10 - Administración de usuarios y roles → Solicitudes de organizador**,
consultá y enviá un pedido con `authParticipantToken`. Guardado el
`organizerRequestId`, listá los pedidos pendientes y respondelo con
`authAdminToken`. Usá una cuenta que todavía tenga el rol participante.

## Probar propiedad de torneos y membresías

Para **Mis torneos**, completá `authOrganizerEmail` y `authOrganizerPassword`
y ejecutá **Iniciar sesión como organizador**. La petición usa
`authOrganizerToken`. Las acciones de gestión vienen preparadas con
`authAdminToken`. Para probar propiedad, usá `authOrganizerToken` al crear y
gestionar un torneo propio. Una segunda cuenta organizadora puede consultarlo
si está abierto o en curso.

En **07 - Solicitudes e invitaciones**, usá `teamActorToken` para cambiar de
cuenta entre cada acción. Por ejemplo, enviá un pedido como participante,
revisá el `membershipRequestId` guardado y respondé como capitán del equipo.
Para probar el flujo inverso, invitá como capitán y respondé como la cuenta
invitada. En **08 - Notificaciones**, usá el token de la cuenta que recibió el
aviso y tomá el identificador de su campo `requestId`.

## Orden recomendado para una demostración

Las búsquedas de torneos y equipos se pueden ejecutar como invitado. Activá
`currentOnly=true` en **Listar torneos → Params** para excluir los vencidos.
Las solicitudes de gestión usan `authAdminToken`. Para obtener el token, ejecutá
**06 - Autenticación y roles → Iniciar sesión como administrador** con una
cuenta administradora del ambiente seleccionado.

1. Comprobar la API.
2. Crear un torneo de Liga para equipos.
3. Consultar el torneo creado.
4. Crear un equipo.
5. Consultar el equipo y sus integrantes.
6. Agregar otro integrante.
7. Cambiar el torneo de `draft` a `open`.
8. Inscribir el equipo en el torneo seleccionando `captainId` y `userId` como
   integrantes del plantel.
9. Listar los equipos inscritos y descargar el PDF.

### Resolver un vencimiento

En **02 - Torneos → Resolver el vencimiento**, usá un torneo de prueba con
fecha de fin pasada. Copiá `endDate` del detalle a `expectedTournamentEndDate`.
Elegí **Extender la fecha de fin** y completá `newTournamentEndDate`, o ejecutá
**Cerrar torneo vencido sin campeón**. La carpeta usa `authOrganizerToken`
del dueño del torneo. Para probar como administrador, usá `authAdminToken`.

### Probar partidas y resultados

Para probar la participación administrativa, usá `authAdminToken` en **Inscribirme al torneo individual** sobre un torneo de prueba abierto.
Consultá su detalle y verificá `viewerIsParticipating: true`. Una operación de
gestión con ese token devuelve `403` sobre ese torneo. Al retirar la inscripción
individual con el mismo token, el administrador recupera la gestión.

Para preparar Liga o Grupos + Playoff manualmente, usá **02 - Torneos → Preparar Liga y Grupos + Playoff**.
Cerrá las inscripciones, consultá el sorteo y ajustá las posiciones o las jornadas.
Tomá la revisión de cada partida de `leagueSchedule` o `groupSchedule`. Confirmá el inicio con la revisión vigente.
La petición de intercambio de clasificados se usa después de generar la llave y antes de guardar resultados del playoff.

1. En **02 - Torneos**, elegí un ejemplo de creación según el formato. Los
   ejemplos de esa subcarpeta crean torneos individuales. **Crear torneo de
   Liga** prepara un torneo por equipos.
2. Abrí las inscripciones y completá el mínimo con equipos y planteles o con
   cuentas participantes distintas desde **05 - Inscripciones**.
3. Ejecutá **Iniciar y sortear** y después **09 - Partidas y resultados →
   Ver sorteo y resultados**. Tomá de ahí los IDs y las posiciones del cruce.
4. Usá las peticiones que correspondan al formato. Para Grupos + Playoff,
   completá todos los grupos antes de generar la llave. En Free-for-All,
   elegí los ejemplos del método con que se creó el torneo.
5. Volvé a consultar el sorteo y ejecutá **Finalizar torneo** cuando estén
   resueltas las rondas o la final correspondiente.

No conviene ejecutar toda la colección como si fuera una única prueba: algunas
operaciones son alternativas entre sí. Por ejemplo, un torneo abierto ya no se
puede eliminar físicamente y un equipo con historial de inscripciones tampoco.

### Exportar listados

En **11 - Exportación de listados**, elegí `pdf` o `csv` en
`listExportFormat` y agregá los filtros en **Params**. Las descargas abarcan
todos los resultados de la consulta. Para **Mis torneos** usá el token de la
cuenta organizadora. Para los torneos retirados usá el de administración.

## Guardar y entregar cambios

Cuando se agregue o modifique un endpoint:

1. actualizar la petición correspondiente en Postman;
2. exportar nuevamente la colección en formato **Collection v2.1**;
3. reemplazar `Gestion-Torneos.postman_collection.json`;
4. actualizar `docs/api.md` si cambió el contrato público;
5. comprobar que no se hayan exportado secretos.

Para la entrega, compartí el JSON de la colección. El ambiente local es
opcional y sirve como plantilla para que cada persona cargue sus credenciales.
