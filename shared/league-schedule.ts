import { leagueMatchKey, type FixtureSection } from "./league-results.js";

export const LEAGUE_RESCHEDULE_REASON_LIMIT = 500;
export const LEAGUE_RECOVERY_DATE = "Fecha de recuperación";

type MatchReference = { roundIndex: number; matchIndex: number };

export interface LeagueScheduleEntry extends MatchReference {
  dateIndex: number;
  revision: number;
  reason?: string;
  updatedBy?: number;
  updatedAt?: string;
}

export interface LeagueRescheduleDecision extends MatchReference {
  dateIndex: number;
  expectedRevision: number;
  expectedDrawRevision?: number;
  reason: string;
}

export interface GroupScheduleEntry extends LeagueScheduleEntry {
  groupIndex: number;
}

export interface GroupRescheduleDecision extends LeagueRescheduleDecision {
  groupIndex: number;
}

type CalendarMatch = MatchReference & {
  slot: FixtureSection["slots"][number];
  adjustment?: LeagueScheduleEntry;
};

export function leagueCalendar(
  sections: FixtureSection[],
  schedule: LeagueScheduleEntry[] = [],
) {
  const dates = sections.map(({ title }) => ({
    title,
    matches: [] as CalendarMatch[],
  }));
  if (schedule.some(({ dateIndex }) => dateIndex === sections.length)) {
    dates.push({ title: LEAGUE_RECOVERY_DATE, matches: [] });
  }
  const adjustments = new Map(
    schedule.map((entry) => [
      leagueMatchKey(entry.roundIndex, entry.matchIndex),
      entry,
    ]),
  );

  sections.forEach(({ slots }, roundIndex) => {
    slots.forEach((slot, matchIndex) => {
      if (slot.kind !== "match") return;
      const adjustment = adjustments.get(
        leagueMatchKey(roundIndex, matchIndex),
      );
      const date = dates[adjustment?.dateIndex ?? roundIndex];
      date.matches.push({ roundIndex, matchIndex, slot, adjustment });
    });
  });
  return dates;
}
