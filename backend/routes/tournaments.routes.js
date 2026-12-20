import { Router } from "express";

import { updateFreeForAllResultHandler } from "../controllers/free-for-all-results.controller.js";
import { changeGauntletOrderHandler } from "../controllers/gauntlet-order.controller.js";
import {
  swapKnockoutSeedsHandler,
  swapRoundRobinPositionsHandler,
  swapPlayoffPositionsHandler,
  swapSwissOpeningHandler,
} from "../controllers/knockout-seeds.controller.js";
import { scheduleSwissMatchHandler } from "../controllers/swiss-schedule.controller.js";
import { setTournamentMatchResultHandler } from "../controllers/tournament-match-results.controller.js";
import {
  generateGroupPlayoffHandler,
  rescheduleGroupMatchHandler,
  rescheduleLeagueMatchHandler,
  setGroupResultHandler,
  setLeagueResultHandler,
} from "../controllers/league-results.controller.js";
import {
  createRegistrationHandler,
  listRegistrationsHandler,
  withdrawRegistrationHandler,
} from "../controllers/registrations.controller.js";
import { setSwissTieBreakHandler } from "../controllers/swiss-tie-breaks.controller.js";
import { downloadTournamentReportHandler } from "../controllers/tournament-reports.controller.js";
import { getTournamentOccupancyHandler } from "../controllers/tournament-occupancy.controller.js";
import {
  createTournamentHandler,
  deleteTournamentHandler,
  exportArchivedTournamentsHandler,
  exportMyTournamentsHandler,
  exportTournamentsHandler,
  getIndividualRegistrationsHandler,
  getTournamentByIdHandler,
  getTournamentInitialDrawHandler,
  listMyTournamentsHandler,
  listArchivedTournamentsHandler,
  listTournamentsHandler,
  resolveTournamentDeadlineHandler,
  setIndividualRegistrationHandler,
  updateTournamentHandler,
  updateTournamentStatusHandler,
  updateTournamentArchiveHandler,
} from "../controllers/tournaments.controller.js";
import {
  allowGuest,
  requireAdministrator,
  requireSession,
} from "../middlewares/auth.middleware.js";
import {
  loadCompetitionRole,
  requireCompetitionManager,
  requireTournamentParticipant,
} from "../middlewares/competition-access.middleware.js";
import {
  requireTournamentManager,
  tournamentAdministratorWrite,
} from "../middlewares/tournament-access.middleware.js";

const tournamentsRouter = Router();

tournamentsRouter.get(
  "/",
  allowGuest,
  loadCompetitionRole,
  listTournamentsHandler,
);
tournamentsRouter.get(
  "/mine",
  requireCompetitionManager,
  listMyTournamentsHandler,
);
tournamentsRouter.get(
  "/archived",
  requireSession,
  requireAdministrator,
  listArchivedTournamentsHandler,
);
tournamentsRouter.get(
  "/export",
  allowGuest,
  loadCompetitionRole,
  exportTournamentsHandler,
);
tournamentsRouter.get(
  "/mine/export",
  requireCompetitionManager,
  exportMyTournamentsHandler,
);
tournamentsRouter.get(
  "/archived/export",
  requireSession,
  requireAdministrator,
  exportArchivedTournamentsHandler,
);
tournamentsRouter.get("/occupancy", getTournamentOccupancyHandler);
tournamentsRouter.get(
  "/:id",
  allowGuest,
  loadCompetitionRole,
  getTournamentByIdHandler,
);
tournamentsRouter.get(
  "/:id/draw",
  allowGuest,
  loadCompetitionRole,
  getTournamentInitialDrawHandler,
);
tournamentsRouter.patch(
  "/:id/draw/gauntlet-order",
  requireTournamentManager,
  changeGauntletOrderHandler,
);
tournamentsRouter.patch(
  "/:id/draw/knockout-seeds",
  requireTournamentManager,
  swapKnockoutSeedsHandler,
);
tournamentsRouter.patch(
  "/:id/draw/round-robin-positions",
  requireTournamentManager,
  swapRoundRobinPositionsHandler,
);
tournamentsRouter.patch(
  "/:id/draw/playoff-positions",
  requireTournamentManager,
  swapPlayoffPositionsHandler,
);
tournamentsRouter.patch(
  "/:id/draw/results",
  requireTournamentManager,
  setTournamentMatchResultHandler,
);
tournamentsRouter.patch(
  "/:id/draw/league-schedule",
  requireTournamentManager,
  rescheduleLeagueMatchHandler,
);
tournamentsRouter.patch(
  "/:id/draw/group-schedule",
  requireTournamentManager,
  rescheduleGroupMatchHandler,
);
tournamentsRouter.patch(
  "/:id/draw/league-results",
  requireTournamentManager,
  setLeagueResultHandler,
);
tournamentsRouter.patch(
  "/:id/draw/group-results",
  requireTournamentManager,
  setGroupResultHandler,
);
tournamentsRouter.patch(
  "/:id/draw/free-for-all-result",
  requireTournamentManager,
  updateFreeForAllResultHandler,
);
tournamentsRouter.patch(
  "/:id/draw/playoff",
  requireTournamentManager,
  generateGroupPlayoffHandler,
);
tournamentsRouter.patch(
  "/:id/draw/swiss-opening",
  requireTournamentManager,
  swapSwissOpeningHandler,
);
tournamentsRouter.patch(
  "/:id/draw/swiss-schedule",
  requireTournamentManager,
  scheduleSwissMatchHandler,
);
tournamentsRouter.patch(
  "/:id/draw/swiss-tie-breaks",
  requireTournamentManager,
  setSwissTieBreakHandler,
);
tournamentsRouter.get(
  "/:id/individual-registrations",
  allowGuest,
  loadCompetitionRole,
  getIndividualRegistrationsHandler,
);
tournamentsRouter.put(
  "/:id/individual-registrations/me",
  requireTournamentParticipant,
  setIndividualRegistrationHandler("registered"),
);
tournamentsRouter.delete(
  "/:id/individual-registrations/me",
  requireSession,
  setIndividualRegistrationHandler("withdrawn"),
);
tournamentsRouter.get(
  "/:id/report",
  requireTournamentManager,
  downloadTournamentReportHandler,
);
tournamentsRouter.post("/", requireCompetitionManager, createTournamentHandler);
tournamentsRouter.put(
  "/:id",
  requireTournamentManager,
  updateTournamentHandler,
);
tournamentsRouter.patch(
  "/:id/deadline",
  requireTournamentManager,
  resolveTournamentDeadlineHandler,
);
tournamentsRouter.patch(
  "/:id/status",
  requireTournamentManager,
  updateTournamentStatusHandler,
);
tournamentsRouter.patch(
  "/:id/archive",
  requireSession,
  requireAdministrator,
  tournamentAdministratorWrite,
  updateTournamentArchiveHandler,
);
tournamentsRouter.delete(
  "/:id",
  requireTournamentManager,
  deleteTournamentHandler,
);
tournamentsRouter.post(
  "/:tournamentId/registrations",
  requireTournamentManager,
  createRegistrationHandler,
);
tournamentsRouter.delete(
  "/:tournamentId/registrations/:teamId",
  requireTournamentManager,
  withdrawRegistrationHandler,
);
tournamentsRouter.get(
  "/:tournamentId/registrations",
  requireTournamentManager,
  listRegistrationsHandler,
);

export default tournamentsRouter;
