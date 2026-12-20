import { AsyncLocalStorage } from "node:async_hooks";

import TournamentIndividualRegistration from "../models/TournamentIndividualRegistration.js";
import TournamentRegistration from "../models/TournamentRegistration.js";
import TournamentRegistrationMember from "../models/TournamentRegistrationMember.js";

const administratorWrite = new AsyncLocalStorage();

export function runTournamentAdministratorWrite(userId, operation) {
  return administratorWrite.run(userId, operation);
}

export async function isRegisteredInTournament(
  tournament,
  userId,
  transaction,
) {
  const tournamentId = tournament.id;
  if (!tournament.isTeamTournament) {
    return Boolean(
      await TournamentIndividualRegistration.findOne({
        attributes: ["id"],
        where: { tournamentId, userId, status: "registered" },
        transaction,
        raw: true,
      }),
    );
  }

  const registrations = await TournamentRegistration.findAll({
    attributes: ["id"],
    where: { tournamentId, status: "registered" },
    transaction,
    raw: true,
  });
  if (!registrations.length) return false;
  return Boolean(
    await TournamentRegistrationMember.findOne({
      attributes: ["id"],
      where: { registrationId: registrations.map(({ id }) => id), userId },
      transaction,
      raw: true,
    }),
  );
}

// Comprobar después de bloquear el torneo serializa la gestión con las inscripciones.
export async function checkTournamentAdministratorWrite(
  tournament,
  transaction,
) {
  const userId = administratorWrite.getStore();
  if (
    userId === undefined ||
    !(await isRegisteredInTournament(tournament, userId, transaction))
  ) {
    return null;
  }
  return {
    outcome: "participating_administrator",
    message:
      "Estás inscrito en este torneo. Otro administrador u organizador a cargo debe gestionarlo.",
  };
}
