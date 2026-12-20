import {
  groupLeague,
  groupQualification,
} from "../../shared/groups-playoff.js";
import { leagueScoresMatch } from "../../shared/league-results.js";
import TournamentInitialDraw from "../models/TournamentInitialDraw.js";
import {
  seedGroupPlayoff,
  withGroupFixtures,
} from "../strategies/tournament-formats/groups-playoff-fixtures.js";
import { withLockedTournament } from "./tournament-transaction.js";

function conflict(message) {
  return { outcome: "conflict", message };
}

function withGroupStage(id, operation) {
  return withLockedTournament(id, async (tournament, transaction) => {
    if (
      tournament.modality !== "groups_playoff" ||
      tournament.status !== "in_progress"
    ) {
      return conflict(
        "Solo se puede modificar un torneo de Grupos + Playoff en curso",
      );
    }
    const saved = await TournamentInitialDraw.findByPk(id, { transaction });
    if (saved?.draw.format !== "groups_playoff") {
      return conflict("El torneo todavía no tiene grupos sorteados");
    }

    const expandedDraw = withGroupFixtures(saved.draw);
    const change = operation(expandedDraw, tournament);
    if (change.outcome) return change;
    if (change.draw) await saved.update({ draw: change.draw }, { transaction });
    return {
      outcome: "updated",
      data: {
        ...(change.draw ?? saved.draw),
        groupFixtures: expandedDraw.groupFixtures,
        createdAt: saved.createdAt,
      },
    };
  });
}

export function setGroupResult(id, decision) {
  return withGroupStage(id, ({ groupFixtures, ...draw }) => {
    const { groupIndex, roundIndex, matchIndex, score, expectedScore } =
      decision;
    const slot = groupFixtures[groupIndex]?.[roundIndex]?.slots[matchIndex];
    if (!slot) return { outcome: "match_not_found" };
    if (slot.kind !== "match")
      return conflict("Una fecha libre no tiene resultado");
    if (draw.results?.length) {
      return conflict(
        "Deshacé los resultados del playoff antes de corregir los grupos",
      );
    }

    const sameMatch = (result) =>
      result.groupIndex === groupIndex &&
      result.roundIndex === roundIndex &&
      result.matchIndex === matchIndex;
    const results = draw.groupResults ?? [];
    const currentScore = results.find(sameMatch)?.score ?? null;
    if (leagueScoresMatch(currentScore, score)) return {};
    if (!leagueScoresMatch(currentScore, expectedScore)) {
      return conflict(
        "El marcador cambió. Recargá el tablero antes de modificarlo",
      );
    }

    draw.groupResults = results.filter((result) => !sameMatch(result));
    if (score !== null)
      draw.groupResults.push({ groupIndex, roundIndex, matchIndex, score });
    delete draw.playoffSections;
    delete draw.groupTieBreaks;
    return { draw };
  });
}

export function generateGroupPlayoff(id, { tieBreaks }) {
  return withGroupStage(id, ({ groupFixtures, ...draw }, tournament) => {
    if (draw.playoffSections) return {};
    const spots = tournament.playoffSpots / draw.sections.length;
    const groups = draw.sections.map((_, index) => {
      const group = groupLeague({ ...draw, groupFixtures }, index);
      return groupQualification(
        group.entrants,
        group.sections,
        group.results,
        spots,
      );
    });
    if (groups.some((group) => !group)) {
      return conflict(
        "Registrá todos los resultados de los grupos antes de generar el playoff",
      );
    }

    const pending = groups.filter(({ available }) => available > 0).length;
    const decisions = new Map(
      tieBreaks.map((choice) => [choice.groupIndex, choice]),
    );
    if (tieBreaks.length !== pending || decisions.size !== pending) {
      return conflict("Revisá los empates que definen la clasificación");
    }

    const qualifiers = [];
    for (const [index, group] of groups.entries()) {
      const qualifiedIds = group.qualified.map(({ id }) => id);
      if (group.available > 0) {
        const chosen = new Set(decisions.get(index)?.entrantIds);
        const eligible = group.tied.filter(({ id }) => chosen.has(id));
        if (
          chosen.size !== group.available ||
          eligible.length !== group.available
        ) {
          return conflict(
            "Elegí los participantes empatados que ocupan los cupos restantes",
          );
        }
        qualifiedIds.push(...eligible.map(({ id }) => id));
      }
      qualifiers.push(qualifiedIds);
    }

    draw.playoffSections = seedGroupPlayoff(
      qualifiers,
      "teams" in draw ? "teamIds" : "participantIds",
    );
    draw.playoffAdjustment = {
      revision: (draw.playoffAdjustment?.revision ?? 0) + 1,
    };
    draw.groupTieBreaks = tieBreaks;
    return { draw };
  });
}
