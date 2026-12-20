import type { CSSProperties, ReactNode } from "react";

import {
  gauntletStepLabel,
  gauntletStepsFromDraw,
} from "../../../shared/gauntlet-ladder.ts";
import { groupTitle } from "../../../shared/groups-playoff.ts";
import {
  buildKnockoutRounds,
  canUndoKnockoutResult,
  knockoutRoundsFromDraw,
  type KnockoutMatch,
} from "../../../shared/knockout-bracket.ts";
import type { MatchScore } from "../../../shared/scored-match.ts";
import type { TournamentInitialDraw } from "../api/matches.api";
import type { Tournament } from "../types/tournament";
import FreeForAllBoard, { type FreeForAllActions } from "./FreeForAllBoard";
import GroupStage, { type GroupStageActions } from "./GroupStage";
import LeagueMatchBoard, { type LeagueBoardActions } from "./LeagueMatchBoard";
import type { ScoredMatchSelection } from "./ScoredMatchDialog";
import SwissBoard from "./SwissBoard";
import type { SwissTieBreakActions } from "./SwissTieBreaksPanel";
import type { SwissScheduleActions } from "./SwissScheduleDialog";
import TournamentFinishAction from "./TournamentFinishAction";
import "./TournamentMatchBoard.css";

type Entrant = { id: number; name: string };
type Slot = { kind: "match" | "bye" | "group" | "queue"; entrants: Entrant[] };
type BoardSettings = Pick<
  Tournament,
  "playoffSpots" | "swissRounds" | "freeForAllWinMethod"
>;

function EntrantTable({
  entrants,
  caption,
  teamTournament,
}: {
  entrants: Entrant[];
  caption: string;
  teamTournament: boolean;
}) {
  return (
    <div className="match-table-wrap">
      <table className="match-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{teamTournament ? "Equipo" : "Participante"}</th>
          </tr>
        </thead>
        <tbody>
          {entrants.map(({ id, name }) => (
            <tr key={id}>
              <th scope="row">{name}</th>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Duel({
  left,
  right,
  score,
}: {
  left: string;
  right: string;
  score?: MatchScore;
}) {
  return (
    <div className="match-duel">
      <span>{left}</span>
      <span className="match-versus">{score?.join(" - ") ?? "vs."}</span>
      <span>{right}</span>
    </div>
  );
}

function RoundScroll({
  label,
  multiple,
  children,
}: {
  label: string;
  multiple: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {multiple && (
        <p className="match-scroll-hint">Deslizá para ver más rondas.</p>
      )}
      <div
        className="match-scroll"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        {children}
      </div>
    </>
  );
}

function roundTitle(matches: number) {
  const roundNames: Record<number, string> = {
    1: "Final",
    2: "Semifinales",
    4: "Cuartos de final",
    8: "Octavos de final",
  };
  return roundNames[matches] ?? `Ronda de ${matches * 2}`;
}

function Bracket({
  rounds,
  entrantsById,
  onDecision,
  format = "single_elimination",
}: {
  rounds: KnockoutMatch[][];
  entrantsById: Map<number, Entrant>;
  onDecision?: (selection: ScoredMatchSelection) => void;
  format?: "single_elimination" | "groups_playoff";
}) {
  if (!rounds.length) return null;
  const firstRound = rounds[0];
  const nameOf = (id: number) =>
    entrantsById.get(id)?.name ?? `Inscripción #${id}`;

  return (
    <RoundScroll label="Llave eliminatoria" multiple={rounds.length > 1}>
      <div
        className="match-bracket"
        style={{ "--bracket-rows": firstRound.length } as CSSProperties}
      >
        {rounds.map((round, index) => (
          <section className="match-bracket-round" key={index}>
            <h4>{roundTitle(round.length)}</h4>
            <ol className="match-bracket-slots">
              {round.map(({ entrants, bye, winnerId, result }, matchIndex) => {
                const [left, right] = entrants;
                const matchLabel =
                  round.length > 1
                    ? `${roundTitle(round.length)} · cruce ${matchIndex + 1}`
                    : roundTitle(round.length);
                const ready =
                  onDecision && !bye && left !== null && right !== null;
                function selectMatch() {
                  if (!onDecision || left === null || right === null) return;
                  onDecision({
                    format,
                    roundIndex: index,
                    matchIndex,
                    entrantIds: [left, right],
                    entrantNames: [nameOf(left), nameOf(right)],
                    winnerId,
                    matchLabel,
                  });
                }
                return (
                  <li
                    className="match-bracket-slot"
                    key={matchIndex}
                    style={{ gridRow: `span ${2 ** index}` }}
                  >
                    <div className="match-bracket-card">
                      {round.length > 1 && (
                        <span className="match-bracket-label">
                          Cruce {matchIndex + 1}
                        </span>
                      )}
                      {(bye ? entrants.slice(0, 1) : entrants).map(
                        (entrantId, side) => {
                          const label =
                            entrantId === null
                              ? index === 0
                                ? "Por clasificar"
                                : `Ganador del cruce ${2 * matchIndex + side + 1}`
                              : nameOf(entrantId);
                          return (
                            <span key={side} className="match-bracket-entrant">
                              <span
                                className={
                                  entrantId === null
                                    ? "match-pending"
                                    : undefined
                                }
                              >
                                {label}
                                {!bye &&
                                  entrantId !== null &&
                                  entrantId === winnerId && (
                                    <span className="match-tag match-tag-accent match-winner-label">
                                      Ganador
                                    </span>
                                  )}
                              </span>
                              {result?.score && (
                                <strong
                                  className="match-bracket-score"
                                  aria-label={`${result.score[side]} puntos`}
                                >
                                  {result.score[side]}
                                </strong>
                              )}
                            </span>
                          );
                        },
                      )}
                      {bye && <span className="match-tag">Pasa de ronda</span>}
                      {result?.tieBreakReason && (
                        <details className="match-tie-break">
                          <summary>Motivo del desempate</summary>
                          <p>{result.tieBreakReason}</p>
                        </details>
                      )}
                      {ready && winnerId === null && (
                        <button
                          className="match-score-button"
                          type="button"
                          aria-label={`Cargar marcador de ${matchLabel}`}
                          onClick={selectMatch}
                        >
                          Cargar marcador
                        </button>
                      )}
                      {ready &&
                        winnerId !== null &&
                        (canUndoKnockoutResult(rounds, index, matchIndex) ? (
                          <button
                            className="match-undo"
                            type="button"
                            aria-label={`Deshacer resultado de ${matchLabel}`}
                            onClick={selectMatch}
                          >
                            Deshacer resultado
                          </button>
                        ) : (
                          <span className="match-note">
                            Deshacé primero el cruce siguiente.
                          </span>
                        ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </RoundScroll>
  );
}

function GauntletBoard({
  draw,
  entrantsById,
  onDecision,
  finished,
  finish,
}: {
  draw: TournamentInitialDraw;
  entrantsById: Map<number, Entrant>;
  onDecision?: (selection: ScoredMatchSelection) => void;
  finished: boolean;
  finish?: { onFinish: () => Promise<void>; onRefresh: () => void };
}) {
  const steps = gauntletStepsFromDraw(draw);
  const nameOf = (id: number) =>
    entrantsById.get(id)?.name ?? `Inscripción #${id}`;
  const champion = steps.at(-1)?.result?.winnerId;
  return (
    <>
      {finished && <p role="status">Torneo finalizado.</p>}
      {champion !== undefined && (
        <p className="match-champion">
          Ganador del torneo <strong>{nameOf(champion)}</strong>
        </p>
      )}
      {champion !== undefined && finish && (
        <TournamentFinishAction {...finish} />
      )}
      <ol className="match-gauntlet" aria-label="Escalera de desafíos">
        {steps.map(({ entrants: [incumbent, challenger], result }, index) => {
          const matchLabel = gauntletStepLabel(index);
          const canEdit =
            onDecision && incumbent !== null && !steps[index + 1]?.result;
          return (
            <li
              className={`match-gauntlet-step${index === 0 ? " match-gauntlet-start" : ""}`}
              key={challenger}
              style={{ "--step": Math.min(index, 6) } as CSSProperties}
            >
              <h3>{matchLabel}</h3>
              <Duel
                left={
                  incumbent === null
                    ? "Ganador del duelo anterior"
                    : nameOf(incumbent)
                }
                right={nameOf(challenger)}
                score={result?.score}
              />
              {result && (
                <p className="match-note">
                  Ganó <strong>{nameOf(result.winnerId)}</strong>
                </p>
              )}
              {result?.tieBreakReason && (
                <details className="match-tie-break">
                  <summary>Motivo del desempate</summary>
                  <p>{result.tieBreakReason}</p>
                </details>
              )}
              {canEdit && (
                <div className="match-fixture-actions">
                  <button
                    className="match-score-button"
                    type="button"
                    aria-label={`${result ? "Deshacer resultado" : "Cargar marcador"} de ${matchLabel}`}
                    onClick={() =>
                      onDecision({
                        format: "gauntlet",
                        roundIndex: index,
                        matchIndex: 0,
                        entrantIds: [incumbent, challenger],
                        entrantNames: [nameOf(incumbent), nameOf(challenger)],
                        winnerId: result?.winnerId ?? null,
                        matchLabel,
                      })
                    }
                  >
                    {result ? "Deshacer resultado" : "Cargar marcador"}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export default function TournamentMatchBoard({
  draw,
  settings,
  onDecision,
  scoredFinish,
  leagueActions,
  groupActions,
  freeForAllActions,
  swissTieBreakActions,
  swissScheduleActions,
}: {
  draw: TournamentInitialDraw;
  settings: BoardSettings & Partial<Pick<Tournament, "status">>;
  onDecision?: (selection: ScoredMatchSelection) => void;
  scoredFinish?: { onFinish: () => Promise<void>; onRefresh: () => void };
  leagueActions?: LeagueBoardActions;
  groupActions?: GroupStageActions;
  freeForAllActions?: FreeForAllActions;
  swissTieBreakActions?: SwissTieBreakActions;
  swissScheduleActions?: SwissScheduleActions;
}) {
  if (draw.format === "league") {
    return (
      <LeagueMatchBoard
        entrants={"teams" in draw ? draw.teams : draw.participants}
        sections={draw.sections}
        results={draw.leagueResults}
        schedule={draw.leagueSchedule}
        teamTournament={"teams" in draw}
        actions={leagueActions}
        drawRevision={
          settings.status === "preparing"
            ? (draw.roundRobinAdjustment?.revision ?? 0)
            : undefined
        }
        finished={settings.status === "finished"}
      />
    );
  }

  const teamTournament = "teams" in draw;
  const entrants = teamTournament ? draw.teams : draw.participants;
  const entrantsById = new Map(
    entrants.map((entrant) => [entrant.id, entrant]),
  );
  const sections = draw.sections.map(({ title, slots }) => ({
    title,
    slots: slots.map((slot): Slot => ({
      kind: slot.kind,
      entrants: ("teamIds" in slot ? slot.teamIds : slot.participantIds).map(
        (id) => entrantsById.get(id) ?? { id, name: `Inscripción #${id}` },
      ),
    })),
  }));
  switch (draw.format) {
    case "single_elimination":
    case "groups_playoff": {
      const format = draw.format;
      const grouped = format === "groups_playoff";
      const spots = settings.playoffSpots ?? 0;
      const awaitingPlayoff = grouped && !draw.playoffSections;
      const rounds =
        awaitingPlayoff && spots > 1 && spots <= entrants.length
          ? buildKnockoutRounds(
              Array.from({ length: spots / 2 }, () => ({
                entrants: [null, null],
                bye: false,
              })),
            )
          : knockoutRoundsFromDraw(draw);
      const championId = rounds.at(-1)?.[0]?.winnerId;
      const bracket = (
        <section className="match-panel">
          <h3>{grouped ? "Llave de playoff" : "Llave de eliminación"}</h3>
          {awaitingPlayoff && (
            <p className="match-note">
              La llave se completa después de la fase de grupos.
            </p>
          )}
          {settings.status === "finished" && (
            <p role="status">Torneo finalizado.</p>
          )}
          {championId != null && (
            <p className="match-champion">
              Ganador del torneo{" "}
              <strong>
                {entrantsById.get(championId)?.name ??
                  `Inscripción #${championId}`}
              </strong>
            </p>
          )}
          {championId != null && scoredFinish && (
            <TournamentFinishAction {...scoredFinish} />
          )}
          <Bracket
            rounds={rounds}
            entrantsById={entrantsById}
            onDecision={onDecision}
            format={format}
          />
        </section>
      );
      return grouped ? (
        <div className="match-groups-playoff">
          {draw.groupFixtures && sections.length > 0 ? (
            <GroupStage
              draw={draw}
              spots={spots}
              actions={groupActions}
              drawRevision={
                settings.status === "preparing"
                  ? (draw.roundRobinAdjustment?.revision ?? 0)
                  : undefined
              }
            />
          ) : (
            <section>
              <h3>Fase de grupos</h3>
              <div className="match-groups">
                {sections.map(({ slots }, index) => (
                  <EntrantTable
                    key={index}
                    entrants={slots.flatMap(({ entrants }) => entrants)}
                    caption={groupTitle(index)}
                    teamTournament={teamTournament}
                  />
                ))}
              </div>
            </section>
          )}
          {bracket}
        </div>
      ) : (
        bracket
      );
    }
    case "swiss":
      return (
        <SwissBoard
          draw={draw}
          finished={settings.status === "finished"}
          onDecision={onDecision}
          finish={scoredFinish}
          tieBreakActions={swissTieBreakActions}
          scheduleActions={swissScheduleActions}
          roundLimit={Math.max(
            1,
            Math.min(settings.swissRounds ?? 1, entrants.length - 1),
          )}
        />
      );
    case "free_for_all":
      return (
        <FreeForAllBoard
          draw={draw}
          method={settings.freeForAllWinMethod ?? undefined}
          finished={settings.status === "finished"}
          actions={freeForAllActions}
        />
      );
    case "gauntlet":
      return (
        <GauntletBoard
          draw={draw}
          entrantsById={entrantsById}
          onDecision={onDecision}
          finished={settings.status === "finished"}
          finish={scoredFinish}
        />
      );
  }
}
