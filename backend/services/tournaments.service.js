import { Op } from "sequelize";

import {
  DEFAULT_FREE_FOR_ALL_WIN_METHOD,
  freeForAllWinner,
} from "../../shared/free-for-all.js";
import { gauntletStepsFromDraw } from "../../shared/gauntlet-ladder.js";
import { knockoutRoundsFromDraw } from "../../shared/knockout-bracket.js";
import { isLeagueComplete } from "../../shared/league-results.js";
import { isSwissComplete } from "../../shared/swiss-results.js";
import {
  ACTIVE_TOURNAMENT_STATUSES,
  tournamentCalendarDate,
  tournamentDeadlinePassed,
} from "../../shared/tournament-deadline.js";
import Tournament from "../models/Tournament.js";
import {
  getTournamentInitialDraw,
  saveTournamentInitialDraw,
} from "./tournament-initial-draws.service.js";
import { withLockedTournament } from "./tournament-transaction.js";
import { getUserNamesByIds } from "./user-names.service.js";

export const publicTournamentStatuses = ACTIVE_TOURNAMENT_STATUSES;

function tournamentVisibility(organizerAccountId, statuses) {
  const publicTournaments = { status: { [Op.in]: statuses } };
  return organizerAccountId === undefined
    ? publicTournaments
    : {
        [Op.or]: [publicTournaments, { organizerAccountId }],
      };
}

const allowedStatusTransitions = Object.freeze({
  draft: ["open", "cancelled"],
  open: ["preparing", "in_progress", "cancelled"],
  preparing: ["in_progress", "cancelled"],
  in_progress: ["finished", "cancelled"],
  finished: [],
  cancelled: [],
});

export function createTournament(tournamentData) {
  return Tournament.create(tournamentData);
}

function tournamentListQuery(
  {
    search,
    status,
    modality,
    currentOnly,
    sortBy = "createdAt",
    order = "desc",
  },
  { publicOnly = false, organizerAccountId, archivedOnly = false } = {},
) {
  const where = {};

  if (search) {
    where[Op.or] = [
      { name: { [Op.iLike]: `%${search}%` } },
      { description: { [Op.iLike]: `%${search}%` } },
    ];
  }

  if (publicOnly && organizerAccountId !== undefined) {
    where[Op.and] = [
      tournamentVisibility(organizerAccountId, publicTournamentStatuses),
    ];
    if (status) where.status = status;
  } else if (publicOnly) {
    const visibleStatuses = status
      ? publicTournamentStatuses.filter(
          (visibleStatus) => visibleStatus === status,
        )
      : publicTournamentStatuses;
    where.status = { [Op.in]: visibleStatuses };
  } else if (status) {
    where.status = status;
  }

  if (!publicOnly && organizerAccountId !== undefined) {
    where.organizerAccountId = organizerAccountId;
  }

  if (modality) {
    where.modality = modality;
  }

  if (currentOnly) {
    where.endDate = { [Op.gte]: tournamentCalendarDate() };
  }

  const model = archivedOnly ? Tournament.unscoped() : Tournament;
  if (archivedOnly) where.isArchived = true;
  const ordering = [
    [sortBy, order.toUpperCase()],
    ["id", "ASC"],
  ];
  return { model, where, ordering };
}

export function listTournaments({ page, limit, ...filters }, visibility) {
  const { model, where, ordering } = tournamentListQuery(filters, visibility);
  return model.findAndCountAll({
    where,
    order: ordering,
    limit,
    offset: (page - 1) * limit,
  });
}

export function listTournamentsForExport(filters, visibility) {
  const { model, where, ordering } = tournamentListQuery(filters, visibility);
  return model.findAll({
    where,
    order: ordering,
    attributes: [
      "id",
      "name",
      "modality",
      "status",
      "closedForDeadline",
      "isTeamTournament",
      "maxParticipants",
      "registrationDeadline",
      "startDate",
      "endDate",
    ],
    raw: true,
  });
}

export async function getTournamentById(
  tournamentId,
  {
    publicOnly = false,
    organizerAccountId: viewerId,
    includeArchived = false,
  } = {},
) {
  const tournament = publicOnly
    ? await Tournament.findOne({
        where: {
          id: tournamentId,
          ...tournamentVisibility(viewerId, publicTournamentStatuses),
        },
      })
    : await (includeArchived ? Tournament.unscoped() : Tournament).findByPk(
        tournamentId,
      );

  if (!tournament) return tournament;

  const { organizerAccountId } = tournament;
  const namesById = await getUserNamesByIds([organizerAccountId]);
  const organizerName = namesById.get(organizerAccountId) ?? null;

  if (typeof tournament.setDataValue === "function") {
    tournament.setDataValue("organizerName", organizerName);
  } else {
    tournament.organizerName = organizerName;
  }

  return tournament;
}

export function updateTournament(tournamentId, tournamentData) {
  return withLockedTournament(tournamentId, async (tournament, transaction) => {
    const formatConfigurationChanged = [
      "playoffSpots",
      "groupCount",
      "maxParticipantsPerGroup",
    ].some(
      (field) =>
        Object.hasOwn(tournamentData, field) &&
        tournament[field] !== tournamentData[field],
    );
    const swissRoundsChanged =
      Object.hasOwn(tournamentData, "swissRounds") &&
      tournament.swissRounds !== tournamentData.swissRounds;
    const participationChanged =
      tournament.modality !== tournamentData.modality ||
      tournament.maxParticipants !== tournamentData.maxParticipants ||
      formatConfigurationChanged ||
      tournament.isTeamTournament !== tournamentData.isTeamTournament ||
      tournament.minTeamMembers !== tournamentData.minTeamMembers ||
      tournament.maxTeamMembers !== tournamentData.maxTeamMembers;

    if (tournament.status !== "draft" && participationChanged) {
      return { outcome: "participation_locked" };
    }

    if (
      tournamentData.modality === "free_for_all" &&
      tournament.modality !== "free_for_all" &&
      !tournamentData.freeForAllWinMethod
    ) {
      return { outcome: "free_for_all_method_required" };
    }

    const methodChanged =
      tournamentData.modality === "free_for_all" &&
      tournamentData.freeForAllWinMethod !== undefined &&
      tournamentData.freeForAllWinMethod !==
        (tournament.freeForAllWinMethod ?? DEFAULT_FREE_FOR_ALL_WIN_METHOD);
    if (
      ["in_progress", "finished", "cancelled"].includes(tournament.status) &&
      (swissRoundsChanged || methodChanged)
    ) {
      return { outcome: "participation_locked" };
    }

    const changes =
      tournament.modality === "free_for_all" &&
      tournamentData.modality !== "free_for_all"
        ? { ...tournamentData, freeForAllWinMethod: null }
        : tournamentData;
    const updatedTournament = await tournament.update(changes, {
      transaction,
    });

    return { outcome: "updated", tournament: updatedTournament };
  });
}

export function updateTournamentStatus(
  tournamentId,
  nextStatus,
  expectedDrawRevision,
) {
  return withLockedTournament(tournamentId, async (tournament, transaction) => {
    if (tournament.status === nextStatus) {
      return { outcome: "updated", tournament };
    }

    if (!allowedStatusTransitions[tournament.status]?.includes(nextStatus)) {
      return { outcome: "invalid_transition" };
    }

    const knockout = tournament.modality === "single_elimination";
    const swiss = tournament.modality === "swiss";
    const preparing = tournament.status === "preparing";
    if (nextStatus === "preparing" && tournament.modality === "free_for_all") {
      return { outcome: "invalid_transition" };
    }
    if (nextStatus === "in_progress" && (knockout || preparing)) {
      if (!preparing) {
        return {
          outcome: "draw_unavailable",
          message:
            "Cerrá las inscripciones y confirmá la llave antes de iniciar el torneo",
        };
      }
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      const revision = knockout
        ? draw?.knockoutAdjustment?.revision
        : swiss
          ? draw?.swissAdjustment?.revision
          : tournament.modality === "gauntlet"
            ? draw?.gauntletAdjustment?.revision
            : draw?.roundRobinAdjustment?.revision;
      if (
        draw?.format !== tournament.modality ||
        expectedDrawRevision !== (revision ?? 0)
      ) {
        return {
          outcome: "draw_unavailable",
          message: knockout
            ? "Revisá la versión actual de la llave antes de iniciar el torneo"
            : swiss
              ? "Revisá la primera ronda del Suizo antes de iniciar el torneo"
              : tournament.modality === "gauntlet"
                ? "Revisá el orden actual de Gauntlet antes de iniciar el torneo"
                : "Revisá el calendario actual antes de iniciar el torneo",
        };
      }
    }

    if (
      nextStatus === "preparing" ||
      (nextStatus === "in_progress" && !preparing)
    ) {
      const { error } = await saveTournamentInitialDraw(
        tournament,
        transaction,
      );
      if (error) return { outcome: "draw_unavailable", message: error };
    }

    if (nextStatus === "finished" && tournament.modality === "league") {
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      if (!draw || !isLeagueComplete(draw.sections, draw.leagueResults)) {
        return {
          outcome: "draw_unavailable",
          message: "Registrá todos los resultados para finalizar la liga",
        };
      }
    }

    if (
      nextStatus === "finished" &&
      (tournament.modality === "single_elimination" ||
        tournament.modality === "groups_playoff")
    ) {
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      if (
        draw?.format !== tournament.modality ||
        knockoutRoundsFromDraw(draw).at(-1)?.[0]?.winnerId == null
      ) {
        return {
          outcome: "draw_unavailable",
          message: "Confirmá el ganador de la final para finalizar el torneo",
        };
      }
    }

    if (nextStatus === "finished" && tournament.modality === "swiss") {
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      if (
        draw?.format !== "swiss" ||
        !isSwissComplete(draw, tournament.swissRounds)
      ) {
        return {
          outcome: "draw_unavailable",
          message: "Completá todas las rondas para finalizar el torneo Suizo",
        };
      }
    }

    if (nextStatus === "finished" && tournament.modality === "gauntlet") {
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      if (
        draw?.format !== "gauntlet" ||
        !gauntletStepsFromDraw(draw).at(-1)?.result
      ) {
        return {
          outcome: "draw_unavailable",
          message:
            "Confirmá el ganador del último desafío para finalizar Gauntlet",
        };
      }
    }

    if (nextStatus === "finished" && tournament.modality === "free_for_all") {
      const draw = await getTournamentInitialDraw(tournamentId, transaction);
      if (
        draw?.format !== "free_for_all" ||
        freeForAllWinner(draw.sections, draw.freeForAllResult) === null
      ) {
        return {
          outcome: "draw_unavailable",
          message: "Definí el ganador de la partida para finalizar el torneo",
        };
      }
    }

    const updatedTournament = await tournament.update(
      { status: nextStatus },
      { transaction },
    );
    return { outcome: "updated", tournament: updatedTournament };
  });
}

export function resolveTournamentDeadline(tournamentId, decision) {
  return withLockedTournament(tournamentId, async (tournament, transaction) => {
    const today = tournamentCalendarDate();
    if (
      !tournamentDeadlinePassed(tournament, today) ||
      tournament.endDate !== decision.expectedEndDate
    ) {
      return {
        outcome: "conflict",
        message: "El torneo cambió. Volvé a abrir el detalle para revisarlo.",
      };
    }

    if (decision.action === "extend" && decision.endDate < today) {
      return {
        outcome: "conflict",
        message: "La nueva fecha de fin debe ser hoy o posterior.",
      };
    }

    const changes =
      decision.action === "extend"
        ? { endDate: decision.endDate }
        : { status: "cancelled", closedForDeadline: true };
    const updated = await tournament.update(changes, { transaction });
    return { outcome: "updated", tournament: updated };
  });
}

export function deleteTournament(tournamentId) {
  return withLockedTournament(tournamentId, async (tournament, transaction) => {
    if (tournament.status !== "draft") {
      return { outcome: "not_deletable" };
    }

    await tournament.destroy({ transaction });

    return { outcome: "deleted" };
  });
}

export function updateTournamentArchive(tournamentId, reason, administratorId) {
  const retiring = reason !== null;
  return withLockedTournament(
    tournamentId,
    async (tournament, transaction) => {
      if (tournament.isArchived === retiring)
        return { outcome: "updated", tournament };
      const changes = { isArchived: retiring };
      if (retiring) {
        changes.archiveRecord = {
          archivedAt: new Date().toISOString(),
          administratorId,
          reason,
        };
      }
      const updated = await tournament.update(changes, { transaction });
      return { outcome: "updated", tournament: updated };
    },
    { includeArchived: true },
  );
}
