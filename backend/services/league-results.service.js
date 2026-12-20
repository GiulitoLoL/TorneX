import { leagueScoresMatch } from "../../shared/league-results.js";
import TournamentInitialDraw from "../models/TournamentInitialDraw.js";
import { withGroupFixtures } from "../strategies/tournament-formats/groups-playoff-fixtures.js";
import { withLeagueFixture } from "../strategies/tournament-formats/league-fixture.js";
import { withLockedTournament } from "./tournament-transaction.js";

function withLockedLeagueDraw(id, operation) {
  return withLockedTournament(id, async (tournament, transaction) => {
    if (
      tournament.modality !== "league" ||
      tournament.status !== "in_progress"
    ) {
      return {
        outcome: "conflict",
        message: "Solo se pueden modificar partidas de una liga en curso",
      };
    }

    const saved = await TournamentInitialDraw.findByPk(id, { transaction });
    if (saved?.draw.format !== "league") {
      return {
        outcome: "conflict",
        message: "La liga todavía no tiene un fixture guardado",
      };
    }

    return operation(withLeagueFixture(saved.draw), saved, transaction);
  });
}

export function setLeagueResult(id, decision) {
  return withLockedLeagueDraw(id, async (draw, saved, transaction) => {
    const { roundIndex, matchIndex, score, expectedScore } = decision;
    const slot = draw.sections[roundIndex]?.slots[matchIndex];
    if (!slot) return { outcome: "match_not_found" };
    if (slot.kind !== "match") {
      return {
        outcome: "conflict",
        message: "Una fecha libre no tiene resultado",
      };
    }

    const results = draw.leagueResults ?? [];
    const sameMatch = (result) =>
      result.roundIndex === roundIndex && result.matchIndex === matchIndex;
    const currentScore = results.find(sameMatch)?.score ?? null;

    if (leagueScoresMatch(currentScore, score)) {
      return {
        outcome: "updated",
        data: { ...draw, createdAt: saved.createdAt },
      };
    }
    if (!leagueScoresMatch(currentScore, expectedScore)) {
      return {
        outcome: "conflict",
        message: "El marcador cambió. Recargá el tablero antes de modificarlo",
      };
    }

    const leagueResults = results.filter((result) => !sameMatch(result));
    if (score !== null) leagueResults.push({ roundIndex, matchIndex, score });

    const updatedDraw = { ...draw, leagueResults };
    await saved.update({ draw: updatedDraw }, { transaction });
    return {
      outcome: "updated",
      data: { ...updatedDraw, createdAt: saved.createdAt },
    };
  });
}

export function rescheduleLeagueMatch(id, decision, userId) {
  return rescheduleRoundRobinMatch(id, decision, userId, "league");
}

export function rescheduleGroupMatch(id, decision, userId) {
  return rescheduleRoundRobinMatch(id, decision, userId, "groups_playoff");
}

function rescheduleRoundRobinMatch(id, decision, userId, format) {
  const grouped = format === "groups_playoff";
  return withLockedTournament(id, async (tournament, transaction) => {
    const preparing = tournament.status === "preparing";
    if (
      tournament.modality !== format ||
      (!preparing && tournament.status !== "in_progress")
    ) {
      return {
        outcome: "conflict",
        message:
          "Solo se pueden reprogramar partidas en preparación o en curso",
      };
    }
    const saved = await TournamentInitialDraw.findByPk(id, { transaction });
    if (saved?.draw.format !== format) {
      return {
        outcome: "conflict",
        message: "El torneo todavía no tiene un fixture guardado",
      };
    }
    const { groupFixtures, ...draw } = withGroupFixtures(
      withLeagueFixture(saved.draw),
    );
    const {
      groupIndex,
      roundIndex,
      matchIndex,
      dateIndex,
      expectedRevision,
      expectedDrawRevision,
      reason,
    } = decision;
    const drawRevision = draw.roundRobinAdjustment?.revision ?? 0;
    if (
      (preparing || expectedDrawRevision !== undefined) &&
      expectedDrawRevision !== drawRevision
    ) {
      return {
        outcome: "conflict",
        message: "El sorteo cambió. Recargá el tablero",
      };
    }
    const sections = grouped ? groupFixtures[groupIndex] : draw.sections;
    const slot = sections?.[roundIndex]?.slots[matchIndex];
    if (slot?.kind !== "match") return { outcome: "match_not_found" };
    if (dateIndex > sections.length) {
      return {
        outcome: "invalid_date",
        message: "Elegí una jornada del calendario o la fecha de recuperación",
      };
    }

    const sameMatch = (entry) =>
      entry.roundIndex === roundIndex &&
      entry.matchIndex === matchIndex &&
      (!grouped || entry.groupIndex === groupIndex);
    const results = grouped ? draw.groupResults : draw.leagueResults;
    if (results?.some(sameMatch)) {
      return {
        outcome: "conflict",
        message: "La partida ya tiene un marcador guardado",
      };
    }

    const scheduleKey = grouped ? "groupSchedule" : "leagueSchedule";
    const schedule = draw[scheduleKey] ?? [];
    const current = schedule.find(sameMatch);
    const revision = current?.revision ?? 0;
    if (revision !== expectedRevision) {
      return {
        outcome: "conflict",
        message: "La fecha de la partida cambió. Recargá el tablero",
      };
    }
    if (dateIndex === (current?.dateIndex ?? roundIndex)) {
      return {
        outcome: "invalid_date",
        message: "Elegí una fecha distinta de la actual",
      };
    }

    const updatedSchedule = schedule.filter((entry) => !sameMatch(entry));
    const updatedAt = new Date().toISOString();
    updatedSchedule.push({
      ...(grouped ? { groupIndex } : {}),
      roundIndex,
      matchIndex,
      dateIndex,
      revision: revision + 1,
      reason,
      updatedBy: userId,
      updatedAt,
    });
    const updatedDraw = {
      ...draw,
      [scheduleKey]: updatedSchedule,
      ...(preparing
        ? {
            roundRobinAdjustment: {
              revision: drawRevision + 1,
              updatedBy: userId,
              updatedAt,
            },
          }
        : {}),
    };
    await saved.update({ draw: updatedDraw }, { transaction });
    return {
      outcome: "updated",
      data: { ...withGroupFixtures(updatedDraw), createdAt: saved.createdAt },
    };
  });
}
