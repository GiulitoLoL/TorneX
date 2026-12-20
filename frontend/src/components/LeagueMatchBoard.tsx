import { type FormEvent, useId, useState } from "react";

import {
  fixtureSlotIds,
  isLeagueComplete,
  leagueMatchKey,
  leagueScoresByMatch,
  leagueStandings,
  MAX_LEAGUE_SCORE,
  type FixtureEntrant,
  type FixtureSection,
  type LeagueResult,
  type LeagueResultDecision,
  type LeagueScore,
} from "../../../shared/league-results.ts";
import {
  LEAGUE_RECOVERY_DATE,
  LEAGUE_RESCHEDULE_REASON_LIMIT,
  leagueCalendar,
  type LeagueRescheduleDecision,
  type LeagueScheduleEntry,
} from "../../../shared/league-schedule.ts";
import { ApiError } from "../api/client";
import MatchActionDialog from "./MatchActionDialog";

export interface LeagueBoardActions {
  saveResult?: (decision: LeagueResultDecision) => Promise<void>;
  reschedule?: (decision: LeagueRescheduleDecision) => Promise<void>;
  finish?: () => Promise<void>;
  refresh: () => void;
}

type MatchAction =
  | { kind: "finish" }
  | ({
      roundIndex: number;
      matchIndex: number;
      dateIndex: number;
      left: string;
      right: string;
    } & (
      | { kind: "score" | "undo"; score: LeagueScore | null }
      | { kind: "reschedule"; revision: number; drawRevision?: number }
    ));

export default function LeagueMatchBoard({
  entrants,
  sections,
  results,
  schedule,
  teamTournament,
  caption,
  actions,
  drawRevision,
  finished = false,
}: {
  entrants: FixtureEntrant[];
  sections: FixtureSection[];
  results?: LeagueResult[];
  schedule?: LeagueScheduleEntry[];
  teamTournament: boolean;
  caption?: string;
  actions?: LeagueBoardActions;
  drawRevision?: number;
  finished?: boolean;
}) {
  const dateSelectId = useId();
  const [selectedDate, setSelectedDate] = useState<number | null>(null);
  const [action, setAction] = useState<MatchAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message: string;
    refresh: boolean;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const scores = leagueScoresByMatch(results);
  const calendar = leagueCalendar(sections, schedule);
  const firstPending = calendar.findIndex(({ matches }) =>
    matches.some(
      ({ roundIndex, matchIndex }) =>
        !scores.has(leagueMatchKey(roundIndex, matchIndex)),
    ),
  );
  const dateIndex =
    selectedDate !== null && calendar[selectedDate]
      ? selectedDate
      : firstPending === -1
        ? calendar.length - 1
        : firstPending;
  const date = calendar[dateIndex];
  const destinations =
    calendar.length === sections.length
      ? [...calendar, { title: LEAGUE_RECOVERY_DATE }]
      : calendar;
  const standings = leagueStandings(entrants, sections, scores);
  const names = new Map(standings.map(({ id, name }) => [id, name]));
  const canFinish = actions?.finish && isLeagueComplete(sections, results);
  const nameOf = (id: number) => names.get(id) ?? `Inscripción #${id}`;

  function startAction(next: MatchAction) {
    setError(null);
    setNotice("");
    setAction(next);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !actions || busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      if (action.kind === "finish") {
        if (!actions.finish) return;
        await actions.finish();
        setNotice("Liga finalizada.");
      } else if (action.kind === "reschedule") {
        if (!actions.reschedule) return;
        const dateIndex = Number(form.get("dateIndex"));
        await actions.reschedule({
          roundIndex: action.roundIndex,
          matchIndex: action.matchIndex,
          dateIndex,
          expectedRevision: action.revision,
          ...(action.drawRevision !== undefined
            ? { expectedDrawRevision: action.drawRevision }
            : {}),
          reason:
            String(form.get("reason") ?? "").trim() ||
            (action.drawRevision !== undefined
              ? "Ajuste durante la preparación"
              : ""),
        });
        setSelectedDate(dateIndex);
        setNotice(`Partida reprogramada · ${destinations[dateIndex].title}.`);
      } else {
        if (!actions.saveResult) return;
        const score: LeagueScore | null =
          action.kind === "undo"
            ? null
            : [Number(form.get("left")), Number(form.get("right"))];
        await actions.saveResult({
          roundIndex: action.roundIndex,
          matchIndex: action.matchIndex,
          score,
          expectedScore: action.score,
        });
        setNotice(
          action.kind === "undo"
            ? "Resultado deshecho."
            : "Resultado guardado.",
        );
      }
      setAction(null);
    } catch (cause) {
      setError({
        message:
          cause instanceof ApiError
            ? cause.message
            : "No se pudo guardar el cambio. Volvé a intentar.",
        refresh: cause instanceof ApiError && cause.status === 409,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {notice && (
        <p className="feedback-message feedback-success" role="status">
          {notice}
        </p>
      )}
      <div className="match-league">
        <div
          className="match-table-wrap league-table-wrap"
          tabIndex={0}
          role="region"
          aria-label={
            caption ? `Posiciones de ${caption}` : "Posiciones de la liga"
          }
        >
          <table className="match-table">
            <caption>
              {caption ??
                (finished
                  ? "Tabla final de posiciones"
                  : "Tabla de posiciones")}
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  {teamTournament ? "Equipo" : "Participante"}
                </th>
                <th scope="col">
                  <abbr title="Partidas jugadas">PJ</abbr>
                </th>
                <th scope="col">
                  <abbr title="Ganadas">G</abbr>
                </th>
                <th scope="col">
                  <abbr title="Empatadas">E</abbr>
                </th>
                <th scope="col">
                  <abbr title="Perdidas">P</abbr>
                </th>
                <th scope="col">
                  <abbr title="Diferencia de marcador">Dif.</abbr>
                </th>
                <th scope="col">
                  <abbr title="Puntos">Pts.</abbr>
                </th>
              </tr>
            </thead>
            <tbody>
              {standings.map((standing) => (
                <tr key={standing.id}>
                  <th scope="row">{standing.name}</th>
                  <td>{standing.played}</td>
                  <td>{standing.won}</td>
                  <td>{standing.drawn}</td>
                  <td>{standing.lost}</td>
                  <td>{standing.difference}</td>
                  <td>
                    <strong>{standing.points}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {date && (
          <section className="match-panel">
            <div className="league-round-heading">
              <h3>{date.title}</h3>
              {calendar.length > 1 && (
                <div className="league-round-select">
                  <label htmlFor={dateSelectId}>Elegir fecha</label>
                  <select
                    id={dateSelectId}
                    value={dateIndex}
                    onChange={(event) =>
                      setSelectedDate(Number(event.target.value))
                    }
                  >
                    {calendar.map(({ title }, index) => (
                      <option key={title} value={index}>
                        {title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            {date.matches.length === 0 && (
              <p>Esta fecha no tiene partidas programadas.</p>
            )}
            <ul
              className="match-fixtures"
              aria-label={`Cruces de ${date.title}`}
            >
              {date.matches.map(
                ({ slot, roundIndex, matchIndex, adjustment }) => {
                  const [leftId, rightId] = fixtureSlotIds(slot);
                  const left = nameOf(leftId);
                  const right = nameOf(rightId);
                  const score =
                    scores.get(leagueMatchKey(roundIndex, matchIndex)) ?? null;
                  return (
                    <li key={leagueMatchKey(roundIndex, matchIndex)}>
                      <div className="match-duel">
                        <span>{left}</span>
                        <span className="match-versus">
                          {score ? score.join(" - ") : "vs."}
                        </span>
                        <span>{right}</span>
                      </div>
                      {adjustment && dateIndex !== roundIndex && (
                        <small className="match-note">
                          Reprogramada desde {sections[roundIndex].title}
                          {adjustment.reason && ` · ${adjustment.reason}`}
                        </small>
                      )}
                      {actions && (
                        <div className="match-fixture-actions">
                          {actions.saveResult && (
                            <button
                              className="inline-action"
                              type="button"
                              aria-label={`${score ? "Editar marcador" : "Cargar marcador"} de ${left} contra ${right}`}
                              onClick={() =>
                                startAction({
                                  kind: "score",
                                  roundIndex,
                                  matchIndex,
                                  dateIndex,
                                  left,
                                  right,
                                  score,
                                })
                              }
                            >
                              {score ? "Editar marcador" : "Cargar marcador"}
                            </button>
                          )}
                          {!score && actions.reschedule && (
                            <button
                              className="inline-action"
                              type="button"
                              aria-label={`Reprogramar ${left} contra ${right}`}
                              onClick={() =>
                                startAction({
                                  kind: "reschedule",
                                  roundIndex,
                                  matchIndex,
                                  dateIndex,
                                  left,
                                  right,
                                  revision: adjustment?.revision ?? 0,
                                  drawRevision,
                                })
                              }
                            >
                              Reprogramar
                            </button>
                          )}
                          {score && actions.saveResult && (
                            <button
                              className="inline-action"
                              type="button"
                              aria-label={`Deshacer resultado de ${left} contra ${right}`}
                              onClick={() =>
                                startAction({
                                  kind: "undo",
                                  roundIndex,
                                  matchIndex,
                                  dateIndex,
                                  left,
                                  right,
                                  score,
                                })
                              }
                            >
                              Deshacer
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                },
              )}
            </ul>
          </section>
        )}
      </div>
      {actions && canFinish && (
        <div className="match-fixture-actions">
          <button
            className="primary-button"
            type="button"
            onClick={() => startAction({ kind: "finish" })}
          >
            Finalizar liga
          </button>
        </div>
      )}
      {action && actions && (
        <MatchActionDialog
          title={
            action.kind === "finish"
              ? "¿Finalizar la liga?"
              : action.kind === "undo"
                ? "¿Deshacer resultado?"
                : action.kind === "reschedule"
                  ? "Reprogramar partida"
                  : "Confirmar marcador"
          }
          description={
            action.kind === "finish"
              ? "La tabla quedará como resultado final de la liga. Después del cierre se bloquea la edición de los marcadores."
              : `${caption ? `${caption} · ` : ""}${calendar[action.dateIndex].title} · ${action.left} contra ${action.right}`
          }
          onCancel={() => {
            if (!busy) setAction(null);
          }}
        >
          <form onSubmit={(event) => void confirm(event)}>
            {action.kind === "score" && (
              <div className="match-score-fields">
                <label>
                  {action.left}
                  <input
                    name="left"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_LEAGUE_SCORE}
                    step={1}
                    required
                    defaultValue={action.score?.[0]}
                    disabled={busy}
                  />
                </label>
                <label>
                  {action.right}
                  <input
                    name="right"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_LEAGUE_SCORE}
                    step={1}
                    required
                    defaultValue={action.score?.[1]}
                    disabled={busy}
                  />
                </label>
              </div>
            )}
            {action.kind === "reschedule" && (
              <div className="league-reschedule-fields">
                <label className="filter-field">
                  Nueva fecha
                  <select
                    name="dateIndex"
                    defaultValue=""
                    required
                    disabled={busy}
                  >
                    <option value="" disabled>
                      Elegí una fecha
                    </option>
                    {destinations.map(({ title }, index) => (
                      <option
                        key={title}
                        value={index}
                        disabled={index === action.dateIndex}
                      >
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="filter-field">
                  {action.drawRevision !== undefined
                    ? "Motivo del cambio (opcional)"
                    : "Motivo del cambio"}
                  <textarea
                    name="reason"
                    required={action.drawRevision === undefined}
                    maxLength={LEAGUE_RESCHEDULE_REASON_LIMIT}
                    rows={3}
                    disabled={busy}
                  />
                </label>
              </div>
            )}
            {action.kind === "undo" && (
              <p>
                Se quitará el marcador {action.score?.join(" - ")} y se
                recalcularán las posiciones.
              </p>
            )}
            {error && (
              <p className="feedback-message feedback-error" role="alert">
                {error.message}
              </p>
            )}
            <div className="match-result-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={busy}
                onClick={() => setAction(null)}
              >
                Cancelar
              </button>
              {error?.refresh ? (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    setAction(null);
                    actions.refresh();
                  }}
                >
                  Recargar tablero
                </button>
              ) : (
                <button
                  className="primary-button"
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? "Guardando…"
                    : action.kind === "finish"
                      ? "Confirmar cierre"
                      : action.kind === "undo"
                        ? "Deshacer resultado"
                        : action.kind === "reschedule"
                          ? "Confirmar cambio de fecha"
                          : "Guardar resultado"}
                </button>
              )}
            </div>
          </form>
        </MatchActionDialog>
      )}
    </>
  );
}
