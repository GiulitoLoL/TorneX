import type {
  FreeForAllDecision,
  FreeForAllResult,
} from "../../../shared/free-for-all.ts";
import type { GauntletOrderDecision } from "../../../shared/gauntlet-ladder.ts";
import type {
  ScoredMatchDecision,
  ScoredMatchResult,
} from "../../../shared/scored-match.ts";
import type {
  LeagueResult,
  LeagueResultDecision,
  FixtureSection,
} from "../../../shared/league-results.ts";
import type {
  LeagueScheduleEntry,
  LeagueRescheduleDecision,
  GroupRescheduleDecision,
  GroupScheduleEntry,
} from "../../../shared/league-schedule.ts";
import type {
  GroupMatchDecision,
  GroupMatchResult,
  GroupTieBreak,
  PlayoffDecision,
} from "../../../shared/groups-playoff.ts";
import type {
  SwissTieBreak,
  SwissTieBreakDecision,
} from "../../../shared/swiss-standings.ts";
import type { TournamentModality } from "../types/tournament";
import type {
  SwissScheduleDecision,
  SwissScheduleEntry,
} from "../../../shared/swiss-schedule.ts";
import { apiGet, apiPatch } from "./client";

type DrawEntrant = { id: number; name: string };
type DrawSlot = { kind: "match" | "bye" | "group" | "queue" };
type DrawSection<TSlot extends DrawSlot> = { title: string; slots: TSlot[] };

export type TournamentInitialDraw = {
  format: TournamentModality;
  createdAt: string;
  knockoutAdjustment?: {
    revision: number;
    updatedBy: number;
    updatedAt: string;
  };
  gauntletAdjustment?: {
    revision: number;
    updatedBy: number;
    updatedAt: string;
  };
  swissAdjustment?: {
    revision: number;
    updatedBy: number;
    updatedAt: string;
  };
  roundRobinAdjustment?: {
    revision: number;
    updatedBy: number;
    updatedAt: string;
  };
  playoffAdjustment?: {
    revision: number;
    updatedBy?: number;
    updatedAt?: string;
  };
  results?: ScoredMatchResult[];
  leagueResults?: LeagueResult[];
  leagueSchedule?: LeagueScheduleEntry[];
  groupFixtures?: FixtureSection[][];
  groupResults?: GroupMatchResult[];
  groupSchedule?: GroupScheduleEntry[];
  groupTieBreaks?: GroupTieBreak[];
  playoffSections?: FixtureSection[];
  swissTieBreaks?: SwissTieBreak[];
  swissSchedule?: SwissScheduleEntry[];
  freeForAllResult?: FreeForAllResult;
} & (
  | {
      teams: DrawEntrant[];
      sections: DrawSection<DrawSlot & { teamIds: number[] }>[];
    }
  | {
      participants: DrawEntrant[];
      sections: DrawSection<DrawSlot & { participantIds: number[] }>[];
    }
);

export function getTournamentInitialDraw(
  tournamentId: number,
  token?: string,
  signal?: AbortSignal,
) {
  return apiGet<{ data: TournamentInitialDraw | null }>(
    `/api/tournaments/${tournamentId}/draw`,
    { token, signal },
  );
}

export function updateFreeForAllResult(
  tournamentId: number,
  decision: FreeForAllDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, FreeForAllDecision>(
    `/api/tournaments/${tournamentId}/draw/free-for-all-result`,
    decision,
    token,
  );
}

export function updateTournamentMatchResult(
  tournamentId: number,
  decision: ScoredMatchDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, ScoredMatchDecision>(
    `/api/tournaments/${tournamentId}/draw/results`,
    decision,
    token,
  );
}

export function swapKnockoutSeeds(
  tournamentId: number,
  entrantIds: [number, number],
  expectedRevision: number,
  token: string,
) {
  return swapOpeningPositions(
    tournamentId,
    "knockout-seeds",
    entrantIds,
    expectedRevision,
    token,
  );
}

export function swapSwissOpening(
  tournamentId: number,
  entrantIds: [number, number],
  expectedRevision: number,
  token: string,
) {
  return swapOpeningPositions(
    tournamentId,
    "swiss-opening",
    entrantIds,
    expectedRevision,
    token,
  );
}

export function swapRoundRobinPositions(
  tournamentId: number,
  entrantIds: [number, number],
  expectedRevision: number,
  token: string,
) {
  return swapOpeningPositions(
    tournamentId,
    "round-robin-positions",
    entrantIds,
    expectedRevision,
    token,
  );
}

export function swapPlayoffPositions(
  tournamentId: number,
  entrantIds: [number, number],
  expectedRevision: number,
  token: string,
) {
  return swapOpeningPositions(
    tournamentId,
    "playoff-positions",
    entrantIds,
    expectedRevision,
    token,
  );
}

function swapOpeningPositions(
  tournamentId: number,
  endpoint:
    | "knockout-seeds"
    | "swiss-opening"
    | "round-robin-positions"
    | "playoff-positions",
  entrantIds: [number, number],
  expectedRevision: number,
  token: string,
) {
  return apiPatch<
    { data: TournamentInitialDraw },
    { entrantIds: [number, number]; expectedRevision: number }
  >(
    `/api/tournaments/${tournamentId}/draw/${endpoint}`,
    { entrantIds, expectedRevision },
    token,
  );
}

export function scheduleSwissMatch(
  tournamentId: number,
  decision: SwissScheduleDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, SwissScheduleDecision>(
    `/api/tournaments/${tournamentId}/draw/swiss-schedule`,
    decision,
    token,
  );
}

export function changeGauntletOrder(
  tournamentId: number,
  decision: GauntletOrderDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, GauntletOrderDecision>(
    `/api/tournaments/${tournamentId}/draw/gauntlet-order`,
    decision,
    token,
  );
}

export function updateLeagueResult(
  tournamentId: number,
  decision: LeagueResultDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, LeagueResultDecision>(
    `/api/tournaments/${tournamentId}/draw/league-results`,
    decision,
    token,
  );
}

export function rescheduleLeagueMatch(
  tournamentId: number,
  decision: LeagueRescheduleDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, LeagueRescheduleDecision>(
    `/api/tournaments/${tournamentId}/draw/league-schedule`,
    decision,
    token,
  );
}

export function rescheduleGroupMatch(
  tournamentId: number,
  decision: GroupRescheduleDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, GroupRescheduleDecision>(
    `/api/tournaments/${tournamentId}/draw/group-schedule`,
    decision,
    token,
  );
}
export function updateSwissTieBreak(
  tournamentId: number,
  decision: SwissTieBreakDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, SwissTieBreakDecision>(
    `/api/tournaments/${tournamentId}/draw/swiss-tie-breaks`,
    decision,
    token,
  );
}

export function updateGroupResult(
  tournamentId: number,
  decision: GroupMatchDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, GroupMatchDecision>(
    `/api/tournaments/${tournamentId}/draw/group-results`,
    decision,
    token,
  );
}

export function generateGroupPlayoff(
  tournamentId: number,
  decision: PlayoffDecision,
  token: string,
) {
  return apiPatch<{ data: TournamentInitialDraw }, PlayoffDecision>(
    `/api/tournaments/${tournamentId}/draw/playoff`,
    decision,
    token,
  );
}
