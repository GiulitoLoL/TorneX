import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app.js";
import database from "../config/database.js";
import Tournament from "../models/Tournament.js";
import TournamentIndividualRegistration from "../models/TournamentIndividualRegistration.js";
import TournamentRegistration from "../models/TournamentRegistration.js";
import TournamentRegistrationMember from "../models/TournamentRegistrationMember.js";
import User from "../models/user.js";
import { useAuthenticatedRequests } from "./authenticated-request.js";

const adminRequest = useAuthenticatedRequests(app, "administrador");
const transaction = { LOCK: { UPDATE: "UPDATE" } };

function tournament(id, isTeamTournament = false) {
  const record = {
    id,
    isTeamTournament,
    organizerAccountId: 2,
    status: "open",
    modality: "league",
    maxParticipants: 8,
    update: vi.fn(async (changes) => Object.assign(record, changes)),
  };
  return record;
}

describe("Administrador que participa en un torneo", () => {
  beforeEach(() => {
    vi.spyOn(database, "transaction").mockImplementation((operation) =>
      operation(transaction),
    );
    vi.spyOn(Tournament, "unscoped").mockReturnValue(Tournament);
    vi.spyOn(User, "findAll").mockResolvedValue([
      { idUsuario: 1, nombre: "Administrador" },
    ]);
  });

  it("se inscribe, pierde la gestión solo de ese torneo y la recupera al retirarse", async () => {
    const competition = tournament(101);
    const other = tournament(102);
    const findTournament = vi
      .spyOn(Tournament, "findByPk")
      .mockImplementation(async (id) => (id === 101 ? competition : other));
    let registration;
    const findRegistration = vi
      .spyOn(TournamentIndividualRegistration, "findOne")
      .mockImplementation(async ({ where }) =>
        where.tournamentId === 101 &&
        registration &&
        (!where.status || registration.status === where.status)
          ? registration
          : null,
      );
    vi.spyOn(TournamentIndividualRegistration, "findAll").mockImplementation(
      async ({ where }) =>
        where.tournamentId === 101 && registration?.status === "registered"
          ? [registration]
          : [],
    );
    vi.spyOn(TournamentIndividualRegistration, "create").mockImplementation(
      async (values) => {
        registration = {
          ...values,
          id: 55,
          status: "registered",
          update: vi.fn(async (changes) =>
            Object.assign(registration, changes),
          ),
        };
        return registration;
      },
    );
    const url = "/api/tournaments/101";
    await adminRequest().put(`${url}/individual-registrations/me`).expect(200);
    const detail = await adminRequest().get(url).expect(200);
    expect(detail.body.data.viewerIsParticipating).toBe(true);
    for (const [path, data] of [
      ["status", { status: "cancelled" }],
      ["archive", { reason: "Motivo de prueba" }],
      [
        "draw/league-results",
        { roundIndex: 0, matchIndex: 0, score: [2, 1], expectedScore: null },
      ],
      [
        "draw/round-robin-positions",
        { entrantIds: [11, 12], expectedRevision: 0 },
      ],
      ["deadline", { action: "close", expectedEndDate: "2026-12-10" }],
    ]) {
      const response = await adminRequest()
        .patch(`${url}/${path}`)
        .send(data)
        .expect(403);
      expect(response.body.message).toMatch(/Estás inscrito/);
    }
    await adminRequest().delete(url).expect(403);
    expect(competition.update).not.toHaveBeenCalled();
    expect(findTournament).toHaveBeenCalledWith(
      101,
      expect.objectContaining({ transaction, lock: "UPDATE" }),
    );
    expect(findRegistration).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: 101, userId: 1, status: "registered" },
        transaction,
      }),
    );
    await adminRequest()
      .patch("/api/tournaments/102/status")
      .send({ status: "cancelled" })
      .expect(200);
    expect(other.status).toBe("cancelled");
    await adminRequest()
      .delete(`${url}/individual-registrations/me`)
      .expect(200);
    expect(
      (await adminRequest().get(url).expect(200)).body.data
        .viewerIsParticipating,
    ).toBe(false);
    await adminRequest()
      .patch(`${url}/status`)
      .send({ status: "cancelled" })
      .expect(200);
    expect(competition.status).toBe("cancelled");
  });

  it("bloquea la gestión cuando el administrador está en un plantel inscrito", async () => {
    const competition = tournament(201, true);
    vi.spyOn(Tournament, "findByPk").mockResolvedValue(competition);
    let active = true;
    const findRegistrations = vi
      .spyOn(TournamentRegistration, "findAll")
      .mockImplementation(async () => (active ? [{ id: 88 }] : []));
    const findMember = vi
      .spyOn(TournamentRegistrationMember, "findOne")
      .mockResolvedValue({ id: 99 });
    const url = "/api/tournaments/201";
    expect(
      (await adminRequest().get(url).expect(200)).body.data
        .viewerIsParticipating,
    ).toBe(true);
    await adminRequest()
      .patch(`${url}/status`)
      .send({ status: "cancelled" })
      .expect(403);
    await adminRequest()
      .post(`${url}/registrations`)
      .send({ teamId: 15, memberIds: [1] })
      .expect(403);
    await adminRequest().delete(`${url}/registrations/15`).expect(403);
    expect(findRegistrations).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: 201, status: "registered" },
        transaction,
      }),
    );
    expect(findMember).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { registrationId: [88], userId: 1 },
        transaction,
      }),
    );
    active = false;
    expect(
      (await adminRequest().get(url).expect(200)).body.data
        .viewerIsParticipating,
    ).toBe(false);
    await adminRequest()
      .patch(`${url}/status`)
      .send({ status: "cancelled" })
      .expect(200);
    expect(competition.status).toBe("cancelled");
  });
});
