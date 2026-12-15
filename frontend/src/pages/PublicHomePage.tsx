import { useEffect, useState } from "react";
import { Link } from "react-router";

import { tournamentCalendarDate } from "../../../shared/tournament-deadline.ts";
import { listTournaments } from "../api/tournaments.api";
import TournamentOccupancyChart from "../components/TournamentOccupancyChart";
import type { Tournament } from "../types/tournament";

const demoTournaments: Tournament[] = [
  {
    id: 901,
    name: "Copa Metropolitana",
    description:
      "Torneo regional de fútbol amateur. Fase de grupos y eliminación directa.",
    modality: "groups_playoff",
    maxParticipants: 16,
    playoffSpots: 8,
    groupCount: 4,
    maxParticipantsPerGroup: 4,
    isTeamTournament: true,
    minTeamMembers: 5,
    maxTeamMembers: 12,
    registrationDeadline: "2026-11-05",
    startDate: "2026-11-12",
    endDate: "2026-12-18",
    status: "in_progress",
    organizerId: 1,
    organizerName: "Club Deportivo Central",
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-01T12:00:00.000Z",
  },
  {
    id: 902,
    name: "Copa del Sur",
    description:
      "Encuentros regionales y una definición a eliminación directa.",
    modality: "single_elimination",
    maxParticipants: 16,
    isTeamTournament: true,
    minTeamMembers: 5,
    maxTeamMembers: 12,
    registrationDeadline: "2026-11-10",
    startDate: "2026-11-20",
    endDate: "2026-12-14",
    status: "in_progress",
    organizerId: 4,
    organizerName: "Federación Deportiva del Sur",
    createdAt: "2026-10-18T12:00:00.000Z",
    updatedAt: "2026-10-18T12:00:00.000Z",
  },
  {
    id: 903,
    name: "Torneo del Litoral",
    description: "Una nueva competencia regional está por comenzar.",
    modality: "league",
    maxParticipants: 12,
    isTeamTournament: true,
    minTeamMembers: 5,
    maxTeamMembers: 12,
    registrationDeadline: "2026-12-10",
    startDate: "2027-01-08",
    endDate: "2027-02-20",
    status: "open",
    organizerId: 2,
    organizerName: "Liga Regional del Litoral",
    createdAt: "2026-10-20T12:00:00.000Z",
    updatedAt: "2026-10-20T12:00:00.000Z",
  },
  {
    id: 904,
    name: "Copa Primavera",
    description: "Inscripciones abiertas para la próxima edición.",
    modality: "single_elimination",
    maxParticipants: 32,
    isTeamTournament: true,
    minTeamMembers: 5,
    maxTeamMembers: 12,
    registrationDeadline: "2026-12-22",
    startDate: "2027-01-15",
    endDate: "2027-02-05",
    status: "open",
    organizerId: 3,
    organizerName: "Asociación Deportiva Metropolitana",
    createdAt: "2026-11-01T12:00:00.000Z",
    updatedAt: "2026-11-01T12:00:00.000Z",
  },
];

type TournamentState =
  | { status: "loading" }
  | {
      status: "loaded";
      tournaments: Tournament[];
      isDemo: boolean;
      error: string | null;
    };

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(date: string) {
  return dateFormatter.format(new Date(`${date}T00:00:00.000Z`));
}

function tournamentHref(tournament: Tournament, isDemo: boolean) {
  return isDemo ? "/tournaments" : `/tournaments/${tournament.id}`;
}

function getStatusLabel(status: Tournament["status"]) {
  if (status === "preparing") return "En preparación";
  return status === "in_progress" ? "En curso" : "Inscripciones abiertas";
}

export default function PublicHomePage() {
  const [state, setState] = useState<TournamentState>({ status: "loading" });
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    void Promise.allSettled([
      listTournaments({
        status: "in_progress",
        currentOnly: true,
        limit: 20,
        sortBy: "startDate",
        order: "asc",
      }),
      listTournaments({
        status: "open",
        currentOnly: true,
        limit: 20,
        sortBy: "startDate",
        order: "asc",
      }),
      listTournaments({
        status: "preparing",
        currentOnly: true,
        limit: 20,
        sortBy: "startDate",
        order: "asc",
      }),
    ]).then(([inProgress, open, preparing]) => {
      if (!active) return;

      const tournamentsById = new Map<number, Tournament>();
      for (const result of [open, preparing, inProgress]) {
        if (result.status === "fulfilled") {
          for (const tournament of result.value.data) {
            tournamentsById.set(tournament.id, tournament);
          }
        }
      }
      const tournaments = [...tournamentsById.values()].sort((a, b) =>
        a.startDate.localeCompare(b.startDate),
      );

      const error =
        inProgress.status === "rejected"
          ? open.status === "rejected"
            ? "No se pudieron cargar los torneos."
            : "No se pudieron cargar los torneos en curso."
          : open.status === "rejected"
            ? "No se pudieron cargar los torneos con inscripción abierta."
            : preparing.status === "rejected"
              ? "No se pudieron cargar los torneos en preparación."
              : null;
      const isDemo = tournaments.length === 0 && !error;
      const today = tournamentCalendarDate();
      setFeaturedIndex(0);
      setState({
        status: "loaded",
        tournaments: isDemo
          ? demoTournaments.filter(({ endDate }) => endDate >= today)
          : tournaments,
        isDemo,
        error,
      });
    });

    return () => {
      active = false;
    };
  }, [attempt]);

  const tournaments = state.status === "loaded" ? state.tournaments : [];
  const isDemo = state.status === "loaded" && state.isDemo;
  const error = state.status === "loaded" ? state.error : null;
  const featuredTournaments = tournaments.filter(
    (tournament) => tournament.status === "in_progress",
  );
  const otherTournaments = tournaments.slice(0, 6);
  const featuredTournament = featuredTournaments[featuredIndex];

  function moveFeatured(direction: -1 | 1) {
    setFeaturedIndex(
      (current) =>
        (current + direction + featuredTournaments.length) %
        featuredTournaments.length,
    );
  }

  return (
    <main className="torne-home">
      {error && (
        <div className="form-feedback feedback-error" role="alert">
          <p>{error}</p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((value) => value + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}
      {isDemo && (
        <p className="demo-notice" role="status">
          Estás viendo una vista de ejemplo con torneos ficticios.
        </p>
      )}

      <section className="featured-section" aria-label="Torneos en curso">
        <a className="featured-info-link" href="#sobre-tornex">
          Sobre TorneX <span aria-hidden="true">↓</span>
        </a>
        {state.status === "loading" ? (
          <div className="featured-skeleton" role="status">
            Cargando torneos…
          </div>
        ) : featuredTournament ? (
          <div className="featured-carousel">
            {featuredTournaments.length > 1 && (
              <button
                className="carousel-arrow carousel-arrow-prev"
                type="button"
                aria-label="Torneo anterior"
                onClick={() => moveFeatured(-1)}
              >
                ‹
              </button>
            )}
            <Link
              className="featured-card"
              to={tournamentHref(featuredTournament, isDemo)}
              aria-label={`Abrir el torneo ${featuredTournament.name}`}
            >
              <div className="featured-copy">
                <span className="tournament-status status-live">En curso</span>
                <h1>{featuredTournament.name}</h1>
                <p className="featured-organizer">
                  Organiza: {featuredTournament.organizerName || "Organizador"}
                </p>
                <div className="featured-dates">
                  <div>
                    <span>Inicio</span>
                    <strong>{formatDate(featuredTournament.startDate)}</strong>
                  </div>
                  <div>
                    <span>Finaliza</span>
                    <strong>{formatDate(featuredTournament.endDate)}</strong>
                  </div>
                </div>
                <p className="featured-description">
                  {featuredTournament.description ||
                    "Conocé los detalles de esta competencia."}
                </p>
              </div>
              <div className="featured-art" aria-hidden="true">
                <span className="art-light art-light-one" />
                <span className="art-light art-light-two" />
                <span className="art-field" />
                <span className="art-glow" />
              </div>
            </Link>
            {featuredTournaments.length > 1 && (
              <button
                className="carousel-arrow carousel-arrow-next"
                type="button"
                aria-label="Próximo torneo"
                onClick={() => moveFeatured(1)}
              >
                ›
              </button>
            )}
            {featuredTournaments.length > 1 && (
              <div
                className="carousel-dots"
                aria-label="Elegir torneo destacado"
              >
                {featuredTournaments.map((tournament, index) => (
                  <button
                    key={tournament.id}
                    type="button"
                    className={index === featuredIndex ? "active" : ""}
                    aria-label={`Mostrar ${tournament.name}`}
                    aria-current={index === featuredIndex ? "true" : undefined}
                    onClick={() => setFeaturedIndex(index)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : error ? (
          <div className="featured-empty">
            <h1>Torneos</h1>
          </div>
        ) : (
          <div className="featured-empty">
            <span className="tournament-status status-upcoming">
              Próximamente
            </span>
            <h1>El próximo torneo puede empezar acá</h1>
            <p>
              Cuando haya torneos en curso, vas a poder recorrerlos desde este
              espacio.
            </p>
          </div>
        )}
      </section>

      <section
        className="more-tournaments"
        aria-labelledby="more-tournaments-title"
      >
        <div className="more-heading">
          <div>
            <span className="section-accent" aria-hidden="true" />
            <h2 id="more-tournaments-title">Más torneos</h2>
            <p>En curso, próximos e inscripciones abiertas</p>
          </div>
          <Link className="all-tournaments-link" to="/tournaments">
            Ver todos <span aria-hidden="true">→</span>
          </Link>
        </div>

        {state.status === "loading" ? (
          <div
            className="compact-tournament-grid"
            aria-label="Cargando torneos"
          >
            {[0, 1, 2].map((item) => (
              <div className="compact-skeleton" key={item} />
            ))}
          </div>
        ) : otherTournaments.length > 0 ? (
          <div className="compact-tournament-grid">
            {otherTournaments.map((tournament) => (
              <Link
                className="compact-tournament-card"
                key={tournament.id}
                to={tournamentHref(tournament, isDemo)}
                aria-label={`Abrir el torneo ${tournament.name}`}
              >
                <span
                  className={`tournament-status ${
                    tournament.status === "in_progress"
                      ? "status-live"
                      : "status-registration"
                  }`}
                >
                  {getStatusLabel(tournament.status)}
                </span>
                <h3>{tournament.name}</h3>
                <p>{tournament.organizerName || "Organizador"}</p>
                <span className="compact-date">
                  Inicio: {formatDate(tournament.startDate)}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          !error && (
            <p className="tournaments-empty">
              Todavía no hay torneos para mostrar. Volvé pronto para descubrir
              nuevas competencias.
            </p>
          )
        )}
      </section>

      <TournamentOccupancyChart />

      <section
        className="platform-features"
        id="sobre-tornex"
        aria-labelledby="features-title"
        tabIndex={-1}
      >
        <div className="features-intro">
          <span className="features-kicker">Conocé TorneX</span>
          <h2 id="features-title">
            Todo lo que necesitás para poner un torneo en marcha
          </h2>
          <p>
            Organizadores, equipos y participantes encuentran en un mismo lugar
            la información para preparar y seguir cada competencia.
          </p>
        </div>
        <div className="features-grid">
          <article className="feature-card">
            <span className="feature-number" aria-hidden="true">
              01
            </span>
            <h3>Organizá tu torneo</h3>
            <p>
              Definí la modalidad, las fechas, los cupos y el período de
              inscripción de tu competencia.
            </p>
          </article>
          <article className="feature-card">
            <span className="feature-number" aria-hidden="true">
              02
            </span>
            <h3>Prepará tu equipo</h3>
            <p>
              Creá equipos, administrá sus integrantes y dejalos listos para
              participar.
            </p>
            <Link className="all-tournaments-link" to="/teams">
              Ver equipos
            </Link>
          </article>
          <article className="feature-card">
            <span className="feature-number" aria-hidden="true">
              03
            </span>
            <h3>Encontrá tu próxima competencia</h3>
            <p>
              Explorá torneos en curso o con inscripciones abiertas y consultá
              sus datos principales.
            </p>
          </article>
          <article className="feature-card">
            <span className="feature-number" aria-hidden="true">04</span>
            <h3>Torne-xitos</h3>
            <p>
              Armá un torneo privado de eliminación directa para jugar con hasta
              16 amigos o familiares. Sorteá los cruces y registrá los ganadores.
            </p>
            <Link className="all-tournaments-link" to="/torne-xitos">
              Ir a Torne-xitos
            </Link>
          </article>
        </div>
      </section>
    </main>
  );
}
