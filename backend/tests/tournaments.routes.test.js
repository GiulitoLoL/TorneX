import { nextTestId } from "./test-id.js";

import { useAuthenticatedRequests } from "./authenticated-request.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app.js";
import Tournament from "../models/Tournament.js";
import TournamentRegistration from "../models/TournamentRegistration.js";
import Role from "../models/role.js";
import {
  swapKnockoutSeeds,
  swapRoundRobinPositions,
  swapPlayoffPositions,
} from "../services/knockout-seeds.service.js";
import { setTournamentMatchResult } from "../services/tournament-match-results.service.js";
import {
  setLeagueResult,
  rescheduleGroupMatch,
} from "../services/league-results.service.js";
import { setSwissTieBreak } from "../services/swiss-tie-breaks.service.js";
import {
  createTournament,
  deleteTournament,
  getTournamentById,
  listTournaments,
  updateTournament,
  updateTournamentArchive,
  updateTournamentStatus,
} from "../services/tournaments.service.js";

const authenticatedRequest = useAuthenticatedRequests(app, "administrador");

vi.mock("../services/tournament-match-results.service.js", () => ({
  setTournamentMatchResult: vi.fn(),
}));

vi.mock("../services/knockout-seeds.service.js", () => ({
  swapKnockoutSeeds: vi.fn(),
  swapSwissOpening: vi.fn(),
  swapRoundRobinPositions: vi.fn(),
  swapPlayoffPositions: vi.fn(),
}));

vi.mock("../services/league-results.service.js", () => ({
  setLeagueResult: vi.fn(),
  rescheduleGroupMatch: vi.fn(),
  rescheduleLeagueMatch: vi.fn(),
}));

vi.mock("../services/swiss-tie-breaks.service.js", () => ({
  setSwissTieBreak: vi.fn(),
}));

vi.mock("../services/tournaments.service.js", () => ({
  publicTournamentStatuses: ["open", "preparing", "in_progress"],
  createTournament: vi.fn(),
  deleteTournament: vi.fn(),
  getTournamentById: vi.fn(),
  listTournaments: vi.fn(),
  updateTournament: vi.fn(),
  updateTournamentArchive: vi.fn(),
  updateTournamentStatus: vi.fn(),
}));

const validPayload = {
  name: "Torneo de apertura",
  description: "Competencia inicial de la temporada",
  modality: "league",
  maxParticipants: 16,
  isTeamTournament: true,
  minTeamMembers: 2,
  maxTeamMembers: 5,
  registrationDeadline: "2026-11-01",
  startDate: "2026-11-05",
  endDate: "2026-12-10",
};

describe("GET /api/tournaments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("devuelve la lista de torneos", async () => {
    const tournaments = [
      {
        id: nextTestId(),
        ...validPayload,
        status: "draft",
      },
    ];
    listTournaments.mockResolvedValue({ count: 1, rows: tournaments });

    const response = await authenticatedRequest().get("/api/tournaments");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: tournaments,
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      },
    });
    expect(listTournaments).toHaveBeenCalledWith(
      {
        page: 1,
        limit: 10,
        sortBy: "createdAt",
        order: "desc",
      },
      { publicOnly: false },
    );
  });

  it("devuelve una lista vacia cuando no hay torneos", async () => {
    listTournaments.mockResolvedValue({ count: 0, rows: [] });

    const response = await authenticatedRequest().get("/api/tournaments");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [],
      pagination: {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 0,
      },
    });
  });

  it("aplica busqueda, filtros, ordenamiento y paginacion", async () => {
    listTournaments.mockResolvedValue({ count: 25, rows: [] });

    const response = await authenticatedRequest().get(
      "/api/tournaments?search=apertura&status=open&modality=league&page=2&limit=5&sortBy=name&order=asc",
    );

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 25,
      totalPages: 5,
    });
    expect(listTournaments).toHaveBeenCalledWith(
      {
        search: "apertura",
        status: "open",
        modality: "league",
        page: 2,
        limit: 5,
        sortBy: "name",
        order: "asc",
      },
      { publicOnly: false },
    );
  });

  it("rechaza filtros y paginacion invalidos", async () => {
    const response = await authenticatedRequest().get(
      "/api/tournaments?status=unknown&page=0&limit=101&sortBy=unknown&order=sideways",
    );

    expect(response.status).toBe(400);
    expect(response.body.message).toBe(
      "Los filtros del listado no son validos",
    );
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "status" }),
        expect.objectContaining({ field: "page" }),
        expect.objectContaining({ field: "limit" }),
        expect.objectContaining({ field: "sortBy" }),
        expect.objectContaining({ field: "order" }),
      ]),
    );
    expect(listTournaments).not.toHaveBeenCalled();
  });

  it("responde sin exponer detalles cuando falla la consulta", async () => {
    listTournaments.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest().get("/api/tournaments");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudieron obtener los torneos",
    });
  });
});

describe("GET /api/tournaments/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("devuelve el torneo solicitado", async () => {
    vi.spyOn(TournamentRegistration, "findAll").mockResolvedValue([]);
    const tournamentId = nextTestId();
    const tournament = {
      id: tournamentId,
      ...validPayload,
      status: "draft",
    };
    getTournamentById.mockResolvedValue(tournament);

    const response = await authenticatedRequest().get(
      `/api/tournaments/${tournamentId}`,
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: { ...tournament, viewerIsParticipating: false },
    });
    expect(getTournamentById).toHaveBeenCalledWith(tournamentId, {
      publicOnly: false,
      includeArchived: true,
    });
  });

  it("rechaza un identificador que no es un entero positivo", async () => {
    const response = await authenticatedRequest().get(
      "/api/tournaments/invalid-id",
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      message: "El identificador del torneo no es valido",
    });
    expect(getTournamentById).not.toHaveBeenCalled();
  });

  it("responde 404 cuando el torneo no existe", async () => {
    const tournamentId = nextTestId();
    getTournamentById.mockResolvedValue(null);

    const response = await authenticatedRequest().get(
      `/api/tournaments/${tournamentId}`,
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      message: "Torneo no encontrado",
    });
  });

  it("responde sin exponer detalles cuando falla la consulta", async () => {
    const tournamentId = nextTestId();
    getTournamentById.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest().get(
      `/api/tournaments/${tournamentId}`,
    );

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudo obtener el torneo",
    });
  });
});

describe("POST /api/tournaments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("crea un torneo con la cuenta de sesión aunque se envíen otros IDs", async () => {
    const createdTournament = {
      id: nextTestId(),
      ...validPayload,
      organizerId: 1,
      organizerAccountId: 1,
      status: "draft",
    };
    createTournament.mockResolvedValue(createdTournament);

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({ ...validPayload, organizerId: 90, organizerAccountId: 91 });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      message: "Torneo creado correctamente",
      data: createdTournament,
    });
    expect(createTournament).toHaveBeenCalledWith({
      ...validPayload,
      organizerId: 1,
      organizerAccountId: 1,
    });
  });

  it.each(["league", "single_elimination", "free_for_all", "gauntlet"])(
    "acepta el formato %s",
    async (modality) => {
      const payload = {
        ...validPayload,
        modality,
        ...(modality === "free_for_all"
          ? { freeForAllWinMethod: "points" }
          : {}),
      };
      const createdTournament = {
        id: nextTestId(),
        ...payload,
        status: "draft",
      };
      createTournament.mockResolvedValue(createdTournament);

      const response = await authenticatedRequest()
        .post("/api/tournaments")
        .send(payload);

      expect(response.status).toBe(201);
      expect(createTournament).toHaveBeenCalledWith({
        ...payload,
        organizerId: 1,
        organizerAccountId: 1,
      });
    },
  );

  it("acepta una configuracion valida de Grupos + Playoff", async () => {
    const payload = {
      ...validPayload,
      modality: "groups_playoff",
      maxParticipants: 20,
      playoffSpots: 8,
      groupCount: 4,
      maxParticipantsPerGroup: 5,
    };
    createTournament.mockResolvedValue({
      id: nextTestId(),
      ...payload,
      status: "draft",
    });

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send(payload);

    expect(response.status).toBe(201);
    expect(createTournament).toHaveBeenCalledWith({
      ...payload,
      organizerId: 1,
      organizerAccountId: 1,
    });
  });

  it("rechaza Grupos + Playoff sin su configuracion", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({ ...validPayload, modality: "groups_playoff" });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "playoffSpots" }),
        expect.objectContaining({ field: "groupCount" }),
        expect.objectContaining({ field: "maxParticipantsPerGroup" }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("rechaza configuracion de grupos en otro formato", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        playoffSpots: 8,
        groupCount: 4,
        maxParticipantsPerGroup: 4,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "playoffSpots",
          message: "Esta configuracion solo corresponde a Grupos + Playoff",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("acepta una configuracion valida del formato Suizo", async () => {
    const payload = {
      ...validPayload,
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: 5,
    };
    createTournament.mockResolvedValue({
      id: nextTestId(),
      ...payload,
      status: "draft",
    });

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send(payload);

    expect(response.status).toBe(201);
    expect(createTournament).toHaveBeenCalledWith({
      ...payload,
      organizerId: 1,
      organizerAccountId: 1,
    });
  });

  it("rechaza un torneo Suizo sin cantidad de rondas", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({ ...validPayload, modality: "swiss" });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "swissRounds" }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("rechaza rondas del formato Suizo en otra modalidad", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({ ...validPayload, swissRounds: 5 });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "swissRounds",
          message: "Esta configuracion solo corresponde al formato Suizo",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("aplica la estrategia de Liga al validar el cupo", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        modality: "league",
        maxParticipants: 2,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "maxParticipants",
          message: "Una liga necesita al menos 3 participantes",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("aplica la estrategia de Eliminacion simple al validar el cupo", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        modality: "single_elimination",
        maxParticipants: 6,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "maxParticipants",
          message:
            "La eliminacion simple necesita un cupo que sea potencia de 2 (2, 4, 8, 16...)",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("aplica la estrategia de Free-for-all al validar el cupo", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        modality: "free_for_all",
        maxParticipants: 2,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "maxParticipants",
          message: "Un torneo Free-for-all necesita al menos 3 participantes",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("exige el método de victoria al crear un Free-for-All", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({ ...validPayload, modality: "free_for_all" });
    expect(response.status).toBe(400);
    expect(response.body.errors).toContainEqual(
      expect.objectContaining({
        field: "freeForAllWinMethod",
      }),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("acepta el minimo definido por la estrategia de Gauntlet", async () => {
    const payload = {
      ...validPayload,
      modality: "gauntlet",
      maxParticipants: 2,
    };
    createTournament.mockResolvedValue({
      id: nextTestId(),
      ...payload,
      status: "draft",
    });

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send(payload);

    expect(response.status).toBe(201);
    expect(createTournament).toHaveBeenCalledWith({
      ...payload,
      organizerId: 1,
      organizerAccountId: 1,
    });
  });

  it("crea un torneo individual sin limites de equipo", async () => {
    const individualPayload = {
      ...validPayload,
      isTeamTournament: false,
      minTeamMembers: null,
      maxTeamMembers: null,
    };
    const createdTournament = {
      id: nextTestId(),
      ...individualPayload,
      status: "draft",
    };
    createTournament.mockResolvedValue(createdTournament);

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send(individualPayload);

    expect(response.status).toBe(201);
    expect(createTournament).toHaveBeenCalledWith({
      ...individualPayload,
      organizerId: 1,
      organizerAccountId: 1,
    });
  });

  it("rechaza un torneo individual con limites de equipo", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        isTeamTournament: false,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "minTeamMembers" }),
        expect.objectContaining({ field: "maxTeamMembers" }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("rechaza un torneo por equipos sin limites", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        minTeamMembers: null,
        maxTeamMembers: null,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "minTeamMembers" }),
        expect.objectContaining({ field: "maxTeamMembers" }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("rechaza un maximo de integrantes menor que el minimo", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        minTeamMembers: 5,
        maxTeamMembers: 3,
      });

    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "maxTeamMembers",
          message: "El maximo de integrantes no puede ser menor que el minimo",
        }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("rechaza datos invalidos antes de llamar al servicio", async () => {
    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send({
        ...validPayload,
        maxParticipants: 1,
        registrationDeadline: "2026-11-06",
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe("Los datos del torneo no son validos");
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "maxParticipants" }),
        expect.objectContaining({ field: "registrationDeadline" }),
      ]),
    );
    expect(createTournament).not.toHaveBeenCalled();
  });

  it("responde sin exponer detalles cuando falla la persistencia", async () => {
    createTournament.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest()
      .post("/api/tournaments")
      .send(validPayload);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudo crear el torneo",
    });
  });
});

describe("PUT /api/tournaments/:id", () => {
  const updatePayload = {
    name: validPayload.name,
    description: "Descripcion actualizada",
    modality: validPayload.modality,
    maxParticipants: 20,
    isTeamTournament: validPayload.isTeamTournament,
    minTeamMembers: validPayload.minTeamMembers,
    maxTeamMembers: validPayload.maxTeamMembers,
    registrationDeadline: validPayload.registrationDeadline,
    startDate: validPayload.startDate,
    endDate: validPayload.endDate,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("actualiza un torneo existente", async () => {
    const tournamentId = nextTestId();
    const updatedTournament = {
      id: tournamentId,
      ...updatePayload,
      organizerId: 1,
      status: "draft",
    };
    updateTournament.mockResolvedValue({
      outcome: "updated",
      tournament: updatedTournament,
    });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${tournamentId}`)
      .send(updatePayload);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: "Torneo actualizado correctamente",
      data: updatedTournament,
    });
    expect(updateTournament).toHaveBeenCalledWith(tournamentId, updatePayload);
  });

  it("rechaza un identificador que no es un entero positivo", async () => {
    const response = await authenticatedRequest()
      .put("/api/tournaments/invalid-id")
      .send(updatePayload);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      message: "El identificador del torneo no es valido",
    });
    expect(updateTournament).not.toHaveBeenCalled();
  });

  it("rechaza datos invalidos antes de llamar al servicio", async () => {
    const response = await authenticatedRequest()
      .put(`/api/tournaments/${nextTestId()}`)
      .send({
        ...updatePayload,
        name: "No",
        endDate: "2026-11-04",
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe("Los datos del torneo no son validos");
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "name" }),
        expect.objectContaining({ field: "endDate" }),
      ]),
    );
    expect(updateTournament).not.toHaveBeenCalled();
  });

  it("responde 404 cuando el torneo no existe", async () => {
    const tournamentId = nextTestId();
    updateTournament.mockResolvedValue({ outcome: "not_found" });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${tournamentId}`)
      .send(updatePayload);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      message: "Torneo no encontrado",
    });
  });

  it("conserva la compatibilidad con torneos anteriores sin limites", async () => {
    const tournamentId = nextTestId();
    const legacyPayload = {
      ...updatePayload,
      minTeamMembers: null,
      maxTeamMembers: null,
    };
    const updatedTournament = {
      id: tournamentId,
      ...legacyPayload,
      organizerId: 1,
      status: "open",
    };
    updateTournament.mockResolvedValue({
      outcome: "updated",
      tournament: updatedTournament,
    });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${tournamentId}`)
      .send(legacyPayload);

    expect(response.status).toBe(200);
    expect(updateTournament).toHaveBeenCalledWith(tournamentId, legacyPayload);
  });

  it("conserva Grupos + Playoff anteriores sin configuracion", async () => {
    const tournamentId = nextTestId();
    const legacyPayload = {
      ...updatePayload,
      modality: "groups_playoff",
      maxParticipants: 16,
      playoffSpots: null,
      groupCount: null,
      maxParticipantsPerGroup: null,
    };
    const updatedTournament = {
      id: tournamentId,
      ...legacyPayload,
      organizerId: 1,
      status: "open",
    };
    updateTournament.mockResolvedValue({
      outcome: "updated",
      tournament: updatedTournament,
    });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${tournamentId}`)
      .send(legacyPayload);

    expect(response.status).toBe(200);
    expect(updateTournament).toHaveBeenCalledWith(tournamentId, legacyPayload);
  });

  it("conserva torneos Suizos anteriores sin cantidad de rondas", async () => {
    const tournamentId = nextTestId();
    const legacyPayload = {
      ...updatePayload,
      modality: "swiss",
      maxParticipants: 16,
      swissRounds: null,
    };
    const updatedTournament = {
      id: tournamentId,
      ...legacyPayload,
      organizerId: 1,
      status: "open",
    };
    updateTournament.mockResolvedValue({
      outcome: "updated",
      tournament: updatedTournament,
    });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${tournamentId}`)
      .send(legacyPayload);

    expect(response.status).toBe(200);
    expect(updateTournament).toHaveBeenCalledWith(tournamentId, legacyPayload);
  });

  it("responde 409 cuando se intenta cambiar una regla bloqueada", async () => {
    updateTournament.mockResolvedValue({ outcome: "participation_locked" });

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${nextTestId()}`)
      .send(updatePayload);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      message:
        "La configuracion de participacion no puede cambiarse despues de abrir las inscripciones",
    });
  });

  it("responde sin exponer detalles cuando falla la actualizacion", async () => {
    updateTournament.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest()
      .put(`/api/tournaments/${nextTestId()}`)
      .send(updatePayload);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudo actualizar el torneo",
    });
  });
});

describe("PATCH /api/tournaments/:id/status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("actualiza el estado de un torneo", async () => {
    const tournamentId = nextTestId();
    const tournament = {
      id: tournamentId,
      ...validPayload,
      status: "cancelled",
    };
    updateTournamentStatus.mockResolvedValue({
      outcome: "updated",
      tournament,
    });

    const response = await authenticatedRequest()
      .patch(`/api/tournaments/${tournamentId}/status`)
      .send({ status: "cancelled" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: "Estado del torneo actualizado correctamente",
      data: tournament,
    });
    expect(updateTournamentStatus).toHaveBeenCalledWith(
      tournamentId,
      "cancelled",
      undefined,
    );
  });

  it("rechaza un identificador que no es un entero positivo", async () => {
    const response = await authenticatedRequest()
      .patch("/api/tournaments/invalid-id/status")
      .send({ status: "cancelled" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      message: "El identificador del torneo no es valido",
    });
    expect(updateTournamentStatus).not.toHaveBeenCalled();
  });

  it("rechaza un estado desconocido", async () => {
    const response = await authenticatedRequest()
      .patch(`/api/tournaments/${nextTestId()}/status`)
      .send({ status: "unknown" });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe("El estado del torneo no es valido");
    expect(response.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "status" })]),
    );
    expect(updateTournamentStatus).not.toHaveBeenCalled();
  });

  it("responde 404 cuando el torneo no existe", async () => {
    updateTournamentStatus.mockResolvedValue({ outcome: "not_found" });

    const response = await authenticatedRequest()
      .patch(`/api/tournaments/${nextTestId()}/status`)
      .send({ status: "cancelled" });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ message: "Torneo no encontrado" });
  });

  it("rechaza una transicion de estado no permitida", async () => {
    updateTournamentStatus.mockResolvedValue({
      outcome: "invalid_transition",
    });

    const response = await authenticatedRequest()
      .patch(`/api/tournaments/${nextTestId()}/status`)
      .send({ status: "draft" });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      message: "El cambio de estado del torneo no esta permitido",
    });
  });

  it("responde sin exponer detalles cuando falla la actualizacion", async () => {
    updateTournamentStatus.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest()
      .patch(`/api/tournaments/${nextTestId()}/status`)
      .send({ status: "cancelled" });

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudo actualizar el estado del torneo",
    });
  });
});

describe("PATCH /api/tournaments/:id/draw/knockout-seeds", () => {
  const url = "/api/tournaments/101/draw/knockout-seeds";
  const decision = { entrantIds: [21, 22], expectedRevision: 0 };

  beforeEach(() => {
    vi.clearAllMocks();
    swapKnockoutSeeds.mockResolvedValue({
      outcome: "updated",
      data: { format: "single_elimination" },
    });
  });

  it("permite ajustar a un administrador y atribuye el cambio a su cuenta", async () => {
    expect(
      (await authenticatedRequest().patch(url).send(decision)).status,
    ).toBe(200);
    expect(swapKnockoutSeeds).toHaveBeenCalledWith(101, decision, 1);
  });

  it("permite ajustar al organizador propietario y restringe a otros organizadores", async () => {
    Role.findByPk.mockResolvedValue({ nombre: "organizador" });
    const find = vi.spyOn(Tournament, "findByPk").mockResolvedValue({
      organizerAccountId: 10,
      status: "preparing",
    });
    expect(
      (await authenticatedRequest().patch(url).send(decision)).status,
    ).toBe(403);
    expect(swapKnockoutSeeds).not.toHaveBeenCalled();
    find.mockResolvedValue({ organizerAccountId: 1, status: "preparing" });
    expect(
      (await authenticatedRequest().patch(url).send(decision)).status,
    ).toBe(200);
  });

  it("rechaza solicitudes de invitados y posiciones duplicadas", async () => {
    expect((await request(app).patch(url).send(decision)).status).toBe(401);
    expect(
      (
        await authenticatedRequest()
          .patch(url)
          .send({ ...decision, entrantIds: [21, 21] })
      ).status,
    ).toBe(400);
    expect(swapKnockoutSeeds).not.toHaveBeenCalled();
  });
});

describe("ajustes de Liga y Grupos + Playoff", () => {
  it.each([
    ["round-robin-positions", swapRoundRobinPositions],
    ["playoff-positions", swapPlayoffPositions],
  ])("valida y autoriza el intercambio de %s", async (endpoint, swap) => {
    const url = `/api/tournaments/101/draw/${endpoint}`;
    const decision = { entrantIds: [21, 22], expectedRevision: 0 };
    swap.mockResolvedValue({
      outcome: "updated",
      data: { format: "groups_playoff" },
    });
    await expect(
      authenticatedRequest().patch(url).send(decision),
    ).resolves.toMatchObject({ status: 200 });
    expect(swap).toHaveBeenCalledWith(101, decision, 1);
    await expect(
      authenticatedRequest()
        .patch(url)
        .send({ ...decision, entrantIds: [21, 21] }),
    ).resolves.toMatchObject({ status: 400 });
  });

  it("recibe la jornada y la revisión del sorteo para un cruce de grupo", async () => {
    const decision = {
      groupIndex: 1,
      roundIndex: 0,
      matchIndex: 0,
      dateIndex: 1,
      expectedRevision: 0,
      expectedDrawRevision: 2,
      reason: "Orden acordado",
    };
    rescheduleGroupMatch.mockResolvedValue({
      outcome: "updated",
      data: { format: "groups_playoff" },
    });
    const url = "/api/tournaments/101/draw/group-schedule";
    await expect(
      authenticatedRequest().patch(url).send(decision),
    ).resolves.toMatchObject({ status: 200 });
    expect(rescheduleGroupMatch).toHaveBeenCalledWith(101, decision, 1);
    await expect(
      authenticatedRequest()
        .patch(url)
        .send({ ...decision, groupIndex: -1 }),
    ).resolves.toMatchObject({ status: 400 });
  });
});

describe("PATCH /api/tournaments/:id/draw/results", () => {
  const match = {
    roundIndex: 0,
    matchIndex: 0,
    entrantIds: [21, 22],
    expectedWinnerId: null,
    winnerId: 21,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exige puntajes enteros no negativos al registrar un ganador nuevo", async () => {
    for (const payload of [
      match,
      { ...match, score: [-1, 0] },
      { ...match, score: [1.5, 0] },
    ]) {
      const response = await authenticatedRequest()
        .patch("/api/tournaments/101/draw/results")
        .send(payload);
      expect(response.status).toBe(400);
    }
    expect(setTournamentMatchResult).not.toHaveBeenCalled();
  });

  it("normaliza el motivo de un desempate", async () => {
    setTournamentMatchResult.mockResolvedValue({
      outcome: "updated",
      data: {},
    });
    const response = await authenticatedRequest()
      .patch("/api/tournaments/101/draw/results")
      .send({
        ...match,
        score: [0, 0],
        tieBreakReason: "  Ganó en penales.  ",
      });
    expect(response.status).toBe(200);
    expect(setTournamentMatchResult).toHaveBeenCalledWith(101, {
      ...match,
      score: [0, 0],
      tieBreakReason: "Ganó en penales.",
    });
  });
});

describe("PATCH /api/tournaments/:id/draw/league-results", () => {
  const decision = {
    roundIndex: 0,
    matchIndex: 1,
    score: [0, 0],
    expectedScore: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requiere una sesión para cargar marcadores", async () => {
    const response = await request(app)
      .patch("/api/tournaments/101/draw/league-results")
      .send(decision);
    expect(response.status).toBe(401);
    expect(setLeagueResult).not.toHaveBeenCalled();
  });

  it("acepta un empate sin tantos y rechaza marcadores negativos", async () => {
    const data = { format: "league", leagueResults: [decision] };
    setLeagueResult.mockResolvedValue({ outcome: "updated", data });

    const invalid = await authenticatedRequest()
      .patch("/api/tournaments/101/draw/league-results")
      .send({ ...decision, score: [-1, 0] });
    expect(invalid.status).toBe(400);
    expect(setLeagueResult).not.toHaveBeenCalled();

    const saved = await authenticatedRequest()
      .patch("/api/tournaments/101/draw/league-results")
      .send(decision);
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual(data);
    expect(setLeagueResult).toHaveBeenCalledWith(101, decision);
  });
});

describe("PATCH /api/tournaments/:id/draw/swiss-tie-breaks", () => {
  it("requiere una sesión autorizada y una justificación para cambiar el orden", async () => {
    const path = "/api/tournaments/101/draw/swiss-tie-breaks";
    const decision = {
      entrantIds: [1, 3],
      points: 1,
      scoredPoints: 5,
      expected: null,
      tieBreak: { order: [3, 1], reason: " " },
    };
    vi.clearAllMocks();
    expect((await request(app).patch(path).send(decision)).status).toBe(401);
    expect(
      (await authenticatedRequest().patch(path).send(decision)).status,
    ).toBe(400);
    expect(setSwissTieBreak).not.toHaveBeenCalled();

    setSwissTieBreak.mockResolvedValue({ outcome: "updated", data: {} });
    const valid = {
      ...decision,
      tieBreak: { order: [3, 1], reason: "Criterio del torneo." },
    };
    expect((await authenticatedRequest().patch(path).send(valid)).status).toBe(
      200,
    );
    expect(setSwissTieBreak).toHaveBeenCalledWith(101, valid);
  });
});

describe("retiro y restauración de torneos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reserva el retiro y el listado administrativo a administradores", async () => {
    Role.findByPk.mockResolvedValue({ nombre: "organizador" });
    const patch = await authenticatedRequest()
      .patch("/api/tournaments/101/archive")
      .send({ reason: "Motivo" });
    const list = await authenticatedRequest().get("/api/tournaments/archived");
    expect(patch.status).toBe(403);
    expect(list.status).toBe(403);
    expect(updateTournamentArchive).not.toHaveBeenCalled();
    expect(listTournaments).not.toHaveBeenCalled();
  });

  it("valida el motivo y permite restaurar con un valor nulo", async () => {
    updateTournamentArchive.mockResolvedValue({
      outcome: "updated",
      tournament: { id: 101 },
    });
    const path = "/api/tournaments/101/archive";
    expect(
      (await authenticatedRequest().patch(path).send({ reason: " " })).status,
    ).toBe(400);
    expect(updateTournamentArchive).not.toHaveBeenCalled();
    expect(
      (
        await authenticatedRequest()
          .patch(path)
          .send({ reason: "  Duplicado  " })
      ).status,
    ).toBe(200);
    expect(updateTournamentArchive).toHaveBeenLastCalledWith(
      101,
      "Duplicado",
      1,
    );
    expect(
      (await authenticatedRequest().patch(path).send({ reason: null })).status,
    ).toBe(200);
    expect(updateTournamentArchive).toHaveBeenLastCalledWith(101, null, 1);
  });

  it("lista los torneos retirados mediante la consulta administrativa", async () => {
    listTournaments.mockResolvedValue({
      count: 1,
      rows: [{ id: 101, isArchived: true }],
    });
    const response = await authenticatedRequest().get(
      "/api/tournaments/archived",
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ id: 101, isArchived: true }]);
    expect(listTournaments).toHaveBeenCalledWith(expect.any(Object), {
      archivedOnly: true,
    });
  });
});

describe("DELETE /api/tournaments/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("elimina un torneo en estado draft", async () => {
    const tournamentId = nextTestId();
    deleteTournament.mockResolvedValue({ outcome: "deleted" });

    const response = await authenticatedRequest().delete(
      `/api/tournaments/${tournamentId}`,
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: "Torneo eliminado correctamente",
    });
    expect(deleteTournament).toHaveBeenCalledWith(tournamentId);
  });

  it("rechaza un identificador que no es un entero positivo", async () => {
    const response = await authenticatedRequest().delete(
      "/api/tournaments/invalid-id",
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      message: "El identificador del torneo no es valido",
    });
    expect(deleteTournament).not.toHaveBeenCalled();
  });

  it("responde 404 cuando el torneo no existe", async () => {
    deleteTournament.mockResolvedValue({ outcome: "not_found" });

    const response = await authenticatedRequest().delete(
      `/api/tournaments/${nextTestId()}`,
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ message: "Torneo no encontrado" });
  });

  it("rechaza eliminar un torneo que ya no esta en draft", async () => {
    deleteTournament.mockResolvedValue({ outcome: "not_deletable" });

    const response = await authenticatedRequest().delete(
      `/api/tournaments/${nextTestId()}`,
    );

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      message: "Solo se pueden eliminar torneos en estado draft",
    });
  });

  it("responde sin exponer detalles cuando falla la eliminacion", async () => {
    deleteTournament.mockRejectedValue(new Error("database unavailable"));

    const response = await authenticatedRequest().delete(
      `/api/tournaments/${nextTestId()}`,
    );

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: "No se pudo eliminar el torneo",
    });
  });
});
