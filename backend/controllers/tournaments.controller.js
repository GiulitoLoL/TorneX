import { TOURNAMENT_MODALITY_LABELS } from "../models/Tournament.js";
import {
  createTournamentSchema,
  listTournamentsQuerySchema,
  resolveTournamentDeadlineSchema,
  tournamentIdSchema,
  updateTournamentSchema,
  updateTournamentStatusSchema,
  updateTournamentArchiveSchema,
} from "../schemas/tournament.schema.js";
import {
  changeIndividualRegistration,
  listActiveIndividualRegistrations,
} from "../services/individual-registrations.service.js";
import { getTournamentInitialDraw } from "../services/tournament-initial-draws.service.js";
import { isRegisteredInTournament } from "../services/tournament-participation.service.js";
import {
  createTournament,
  deleteTournament,
  getTournamentById,
  listTournaments,
  listTournamentsForExport,
  resolveTournamentDeadline,
  updateTournament,
  updateTournamentStatus,
  updateTournamentArchive,
} from "../services/tournaments.service.js";
import { exportList, listExportQuery } from "./list-export.controller.js";

const tournamentExportSchema = listExportQuery(listTournamentsQuerySchema);
const tournamentExportColumns = [
  ["ID", 40],
  ["Torneo", 185],
  ["Formato", 95],
  ["Estado", 91],
  ["Participación", 75],
  ["Cupo", 45],
  ["Cierre de inscripción", 88],
  ["Inicio", 65],
  ["Fin", 65],
];
const tournamentStatusLabels = {
  draft: "Borrador",
  open: "Inscripción abierta",
  preparing: "En preparación",
  in_progress: "En curso",
  finished: "Finalizado",
  cancelled: "Cancelado",
};

function myTournamentVisibility({ authUser }) {
  return { organizerAccountId: authUser.idUsuario };
}

const archivedTournamentVisibility = { archivedOnly: true };

function getTournamentVisibility({ authRole, authUser }) {
  if (authRole === "administrador") return { publicOnly: false };
  if (authRole === "organizador") {
    return { publicOnly: true, organizerAccountId: authUser.idUsuario };
  }
  return { publicOnly: true };
}

export function listTournamentsHandler(request, response) {
  return sendTournamentList(
    request,
    response,
    getTournamentVisibility(response.locals),
  );
}

export function listMyTournamentsHandler(request, response) {
  return sendTournamentList(
    request,
    response,
    myTournamentVisibility(response.locals),
  );
}

export function listArchivedTournamentsHandler(request, response) {
  return sendTournamentList(request, response, archivedTournamentVisibility);
}

function exportTournamentList(request, response, visibility, name, title) {
  return exportList(request, response, {
    schema: tournamentExportSchema,
    name,
    title,
    columns: tournamentExportColumns,
    async loadRows(filters) {
      const tournaments = await listTournamentsForExport(filters, visibility);
      return tournaments.map((tournament) => [
        tournament.id,
        tournament.name,
        TOURNAMENT_MODALITY_LABELS[tournament.modality] ?? tournament.modality,
        tournament.closedForDeadline
          ? "Cerrado sin campeón"
          : (tournamentStatusLabels[tournament.status] ?? tournament.status),
        tournament.isTeamTournament === false ? "Individual" : "Por equipos",
        tournament.maxParticipants,
        tournament.registrationDeadline,
        tournament.startDate,
        tournament.endDate,
      ]);
    },
  });
}

export function exportTournamentsHandler(request, response) {
  return exportTournamentList(
    request,
    response,
    getTournamentVisibility(response.locals),
    "torneos",
    "Listado de torneos",
  );
}

export function exportMyTournamentsHandler(request, response) {
  return exportTournamentList(
    request,
    response,
    myTournamentVisibility(response.locals),
    "mis-torneos",
    "Mis torneos",
  );
}

export function exportArchivedTournamentsHandler(request, response) {
  return exportTournamentList(
    request,
    response,
    archivedTournamentVisibility,
    "torneos-retirados",
    "Torneos retirados",
  );
}

async function sendTournamentList(request, response, visibility) {
  const validation = listTournamentsQuerySchema.safeParse(request.query);

  if (!validation.success) {
    return response.status(400).json({
      message: "Los filtros del listado no son validos",
      errors: validation.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  try {
    const { page, limit } = validation.data;
    const { count, rows } = await listTournaments(validation.data, visibility);

    return response.status(200).json({
      data: rows,
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.ceil(count / limit),
      },
    });
  } catch {
    return response.status(500).json({
      message: "No se pudieron obtener los torneos",
    });
  }
}

export async function getTournamentByIdHandler(request, response) {
  const validation = tournamentIdSchema.safeParse(request.params.id);

  if (!validation.success) {
    return response.status(400).json({
      message: "El identificador del torneo no es valido",
    });
  }

  try {
    const tournament = await getTournamentById(validation.data, {
      ...getTournamentVisibility(response.locals),
      ...(response.locals.authRole === "administrador"
        ? { includeArchived: true }
        : {}),
    });

    if (!tournament) {
      return response.status(404).json({
        message: "Torneo no encontrado",
      });
    }

    if (response.locals.authRole === "administrador") {
      const viewerIsParticipating = await isRegisteredInTournament(
        tournament,
        response.locals.authUser.idUsuario,
      );
      const data =
        typeof tournament.toJSON === "function"
          ? tournament.toJSON()
          : tournament;
      return response
        .status(200)
        .json({ data: { ...data, viewerIsParticipating } });
    }
    return response.status(200).json({ data: tournament });
  } catch {
    return response.status(500).json({
      message: "No se pudo obtener el torneo",
    });
  }
}

export async function getTournamentInitialDrawHandler(request, response) {
  const validation = tournamentIdSchema.safeParse(request.params.id);
  if (!validation.success) {
    return response.status(400).json({
      message: "El identificador del torneo no es valido",
    });
  }

  try {
    const tournament = await getTournamentById(
      validation.data,
      getTournamentVisibility(response.locals),
    );
    if (!tournament) {
      return response.status(404).json({ message: "Torneo no encontrado" });
    }

    const data = await getTournamentInitialDraw(tournament.id);
    const { authRole, authUser } = response.locals;
    const canManage =
      authRole === "administrador" ||
      (authRole === "organizador" &&
        tournament.organizerAccountId === authUser?.idUsuario);
    if (!data || canManage) return response.status(200).json({ data });

    const publicDraw = { ...data };
    if (data.leagueSchedule) {
      publicDraw.leagueSchedule = data.leagueSchedule.map(
        ({ roundIndex, matchIndex, dateIndex, revision }) => ({
          roundIndex,
          matchIndex,
          dateIndex,
          revision,
        }),
      );
    }
    if (data.groupSchedule) {
      publicDraw.groupSchedule = data.groupSchedule.map(
        ({ groupIndex, roundIndex, matchIndex, dateIndex, revision }) => ({
          groupIndex,
          roundIndex,
          matchIndex,
          dateIndex,
          revision,
        }),
      );
    }
    if (data.swissSchedule) {
      publicDraw.swissSchedule = data.swissSchedule.map(
        ({ roundIndex, matchIndex, scheduledAt, revision }) => ({
          roundIndex,
          matchIndex,
          scheduledAt,
          revision,
        }),
      );
    }
    return response.status(200).json({ data: publicDraw });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo obtener el sorteo" });
  }
}

export async function getIndividualRegistrationsHandler(request, response) {
  const validation = tournamentIdSchema.safeParse(request.params.id);
  if (!validation.success) {
    return response
      .status(400)
      .json({ message: "El identificador del torneo no es valido" });
  }

  try {
    const tournament = await getTournamentById(
      validation.data,
      getTournamentVisibility(response.locals),
    );
    if (!tournament)
      return response.status(404).json({ message: "Torneo no encontrado" });
    if (tournament.isTeamTournament) {
      return response
        .status(409)
        .json({ message: "Este torneo requiere inscripciones por equipos" });
    }

    const { authUser, authRole } = response.locals;
    const userId = authUser?.idUsuario;
    const canManage =
      authRole === "administrador" ||
      (authRole === "organizador" && tournament.organizerAccountId === userId);
    const entries = await listActiveIndividualRegistrations(tournament.id);
    return response.status(200).json({
      data: {
        count: entries.length,
        isRegistered: entries.some((entry) => entry.userId === userId),
        ...(canManage && {
          participants: entries.map(({ id, name }) => ({ id, name })),
        }),
      },
    });
  } catch {
    return response.status(500).json({
      message: "No se pudieron consultar las inscripciones individuales",
    });
  }
}

const individualRegistrationConflicts = {
  closed: "Las inscripciones del torneo están cerradas",
  team_tournament: "Este torneo requiere inscripciones por equipos",
  full: "El torneo ya alcanzó el cupo de participantes",
};

export function setIndividualRegistrationHandler(status) {
  return async (request, response) => {
    const validation = tournamentIdSchema.safeParse(request.params.id);
    if (!validation.success) {
      return response
        .status(400)
        .json({ message: "El identificador del torneo no es valido" });
    }

    try {
      const result = await changeIndividualRegistration(
        validation.data,
        response.locals.authUser.idUsuario,
        status,
      );
      if (result.outcome === "not_found") {
        return response.status(404).json({ message: "Torneo no encontrado" });
      }
      if (result.outcome !== "updated") {
        return response
          .status(409)
          .json({ message: individualRegistrationConflicts[result.outcome] });
      }
      return response.status(200).json({ data: result.data });
    } catch {
      return response
        .status(500)
        .json({ message: "No se pudo actualizar la inscripción individual" });
    }
  };
}

export async function createTournamentHandler(request, response) {
  const validation = createTournamentSchema.safeParse(request.body);

  if (!validation.success) {
    return response.status(400).json({
      message: "Los datos del torneo no son validos",
      errors: validation.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  try {
    const organizerAccountId = response.locals.authUser.idUsuario;
    const tournament = await createTournament({
      ...validation.data,
      organizerId: organizerAccountId,
      organizerAccountId,
    });

    return response.status(201).json({
      message: "Torneo creado correctamente",
      data: tournament,
    });
  } catch {
    return response.status(500).json({
      message: "No se pudo crear el torneo",
    });
  }
}

export async function updateTournamentHandler(request, response) {
  const idValidation = tournamentIdSchema.safeParse(request.params.id);

  if (!idValidation.success) {
    return response.status(400).json({
      message: "El identificador del torneo no es valido",
    });
  }

  const dataValidation = updateTournamentSchema.safeParse(request.body);

  if (!dataValidation.success) {
    return response.status(400).json({
      message: "Los datos del torneo no son validos",
      errors: dataValidation.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  try {
    const result = await updateTournament(
      idValidation.data,
      dataValidation.data,
    );
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });

    if (result.outcome === "not_found") {
      return response.status(404).json({
        message: "Torneo no encontrado",
      });
    }

    if (result.outcome === "participation_locked") {
      return response.status(409).json({
        message:
          "La configuracion de participacion no puede cambiarse despues de abrir las inscripciones",
      });
    }

    if (result.outcome === "free_for_all_method_required") {
      return response.status(400).json({
        message: "Elegí el método de victoria de Free-for-All",
      });
    }

    return response.status(200).json({
      message: "Torneo actualizado correctamente",
      data: result.tournament,
    });
  } catch {
    return response.status(500).json({
      message: "No se pudo actualizar el torneo",
    });
  }
}

export async function resolveTournamentDeadlineHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const decision = resolveTournamentDeadlineSchema.safeParse(request.body);
  if (!id.success || !decision.success) {
    return response
      .status(400)
      .json({ message: "Revisá los datos del vencimiento." });
  }

  try {
    const result = await resolveTournamentDeadline(id.data, decision.data);
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found") {
      return response.status(404).json({ message: "Torneo no encontrado" });
    }
    if (result.outcome === "conflict") {
      return response.status(409).json({ message: result.message });
    }
    return response.json({
      data: result.tournament,
      message:
        decision.data.action === "extend"
          ? "Se actualizó la fecha de fin."
          : "El torneo quedó cerrado sin campeón.",
    });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo resolver el vencimiento." });
  }
}

export async function updateTournamentStatusHandler(request, response) {
  const idValidation = tournamentIdSchema.safeParse(request.params.id);

  if (!idValidation.success) {
    return response.status(400).json({
      message: "El identificador del torneo no es valido",
    });
  }

  const dataValidation = updateTournamentStatusSchema.safeParse(request.body);

  if (!dataValidation.success) {
    return response.status(400).json({
      message: "El estado del torneo no es valido",
      errors: dataValidation.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  try {
    const result = await updateTournamentStatus(
      idValidation.data,
      dataValidation.data.status,
      dataValidation.data.expectedDrawRevision,
    );
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });

    if (result.outcome === "not_found") {
      return response.status(404).json({
        message: "Torneo no encontrado",
      });
    }

    if (result.outcome === "invalid_transition") {
      return response.status(409).json({
        message: "El cambio de estado del torneo no esta permitido",
      });
    }

    if (result.outcome === "draw_unavailable") {
      return response.status(409).json({ message: result.message });
    }

    return response.status(200).json({
      message: "Estado del torneo actualizado correctamente",
      data: result.tournament,
    });
  } catch {
    return response.status(500).json({
      message: "No se pudo actualizar el estado del torneo",
    });
  }
}

export async function deleteTournamentHandler(request, response) {
  const validation = tournamentIdSchema.safeParse(request.params.id);

  if (!validation.success) {
    return response.status(400).json({
      message: "El identificador del torneo no es valido",
    });
  }

  try {
    const result = await deleteTournament(validation.data);
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });

    if (result.outcome === "not_found") {
      return response.status(404).json({
        message: "Torneo no encontrado",
      });
    }

    if (result.outcome === "not_deletable") {
      return response.status(409).json({
        message: "Solo se pueden eliminar torneos en estado draft",
      });
    }

    return response.status(200).json({
      message: "Torneo eliminado correctamente",
    });
  } catch {
    return response.status(500).json({
      message: "No se pudo eliminar el torneo",
    });
  }
}

export async function updateTournamentArchiveHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const archive = updateTournamentArchiveSchema.safeParse(request.body);
  if (!id.success || !archive.success) {
    return response
      .status(400)
      .json({ message: "Indicá un motivo válido para retirar el torneo" });
  }
  try {
    const { reason } = archive.data;
    const result = await updateTournamentArchive(
      id.data,
      reason,
      response.locals.authUser.idUsuario,
    );
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found") {
      return response.status(404).json({ message: "Torneo no encontrado" });
    }
    return response.status(200).json({
      message: reason === null ? "Torneo restaurado." : "Torneo retirado.",
      data: result.tournament,
    });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo cambiar el estado de retiro del torneo" });
  }
}
