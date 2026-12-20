import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op } from "sequelize";
import {
  tournamentCalendarDate,
  tournamentDeadlinePassed,
} from "../../shared/tournament-deadline.js";

import {
  gauntletSeedOrder,
  gauntletStepsFromDraw,
} from "../../shared/gauntlet-ladder.js";
import Tournament from "../models/Tournament.js";
import TournamentInitialDraw from "../models/TournamentInitialDraw.js";
import TournamentIndividualRegistration from "../models/TournamentIndividualRegistration.js";
import User from "../models/user.js";
import { setTournamentMatchResult } from "../services/tournament-match-results.service.js";
import { changeGauntletOrder } from "../services/gauntlet-order.service.js";
import {
  rescheduleGroupMatch,
  rescheduleLeagueMatch,
  setLeagueResult,
} from "../services/league-results.service.js";
import { updateFreeForAllResult } from "../services/free-for-all-results.service.js";
import {
  generateGroupPlayoff,
  setGroupResult,
} from "../services/groups-playoff.service.js";
import { setSwissTieBreak } from "../services/swiss-tie-breaks.service.js";
import { getTournamentInitialDraw } from "../services/tournament-initial-draws.service.js";
import {
  swapRoundRobinPositions,
  swapPlayoffPositions,
  swapKnockoutSeeds,
  swapSwissOpening,
} from "../services/knockout-seeds.service.js";
import { scheduleSwissMatch } from "../services/swiss-schedule.service.js";
import {
  createTournament,
  deleteTournament,
  getTournamentById,
  listTournaments,
  resolveTournamentDeadline,
  updateTournament,
  updateTournamentArchive,
  updateTournamentStatus,
} from "../services/tournaments.service.js";

vi.mock("../models/Tournament.js", () => ({
  default: {
    create: vi.fn(),
    findAndCountAll: vi.fn(),
    findByPk: vi.fn(),
    unscoped: vi.fn(),
  },
}));

vi.mock("../models/user.js", () => ({
  default: { findAll: vi.fn() },
}));

vi.mock("../models/TournamentInitialDraw.js", () => ({
  default: { findByPk: vi.fn(), create: vi.fn() },
}));

const { transaction, lock } = vi.hoisted(() => {
  const lock = "UPDATE";
  return { transaction: { LOCK: { UPDATE: lock } }, lock };
});

vi.mock("../config/database.js", async (importOriginal) => {
  const { default: database } = await importOriginal();
  vi.spyOn(database, "transaction").mockImplementation((work) =>
    work(transaction),
  );
  return { default: database };
});

describe("tournaments service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    User.findAll.mockResolvedValue([]);
  });

  it.each(["league", "groups_playoff"])(
    "prepara %s, intercambia participantes, reprograma y exige confirmar la revisión vigente",
    async (format) => {
      const grouped = format === "groups_playoff";
      const ids = [11, 12, 13, 14, 15, 16];
      const tournament = {
        id: 101,
        modality: format,
        status: "open",
        isTeamTournament: false,
        maxParticipants: 6,
        ...(grouped
          ? { groupCount: 2, playoffSpots: 4, maxParticipantsPerGroup: 3 }
          : {}),
        update: vi.fn(async (changes) => Object.assign(tournament, changes)),
      };
      Tournament.findByPk.mockResolvedValue(tournament);
      const findRegistrations = vi
        .spyOn(TournamentIndividualRegistration, "findAll")
        .mockResolvedValue(ids.map((id) => ({ id, userId: id })));
      User.findAll.mockResolvedValue(
        ids.map((idUsuario) => ({ idUsuario, nombre: `Jugador ${idUsuario}` })),
      );
      try {
        await expect(
          updateTournamentStatus(101, "preparing"),
        ).resolves.toMatchObject({
          outcome: "updated",
          tournament: { status: "preparing" },
        });
        const saved = {
          draw: TournamentInitialDraw.create.mock.calls[0][0].draw,
          update: vi.fn(async (changes) => Object.assign(saved, changes)),
        };
        TournamentInitialDraw.findByPk.mockResolvedValue(saved);
        const before = await getTournamentInitialDraw(101);
        const first = before.sections[0].slots[0].participantIds[0];
        const second = grouped
          ? before.sections[1].slots[0].participantIds[0]
          : before.sections[0].slots[1].participantIds[0];
        await expect(
          swapRoundRobinPositions(
            101,
            { entrantIds: [first, second], expectedRevision: 0 },
            1,
          ),
        ).resolves.toMatchObject({
          outcome: "updated",
          data: { roundRobinAdjustment: { revision: 1 } },
        });
        const changed = await getTournamentInitialDraw(101);
        expect(changed.sections[0].slots[0].participantIds[0]).toBe(second);
        if (grouped) {
          expect(changed.sections[1].slots[0].participantIds[0]).toBe(first);
          expect(
            changed.sections.map(({ slots }) => slots[0].participantIds.length),
          ).toEqual([3, 3]);
        }
        const fixtures = grouped ? changed.groupFixtures : [changed.sections];
        for (const fixture of fixtures) {
          const pairs = fixture.flatMap(({ slots }) =>
            slots
              .filter(({ kind }) => kind === "match")
              .map(({ participantIds }) =>
                [...participantIds].sort().join("-"),
              ),
          );
          expect(new Set(pairs).size).toBe(grouped ? 3 : 15);
          expect(pairs).toHaveLength(grouped ? 3 : 15);
        }
        const matchIndex = fixtures[0][0].slots.findIndex(
          ({ kind }) => kind === "match",
        );
        const schedule = grouped ? rescheduleGroupMatch : rescheduleLeagueMatch;
        const decision = {
          ...(grouped ? { groupIndex: 0 } : {}),
          roundIndex: 0,
          matchIndex,
          dateIndex: 1,
          expectedRevision: 0,
          expectedDrawRevision: 0,
          reason: "Orden acordado",
        };
        await expect(schedule(101, decision, 1)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(
          schedule(101, { ...decision, expectedDrawRevision: 1 }, 1),
        ).resolves.toMatchObject({
          outcome: "updated",
          data: { roundRobinAdjustment: { revision: 2 } },
        });
        const score = grouped ? setGroupResult : setLeagueResult;
        await expect(
          score(101, { ...decision, score: [2, 0], expectedScore: null }),
        ).resolves.toMatchObject({ outcome: "conflict" });
        await expect(
          updateTournamentStatus(101, "in_progress", 1),
        ).resolves.toMatchObject({ outcome: "draw_unavailable" });
        await expect(
          updateTournamentStatus(101, "in_progress", 2),
        ).resolves.toMatchObject({
          outcome: "updated",
          tournament: { status: "in_progress" },
        });
        await expect(
          swapRoundRobinPositions(
            101,
            { entrantIds: [first, second], expectedRevision: 2 },
            1,
          ),
        ).resolves.toMatchObject({ outcome: "conflict" });
        await expect(
          score(101, { ...decision, score: [2, 0], expectedScore: null }),
        ).resolves.toMatchObject({ outcome: "updated" });
        const final = await getTournamentInitialDraw(101);
        expect(
          final[grouped ? "groupSchedule" : "leagueSchedule"][0],
        ).toMatchObject({ dateIndex: 1, revision: 1 });
        await expect(
          schedule(
            101,
            {
              ...decision,
              dateIndex: 2,
              expectedRevision: 1,
              expectedDrawRevision: 2,
            },
            1,
          ),
        ).resolves.toMatchObject({ outcome: "conflict" });
        expect(TournamentInitialDraw.create).toHaveBeenCalledOnce();
      } finally {
        findRegistrations.mockRestore();
      }
    },
  );

  it("mantiene vigente la fecha de fin hasta medianoche en Argentina", () => {
    const tournament = { status: "in_progress", endDate: "2026-12-10" };
    expect(
      tournamentDeadlinePassed(
        tournament,
        tournamentCalendarDate(new Date("2026-12-11T02:59:59Z")),
      ),
    ).toBe(false);
    expect(
      tournamentDeadlinePassed(
        tournament,
        tournamentCalendarDate(new Date("2026-12-11T03:00:00Z")),
      ),
    ).toBe(true);
  });

  it("resuelve un vencimiento bajo el bloqueo del torneo y rechaza decisiones desactualizadas", async () => {
    const tournament = {
      status: "in_progress",
      endDate: "2000-01-01",
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    await expect(
      resolveTournamentDeadline(101, {
        action: "extend",
        expectedEndDate: "2000-01-01",
        endDate: "2000-01-02",
      }),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      resolveTournamentDeadline(101, {
        action: "extend",
        expectedEndDate: "2000-01-01",
        endDate: "2099-01-02",
      }),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { endDate: "2099-01-02", status: "in_progress" },
    });
    await expect(
      resolveTournamentDeadline(101, {
        action: "close",
        expectedEndDate: "2000-01-01",
      }),
    ).resolves.toMatchObject({ outcome: "conflict" });

    tournament.endDate = "2000-01-01";
    await expect(
      resolveTournamentDeadline(101, {
        action: "close",
        expectedEndDate: "2000-01-01",
      }),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "cancelled", closedForDeadline: true },
    });
    expect(tournament.update).toHaveBeenLastCalledWith(
      { status: "cancelled", closedForDeadline: true },
      { transaction },
    );
  });

  it("prepara una llave de participantes, permite intercambiar un pase libre y confirma la revisión vigente", async () => {
    const tournament = {
      id: 101,
      modality: "single_elimination",
      status: "open",
      isTeamTournament: false,
      maxParticipants: 4,
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    const findRegistrations = vi
      .spyOn(TournamentIndividualRegistration, "findAll")
      .mockResolvedValue([
        { id: 21, userId: 1 },
        { id: 22, userId: 2 },
        { id: 23, userId: 3 },
      ]);
    User.findAll.mockResolvedValue(
      [1, 2, 3].map((idUsuario) => ({
        idUsuario,
        nombre: `Jugador ${idUsuario}`,
      })),
    );
    try {
      await expect(
        updateTournamentStatus(101, "in_progress"),
      ).resolves.toMatchObject({ outcome: "draw_unavailable" });
      await expect(
        updateTournamentStatus(101, "preparing"),
      ).resolves.toMatchObject({
        outcome: "updated",
        tournament: { status: "preparing" },
      });
      const draw = TournamentInitialDraw.create.mock.calls[0][0].draw;
      const saved = {
        draw,
        update: vi.fn(async (changes) => Object.assign(saved, changes)),
      };
      TournamentInitialDraw.findByPk.mockResolvedValue(saved);
      const bye = draw.sections[0].slots.find(({ kind }) => kind === "bye");
      const duel = draw.sections[0].slots.find(({ kind }) => kind === "match");
      const ids = [bye.participantIds[0], duel.participantIds[0]];
      await expect(
        swapKnockoutSeeds(
          101,
          { entrantIds: [ids[0], 999], expectedRevision: 0 },
          4,
        ),
      ).resolves.toMatchObject({ outcome: "invalid_entrants" });
      await expect(
        swapKnockoutSeeds(101, { entrantIds: ids, expectedRevision: 0 }, 4),
      ).resolves.toMatchObject({
        outcome: "updated",
        data: {
          knockoutAdjustment: { revision: 1, updatedBy: 4 },
        },
      });
      expect(
        saved.draw.sections[0].slots.find(({ kind }) => kind === "bye")
          .participantIds,
      ).toEqual([ids[1]]);
      expect(
        saved.draw.sections[0].slots
          .flatMap((slot) => slot.participantIds)
          .sort(),
      ).toEqual([21, 22, 23]);
      await expect(
        swapKnockoutSeeds(101, { entrantIds: ids, expectedRevision: 0 }, 4),
      ).resolves.toMatchObject({ outcome: "conflict" });
      await expect(
        updateTournamentStatus(101, "in_progress", 0),
      ).resolves.toMatchObject({ outcome: "draw_unavailable" });
      await expect(
        updateTournamentStatus(101, "in_progress", 1),
      ).resolves.toMatchObject({
        outcome: "updated",
        tournament: { status: "in_progress" },
      });
      expect(TournamentInitialDraw.create).toHaveBeenCalledOnce();
      await expect(
        swapKnockoutSeeds(101, { entrantIds: ids, expectedRevision: 1 }, 4),
      ).resolves.toMatchObject({ outcome: "conflict" });
    } finally {
      findRegistrations.mockRestore();
    }
  });

  it("retira y restaura un torneo finalizado sin alterar su estado ni perder el motivo", async () => {
    const tournament = {
      isArchived: false,
      status: "finished",
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
      destroy: vi.fn(),
    };
    Tournament.unscoped.mockReturnValue(Tournament);
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(
      updateTournamentArchive(101, "Torneo duplicado", 12),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "finished", isArchived: true },
    });
    const record = tournament.archiveRecord;
    expect(record).toMatchObject({
      administratorId: 12,
      reason: "Torneo duplicado",
      archivedAt: expect.any(String),
    });
    expect(Tournament.findByPk).toHaveBeenCalledWith(101, {
      transaction,
      lock,
    });
    expect(tournament.destroy).not.toHaveBeenCalled();
    await updateTournamentArchive(101, "No reemplaza el motivo original", 42);
    expect(tournament.archiveRecord).toEqual(record);

    await expect(updateTournamentArchive(101, null, 12)).resolves.toMatchObject(
      {
        outcome: "updated",
        tournament: {
          status: "finished",
          isArchived: false,
          archiveRecord: record,
        },
      },
    );
    expect(tournament.update).toHaveBeenLastCalledWith(
      { isArchived: false },
      { transaction },
    );
  });

  it("delega la creacion al modelo", async () => {
    const tournamentData = { name: "Torneo de apertura" };
    const createdTournament = { id: 101, ...tournamentData };
    Tournament.create.mockResolvedValue(createdTournament);

    await expect(createTournament(tournamentData)).resolves.toBe(
      createdTournament,
    );
    expect(Tournament.create).toHaveBeenCalledWith(tournamentData);
  });

  it("lista los torneos mas recientes primero", async () => {
    const result = { count: 1, rows: [{ id: 101 }] };
    Tournament.findAndCountAll.mockResolvedValue(result);

    await expect(listTournaments({ page: 1, limit: 10 })).resolves.toBe(result);
    expect(Tournament.findAndCountAll).toHaveBeenCalledWith({
      where: {},
      order: [
        ["createdAt", "DESC"],
        ["id", "ASC"],
      ],
      limit: 10,
      offset: 0,
    });
  });

  it("busca, filtra, ordena y calcula el desplazamiento", async () => {
    const result = { count: 0, rows: [] };
    Tournament.findAndCountAll.mockResolvedValue(result);

    await expect(
      listTournaments({
        search: "apertura",
        status: "open",
        modality: "league",
        page: 3,
        limit: 5,
        sortBy: "name",
        order: "asc",
      }),
    ).resolves.toBe(result);
    const query = Tournament.findAndCountAll.mock.calls[0][0];

    expect(query).toEqual({
      where: {
        status: "open",
        modality: "league",
        [Op.or]: [
          { name: { [Op.iLike]: "%apertura%" } },
          { description: { [Op.iLike]: "%apertura%" } },
        ],
      },
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
      limit: 5,
      offset: 10,
    });
  });

  it("busca un torneo por su clave primaria", async () => {
    const tournamentId = 101;
    const tournament = { id: tournamentId };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(getTournamentById(tournamentId)).resolves.toBe(tournament);
    expect(Tournament.findByPk).toHaveBeenCalledWith(tournamentId);
  });

  it("incluye el nombre del organizador en el detalle", async () => {
    const tournament = { id: 101, organizerId: 3, organizerAccountId: 7 };
    Tournament.findByPk.mockResolvedValue(tournament);
    User.findAll.mockResolvedValue([{ idUsuario: 7, nombre: "Niko" }]);

    const result = await getTournamentById(101);

    expect(result.organizerName).toBe("Niko");
    expect(User.findAll).toHaveBeenCalledWith({
      attributes: ["idUsuario", "nombre"],
      where: { idUsuario: { [Op.in]: [7] } },
      raw: true,
    });
  });

  it("conserva un torneo histórico sin atribuirlo a otra cuenta", async () => {
    Tournament.findByPk.mockResolvedValue({
      id: 101,
      organizerId: 7,
      organizerAccountId: null,
    });

    const result = await getTournamentById(101);

    expect(result.organizerName).toBeNull();
    expect(User.findAll).not.toHaveBeenCalled();
  });

  it("actualiza un torneo existente", async () => {
    const tournamentId = 101;
    const tournamentData = { name: "Torneo actualizado" };
    const updatedTournament = { id: tournamentId, ...tournamentData };
    const tournament = {
      status: "draft",
      update: vi.fn().mockResolvedValue(updatedTournament),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(
      updateTournament(tournamentId, tournamentData),
    ).resolves.toEqual({
      outcome: "updated",
      tournament: updatedTournament,
    });
    expect(Tournament.findByPk).toHaveBeenCalledWith(tournamentId, {
      transaction,
      lock,
    });
    expect(tournament.update).toHaveBeenCalledWith(tournamentData, {
      transaction,
    });
  });

  it("no intenta actualizar un torneo inexistente", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(
      updateTournament(101, { name: "Torneo actualizado" }),
    ).resolves.toEqual({ outcome: "not_found" });
  });

  it("bloquea cambios de participacion cuando las inscripciones ya abrieron", async () => {
    const tournament = {
      status: "open",
      maxParticipants: 16,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
      update: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(
      updateTournament(101, {
        maxParticipants: 20,
        isTeamTournament: true,
        minTeamMembers: 2,
        maxTeamMembers: 5,
      }),
    ).resolves.toEqual({ outcome: "participation_locked" });
    expect(tournament.update).not.toHaveBeenCalled();
  });

  it("bloquea cambios de configuracion de grupos cuando las inscripciones ya abrieron", async () => {
    const tournament = {
      status: "open",
      modality: "groups_playoff",
      maxParticipants: 20,
      playoffSpots: 8,
      groupCount: 4,
      maxParticipantsPerGroup: 5,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
      update: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(
      updateTournament(101, {
        modality: "groups_playoff",
        maxParticipants: 24,
        playoffSpots: 8,
        groupCount: 4,
        maxParticipantsPerGroup: 6,
        isTeamTournament: true,
        minTeamMembers: 2,
        maxTeamMembers: 5,
      }),
    ).resolves.toEqual({ outcome: "participation_locked" });
    expect(tournament.update).not.toHaveBeenCalled();
  });

  it("permite editar otros datos de un torneo abierto", async () => {
    const tournamentData = {
      name: "Torneo actualizado",
      maxParticipants: 16,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
    };
    const updatedTournament = { id: 101, ...tournamentData, status: "open" };
    const tournament = {
      status: "open",
      maxParticipants: 16,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
      update: vi.fn().mockResolvedValue(updatedTournament),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournament(101, tournamentData)).resolves.toEqual({
      outcome: "updated",
      tournament: updatedTournament,
    });
    expect(tournament.update).toHaveBeenCalledWith(tournamentData, {
      transaction,
    });
  });

  it("permite ajustar las rondas de un torneo Suizo abierto", async () => {
    const tournamentData = {
      name: "Suizo actualizado",
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: 5,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
    };
    const updatedTournament = { id: 101, ...tournamentData, status: "open" };
    const tournament = {
      status: "open",
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: 4,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
      update: vi.fn().mockResolvedValue(updatedTournament),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournament(101, tournamentData)).resolves.toEqual({
      outcome: "updated",
      tournament: updatedTournament,
    });
    expect(tournament.update).toHaveBeenCalledWith(tournamentData, {
      transaction,
    });
  });

  it("bloquea cambios de rondas Suizas cuando el torneo ya comenzo", async () => {
    const tournamentData = {
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: 5,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
    };
    const tournament = {
      status: "in_progress",
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: 4,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
      update: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournament(101, tournamentData)).resolves.toEqual({
      outcome: "participation_locked",
    });
    expect(tournament.update).not.toHaveBeenCalled();
  });

  it("actualiza una transicion de estado permitida", async () => {
    const updatedTournament = { id: 101, status: "open" };
    const tournament = {
      status: "draft",
      update: vi.fn().mockResolvedValue(updatedTournament),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournamentStatus(101, "open")).resolves.toEqual({
      outcome: "updated",
      tournament: updatedTournament,
    });
    expect(tournament.update).toHaveBeenCalledWith(
      { status: "open" },
      { transaction },
    );
  });

  it("permite cancelar un torneo que no finalizo", async () => {
    const cancelledTournament = {
      id: 101,
      status: "cancelled",
    };
    const tournament = {
      status: "in_progress",
      update: vi.fn().mockResolvedValue(cancelledTournament),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournamentStatus(101, "cancelled")).resolves.toEqual({
      outcome: "updated",
      tournament: cancelledTournament,
    });
  });

  it("mantiene la primera fecha al cargar, corregir y cerrar una Liga preexistente", async () => {
    const createdAt = new Date("2026-11-20T12:00:00Z");
    const first = {
      title: "Fecha 1",
      slots: [
        { kind: "bye", participantIds: [31] },
        { kind: "match", participantIds: [32, 33] },
      ],
    };
    const saved = {
      createdAt,
      draw: { format: "league", sections: [first], participants: [] },
      update: vi.fn(async ({ draw }) => {
        saved.draw = draw;
      }),
    };
    const tournament = {
      modality: "league",
      status: "in_progress",
      update: vi.fn(async ({ status }) => {
        tournament.status = status;
        return tournament;
      }),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);

    const fixture = await getTournamentInitialDraw(101);
    expect(fixture.sections[0]).toEqual(first);
    expect(fixture.sections).toHaveLength(3);
    expect(saved.update).not.toHaveBeenCalled();
    expect(await updateTournamentStatus(101, "finished")).toMatchObject({
      outcome: "draw_unavailable",
    });
    expect(tournament.update).not.toHaveBeenCalled();

    const opener = {
      roundIndex: 0,
      matchIndex: 1,
      score: [2, 1],
      expectedScore: null,
    };
    const move = {
      roundIndex: 0,
      matchIndex: 1,
      dateIndex: 3,
      expectedRevision: 0,
      reason: "Reprogramación acordada",
    };
    await expect(
      rescheduleLeagueMatch(101, { ...move, matchIndex: 0 }, 1),
    ).resolves.toMatchObject({ outcome: "match_not_found" });
    await expect(
      rescheduleLeagueMatch(101, { ...move, dateIndex: 4 }, 1),
    ).resolves.toMatchObject({ outcome: "invalid_date" });
    await expect(rescheduleLeagueMatch(101, move, 1)).resolves.toMatchObject({
      outcome: "updated",
      data: {
        leagueSchedule: [
          {
            roundIndex: 0,
            matchIndex: 1,
            dateIndex: 3,
            reason: move.reason,
            revision: 1,
            updatedBy: 1,
          },
        ],
      },
    });
    await expect(
      rescheduleLeagueMatch(101, { ...move, dateIndex: 1 }, 2),
    ).resolves.toMatchObject({ outcome: "conflict" });
    expect(saved.draw.sections[0]).toEqual(first);
    expect(
      await setLeagueResult(101, { ...opener, matchIndex: 0 }),
    ).toMatchObject({ outcome: "conflict" });
    expect(await setLeagueResult(101, opener)).toMatchObject({
      outcome: "updated",
    });
    expect(saved.draw.leagueResults).toEqual([
      { roundIndex: 0, matchIndex: 1, score: [2, 1] },
    ]);
    await expect(
      rescheduleLeagueMatch(
        101,
        { ...move, dateIndex: 1, expectedRevision: 1 },
        2,
      ),
    ).resolves.toMatchObject({ outcome: "conflict" });
    expect(
      await setLeagueResult(101, { ...opener, score: [1, 1] }),
    ).toMatchObject({ outcome: "conflict" });
    expect(
      await setLeagueResult(101, {
        ...opener,
        score: [1, 1],
        expectedScore: [2, 1],
      }),
    ).toMatchObject({ outcome: "updated" });
    expect(
      await setLeagueResult(101, {
        ...opener,
        score: null,
        expectedScore: [1, 1],
      }),
    ).toMatchObject({ outcome: "updated" });
    expect(saved.draw.leagueResults).toEqual([]);

    for (const [roundIndex, { slots }] of fixture.sections.entries()) {
      const matchIndex = slots.findIndex(({ kind }) => kind === "match");
      expect(
        await setLeagueResult(101, {
          roundIndex,
          matchIndex,
          score: [0, 0],
          expectedScore: null,
        }),
      ).toMatchObject({ outcome: "updated" });
    }
    expect(await updateTournamentStatus(101, "finished")).toMatchObject({
      outcome: "updated",
    });
    expect(tournament.status).toBe("finished");
    await expect(
      rescheduleLeagueMatch(
        101,
        { ...move, dateIndex: 1, expectedRevision: 1 },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "conflict" });
    expect(await setLeagueResult(101, opener)).toMatchObject({
      outcome: "conflict",
    });
    expect(saved.draw.sections[0]).toEqual(first);
  });

  it("avanza los grupos de un sorteo existente a la llave y permite corregir resultados en orden", async () => {
    const groups = [
      {
        title: "Grupo 1",
        slots: [{ kind: "group", participantIds: [11, 12, 13] }],
      },
      {
        title: "Grupo 2",
        slots: [{ kind: "group", participantIds: [14, 15, 16] }],
      },
    ];
    const saved = {
      draw: {
        format: "groups_playoff",
        sections: groups,
        participants: [11, 12, 13, 14, 15, 16].map((id) => ({
          id,
          name: `Jugador ${id}`,
        })),
      },
      update: vi.fn(async ({ draw }) => {
        saved.draw = draw;
      }),
    };
    const tournament = {
      modality: "groups_playoff",
      playoffSpots: 4,
      status: "in_progress",
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);

    const initial = await getTournamentInitialDraw(101);
    expect(initial.groupFixtures.map((group) => group.length)).toEqual([3, 3]);
    expect(saved.update).not.toHaveBeenCalled();
    expect(await generateGroupPlayoff(101, { tieBreaks: [] })).toMatchObject({
      outcome: "conflict",
    });
    expect(await updateTournamentStatus(101, "finished")).toMatchObject({
      outcome: "draw_unavailable",
    });
    expect(
      await setGroupResult(101, {
        groupIndex: 0,
        roundIndex: 0,
        matchIndex: 0,
        score: [4, 0],
        expectedScore: null,
      }),
    ).toMatchObject({ outcome: "conflict" });

    for (const [groupIndex, fixture] of initial.groupFixtures.entries()) {
      for (const [roundIndex, { slots }] of fixture.entries()) {
        const matchIndex = slots.findIndex(({ kind }) => kind === "match");
        const [left, right] = slots[matchIndex].participantIds;
        const score =
          groupIndex === 0 && left !== 11 && right !== 11
            ? [0, 0]
            : left < right
              ? [3, 1]
              : [1, 3];
        expect(
          await setGroupResult(101, {
            groupIndex,
            roundIndex,
            matchIndex,
            score,
            expectedScore: null,
          }),
        ).toMatchObject({ outcome: "updated" });
      }
    }
    expect(await generateGroupPlayoff(101, { tieBreaks: [] })).toMatchObject({
      outcome: "conflict",
    });
    const tieBreak = {
      groupIndex: 0,
      entrantIds: [13],
      reason: "Ganó el desempate presencial",
    };
    expect(
      await generateGroupPlayoff(101, {
        tieBreaks: [{ ...tieBreak, entrantIds: [11] }],
      }),
    ).toMatchObject({ outcome: "conflict" });
    const playoff = { tieBreaks: [tieBreak] };
    expect(await generateGroupPlayoff(101, playoff)).toMatchObject({
      outcome: "updated",
      data: { groupTieBreaks: [tieBreak] },
    });
    expect(
      saved.draw.playoffSections[0].slots.map(
        ({ participantIds }) => participantIds,
      ),
    ).toEqual([
      [11, 15],
      [14, 13],
    ]);

    const opening = saved.draw.groupResults.find(
      ({ groupIndex, roundIndex }) => groupIndex === 0 && roundIndex === 0,
    );
    expect(
      await setGroupResult(101, {
        ...opening,
        score: null,
        expectedScore: opening.score,
      }),
    ).toMatchObject({ outcome: "updated" });
    expect(saved.draw.playoffSections).toBeUndefined();
    expect(saved.draw.groupTieBreaks).toBeUndefined();
    await setGroupResult(101, { ...opening, expectedScore: null });
    await generateGroupPlayoff(101, playoff);

    const playoffRevision = saved.draw.playoffAdjustment.revision;
    await expect(
      swapPlayoffPositions(
        101,
        {
          entrantIds: [11, 12],
          expectedRevision: playoffRevision,
        },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "invalid_entrants" });
    await expect(
      swapPlayoffPositions(
        101,
        {
          entrantIds: [15, 13],
          expectedRevision: playoffRevision,
        },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(
      saved.draw.playoffSections[0].slots.map(
        ({ participantIds }) => participantIds,
      ),
    ).toEqual([
      [11, 13],
      [14, 15],
    ]);
    await expect(
      swapPlayoffPositions(
        101,
        {
          entrantIds: [13, 15],
          expectedRevision: playoffRevision,
        },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      swapPlayoffPositions(
        101,
        {
          entrantIds: [13, 15],
          expectedRevision: playoffRevision + 1,
        },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "updated" });

    const semifinal = {
      roundIndex: 0,
      matchIndex: 0,
      entrantIds: [11, 15],
      winnerId: 11,
      score: [2, 0],
      expectedWinnerId: null,
    };
    expect(await setTournamentMatchResult(101, semifinal)).toMatchObject({
      outcome: "updated",
      data: { groupFixtures: initial.groupFixtures },
    });
    await expect(
      swapPlayoffPositions(
        101,
        {
          entrantIds: [15, 13],
          expectedRevision: playoffRevision + 2,
        },
        1,
      ),
    ).resolves.toMatchObject({ outcome: "conflict" });
    expect(
      await setGroupResult(101, {
        ...opening,
        score: null,
        expectedScore: opening.score,
      }),
    ).toMatchObject({ outcome: "conflict" });
    expect(await updateTournamentStatus(101, "finished")).toMatchObject({
      outcome: "draw_unavailable",
    });
    await setTournamentMatchResult(101, {
      ...semifinal,
      matchIndex: 1,
      entrantIds: [14, 13],
      winnerId: 14,
    });
    expect(
      await setTournamentMatchResult(101, {
        ...semifinal,
        roundIndex: 1,
        entrantIds: [11, 14],
        score: [1, 1],
        winnerId: 14,
        tieBreakReason: "Ganó en penales",
      }),
    ).toMatchObject({ outcome: "updated" });
    expect(await updateTournamentStatus(101, "finished")).toMatchObject({
      outcome: "updated",
      tournament: { status: "finished" },
    });
    expect(saved.draw.sections).toEqual(groups);
    expect(saved.draw.groupFixtures).toBeUndefined();
  });

  it.each(["points", "elimination"])(
    "permite resolver Free-for-All por %s y exige ganador para el cierre",
    async (method) => {
      const tournament = {
        modality: "free_for_all",
        status: "in_progress",
        freeForAllWinMethod: method === "points" ? method : null,
        update: vi.fn(async (changes) => Object.assign(tournament, changes)),
      };
      const saved = {
        draw: {
          format: "free_for_all",
          participants: [11, 12, 13].map((id) => ({
            id,
            name: `Jugador ${id}`,
          })),
          sections: [
            {
              title: "Partida inicial",
              slots: [{ kind: "match", participantIds: [11, 12, 13] }],
            },
          ],
        },
        update: vi.fn(async ({ draw }) => {
          saved.draw = draw;
        }),
      };
      Tournament.findByPk.mockResolvedValue(tournament);
      TournamentInitialDraw.findByPk.mockResolvedValue(saved);
      await expect(
        updateTournamentStatus(101, "finished"),
      ).resolves.toMatchObject({ outcome: "draw_unavailable" });
      const change = (decision) => updateFreeForAllResult(101, decision);
      const eliminate = (entrantId, expectedRevision) =>
        change({ kind: "eliminate", entrantId, expectedRevision });

      if (method === "points") {
        const scores = [
          { entrantId: 11, points: 9 },
          { entrantId: 12, points: 9 },
          { entrantId: 13, points: 2 },
        ];
        const decision = { kind: "scores", scores, expectedRevision: 0 };
        await expect(eliminate(12, 0)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(
          change({ ...decision, scores: scores.slice(0, 2) }),
        ).resolves.toMatchObject({ outcome: "conflict" });
        await expect(change(decision)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(
          change({
            ...decision,
            tieBreak: { winnerId: 13, reason: "Ajeno al empate" },
          }),
        ).resolves.toMatchObject({ outcome: "conflict" });
        await expect(
          change({
            ...decision,
            tieBreak: { winnerId: 12, reason: "Ganó el desempate presencial" },
          }),
        ).resolves.toMatchObject({
          outcome: "updated",
          data: { freeForAllResult: { winnerId: 12, revision: 1 } },
        });
        await expect(
          change({
            ...decision,
            expectedRevision: 1,
            scores: [...scores.slice(0, 2), { entrantId: 13, points: 12 }],
          }),
        ).resolves.toMatchObject({
          outcome: "updated",
          data: { freeForAllResult: { winnerId: 13, revision: 2 } },
        });
      } else {
        await expect(eliminate(11, 0)).resolves.toMatchObject({
          outcome: "updated",
        });
        await expect(eliminate(12, 0)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(eliminate(11, 1)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(eliminate(12, 1)).resolves.toMatchObject({
          outcome: "updated",
        });
        await expect(eliminate(13, 2)).resolves.toMatchObject({
          outcome: "conflict",
        });
        await expect(
          change({ kind: "undo_elimination", expectedRevision: 2 }),
        ).resolves.toMatchObject({
          outcome: "updated",
          data: { freeForAllResult: { eliminatedIds: [11], revision: 3 } },
        });
        await expect(
          updateTournamentStatus(101, "finished"),
        ).resolves.toMatchObject({ outcome: "draw_unavailable" });
        await expect(eliminate(13, 3)).resolves.toMatchObject({
          outcome: "updated",
        });
      }
      await expect(
        updateTournamentStatus(101, "finished"),
      ).resolves.toMatchObject({
        outcome: "updated",
        tournament: { status: "finished" },
      });
      await expect(
        eliminate(11, saved.draw.freeForAllResult.revision),
      ).resolves.toMatchObject({ outcome: "conflict" });
    },
  );

  it("valida el ganador según el marcador y guarda el motivo de un desempate", async () => {
    const draw = {
      format: "single_elimination",
      teams: [
        { id: 11, name: "Pumas" },
        { id: 12, name: "Halcones" },
      ],
      sections: [
        {
          title: "Primera ronda",
          slots: [{ kind: "match", teamIds: [11, 12] }],
        },
      ],
    };
    const saved = {
      draw,
      createdAt: new Date(),
      update: vi.fn(async ({ draw: updated }) => {
        saved.draw = updated;
      }),
    };
    Tournament.findByPk.mockResolvedValue({
      status: "in_progress",
      modality: "single_elimination",
    });
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);
    const match = {
      roundIndex: 0,
      matchIndex: 0,
      entrantIds: [11, 12],
      expectedWinnerId: null,
    };
    await expect(
      setTournamentMatchResult(101, { ...match, winnerId: 12, score: [3, 1] }),
    ).resolves.toMatchObject({ outcome: "invalid_score" });
    await expect(
      setTournamentMatchResult(101, { ...match, winnerId: 12, score: [0, 0] }),
    ).resolves.toMatchObject({ outcome: "invalid_score" });
    expect(saved.update).not.toHaveBeenCalled();

    const scored = {
      ...match,
      winnerId: 12,
      score: [0, 0],
      tieBreakReason: "Ganó en penales",
    };
    await expect(setTournamentMatchResult(101, scored)).resolves.toMatchObject({
      outcome: "updated",
    });
    await expect(setTournamentMatchResult(101, scored)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(saved.update).toHaveBeenCalledTimes(1);
    expect(saved.draw.results).toEqual([
      {
        roundIndex: 0,
        matchIndex: 0,
        winnerId: 12,
        score: [0, 0],
        tieBreakReason: "Ganó en penales",
      },
    ]);
    await expect(
      setTournamentMatchResult(101, {
        ...match,
        winnerId: null,
        expectedWinnerId: 12,
      }),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(saved.draw.results).toEqual([]);
  });

  it("intercambia equipos en el sorteo Suizo y confirma la revisión actual", async () => {
    const tournament = {
      modality: "swiss",
      status: "preparing",
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
    };
    const saved = {
      draw: {
        format: "swiss",
        teams: [],
        sections: [
          {
            title: "Ronda 1",
            slots: [
              { kind: "match", teamIds: [11, 12] },
              { kind: "match", teamIds: [13, 14] },
              { kind: "bye", teamIds: [15] },
            ],
          },
        ],
      },
      update: vi.fn(async (changes) => Object.assign(saved, changes)),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);
    await expect(
      swapSwissOpening(101, { entrantIds: [12, 15], expectedRevision: 0 }, 4),
    ).resolves.toMatchObject({
      outcome: "updated",
      data: { swissAdjustment: { revision: 1, updatedBy: 4 } },
    });
    expect(saved.draw.sections[0].slots.map(({ teamIds }) => teamIds)).toEqual([
      [11, 15],
      [13, 14],
      [12],
    ]);
    await expect(
      updateTournamentStatus(101, "in_progress", 0),
    ).resolves.toMatchObject({ outcome: "draw_unavailable" });
    await expect(
      updateTournamentStatus(101, "in_progress", 1),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "in_progress" },
    });
    await expect(
      swapSwissOpening(101, { entrantIds: [11, 13], expectedRevision: 1 }, 4),
    ).resolves.toMatchObject({ outcome: "conflict" });
  });

  it("avanza el Suizo al completar cada ronda y permite corregirla antes de jugar la siguiente", async () => {
    const saved = {
      createdAt: new Date(),
      draw: {
        format: "swiss",
        participants: [],
        sections: [
          {
            title: "Ronda 1",
            slots: [
              { kind: "match", participantIds: [11, 12] },
              { kind: "match", participantIds: [13, 14] },
            ],
          },
        ],
      },
      update: vi.fn(async ({ draw }) => {
        saved.draw = draw;
      }),
    };
    const tournament = {
      status: "in_progress",
      modality: "swiss",
      swissRounds: 2,
      update: vi.fn(async ({ status }) => {
        tournament.status = status;
        return tournament;
      }),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);
    const first = {
      roundIndex: 0,
      matchIndex: 0,
      entrantIds: [11, 12],
      expectedWinnerId: null,
      winnerId: 11,
      score: [7, 1],
    };
    const second = {
      ...first,
      matchIndex: 1,
      entrantIds: [13, 14],
      winnerId: 13,
      score: [2, 1],
    };
    const undo = {
      ...second,
      expectedWinnerId: 13,
      winnerId: null,
      score: undefined,
    };
    const schedule = {
      roundIndex: 0,
      matchIndex: 1,
      entrantIds: second.entrantIds,
      expectedRevision: 0,
      scheduledAt: "2099-01-02T17:00:00-03:00",
      reason: "Cambio de horario",
    };
    await expect(
      scheduleSwissMatch(101, { ...schedule, entrantIds: [11, 14] }, 4),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(scheduleSwissMatch(101, schedule, 4)).resolves.toMatchObject({
      outcome: "updated",
      data: {
        swissSchedule: [
          {
            roundIndex: 0,
            matchIndex: 1,
            scheduledAt: "2099-01-02T20:00:00.000Z",
            revision: 1,
          },
        ],
      },
    });
    await expect(scheduleSwissMatch(101, schedule, 4)).resolves.toMatchObject({
      outcome: "conflict",
    });
    await expect(setTournamentMatchResult(101, first)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(saved.draw.sections).toHaveLength(1);
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({ outcome: "draw_unavailable" });
    await expect(setTournamentMatchResult(101, second)).resolves.toMatchObject({
      outcome: "updated",
    });
    const nextRound = saved.draw.sections[1];
    expect(nextRound.title).toBe("Ronda 2");
    await expect(
      scheduleSwissMatch(101, { ...schedule, expectedRevision: 1 }, 4),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      scheduleSwissMatch(
        101,
        {
          ...schedule,
          roundIndex: 1,
          matchIndex: 0,
          entrantIds: nextRound.slots[0].participantIds,
        },
        4,
      ),
    ).resolves.toMatchObject({ outcome: "updated" });
    await expect(setTournamentMatchResult(101, undo)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(saved.draw.sections).toHaveLength(1);
    expect(saved.draw.swissSchedule).toEqual([
      expect.objectContaining({ roundIndex: 0, matchIndex: 1 }),
    ]);
    await expect(setTournamentMatchResult(101, second)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(saved.draw.sections[1]).toEqual(nextRound);

    for (const [matchIndex, slot] of nextRound.slots.entries()) {
      const [left] = slot.participantIds;
      await expect(
        setTournamentMatchResult(101, {
          roundIndex: 1,
          matchIndex,
          entrantIds: slot.participantIds,
          winnerId: left,
          score: [0, 0],
          tieBreakReason: "Ganó el desempate",
          expectedWinnerId: null,
        }),
      ).resolves.toMatchObject({ outcome: "updated" });
      await expect(setTournamentMatchResult(101, undo)).resolves.toMatchObject({
        outcome: "conflict",
      });
    }
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "finished" },
    });
  });

  it("guarda desempates por grupo y permite volver a compartir un puesto del Suizo", async () => {
    const tournament = {
      status: "in_progress",
      modality: "swiss",
      swissRounds: 1,
    };
    const saved = {
      createdAt: new Date(),
      draw: {
        format: "swiss",
        teams: ["A", "B", "C", "D"].map((name, index) => ({
          id: index + 1,
          name,
        })),
        sections: [
          {
            title: "Ronda 1",
            slots: [
              { kind: "match", teamIds: [1, 2] },
              { kind: "match", teamIds: [3, 4] },
            ],
          },
        ],
        results: [{ roundIndex: 0, matchIndex: 0, winnerId: 1, score: [5, 1] }],
      },
      update: vi.fn(async ({ draw }) => {
        saved.draw = draw;
      }),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);
    const top = {
      entrantIds: [1, 3],
      points: 1,
      scoredPoints: 5,
      expected: null,
      tieBreak: {
        order: [3, 1],
        reason: "Desempate acordado por el organizador.",
      },
    };
    const lower = {
      entrantIds: [2, 4],
      points: 0,
      scoredPoints: 1,
      expected: null,
      tieBreak: {
        order: [4, 2],
        reason: "Criterio definido para el tercer puesto.",
      },
    };

    await expect(setSwissTieBreak(101, top)).resolves.toMatchObject({
      outcome: "conflict",
    });
    saved.draw.results.push({
      roundIndex: 0,
      matchIndex: 1,
      winnerId: 3,
      score: [5, 1],
    });
    await expect(
      setSwissTieBreak(101, { ...top, scoredPoints: 4 }),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      setSwissTieBreak(101, {
        ...top,
        tieBreak: { ...top.tieBreak, order: [3, 2] },
      }),
    ).resolves.toMatchObject({ outcome: "invalid" });
    await expect(setSwissTieBreak(101, top)).resolves.toMatchObject({
      outcome: "updated",
    });
    await expect(setSwissTieBreak(101, lower)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(saved.draw.swissTieBreaks).toEqual([top.tieBreak, lower.tieBreak]);

    await expect(
      setSwissTieBreak(101, { ...top, tieBreak: null }),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      setSwissTieBreak(101, { ...top, expected: top.tieBreak, tieBreak: null }),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(saved.draw.swissTieBreaks).toEqual([lower.tieBreak]);

    tournament.status = "finished";
    await expect(setSwissTieBreak(101, top)).resolves.toMatchObject({
      outcome: "conflict",
    });
    tournament.status = "in_progress";
    await expect(
      setTournamentMatchResult(101, {
        roundIndex: 0,
        matchIndex: 0,
        entrantIds: [1, 2],
        expectedWinnerId: 1,
        winnerId: null,
      }),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(saved.draw.swissTieBreaks).toBeUndefined();
  });

  it("elige la apertura y el próximo desafiante sin modificar los duelos jugados", async () => {
    const tournament = {
      modality: "gauntlet",
      status: "preparing",
      update: vi.fn(async (changes) => Object.assign(tournament, changes)),
    };
    const saved = {
      draw: {
        format: "gauntlet",
        teams: [],
        sections: [
          {
            title: "Primer duelo",
            slots: [
              { kind: "match", teamIds: [11, 12] },
              { kind: "queue", teamIds: [13, 14, 15] },
            ],
          },
        ],
      },
      update: vi.fn(async (changes) => Object.assign(saved, changes)),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);

    const opening = {
      kind: "opening",
      entrantIds: [14, 11],
      expectedRevision: 0,
    };
    await expect(changeGauntletOrder(101, opening, 2)).resolves.toMatchObject({
      outcome: "updated",
      data: { gauntletAdjustment: { revision: 1, updatedBy: 2 } },
    });
    expect(gauntletSeedOrder(saved.draw)).toEqual([14, 11, 12, 13, 15]);
    await expect(
      updateTournamentStatus(101, "in_progress", 0),
    ).resolves.toMatchObject({ outcome: "draw_unavailable" });
    await expect(
      updateTournamentStatus(101, "in_progress", 1),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(TournamentInitialDraw.create).not.toHaveBeenCalled();

    await expect(
      setTournamentMatchResult(101, {
        roundIndex: 0,
        matchIndex: 0,
        entrantIds: [14, 11],
        winnerId: 14,
        expectedWinnerId: null,
        score: [2, 0],
      }),
    ).resolves.toMatchObject({ outcome: "updated" });
    const openingResults = saved.draw.results;
    const challenger = {
      kind: "challenger",
      roundIndex: 1,
      entrantId: 15,
      expectedIncumbentId: 14,
      expectedRevision: 1,
    };
    await expect(
      changeGauntletOrder(101, { ...challenger, entrantId: 11 }, 2),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      changeGauntletOrder(101, { ...challenger, expectedIncumbentId: 11 }, 2),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      changeGauntletOrder(101, challenger, 2),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(gauntletSeedOrder(saved.draw)).toEqual([14, 11, 15, 12, 13]);
    expect(gauntletStepsFromDraw(saved.draw)[1].entrants).toEqual([14, 15]);
    expect(saved.draw.results).toEqual(openingResults);
    await expect(
      changeGauntletOrder(101, challenger, 2),
    ).resolves.toMatchObject({ outcome: "conflict" });
  });

  it("reutiliza el sorteo guardado de Gauntlet y valida el avance y el cierre", async () => {
    const sections = [
      {
        title: "Primer duelo",
        slots: [
          { kind: "match", participantIds: [11, 12] },
          { kind: "queue", participantIds: [13, 14] },
        ],
      },
    ];
    const saved = {
      createdAt: new Date(),
      draw: { format: "gauntlet", participants: [], sections },
      update: vi.fn(async ({ draw }) => {
        saved.draw = draw;
      }),
    };
    const tournament = {
      modality: "gauntlet",
      status: "in_progress",
      update: vi.fn(async ({ status }) => {
        tournament.status = status;
        return tournament;
      }),
    };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);
    const initial = {
      roundIndex: 0,
      matchIndex: 0,
      entrantIds: [11, 12],
      winnerId: 11,
      expectedWinnerId: null,
      score: [4, 1],
    };
    const next = {
      roundIndex: 1,
      matchIndex: 0,
      entrantIds: [11, 13],
      winnerId: 13,
      expectedWinnerId: null,
      score: [1, 1],
      tieBreakReason: "Ganó en el desempate",
    };
    const finish = {
      roundIndex: 2,
      matchIndex: 0,
      entrantIds: [13, 14],
      winnerId: 14,
      expectedWinnerId: null,
      score: [1, 2],
    };
    const undoNext = {
      roundIndex: 1,
      matchIndex: 0,
      entrantIds: [11, 13],
      winnerId: null,
      expectedWinnerId: 13,
    };

    await expect(setTournamentMatchResult(101, next)).resolves.toMatchObject({
      outcome: "conflict",
    });
    await expect(setTournamentMatchResult(101, initial)).resolves.toMatchObject(
      { outcome: "updated" },
    );
    await expect(
      setTournamentMatchResult(101, { ...next, matchIndex: 1 }),
    ).resolves.toMatchObject({ outcome: "match_not_found" });
    await expect(
      setTournamentMatchResult(101, { ...next, tieBreakReason: undefined }),
    ).resolves.toMatchObject({ outcome: "invalid_score" });
    await expect(setTournamentMatchResult(101, next)).resolves.toMatchObject({
      outcome: "updated",
    });
    expect(gauntletStepsFromDraw(saved.draw)[2].entrants).toEqual([13, 14]);
    await expect(
      setTournamentMatchResult(101, {
        roundIndex: 0,
        matchIndex: 0,
        entrantIds: [11, 12],
        winnerId: null,
        expectedWinnerId: 11,
      }),
    ).resolves.toMatchObject({ outcome: "conflict" });
    await expect(
      setTournamentMatchResult(101, undoNext),
    ).resolves.toMatchObject({ outcome: "updated" });
    expect(gauntletStepsFromDraw(saved.draw)[2].entrants).toEqual([null, 14]);
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({ outcome: "draw_unavailable" });

    await expect(setTournamentMatchResult(101, next)).resolves.toMatchObject({
      outcome: "updated",
    });
    await expect(setTournamentMatchResult(101, finish)).resolves.toMatchObject({
      outcome: "updated",
    });
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "finished" },
    });
    await expect(
      setTournamentMatchResult(101, undoNext),
    ).resolves.toMatchObject({ outcome: "conflict" });
    expect(saved.draw.sections).toEqual(sections);
  });

  it("cierra una Eliminación simple ya jugada cuando la final tiene un ganador válido", async () => {
    const draw = {
      format: "single_elimination",
      participants: [],
      sections: [
        {
          title: "Primera ronda",
          slots: [
            { kind: "match", participantIds: [11, 12] },
            { kind: "match", participantIds: [13, 14] },
          ],
        },
      ],
      results: [
        { roundIndex: 0, matchIndex: 0, winnerId: 11 },
        { roundIndex: 0, matchIndex: 1, winnerId: 13 },
      ],
    };
    const tournament = {
      status: "in_progress",
      modality: "single_elimination",
      update: vi.fn(async ({ status }) => {
        tournament.status = status;
        return tournament;
      }),
    };
    const saved = { draw, createdAt: new Date(), update: vi.fn() };
    Tournament.findByPk.mockResolvedValue(tournament);
    TournamentInitialDraw.findByPk.mockResolvedValue(saved);

    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({
      outcome: "draw_unavailable",
    });
    const final = { roundIndex: 1, matchIndex: 0, winnerId: 12 };
    draw.results.push(final);
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({
      outcome: "draw_unavailable",
    });
    expect(tournament.update).not.toHaveBeenCalled();

    final.winnerId = 11;
    await expect(
      updateTournamentStatus(101, "finished"),
    ).resolves.toMatchObject({
      outcome: "updated",
      tournament: { status: "finished" },
    });
    expect(tournament.update).toHaveBeenCalledWith(
      { status: "finished" },
      { transaction },
    );
    expect(saved.update).not.toHaveBeenCalled();
  });

  it("rechaza una transicion de estado no permitida", async () => {
    const tournament = {
      status: "finished",
      update: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournamentStatus(101, "cancelled")).resolves.toEqual({
      outcome: "invalid_transition",
    });
    expect(tournament.update).not.toHaveBeenCalled();
  });

  it("devuelve el torneo sin reescribir el mismo estado", async () => {
    const tournament = {
      status: "cancelled",
      update: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(updateTournamentStatus(101, "cancelled")).resolves.toEqual({
      outcome: "updated",
      tournament,
    });
    expect(tournament.update).not.toHaveBeenCalled();
  });

  it("informa cuando el torneo no existe al cambiar su estado", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(updateTournamentStatus(101, "open")).resolves.toEqual({
      outcome: "not_found",
    });
  });

  it("elimina un torneo en estado draft", async () => {
    const tournament = {
      status: "draft",
      destroy: vi.fn().mockResolvedValue(undefined),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(deleteTournament(101)).resolves.toEqual({
      outcome: "deleted",
    });
    expect(Tournament.findByPk).toHaveBeenCalledWith(101, {
      transaction,
      lock,
    });
    expect(tournament.destroy).toHaveBeenCalledExactlyOnceWith({ transaction });
  });

  it("no elimina un torneo que ya no esta en draft", async () => {
    const tournament = {
      status: "open",
      destroy: vi.fn(),
    };
    Tournament.findByPk.mockResolvedValue(tournament);

    await expect(deleteTournament(101)).resolves.toEqual({
      outcome: "not_deletable",
    });
    expect(tournament.destroy).not.toHaveBeenCalled();
  });

  it("informa cuando el torneo no existe al eliminarlo", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(deleteTournament(101)).resolves.toEqual({
      outcome: "not_found",
    });
  });
});
