import TournamentInitialDraw from "../models/TournamentInitialDraw.js";
import { withGroupFixtures } from "../strategies/tournament-formats/groups-playoff-fixtures.js";
import { withLeagueFixture } from "../strategies/tournament-formats/league-fixture.js";
import { withLockedTournament } from "./tournament-transaction.js";

export function swapKnockoutSeeds(
  id,
  { entrantIds, expectedRevision },
  userId,
) {
  return swapOpeningPositions(
    id,
    { entrantIds, expectedRevision },
    userId,
    "single_elimination",
  );
}

export function swapSwissOpening(id, decision, userId) {
  return swapOpeningPositions(id, decision, userId, "swiss");
}

export function swapRoundRobinPositions(id, decision, userId) {
  return swapOpeningPositions(id, decision, userId, "round_robin");
}

export function swapPlayoffPositions(id, decision, userId) {
  return swapOpeningPositions(id, decision, userId, "playoff");
}

function swapOpeningPositions(
  id,
  { entrantIds, expectedRevision },
  userId,
  mode,
) {
  const roundRobin = mode === "round_robin";
  const playoff = mode === "playoff";
  const swiss = mode === "swiss";
  const adjustmentKey = roundRobin
    ? "roundRobinAdjustment"
    : playoff
      ? "playoffAdjustment"
      : swiss
        ? "swissAdjustment"
        : "knockoutAdjustment";
  const opening = roundRobin
    ? "el calendario o los grupos"
    : playoff
      ? "la llave del playoff"
      : swiss
        ? "la primera ronda del Suizo"
        : "la llave";
  return withLockedTournament(id, async (tournament, transaction) => {
    const format = roundRobin
      ? tournament.modality
      : playoff
        ? "groups_playoff"
        : mode;
    if (
      tournament.modality !== format ||
      (roundRobin && !["league", "groups_playoff"].includes(format)) ||
      tournament.status !== (playoff ? "in_progress" : "preparing")
    ) {
      return {
        outcome: "conflict",
        message: playoff
          ? "Solo podés ajustar la llave del playoff en un torneo en curso"
          : `Solo podés ajustar ${opening} mientras el torneo está en preparación`,
      };
    }
    const saved = await TournamentInitialDraw.findByPk(id, { transaction });
    const draw = saved && withLeagueFixture(saved.draw);
    const sectionsKey = playoff ? "playoffSections" : "sections";
    const sections = draw?.[sectionsKey];
    if (draw?.format !== format || !sections?.[0]) {
      return {
        outcome: "conflict",
        message: "El torneo todavía no tiene un sorteo guardado",
      };
    }
    if (playoff && draw.results?.length) {
      return {
        outcome: "conflict",
        message:
          "Deshacé los resultados del playoff antes de ajustar sus cruces",
      };
    }
    const revision = draw[adjustmentKey]?.revision ?? 0;
    if (revision !== expectedRevision) {
      return {
        outcome: "conflict",
        message: "El sorteo cambió. Recargá el tablero antes de guardar",
      };
    }

    const idsKey = "teams" in draw ? "teamIds" : "participantIds";
    const editableSections = roundRobin ? sections : sections.slice(0, 1);
    const placedIds = new Set(
      editableSections.flatMap(({ slots }) =>
        slots.flatMap((slot) => slot[idsKey]),
      ),
    );
    if (!entrantIds.every((entrantId) => placedIds.has(entrantId))) {
      return {
        outcome: "invalid_entrants",
        message: `Elegí dos participantes de ${opening}`,
      };
    }
    const [firstId, secondId] = entrantIds;
    const replacements = new Map([
      [firstId, secondId],
      [secondId, firstId],
    ]);
    const updatedSections = sections.map((section, index) =>
      index >= editableSections.length
        ? section
        : {
            ...section,
            slots: section.slots.map((slot) => ({
              ...slot,
              [idsKey]: slot[idsKey].map(
                (entrantId) => replacements.get(entrantId) ?? entrantId,
              ),
            })),
          },
    );
    const updatedDraw = {
      ...draw,
      [sectionsKey]: updatedSections,
      [adjustmentKey]: {
        revision: revision + 1,
        updatedBy: userId,
        updatedAt: new Date().toISOString(),
      },
    };
    await saved.update({ draw: updatedDraw }, { transaction });
    return {
      outcome: "updated",
      data: { ...withGroupFixtures(updatedDraw), createdAt: saved.createdAt },
    };
  });
}
