import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { ApiError } from "../api/client";
import {
  createTorneXito,
  getTorneXitos,
  operateTorneXito,
  recordTorneXitoWinner,
  type TorneXito,
  type TorneXitos,
} from "../api/torne-xitos.api";
import { useAuthSession } from "../auth/auth-session";
import "./TorneXitosPage.css";

export default function TorneXitosPage() {
  const { session } = useAuthSession();
  if (session.status === "checking")
    return <main className="app-shell">Comprobando sesión.</main>;
  if (session.status !== "signedIn") {
    return (
      <main className="app-shell">
        <h1>Torne-xitos</h1>
        <p>Iniciá sesión para crear tu torneo privado.</p>
        <Link
          className="all-tournaments-link"
          to="/login"
          state={{ returnTo: "/torne-xitos" }}
        >
          Iniciar sesión
        </Link>
      </main>
    );
  }
  return (
    <TorneXitosWorkspace key={session.user.idUsuario} token={session.token} />
  );
}

function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "No se pudo completar la operación. Intentá de nuevo.";
}

function TorneXitosWorkspace({ token }: { token: string }) {
  const [data, setData] = useState<TorneXitos | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getTorneXitos(token, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setData(result);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [token, attempt]);

  function apply(updated: TorneXito) {
    const open = updated.status === "draft" || updated.status === "active";
    setData((previous) => ({
      active: open
        ? updated
        : previous?.active?.id === updated.id
          ? null
          : (previous?.active ?? null),
      history: open
        ? (previous?.history ?? [])
        : [
            updated,
            ...(previous?.history ?? []).filter(
              (item) => item.id !== updated.id,
            ),
          ].slice(0, 10),
    }));
    setSelectedId(open || updated.status === "cancelled" ? null : updated.id);
    setConfirmClose(false);
  }

  async function run(action: () => Promise<TorneXito>) {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      apply(await action());
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const current =
    selectedId === null
      ? data?.active
      : data?.history.find((item) => item.id === selectedId);

  return (
    <main className="app-shell mini-page">
      <header className="mini-heading">
        <span className="features-kicker">Torneo privado</span>
        <h1>Torne-xitos</h1>
        <p>
          Organizá una eliminación directa para hasta 16 participantes. Solo vos
          podés verla y gestionarla.
        </p>
      </header>
      {loadError && (
        <div role="alert">
          <p>{loadError}</p>
          <button
            className="secondary-button"
            onClick={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}
      {!data && !loadError && <p role="status">Cargando Torne-xitos.</p>}
      {error && (
        <p className="feedback-message feedback-error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          {current ? (
            <section className="mini-panel" aria-label="Cuadro del Torne-xito">
              <div className="mini-panel-heading">
                <div>
                  <p className="mini-status">
                    {current.status === "draft"
                      ? "Preparación"
                      : current.status === "active"
                        ? "En juego"
                        : current.status === "completed"
                          ? "Finalizado"
                          : "Cerrado"}
                  </p>
                  <h2>{current.name}</h2>
                </div>
                {selectedId !== null && (
                  <button
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => {
                      setSelectedId(null);
                      setError(null);
                    }}
                  >
                    Volver
                  </button>
                )}
              </div>
              {current.status === "draft" && (
                <>
                  <p>
                    Usá Azar las veces que quieras. Al comenzar, los cruces
                    quedan fijados.
                  </p>
                  <div className="mini-actions">
                    <button
                      className="secondary-button"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          operateTorneXito(token, current.id, "shuffle"),
                        )
                      }
                    >
                      Azar
                    </button>
                    <button
                      className="primary-button"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          operateTorneXito(token, current.id, "start"),
                        )
                      }
                    >
                      Comenzar torneo
                    </button>
                  </div>
                </>
              )}
              <MiniBoard
                tournament={current}
                busy={busy}
                onWinner={(round, match, winner) =>
                  void run(() =>
                    recordTorneXitoWinner(
                      token,
                      current.id,
                      round,
                      match,
                      winner,
                    ),
                  )
                }
              />
              {(current.status === "draft" || current.status === "active") && (
                <div className="mini-close">
                  {confirmClose ? (
                    <>
                      <p>
                        ¿Querés cerrar este Torne-xito sin completar el cuadro?
                      </p>
                      <div className="mini-actions">
                        <button
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => setConfirmClose(false)}
                        >
                          Cancelar
                        </button>
                        <button
                          className="primary-button"
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              operateTorneXito(token, current.id, "close"),
                            )
                          }
                        >
                          Confirmar cierre
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      className="secondary-button"
                      disabled={busy}
                      onClick={() => setConfirmClose(true)}
                    >
                      Cerrar sin completar
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : (
            <CreateMiniForm
              busy={busy}
              onCreate={(name, names) =>
                run(() => createTorneXito(token, name, names))
              }
            />
          )}
          {data.history.length > 0 && (
            <section className="mini-panel">
              <h2>Historial reciente</h2>
              <ul className="mini-history">
                {data.history.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.name} ·{" "}
                      {item.status === "completed" ? "Finalizado" : "Cerrado"}
                    </span>
                    <button
                      className="secondary-button"
                      disabled={busy}
                      onClick={() => {
                        setSelectedId(item.id);
                        setConfirmClose(false);
                        setError(null);
                      }}
                    >
                      Ver cuadro
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function CreateMiniForm({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (name: string, names: string[]) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [names, setNames] = useState(["", ""]);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = names.map((value) => value.trim());
    if (
      !name.trim() ||
      trimmed.some((value) => !value) ||
      new Set(trimmed.map((value) => value.toLocaleLowerCase("es"))).size !==
        trimmed.length
    ) {
      setError(
        "Completá el nombre del torneo y usá nombres distintos para los participantes.",
      );
      return;
    }
    setError(null);
    if (await onCreate(name.trim(), trimmed)) {
      setName("");
      setNames(["", ""]);
    }
  }

  return (
    <form className="mini-panel mini-form" onSubmit={submit}>
      <h2>Crear Torne-xito</h2>
      <label htmlFor="mini-name">Nombre del torneo</label>
      <input
        id="mini-name"
        required
        maxLength={100}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <fieldset disabled={busy}>
        <legend>Participantes ({names.length}/16)</legend>
        {names.map((value, index) => (
          <div className="mini-name-row" key={index}>
            <label htmlFor={`mini-participant-${index}`}>
              Nombre {index + 1}
            </label>
            <input
              id={`mini-participant-${index}`}
              required
              maxLength={100}
              value={value}
              onChange={(event) =>
                setNames((previous) =>
                  previous.map((entry, i) =>
                    i === index ? event.target.value : entry,
                  ),
                )
              }
            />
            {names.length > 2 && (
              <button
                type="button"
                className="secondary-button"
                aria-label={`Quitar participante ${index + 1}`}
                onClick={() =>
                  setNames((previous) => previous.filter((_, i) => i !== index))
                }
              >
                Quitar
              </button>
            )}
          </div>
        ))}
        <button
          className="secondary-button"
          type="button"
          disabled={names.length >= 16}
          onClick={() => setNames((previous) => [...previous, ""])}
        >
          Agregar participante
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary-button" disabled={busy} type="submit">
        Preparar sorteo
      </button>
    </form>
  );
}

function hasPlayedNext(tournament: TorneXito, round: number, match: number) {
  let index = match;
  for (let next = round + 1; next < tournament.rounds.length; next++) {
    index = Math.floor(index / 2);
    if (tournament.rounds[next][index]?.winner != null) return true;
  }
  return false;
}

function MiniBoard({
  tournament,
  busy,
  onWinner,
}: {
  tournament: TorneXito;
  busy: boolean;
  onWinner: (round: number, match: number, winner: number) => void;
}) {
  const champion = tournament.rounds.at(-1)?.[0].winner;
  return (
    <>
      {tournament.status === "completed" && champion != null && (
        <p className="mini-champion">
          Campeón: {tournament.participants[champion]}
        </p>
      )}
      <div className="mini-board">
        {tournament.rounds.map((matches, round) => (
          <section className="mini-round" key={round}>
            <h3>
              {round === tournament.rounds.length - 1
                ? "Final"
                : `Ronda ${round + 1}`}
            </h3>
            {matches.map((match, index) => {
              const canChoose =
                ["active", "completed"].includes(tournament.status) &&
                !match.bye &&
                match.left !== null &&
                match.right !== null &&
                !hasPlayedNext(tournament, round, index);
              return (
                <div className="mini-match" key={index}>
                  <span className="mini-match-label">Partida {index + 1}</span>
                  {[match.left, match.right].map((id, side) => (
                    <div
                      className={`mini-player ${id !== null && match.winner === id ? "mini-winner" : ""}`}
                      key={side}
                    >
                      <span>
                        {id === null
                          ? match.bye
                            ? "Pase automático"
                            : "Por definir"
                          : tournament.participants[id]}
                      </span>
                      {id !== null && match.winner === id && (
                        <small>Ganador</small>
                      )}
                      {canChoose && id !== null && match.winner !== id && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => onWinner(round, index, id)}
                        >
                          {match.winner === null ? "Elegir" : "Corregir"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </>
  );
}
