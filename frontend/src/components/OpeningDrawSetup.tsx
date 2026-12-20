import { type FormEvent, useState } from "react";

import { fixtureSlotIds } from "../../../shared/league-results.ts";
import { ApiError } from "../api/client";
import {
  swapKnockoutSeeds,
  swapRoundRobinPositions,
  swapPlayoffPositions,
  swapSwissOpening,
  type TournamentInitialDraw,
} from "../api/matches.api";
import { updateTournamentStatus } from "../api/tournaments.api";
import type { Tournament } from "../types/tournament";
import MatchActionDialog from "./MatchActionDialog";

export default function OpeningDrawSetup({
  tournamentId,
  token,
  draw,
  onSaved,
  onStart,
  onRefresh,
  playoff = false,
}: {
  tournamentId: number;
  token: string;
  draw: TournamentInitialDraw;
  onSaved: (draw: TournamentInitialDraw) => void;
  onStart: (tournament: Tournament) => void;
  onRefresh: () => void;
  playoff?: boolean;
}) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{
    message: string;
    conflict: boolean;
  } | null>(null);
  const [notice, setNotice] = useState("");

  const entrants = "teams" in draw ? draw.teams : draw.participants;
  const names = new Map(entrants.map(({ id, name }) => [id, name]));
  const swiss = draw.format === "swiss";
  const league = draw.format === "league";
  const grouped = draw.format === "groups_playoff" && !playoff;
  const roundRobin = league || grouped;
  const sections = playoff
    ? (draw.playoffSections ?? []).slice(0, 1)
    : grouped
      ? draw.sections
      : draw.sections.slice(0, 1);
  const options = sections.flatMap((section) =>
    section.slots.flatMap((slot, index) =>
      fixtureSlotIds(slot).map((id, side) => ({
        id,
        label: grouped
          ? `${names.get(id)} · ${section.title}`
          : `${names.get(id) ?? `Inscripción #${id}`} · Cruce ${index + 1} · ${slot.kind === "bye" ? "Pase libre" : `Posición ${side + 1}`}`,
      })),
    ),
  );
  const revision =
    (roundRobin
      ? draw.roundRobinAdjustment
      : playoff
        ? draw.playoffAdjustment
        : swiss
          ? draw.swissAdjustment
          : draw.knockoutAdjustment
    )?.revision ?? 0;
  const heading = grouped
    ? "Preparar grupos"
    : league
      ? "Preparar calendario"
      : playoff
        ? "Ajustar cruces del playoff"
        : swiss
          ? "Preparar primera ronda"
          : "Preparar llave";

  async function save(operation: () => Promise<void>) {
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      setError({
        message:
          cause instanceof ApiError
            ? cause.message
            : "No se pudo guardar el sorteo. Volvé a intentar.",
        conflict: cause instanceof ApiError && cause.status === 409,
      });
    } finally {
      setSaving(false);
    }
  }

  function handleSwap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!first || !second || first === second || error?.conflict) return;
    void save(async () => {
      const swap = roundRobin
        ? swapRoundRobinPositions
        : playoff
          ? swapPlayoffPositions
          : swiss
            ? swapSwissOpening
            : swapKnockoutSeeds;
      const { data } = await swap(
        tournamentId,
        [Number(first), Number(second)],
        revision,
        token,
      );
      onSaved(data);
      setFirst("");
      setSecond("");
      setNotice("Posiciones intercambiadas.");
    });
  }

  function handleStart() {
    void save(async () => {
      const { data } = await updateTournamentStatus(
        tournamentId,
        "in_progress",
        token,
        revision,
      );
      onStart(data);
    });
  }

  const feedback = error && (
    <div className="feedback-message feedback-error" role="alert">
      <p>{error.message}</p>
      {error.conflict && (
        <button type="button" className="secondary-button" onClick={onRefresh}>
          {roundRobin
            ? "Recargar calendario"
            : swiss
              ? "Recargar primera ronda"
              : "Recargar llave"}
        </button>
      )}
    </div>
  );

  return (
    <section className="knockout-setup" aria-labelledby="knockout-setup-title">
      <h3 id="knockout-setup-title">{heading}</h3>
      <p>
        {grouped
          ? "Intercambiá dos posiciones de los grupos. Los cupos se conservan y los enfrentamientos se actualizan. También podés mover partidas a otras jornadas."
          : league
            ? "Intercambiá dos posiciones del calendario completo o reprogramá partidas en las fechas. Cada pareja seguirá enfrentándose una vez."
            : playoff
              ? "Intercambiá dos clasificados antes de registrar resultados del playoff."
              : "Intercambiá dos posiciones de la primera ronda. Si una tiene pase libre, el pase lo recibe quien ocupe esa posición."}
      </p>
      <form onSubmit={handleSwap}>
        <div className="knockout-setup-fields">
          <label className="filter-field">
            Primera posición
            <select
              value={first}
              disabled={saving}
              onChange={(event) => setFirst(event.target.value)}
            >
              <option value="">Elegí una posición</option>
              {options.map(({ id, label }) => (
                <option key={id} value={id} disabled={String(id) === second}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            Segunda posición
            <select
              value={second}
              disabled={saving}
              onChange={(event) => setSecond(event.target.value)}
            >
              <option value="">Elegí una posición</option>
              {options.map(({ id, label }) => (
                <option key={id} value={id} disabled={String(id) === first}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="detail-actions">
          <button
            className="secondary-button"
            type="submit"
            disabled={saving || !first || !second || error?.conflict}
          >
            Intercambiar posiciones
          </button>
          {!playoff && (
            <button
              className="primary-button"
              type="button"
              disabled={
                saving ||
                Boolean(first || second) ||
                error?.conflict ||
                options.length < 2
              }
              onClick={() => {
                setError(null);
                setConfirming(true);
              }}
            >
              {grouped
                ? "Confirmar grupos e iniciar"
                : league
                  ? "Confirmar calendario e iniciar"
                  : swiss
                    ? "Confirmar primera ronda e iniciar"
                    : "Confirmar llave e iniciar"}
            </button>
          )}
        </div>
      </form>
      {notice && (
        <p className="feedback-message feedback-success" role="status">
          {notice}
        </p>
      )}
      {!confirming && feedback}
      {confirming && (
        <MatchActionDialog
          title={
            grouped
              ? "¿Confirmar los grupos e iniciar el torneo?"
              : league
                ? "¿Confirmar el calendario e iniciar el torneo?"
                : swiss
                  ? "¿Confirmar la primera ronda e iniciar el torneo?"
                  : "¿Confirmar la llave e iniciar el torneo?"
          }
          description={
            roundRobin
              ? "Se habilitará la carga de resultados y quedarán confirmados los participantes y cruces. Podrás reprogramar las partidas pendientes."
              : swiss
                ? "Se confirmarán los cruces iniciales. Las rondas siguientes se generarán según los resultados."
                : "Se habilitará la carga de resultados y las posiciones de la llave quedarán confirmadas."
          }
          onCancel={() => {
            if (!saving) setConfirming(false);
          }}
        >
          {feedback}
          <div className="match-result-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={saving}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={saving || error?.conflict}
              onClick={handleStart}
            >
              {saving ? "Iniciando…" : "Iniciar torneo"}
            </button>
          </div>
        </MatchActionDialog>
      )}
    </section>
  );
}
