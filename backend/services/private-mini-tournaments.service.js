import { Op, UniqueConstraintError } from "sequelize";

import database from "../config/database.js";
import PrivateMiniTournament from "../models/PrivateMiniTournament.js";
import {
  drawMiniSlots,
  hasPlayedDescendant,
  miniBracket,
} from "./private-mini-bracket.js";

export class MiniTournamentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function serialize(tournament) {
  return {
    id: tournament.id,
    name: tournament.name,
    participants: tournament.participants,
    status: tournament.status,
    rounds: miniBracket(tournament.slots, tournament.results),
  };
}

export async function getMyMiniTournaments(ownerId) {
  const open = await PrivateMiniTournament.findOne({
    where: { ownerId, status: { [Op.in]: ["draft", "active"] } },
  });
  const history = await PrivateMiniTournament.findAll({
    where: { ownerId, status: { [Op.in]: ["completed", "cancelled"] } },
    order: [
      ["createdAt", "DESC"],
      ["id", "DESC"],
    ],
    limit: 10,
  });
  return {
    active: open ? serialize(open) : null,
    history: history.map(serialize),
  };
}

export async function createMiniTournament(ownerId, { name, participants }) {
  try {
    const tournament = await PrivateMiniTournament.create({
      ownerId,
      name,
      participants,
      slots: drawMiniSlots(participants.length),
      results: {},
      status: "draft",
    });
    return serialize(tournament);
  } catch (error) {
    if (error instanceof UniqueConstraintError)
      throw new MiniTournamentError(409, "Ya tenés un Torne-xito abierto.");
    throw error;
  }
}

export async function updateMiniTournament(ownerId, id, operation, input = {}) {
  return database.transaction(async (transaction) => {
    const tournament = await PrivateMiniTournament.findOne({
      where: { id, ownerId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!tournament)
      throw new MiniTournamentError(404, "Torne-xito no encontrado.");

    if (operation === "shuffle") {
      if (tournament.status !== "draft")
        throw new MiniTournamentError(409, "El sorteo ya está fijado.");
      tournament.slots = drawMiniSlots(tournament.participants.length);
    } else if (operation === "start") {
      if (tournament.status !== "draft")
        throw new MiniTournamentError(409, "El torneo ya comenzó o se cerró.");
      tournament.status = "active";
    } else if (operation === "close") {
      if (!["draft", "active"].includes(tournament.status))
        throw new MiniTournamentError(409, "El torneo ya está cerrado.");
      tournament.status = "cancelled";
    } else if (operation === "result") {
      if (!["active", "completed"].includes(tournament.status))
        throw new MiniTournamentError(409, "El torneo no está en juego.");
      const rounds = miniBracket(tournament.slots, tournament.results);
      const { round, match, winnerId } = input;
      const current = rounds[round]?.[match];
      if (
        !current ||
        current.bye ||
        current.left === null ||
        current.right === null ||
        ![current.left, current.right].includes(winnerId)
      )
        throw new MiniTournamentError(
          400,
          "El ganador no corresponde a una partida disponible.",
        );
      if (
        current.winner !== winnerId &&
        hasPlayedDescendant(tournament.results, round, match, rounds.length)
      )
        throw new MiniTournamentError(
          409,
          "Ya se registró una partida posterior de esta llave.",
        );
      tournament.results = {
        ...tournament.results,
        [`${round}:${match}`]: winnerId,
      };
      const updated = miniBracket(tournament.slots, tournament.results);
      if (updated.at(-1)[0].winner !== null) tournament.status = "completed";
    } else {
      throw new MiniTournamentError(400, "Operación inválida.");
    }

    await tournament.save({ transaction });
    return serialize(tournament);
  });
}
