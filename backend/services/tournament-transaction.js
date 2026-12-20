import database from "../config/database.js";
import Tournament from "../models/Tournament.js";
import { checkTournamentAdministratorWrite } from "./tournament-participation.service.js";

export function withLockedTournament(
  id,
  operation,
  { includeArchived = false } = {},
) {
  return database.transaction(async (transaction) => {
    const model = includeArchived ? Tournament.unscoped() : Tournament;
    const tournament = await model.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!tournament) return { outcome: "not_found" };
    const denied = await checkTournamentAdministratorWrite(
      tournament,
      transaction,
    );
    if (denied) return denied;
    return operation(tournament, transaction);
  });
}
