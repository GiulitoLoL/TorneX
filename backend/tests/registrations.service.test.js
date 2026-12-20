import { Op } from "sequelize";
import { beforeEach, describe, expect, it, vi } from "vitest";

import database from "../config/database.js";
import Team from "../models/Team.js";
import TeamMember from "../models/TeamMember.js";
import Tournament from "../models/Tournament.js";
import TournamentRegistration from "../models/TournamentRegistration.js";
import TournamentRegistrationMember from "../models/TournamentRegistrationMember.js";
import User from "../models/user.js";
import {
  listTournamentRegistrations,
  registerTeamInTournament,
  withdrawTeamFromTournament,
} from "../services/registrations.service.js";

const { transaction } = vi.hoisted(() => ({
  transaction: {
    LOCK: { UPDATE: "UPDATE" },
  },
}));

vi.mock("../config/database.js", () => ({
  default: {
    transaction: vi.fn(async (callback) => callback(transaction)),
  },
}));

vi.mock("../models/Team.js", () => ({
  default: {
    findAll: vi.fn(),
    findByPk: vi.fn(),
  },
}));

vi.mock("../models/TeamMember.js", () => ({
  default: {
    findAll: vi.fn(),
  },
}));

vi.mock("../models/Tournament.js", () => ({
  default: {
    findByPk: vi.fn(),
  },
}));

vi.mock("../models/TournamentRegistration.js", () => ({
  default: {
    count: vi.fn(),
    create: vi.fn(),
    findAndCountAll: vi.fn(),
    findOne: vi.fn(),
  },
}));

vi.mock("../models/TournamentIndividualRegistration.js", () => ({
  default: { findOne: vi.fn() },
}));

vi.mock("../models/TournamentRegistrationMember.js", () => ({
  default: {
    bulkCreate: vi.fn(),
    destroy: vi.fn(),
    findAll: vi.fn(),
  },
}));

vi.mock("../models/user.js", () => ({
  default: { findAll: vi.fn() },
}));

describe("registrations service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    TeamMember.findAll.mockResolvedValue([{ userId: 1 }, { userId: 2 }]);
    TournamentRegistrationMember.bulkCreate.mockResolvedValue([]);
    TournamentRegistrationMember.destroy.mockResolvedValue(0);
    TournamentRegistrationMember.findAll.mockResolvedValue([]);
    User.findAll.mockResolvedValue([]);
  });

  it("inscribe un equipo cuando el torneo esta abierto y tiene cupo", async () => {
    const registration = { id: 301 };
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });
    TournamentRegistration.findOne.mockResolvedValue(null);
    TournamentRegistration.count.mockResolvedValue(3);
    TournamentRegistration.create.mockResolvedValue(registration);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "registered",
      registration,
    });
    expect(database.transaction).toHaveBeenCalledOnce();
    expect(Tournament.findByPk).toHaveBeenCalledWith(101, {
      transaction,
      lock: "UPDATE",
    });
    expect(Team.findByPk).toHaveBeenCalledWith(201, {
      attributes: ["id"],
      transaction,
    });
    expect(TournamentRegistration.count).toHaveBeenCalledWith({
      where: { tournamentId: 101, status: "registered" },
      transaction,
    });
    expect(TournamentRegistration.create).toHaveBeenCalledWith(
      { tournamentId: 101, teamId: 201 },
      { transaction },
    );
    expect(TournamentRegistrationMember.bulkCreate).toHaveBeenCalledWith(
      [
        { registrationId: 301, userId: 1 },
        { registrationId: 301, userId: 2 },
      ],
      { transaction },
    );
  });

  it("rechaza integrantes que no pertenecen al equipo", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });

    await expect(registerTeamInTournament(101, 201, [1, 99])).resolves.toEqual({
      outcome: "member_not_in_team",
    });
    expect(TournamentRegistration.create).not.toHaveBeenCalled();
  });

  it("rechaza un plantel que no respeta los limites del torneo", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
      isTeamTournament: true,
      minTeamMembers: 2,
      maxTeamMembers: 5,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });

    await expect(registerTeamInTournament(101, 201, [1])).resolves.toEqual({
      outcome: "invalid_roster_size",
      minimumMembers: 2,
      maximumMembers: 5,
    });
    expect(TournamentRegistration.create).not.toHaveBeenCalled();
  });

  it("rechaza equipos en un torneo individual", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
      isTeamTournament: false,
    });

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "individual_tournament",
    });
    expect(Team.findByPk).not.toHaveBeenCalled();
  });

  it("informa cuando el torneo no existe", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "tournament_not_found",
    });
    expect(Team.findByPk).not.toHaveBeenCalled();
  });

  it("rechaza inscripciones si el torneo no esta abierto", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "draft",
      maxParticipants: 8,
    });

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "tournament_not_open",
    });
    expect(Team.findByPk).not.toHaveBeenCalled();
  });

  it("informa cuando el equipo no existe", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
    });
    Team.findByPk.mockResolvedValue(null);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "team_not_found",
    });
    expect(TournamentRegistration.findOne).not.toHaveBeenCalled();
  });

  it("rechaza una inscripcion duplicada", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });
    TournamentRegistration.findOne.mockResolvedValue({
      id: 301,
      status: "registered",
    });

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "already_registered",
    });
    expect(TournamentRegistration.count).not.toHaveBeenCalled();
  });

  it("rechaza la inscripcion cuando el torneo esta completo", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 4,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });
    TournamentRegistration.findOne.mockResolvedValue(null);
    TournamentRegistration.count.mockResolvedValue(4);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "tournament_full",
    });
    expect(TournamentRegistration.create).not.toHaveBeenCalled();
  });

  it("trata una colision de unicidad como inscripcion duplicada", async () => {
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });
    TournamentRegistration.findOne.mockResolvedValue(null);
    TournamentRegistration.count.mockResolvedValue(0);
    const error = new Error("duplicate registration");
    error.name = "SequelizeUniqueConstraintError";
    TournamentRegistration.create.mockRejectedValue(error);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "already_registered",
    });
  });

  it("reactiva una inscripcion retirada si todavia hay cupo", async () => {
    const reactivatedRegistration = {
      id: 301,
      status: "registered",
    };
    const existingRegistration = {
      status: "withdrawn",
      update: vi.fn().mockResolvedValue(reactivatedRegistration),
    };
    Tournament.findByPk.mockResolvedValue({
      status: "open",
      maxParticipants: 8,
    });
    Team.findByPk.mockResolvedValue({ id: 201 });
    TournamentRegistration.findOne.mockResolvedValue(existingRegistration);
    TournamentRegistration.count.mockResolvedValue(2);

    await expect(registerTeamInTournament(101, 201, [1, 2])).resolves.toEqual({
      outcome: "registered",
      registration: reactivatedRegistration,
    });
    expect(existingRegistration.update).toHaveBeenCalledWith(
      { status: "registered" },
      { transaction },
    );
    expect(TournamentRegistrationMember.destroy).toHaveBeenCalledWith({
      where: { registrationId: 301 },
      transaction,
    });
    expect(TournamentRegistration.create).not.toHaveBeenCalled();
  });

  it("retira un equipo de un torneo abierto", async () => {
    const withdrawnRegistration = {
      id: 301,
      status: "withdrawn",
    };
    const registration = {
      status: "registered",
      update: vi.fn().mockResolvedValue(withdrawnRegistration),
    };
    Tournament.findByPk.mockResolvedValue({
      id: 101,
      status: "open",
    });
    TournamentRegistration.findOne.mockResolvedValue(registration);

    await expect(withdrawTeamFromTournament(101, 201)).resolves.toEqual({
      outcome: "withdrawn",
      registration: withdrawnRegistration,
    });
    expect(Tournament.findByPk).toHaveBeenCalledWith(101, {
      attributes: ["id", "status", "isTeamTournament"],
      transaction,
      lock: "UPDATE",
    });
    expect(registration.update).toHaveBeenCalledWith(
      { status: "withdrawn" },
      { transaction },
    );
  });

  it("no retira equipos de un torneo que no esta abierto", async () => {
    Tournament.findByPk.mockResolvedValue({
      id: 101,
      status: "in_progress",
    });

    await expect(withdrawTeamFromTournament(101, 201)).resolves.toEqual({
      outcome: "tournament_not_open",
    });
    expect(TournamentRegistration.findOne).not.toHaveBeenCalled();
  });

  it("informa cuando el torneo no existe al retirar un equipo", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(withdrawTeamFromTournament(101, 201)).resolves.toEqual({
      outcome: "tournament_not_found",
    });
  });

  it("informa cuando la inscripcion no existe", async () => {
    Tournament.findByPk.mockResolvedValue({
      id: 101,
      status: "open",
    });
    TournamentRegistration.findOne.mockResolvedValue(null);

    await expect(withdrawTeamFromTournament(101, 201)).resolves.toEqual({
      outcome: "registration_not_found",
    });
  });

  it("informa cuando el equipo ya fue retirado", async () => {
    Tournament.findByPk.mockResolvedValue({
      id: 101,
      status: "open",
    });
    TournamentRegistration.findOne.mockResolvedValue({ status: "withdrawn" });

    await expect(withdrawTeamFromTournament(101, 201)).resolves.toEqual({
      outcome: "already_withdrawn",
    });
  });

  it("lista las inscripciones con los datos basicos del equipo", async () => {
    const registeredAt = new Date("2026-10-12T12:00:00.000Z");
    const updatedAt = new Date("2026-10-12T13:00:00.000Z");
    Tournament.findByPk.mockResolvedValue({ id: 101 });
    TournamentRegistration.findAndCountAll.mockResolvedValue({
      count: 1,
      rows: [
        {
          id: 301,
          teamId: 201,
          status: "registered",
          createdAt: registeredAt,
          updatedAt,
        },
      ],
    });
    Team.findAll.mockResolvedValue([{ id: 201, name: "Los Halcones" }]);
    TournamentRegistrationMember.findAll.mockResolvedValue([
      { registrationId: 301, userId: 1 },
      { registrationId: 301, userId: 2 },
    ]);
    User.findAll.mockResolvedValue([
      { idUsuario: 1, nombre: "Niko" },
      { idUsuario: 2, nombre: "Ana" },
    ]);

    await expect(
      listTournamentRegistrations(101, {
        status: "registered",
        page: 2,
        limit: 5,
      }),
    ).resolves.toEqual({
      outcome: "found",
      count: 1,
      registrations: [
        {
          id: 301,
          status: "registered",
          registeredAt,
          updatedAt,
          memberIds: [1, 2],
          memberNames: ["Niko", "Ana"],
          team: { id: 201, name: "Los Halcones" },
        },
      ],
    });
    expect(TournamentRegistration.findAndCountAll).toHaveBeenCalledWith({
      attributes: ["id", "teamId", "status", "createdAt", "updatedAt"],
      where: { tournamentId: 101, status: "registered" },
      order: [["createdAt", "ASC"]],
      limit: 5,
      offset: 5,
      raw: true,
    });
    expect(Team.findAll).toHaveBeenCalledWith({
      attributes: ["id", "name"],
      where: { id: { [Op.in]: [201] } },
      raw: true,
    });
    expect(TournamentRegistrationMember.findAll).toHaveBeenCalledWith({
      attributes: ["registrationId", "userId"],
      where: { registrationId: { [Op.in]: [301] } },
      order: [
        ["registrationId", "ASC"],
        ["createdAt", "ASC"],
      ],
      raw: true,
    });
    expect(User.findAll).toHaveBeenCalledWith({
      attributes: ["idUsuario", "nombre"],
      where: { idUsuario: { [Op.in]: [1, 2] } },
      raw: true,
    });
  });

  it("devuelve una lista vacia sin consultar equipos", async () => {
    Tournament.findByPk.mockResolvedValue({ id: 101 });
    TournamentRegistration.findAndCountAll.mockResolvedValue({
      count: 0,
      rows: [],
    });

    await expect(
      listTournamentRegistrations(101, {
        status: "withdrawn",
        page: 1,
        limit: 10,
      }),
    ).resolves.toEqual({
      outcome: "found",
      count: 0,
      registrations: [],
    });
    expect(Team.findAll).not.toHaveBeenCalled();
  });

  it("no consulta inscripciones cuando el torneo no existe", async () => {
    Tournament.findByPk.mockResolvedValue(null);

    await expect(
      listTournamentRegistrations(101, {
        status: "registered",
        page: 1,
        limit: 10,
      }),
    ).resolves.toEqual({ outcome: "tournament_not_found" });
    expect(TournamentRegistration.findAndCountAll).not.toHaveBeenCalled();
  });
});
