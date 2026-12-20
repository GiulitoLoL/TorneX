import {
  compareLeagueStandings,
  fixtureSlotIds,
  firstPendingLeagueRound,
  leagueScoresByMatch,
  leagueStandings,
  type FixtureEntrant,
  type FixtureSection,
  type LeagueResult,
  type LeagueResultDecision,
} from "./league-results.js";
import type { GroupScheduleEntry } from "./league-schedule.js";

export interface GroupMatchResult extends LeagueResult {
  groupIndex: number;
}

export interface GroupMatchDecision extends LeagueResultDecision {
  groupIndex: number;
}

export interface GroupTieBreak {
  groupIndex: number;
  entrantIds: number[];
  reason: string;
}

export interface PlayoffDecision {
  tieBreaks: GroupTieBreak[];
}

export function groupTitle(groupIndex: number) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let label = "";
  let position = groupIndex + 1;
  while (position > 0) {
    position -= 1;
    label = alphabet[position % alphabet.length] + label;
    position = Math.floor(position / alphabet.length);
  }
  return `Grupo ${label}`;
}

export function groupLeague(
  draw: {
    sections: FixtureSection[];
    groupFixtures?: FixtureSection[][];
    groupResults?: GroupMatchResult[];
    groupSchedule?: GroupScheduleEntry[];
  } & ({ teams: FixtureEntrant[] } | { participants: FixtureEntrant[] }),
  groupIndex: number,
) {
  const { slots } = draw.sections[groupIndex];
  const ids = new Set(slots.flatMap(fixtureSlotIds));
  const entrants = "teams" in draw ? draw.teams : draw.participants;
  return {
    title: groupTitle(groupIndex),
    entrants: entrants.filter(({ id }) => ids.has(id)),
    sections: draw.groupFixtures?.[groupIndex] ?? [],
    results: (draw.groupResults ?? []).filter(
      (result) => result.groupIndex === groupIndex,
    ),
    schedule: (draw.groupSchedule ?? []).filter(
      (entry) => entry.groupIndex === groupIndex,
    ),
  };
}

export function groupQualification(
  entrants: readonly FixtureEntrant[],
  sections: readonly FixtureSection[],
  results: readonly LeagueResult[],
  spots: number,
) {
  const scores = leagueScoresByMatch(results);
  if (
    !Number.isInteger(spots) ||
    spots < 1 ||
    spots > entrants.length ||
    firstPendingLeagueRound(sections, scores) !== -1
  )
    return null;
  const standings = leagueStandings(entrants, sections, scores);
  const cutoff = standings[spots - 1];
  const qualified = standings.filter(
    (entrant) => compareLeagueStandings(entrant, cutoff) < 0,
  );
  const tied = standings.filter(
    (entrant) => compareLeagueStandings(entrant, cutoff) === 0,
  );
  const available = spots - qualified.length;
  return tied.length > available
    ? { qualified, tied, available }
    : { qualified: standings.slice(0, spots), tied: [], available: 0 };
}
