import { type FormEvent, useState } from "react";

import {
  groupLeague,
  groupQualification,
  type GroupMatchDecision,
  type PlayoffDecision,
} from "../../../shared/groups-playoff.ts";
import { MAX_TIE_BREAK_REASON_LENGTH } from "../../../shared/scored-match.ts";
import type { GroupRescheduleDecision } from "../../../shared/league-schedule.ts";
import { ApiError } from "../api/client";
import type { TournamentInitialDraw } from "../api/matches.api";
import LeagueMatchBoard from "./LeagueMatchBoard";
import MatchActionDialog from "./MatchActionDialog";

export interface GroupStageActions {
  saveResult?: (decision: GroupMatchDecision) => Promise<void>;
  generatePlayoff?: (decision: PlayoffDecision) => Promise<void>;
  reschedule?: (decision: GroupRescheduleDecision) => Promise<void>;
  refresh: () => void;
}

export default function GroupStage({
  draw,
  spots,
  actions,
  drawRevision,
}: {
  draw: TournamentInitialDraw;
  spots: number;
  actions?: GroupStageActions;
  drawRevision?: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const groups = draw.sections.map((_, groupIndex) =>
    groupLeague(draw, groupIndex),
  );
  const spotsPerGroup = spots / groups.length;
  const plans = groups.map(({ entrants, sections, results }) =>
    groupQualification(entrants, sections, results, spotsPerGroup),
  );
  const ready = plans.every((plan) => plan !== null);
  const hasPlayoffResults = Boolean(draw.results?.length);
  const saveResult = actions?.saveResult;
  const reschedule = actions?.reschedule;

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!actions?.generatePlayoff || busy || !ready) return;
    const form = new FormData(event.currentTarget);
    const tieBreaks = plans.flatMap((plan, groupIndex) =>
      plan?.available
        ? [
            {
              groupIndex,
              entrantIds: form.getAll(`entrants-${groupIndex}`).map(Number),
              reason: String(form.get(`reason-${groupIndex}`)).trim(),
            },
          ]
        : [],
    );
    if (
      tieBreaks.some(
        ({ groupIndex, entrantIds, reason }) =>
          entrantIds.length !== plans[groupIndex]?.available || !reason,
      )
    ) {
      setError(
        "Elegí la cantidad de clasificados indicada en cada grupo y explicá el desempate.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await actions.generatePlayoff({ tieBreaks });
      setConfirming(false);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "No se pudo generar el playoff.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h3>Fase de grupos</h3>
      <div className="match-group-grid">
        {groups.map((group, groupIndex) => (
          <section
            aria-label={group.title}
            className="match-panel match-group-card"
            key={group.title}
          >
            <LeagueMatchBoard
              {...group}
              caption={group.title}
              teamTournament={"teams" in draw}
              drawRevision={drawRevision}
              actions={
                actions && !hasPlayoffResults
                  ? {
                      saveResult: saveResult
                        ? (decision) => saveResult({ ...decision, groupIndex })
                        : undefined,
                      reschedule: reschedule
                        ? (decision) => reschedule({ ...decision, groupIndex })
                        : undefined,
                      refresh: actions.refresh,
                    }
                  : undefined
              }
            />
          </section>
        ))}
      </div>
      {draw.groupTieBreaks?.map(({ groupIndex, entrantIds, reason }) => {
        const { title, entrants } = groups[groupIndex];
        const names = entrants
          .filter(({ id }) => entrantIds.includes(id))
          .map(({ name }) => name);
        return (
          <p className="match-note" key={groupIndex}>
            {title} · Desempate: {names.join(", ")}. {reason}
          </p>
        );
      })}
      {actions && draw.playoffSections && !hasPlayoffResults && (
        <p className="match-note">
          Si corregís un marcador de grupos, tendrás que volver a generar la
          llave.
        </p>
      )}
      {actions && hasPlayoffResults && (
        <p className="match-note">
          Para corregir los grupos, primero deshacé los resultados del playoff.
        </p>
      )}
      {actions?.generatePlayoff && ready && !draw.playoffSections && (
        <div className="match-fixture-actions">
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              setError("");
              setConfirming(true);
            }}
          >
            Generar playoff
          </button>
        </div>
      )}
      {confirming && !draw.playoffSections && (
        <MatchActionDialog
          title="¿Generar el playoff?"
          description="La llave se arma con los clasificados de cada grupo."
          onCancel={() => {
            if (!busy) setConfirming(false);
          }}
        >
          <form onSubmit={(event) => void generate(event)}>
            {plans.map((plan, groupIndex) =>
              plan?.available ? (
                <fieldset className="match-tie-break-fields" key={groupIndex}>
                  <legend>
                    {groups[groupIndex].title} · Elegí {plan.available} entre
                    los empatados
                  </legend>
                  {plan.tied.map(({ id, name }) => (
                    <div key={id}>
                      <label>
                        <input
                          type="checkbox"
                          name={`entrants-${groupIndex}`}
                          value={id}
                          disabled={busy}
                        />
                        {name}
                      </label>
                    </div>
                  ))}
                  <label>
                    Motivo del desempate
                    <textarea
                      name={`reason-${groupIndex}`}
                      maxLength={MAX_TIE_BREAK_REASON_LENGTH}
                      required
                      disabled={busy}
                    />
                  </label>
                </fieldset>
              ) : null,
            )}
            {error && (
              <p className="feedback-message feedback-error" role="alert">
                {error}
              </p>
            )}
            <div className="match-result-actions">
              <button
                className="secondary-button"
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Cancelar
              </button>
              <button className="primary-button" type="submit" disabled={busy}>
                {busy ? "Generando…" : "Confirmar playoff"}
              </button>
            </div>
          </form>
        </MatchActionDialog>
      )}
    </section>
  );
}
