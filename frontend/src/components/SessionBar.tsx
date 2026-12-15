import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useMatch } from "react-router";

import {
  listNotifications,
  notificationKey,
  type Notification,
  type NotificationPage,
} from "../api/notifications.api";
import {
  getCompetitionManagerToken,
  getTeamCreatorToken,
  useAuthSession,
} from "../auth/auth-session";

const notificationDateTime = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short",
  timeStyle: "short",
});

function notificationText(notification: Notification) {
  if (notification.kind === "tournament_expired") {
    return {
      title: "Venció el plazo de tu torneo",
      message: `${notification.tournamentName} ya pasó su fecha de fin. Revisá el torneo para extender el plazo o cerrarlo.`,
    };
  }
  if (notification.event === "received") {
    return notification.kind === "request"
      ? {
          title: "Nueva solicitud para tu equipo",
          message: `Recibiste una solicitud para ingresar a ${notification.teamName}.`,
        }
      : {
          title: "Nueva invitación de equipo",
          message: `Te invitaron a formar parte de ${notification.teamName}.`,
        };
  }

  const result = notification.status === "accepted" ? "aceptada" : "rechazada";
  return notification.kind === "request"
    ? {
        title: `Solicitud ${result}`,
        message: `Tu solicitud para ingresar a ${notification.teamName} fue ${result}.`,
      }
    : {
        title: `Invitación ${result}`,
        message: `La invitación de ${notification.teamName} fue ${result}.`,
      };
}

function notificationHref(notification: Notification) {
  if (notification.kind === "tournament_expired")
    return `/tournaments/${notification.tournamentId}`;
  const box = notification.event === "received" ? "received" : "sent";
  return `/team-requests?box=${box}&requestId=${notification.requestId}`;
}

export default function SessionBar() {
  const { session } = useAuthSession();
  return (
    <SessionNavigation
      key={session.status === "signedIn" ? session.token : session.status}
    />
  );
}

function SessionNavigation() {
  const { session, signOut, retry } = useAuthSession();
  const onLoginPage = useMatch("/login");
  const onRegisterPage = useMatch("/register");
  const token = session.status === "signedIn" ? session.token : undefined;
  const [notificationResult, setNotificationResult] =
    useState<NotificationPage | null>(null);
  const [notificationsLoading, setNotificationsLoading] = useState(
    Boolean(token),
  );
  const [notificationsError, setNotificationsError] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationMenuRef = useRef<HTMLDivElement>(null);

  const refreshNotifications = useCallback(
    (signal?: AbortSignal) => {
      if (!token) return;

      void listNotifications(1, token, signal ?? new AbortController().signal)
        .then(
          (result) => {
            if (!signal?.aborted) {
              setNotificationResult(result);
              setNotificationsError(false);
            }
          },
          () => {
            if (!signal?.aborted) setNotificationsError(true);
          },
        )
        .finally(() => {
          if (!signal?.aborted) setNotificationsLoading(false);
        });
    },
    [token],
  );

  function reloadNotifications() {
    setNotificationsLoading(true);
    setNotificationsError(false);
    refreshNotifications();
  }

  useEffect(() => {
    if (!token) return;

    const controller = new AbortController();
    refreshNotifications(controller.signal);
    const intervalId = window.setInterval(
      () => refreshNotifications(controller.signal),
      30_000,
    );

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [token, refreshNotifications]);

  useEffect(() => {
    if (!notificationsOpen) return;

    function closeOnOutsideClick(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !notificationMenuRef.current?.contains(event.target)
      ) {
        setNotificationsOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setNotificationsOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [notificationsOpen]);

  const unreadNotifications = notificationResult?.unread ?? 0;
  const hasTeamAccess = Boolean(getTeamCreatorToken(session));
  const hasTournamentAccess = Boolean(getCompetitionManagerToken(session));

  return (
    <header className="site-header">
      <nav className="site-header-inner" aria-label="Navegación principal">
        <Link className="brand-wordmark" to="/" aria-label="TorneX, inicio">
          <span>Torne</span>
          <span className="brand-x">X</span>
        </Link>

        <div className="session-controls">
          <NavLink className="header-nav-link" to="/ranking">
            Ranking
          </NavLink>
          {session.status === "signedOut" &&
            !onLoginPage &&
            !onRegisterPage && (
              <>
                <Link className="header-login" to="/login">
                  Iniciar sesión
                </Link>
                <Link className="header-register" to="/register">
                  Registrarse
                </Link>
              </>
            )}

          {session.status === "checking" && (
            <span role="status">Comprobando sesión.</span>
          )}

          {session.status === "signedIn" && (
            <>
              <Link className="header-nav-link" to="/torne-xitos">
                Torne-xitos
              </Link>
              {hasTournamentAccess && (
                <Link className="header-nav-link" to="/my-tournaments">
                  Mis torneos
                </Link>
              )}
              {hasTeamAccess && (
                <Link className="header-nav-link" to="/my-teams">
                  Mis equipos
                </Link>
              )}
              {session.user.role === "administrador" && (
                <Link className="header-nav-link" to="/admin">
                  Administración
                </Link>
              )}
              <div className="notification-menu-wrap" ref={notificationMenuRef}>
                <button
                  className="notification-link"
                  type="button"
                  aria-label={
                    unreadNotifications > 0
                      ? `Notificaciones, ${unreadNotifications} sin leer`
                      : "Notificaciones"
                  }
                  aria-haspopup="true"
                  aria-expanded={notificationsOpen}
                  aria-controls="notification-popover"
                  title="Notificaciones"
                  onClick={() => {
                    const nextOpen = !notificationsOpen;
                    setNotificationsOpen(nextOpen);
                    if (nextOpen) reloadNotifications();
                  }}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                    <path d="M10 21h4" />
                  </svg>
                  {unreadNotifications > 0 && (
                    <span className="notification-dot" aria-hidden="true" />
                  )}
                </button>

                {notificationsOpen && (
                  <section
                    className="notification-popover"
                    id="notification-popover"
                    aria-label="Notificaciones recientes"
                  >
                    <div className="notification-popover-heading">
                      <h2>Notificaciones</h2>
                      {unreadNotifications > 0 && (
                        <span>{unreadNotifications} sin leer</span>
                      )}
                    </div>

                    {notificationsLoading && !notificationResult && (
                      <p className="notification-message" role="status">
                        Cargando notificaciones…
                      </p>
                    )}
                    {notificationsError && !notificationResult && (
                      <div className="notification-message" role="alert">
                        <p>No se pudieron cargar las notificaciones.</p>
                        <button
                          className="notification-retry"
                          type="button"
                          onClick={reloadNotifications}
                        >
                          Reintentar
                        </button>
                      </div>
                    )}
                    {notificationResult?.data.length === 0 && (
                      <p className="notification-message">
                        Todavía no tenés notificaciones.
                      </p>
                    )}
                    {notificationResult &&
                      notificationResult.data.length > 0 && (
                        <div className="notification-list">
                          {notificationResult.data.map((notification) => {
                            const content = notificationText(notification);
                            return (
                              <Link
                                className={`notification-item ${
                                  notification.isRead
                                    ? ""
                                    : "notification-unread"
                                }`}
                                key={notificationKey(notification)}
                                to={notificationHref(notification)}
                                onClick={() => setNotificationsOpen(false)}
                              >
                                <span
                                  className="notification-item-indicator"
                                  aria-hidden="true"
                                />
                                <span className="notification-item-content">
                                  <strong>{content.title}</strong>
                                  <span className="notification-item-summary">
                                    {content.message}
                                  </span>
                                  <time dateTime={notification.createdAt}>
                                    {notificationDateTime.format(
                                      new Date(notification.createdAt),
                                    )}
                                  </time>
                                </span>
                              </Link>
                            );
                          })}
                        </div>
                      )}

                    <Link
                      className="notification-all-link"
                      to="/notifications"
                      onClick={() => setNotificationsOpen(false)}
                    >
                      Ver todas las notificaciones
                    </Link>
                  </section>
                )}
              </div>
              <div className="account-identity">
                <strong>{session.user.nombre}</strong>
                <button
                  className="signout-link"
                  type="button"
                  onClick={signOut}
                >
                  Cerrar sesión
                </button>
              </div>
            </>
          )}

          {session.status === "unavailable" && (
            <>
              <span role="status">No pudimos recuperar la sesión.</span>
              <button
                className="header-nav-link header-utility-button"
                type="button"
                onClick={retry}
              >
                Reintentar
              </button>
              <button className="signout-link" type="button" onClick={signOut}>
                Cerrar sesión
              </button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
