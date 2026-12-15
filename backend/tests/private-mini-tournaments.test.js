import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app.js";
import database from "../config/database.js";
import PrivateMiniTournament from "../models/PrivateMiniTournament.js";
import User from "../models/user.js";
import { updateMiniTournament } from "../services/private-mini-tournaments.service.js";

const secret = "torne-xitos-test-secret";
const authorization = `Bearer ${jwt.sign({ idUsuario: 7 }, secret, { expiresIn: "1h" })}`;

function tournament(status = "active") {
  return {
    id: 1,
    ownerId: 7,
    name: "Copa",
    participants: ["A", "B", "C", "D"],
    slots: [
      [0, 1],
      [2, 3],
    ],
    results: {},
    status,
    save: vi.fn(),
  };
}

describe("Torne-xitos privados", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", secret);
    vi.spyOn(User, "findByPk").mockResolvedValue(
      User.build({ idUsuario: 7, idRol: 30 }),
    );
    vi.spyOn(database, "transaction").mockImplementation(async (action) =>
      action({ lock: "test", LOCK: { UPDATE: "UPDATE" } }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("requiere sesión y valida los nombres", async () => {
    expect((await request(app).get("/api/torne-xitos/mine")).status).toBe(401);
    const invalid = await request(app)
      .post("/api/torne-xitos")
      .set("Authorization", authorization)
      .send({ name: "Copa", participants: ["Ana", "ana"] });
    expect(invalid.status).toBe(400);
  });

  it("busca siempre por dueño y rechaza torneos ajenos", async () => {
    const find = vi
      .spyOn(PrivateMiniTournament, "findOne")
      .mockResolvedValue(null);
    const response = await request(app)
      .post("/api/torne-xitos/1/shuffle")
      .set("Authorization", authorization);
    expect(response.status).toBe(404);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1, ownerId: 7 },
        lock: "UPDATE",
      }),
    );
  });

  it("bloquea el sorteo al comenzar y permite corregir antes de jugar la ronda siguiente", async () => {
    const item = tournament("draft");
    vi.spyOn(PrivateMiniTournament, "findOne").mockResolvedValue(item);
    await updateMiniTournament(7, 1, "shuffle");
    await updateMiniTournament(7, 1, "start");
    await expect(updateMiniTournament(7, 1, "shuffle")).rejects.toMatchObject({
      status: 409,
    });
    await updateMiniTournament(7, 1, "result", {
      round: 0,
      match: 0,
      winnerId: item.slots[0][0],
    });
    const other = item.slots[0][1];
    await updateMiniTournament(7, 1, "result", {
      round: 0,
      match: 0,
      winnerId: other,
    });
    await updateMiniTournament(7, 1, "result", {
      round: 0,
      match: 1,
      winnerId: item.slots[1][0],
    });
    const final = await updateMiniTournament(7, 1, "result", {
      round: 1,
      match: 0,
      winnerId: other,
    });
    expect(final.status).toBe("completed");
    await expect(
      updateMiniTournament(7, 1, "result", {
        round: 0,
        match: 0,
        winnerId: item.slots[0][0],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const corrected = await updateMiniTournament(7, 1, "result", {
      round: 1,
      match: 0,
      winnerId: item.slots[1][0],
    });
    expect(corrected.rounds[1][0].winner).toBe(item.slots[1][0]);
  });
});
