import { useState } from "react";

import type { ScoredMatchDecision } from "../../../shared/scored-match.ts";
import { ApiError } from "../api/client";
import {
  generateGroupPlayoff,
  rescheduleGroupMatch,
  rescheduleLeagueMatch,
  scheduleSwissMatch,
  updateFreeForAllResult,
  updateGroupResult,
  updateTournamentMatchResult,
  updateLeagueResult,
  updateSwissTieBreak,
} from "../api/matches.api";
import { updateTournamentStatus } from "../api/tournaments.api";
import { useAuthSession } from "../auth/auth-session";
import { useTournamentDraw } from "../hooks/useTournamentDraw";
import {
  TOURNAMENT_MODALITY_LABELS,
  type Tournament,
} from "../types/tournament";
import ScoredMatchDialog, {
  type ScoredMatchError,
  type ScoredMatchSelection,
} from "./ScoredMatchDialog";
import OpeningDrawSetup from "./OpeningDrawSetup";
import GauntletOrderControls from "./GauntletOrderControls";
import TournamentMatchBoard from "./TournamentMatchBoard";

function InitialDrawView({
  tournament,
  token,
  managerToken: tournamentManagerToken,
  onTournamentUpdated,
  onTournamentReload,
}: {
  tournament: Tournament;
  token?: string;
  managerToken?: string;
  onTournamentUpdated: (tournament: Tournament) => void;
  onTournamentReload: () => void;
}) {
  const { id } = tournament;
  const managerToken =
    tournament.status === "in_progress" ? tournamentManagerToken : undefined;
  const calendarToken =
    managerToken ??
    (tournament.status === "preparing" ? tournamentManagerToken : undefined);
  const scoredFormat =
    tournament.modality === "single_elimination" ||
    tournament.modality === "swiss" ||
    tournament.modality === "groups_playoff" ||
    tournament.modality === "gauntlet";
  const { state, reload, replaceDraw } = useTournamentDraw(id, token);
  const [selection, setSelection] = useState<ScoredMatchSelection | null>(null);
  const [saving, setSaving] = useState(false);
  const [resultError, setResultError] = useState<ScoredMatchError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function confirmResult(decision: ScoredMatchDecision) {
    if (!selection || !managerToken || saving) return;
    setSaving(true);
    setResultError(null);
    try {
      const { data } = await updateTournamentMatchResult(
        id,
        decision,
        managerToken,
      );
      replaceDraw(data);
      setNotice(
        decision.winnerId === null
          ? "Resultado deshecho."
          : "Ganador guardado.",
      );
      setSelection(null);
    } catch (error) {
      setResultError({
        message:
          error instanceof ApiError
            ? error.message
            : "No se pudo guardar el resultado. Volvé a intentar.",
        refresh: error instanceof ApiError && error.status === 409,
      });
    } finally {
      setSaving(false);
    }
  }

  async function finishTournament() {
    if (!managerToken) return;
    const { data } = await updateTournamentStatus(id, "finished", managerToken);
    setNotice(null);
    onTournamentUpdated(data);
  }

  if (state.status === "loading") return <p role="status">Cargando sorteo…</p>;
  if (state.status === "error") {
    return (
      <>
        <p className="feedback-message feedback-error" role="alert">
          {state.message}
        </p>
        <button className="secondary-button" type="button" onClick={reload}>
          Reintentar
        </button>
      </>
    );
  }

  if (!state.draw) return <p>Este torneo no tiene un sorteo guardado.</p>;

  return (
    <>
      {notice && (
        <p className="feedback-message feedback-success" role="status">
          {notice}
        </p>
      )}
      {tournament.status === "preparing" && (
        <p className="detail-rule-note">
          {tournament.modality === "gauntlet"
            ? "Gauntlet en preparación. El duelo inicial se confirma al iniciar."
            : tournament.modality === "swiss"
              ? "Primera ronda en preparación. Los cruces se confirman al iniciar."
              : tournament.modality === "league" ||
                  tournament.modality === "groups_playoff"
                ? "Calendario en preparación. Ajustá los cruces y confirmá el inicio."
                : "Llave en preparación. Los cruces se confirman al iniciar el torneo."}
        </p>
      )}
      {(state.draw.knockoutAdjustment ||
        state.draw.gauntletAdjustment ||
        state.draw.swissAdjustment ||
        state.draw.roundRobinAdjustment ||
        state.draw.playoffAdjustment?.updatedBy) && (
        <p className="detail-rule-note">Sorteo ajustado manualmente</p>
      )}
      {tournament.status === "preparing" &&
        (state.draw.format === "single_elimination" ||
          state.draw.format === "swiss" ||
          state.draw.format === "league" ||
          state.draw.format === "groups_playoff") &&
        tournamentManagerToken && (
          <OpeningDrawSetup
            tournamentId={id}
            token={tournamentManagerToken}
            draw={state.draw}
            onSaved={replaceDraw}
            onStart={onTournamentUpdated}
            onRefresh={onTournamentReload}
          />
        )}
      {managerToken &&
        state.draw.format === "groups_playoff" &&
        state.draw.playoffSections &&
        !state.draw.results?.length && (
          <OpeningDrawSetup
            playoff
            tournamentId={id}
            token={managerToken}
            draw={state.draw}
            onSaved={replaceDraw}
            onStart={onTournamentUpdated}
            onRefresh={onTournamentReload}
          />
        )}
      {tournamentManagerToken && state.draw.format === "gauntlet" && (
        <GauntletOrderControls
          tournament={tournament}
          draw={state.draw}
          token={tournamentManagerToken}
          onSaved={(updated) => {
            replaceDraw(updated);
            setNotice(
              tournament.status === "preparing"
                ? "Duelo inicial guardado."
                : "Próximo desafiante guardado.",
            );
          }}
          onStart={(updated) => {
            setNotice(null);
            onTournamentUpdated(updated);
          }}
          onRefresh={onTournamentReload}
        />
      )}
      <div className="match-visual">
        <TournamentMatchBoard
          draw={state.draw}
          settings={tournament}
          onDecision={
            managerToken && scoredFormat
              ? (choice) => {
                  setResultError(null);
                  setNotice(null);
                  setSelection(choice);
                }
              : undefined
          }
          scoredFinish={
            managerToken && scoredFormat
              ? { onFinish: finishTournament, onRefresh: reload }
              : undefined
          }
          swissTieBreakActions={
            managerToken && tournament.modality === "swiss"
              ? {
                  async save(decision) {
                    const { data } = await updateSwissTieBreak(
                      id,
                      decision,
                      managerToken,
                    );
                    replaceDraw(data);
                  },
                  refresh: reload,
                }
              : undefined
          }
          swissScheduleActions={
            managerToken && tournament.modality === "swiss"
              ? {
                  async save(decision) {
                    const { data } = await scheduleSwissMatch(
                      id,
                      decision,
                      managerToken,
                    );
                    replaceDraw(data);
                  },
                  refresh: reload,
                }
              : undefined
          }
          leagueActions={
            calendarToken && tournament.modality === "league"
              ? {
                  saveResult: managerToken
                    ? async (decision) => {
                        const { data } = await updateLeagueResult(
                          id,
                          decision,
                          managerToken,
                        );
                        replaceDraw(data);
                      }
                    : undefined,
                  finish: managerToken ? finishTournament : undefined,
                  async reschedule(decision) {
                    const { data } = await rescheduleLeagueMatch(
                      id,
                      decision,
                      calendarToken,
                    );
                    replaceDraw(data);
                  },
                  refresh: reload,
                }
              : undefined
          }
          groupActions={
            calendarToken && tournament.modality === "groups_playoff"
              ? {
                  saveResult: managerToken
                    ? async (decision) => {
                        const { data } = await updateGroupResult(
                          id,
                          decision,
                          managerToken,
                        );
                        replaceDraw(data);
                      }
                    : undefined,
                  generatePlayoff: managerToken
                    ? async (decision) => {
                        const { data } = await generateGroupPlayoff(
                          id,
                          decision,
                          managerToken,
                        );
                        replaceDraw(data);
                      }
                    : undefined,
                  async reschedule(decision) {
                    const { data } = await rescheduleGroupMatch(
                      id,
                      decision,
                      calendarToken,
                    );
                    replaceDraw(data);
                  },
                  refresh: reload,
                }
              : undefined
          }
          freeForAllActions={
            managerToken && tournament.modality === "free_for_all"
              ? {
                  async save(decision) {
                    const { data } = await updateFreeForAllResult(
                      id,
                      decision,
                      managerToken,
                    );
                    replaceDraw(data);
                  },
                  finish: finishTournament,
                  refresh: reload,
                }
              : undefined
          }
        />
      </div>
      {selection && (
        <ScoredMatchDialog
          selection={selection}
          saving={saving}
          error={resultError}
          onCancel={() => setSelection(null)}
          onConfirm={(decision) => void confirmResult(decision)}
          onRefresh={() => {
            setSelection(null);
            reload();
          }}
        />
      )}
    </>
  );
}

export default function TournamentMatchesLive({
  tournament,
  token,
  onTournamentUpdated,
  onTournamentReload,
}: {
  tournament: Tournament;
  token?: string;
  onTournamentUpdated: (tournament: Tournament) => void;
  onTournamentReload: () => void;
}) {
  const { id, modality, status } = tournament;
  const { session } = useAuthSession();
  const managerToken =
    !tournament.viewerIsParticipating &&
    (status === "in_progress" || status === "preparing") &&
    (modality === "single_elimination" ||
      modality === "league" ||
      modality === "swiss" ||
      modality === "groups_playoff" ||
      modality === "free_for_all" ||
      modality === "gauntlet") &&
    session.status === "signedIn" &&
    (session.user.role === "administrador" ||
      (session.user.role === "organizador" &&
        session.user.idUsuario === tournament.organizerAccountId))
      ? session.token
      : undefined;
  const hasDraw = status !== "draft" && status !== "open";
  return (
    <section
      className="detail-card registrations-card match-board"
      aria-label="Partidas"
    >
      <div className="match-heading">
        <div>
          <h2>Partidas</h2>
          <span className="match-tag match-tag-accent">
            {TOURNAMENT_MODALITY_LABELS[modality]}
          </span>
        </div>
      </div>
      {tournament.viewerIsParticipating && (
        <p className="detail-rule-note">
          Participás en este torneo. Otro gestor habilitado registra los
          resultados.
        </p>
      )}
      {hasDraw ? (
        <InitialDrawView
          key={id}
          tournament={tournament}
          token={token}
          managerToken={managerToken}
          onTournamentUpdated={onTournamentUpdated}
          onTournamentReload={onTournamentReload}
        />
      ) : (
        <p>
          {modality === "single_elimination" ||
          modality === "gauntlet" ||
          modality === "swiss" ||
          modality === "league" ||
          modality === "groups_playoff"
            ? "El sorteo se realiza al cerrar las inscripciones."
            : "El sorteo se realiza al iniciar el torneo."}
        </p>
      )}
    </section>
  );
}
