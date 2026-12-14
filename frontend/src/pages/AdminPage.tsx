import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import {
  decideOrganizerRequest,
  listOrganizerRequests,
  type OrganizerRequest,
  type OrganizerRequestStatus,
} from "../api/organizer-requests.api";
import { listRoles, type Role } from "../api/roles.api";
import {
  assignUserRole,
  deactivateUser,
  listUsers,
  type AdminUser,
  type UserRole,
} from "../api/users.api";
import { ApiError } from "../api/client";
import { notifyRolesChanged, useAuthSession } from "../auth/auth-session";
import AccountPagination from "../components/AccountPagination";
import MatchActionDialog from "../components/MatchActionDialog";
import type { PaginatedResponse } from "../types/api";

const roleLabels: Record<string, string> = {
  administrador: "Administrador",
  participante: "Participante",
  organizador: "Organizador",
};
const requestStatusText: Record<OrganizerRequestStatus, string> = {
  pending: "Pendiente",
  accepted: "Aceptada",
  rejected: "Rechazada",
};
const editableRoles: UserRole[] = [
  "administrador",
  "participante",
  "organizador",
];

export default function AdminPage() {
  const { session } = useAuthSession();
  const token = session.status === "signedIn" ? session.token : undefined;
  const [query, setQuery] = useSearchParams();
  const [searchInput, setSearchInput] = useState(query.get("search") ?? "");
  const [search, setSearch] = useState(searchInput.trim());
  const userPage = Math.max(
    1,
    Number.parseInt(query.get("userPage") ?? "1", 10) || 1,
  );
  const requestPage = Math.max(
    1,
    Number.parseInt(query.get("requestPage") ?? "1", 10) || 1,
  );
  const statusParam = query.get("status");
  const status: OrganizerRequestStatus | undefined =
    statusParam === "pending" ||
    statusParam === "accepted" ||
    statusParam === "rejected"
      ? statusParam
      : undefined;

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [userPages, setUserPages] = useState(0);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [usersRevision, setUsersRevision] = useState(0);
  const [roles, setRoles] = useState<Role[]>([]);
  const [userFeedback, setUserFeedback] = useState("");
  const [userError, setUserError] = useState("");
  const [busyUser, setBusyUser] = useState<number | null>(null);
  const [roleDraft, setRoleDraft] = useState<Record<number, UserRole>>({});
  const [userToDeactivate, setUserToDeactivate] = useState<AdminUser | null>(
    null,
  );
  const [deactivationError, setDeactivationError] = useState("");

  const [requests, setRequests] = useState<{
    key: string;
    value: PaginatedResponse<OrganizerRequest>;
  } | null>(null);
  const [requestError, setRequestError] = useState("");
  const [busyRequest, setBusyRequest] = useState<number | null>(null);
  const requestsKey = `${status ?? "all"}:${requestPage}`;

  useEffect(() => {
    const controller = new AbortController();
    void listRoles(controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) setRoles(answer.data);
      },
      () => {
        if (!controller.signal.aborted) setRoles([]);
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void listUsers({ search, page: userPage, limit: 10 }, token).then(
      (answer) => {
        if (controller.signal.aborted) return;
        setUsers(answer.data);
        setUserPages(answer.totalPages);
        setUsersLoaded(true);
        setUserError("");
      },
      (failure) => {
        if (controller.signal.aborted) return;
        setUsersLoaded(true);
        setUserError(
          failure instanceof ApiError
            ? failure.message
            : "No se pudieron cargar los usuarios.",
        );
      },
    );
    return () => controller.abort();
  }, [search, userPage, token, usersRevision]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void listOrganizerRequests(
      { status, page: requestPage, limit: 5 },
      token,
      controller.signal,
    ).then(
      (answer) => {
        if (!controller.signal.aborted) {
          setRequests({ key: requestsKey, value: answer });
          setRequestError("");
        }
      },
      (failure) => {
        if (!controller.signal.aborted)
          setRequestError(
            failure instanceof ApiError
              ? failure.message
              : "No se pudieron cargar las solicitudes.",
          );
      },
    );
    return () => controller.abort();
  }, [requestsKey, status, requestPage, token, usersRevision]);

  function changeRole(user: AdminUser, role: UserRole) {
    setRoleDraft((current) => ({ ...current, [user.idUsuario]: role }));
    setUserFeedback("");
  }

  async function saveRole(user: AdminUser) {
    if (!token || busyUser !== null) return;
    const role = roleDraft[user.idUsuario];
    if (!role || role === user.role) return;
    setBusyUser(user.idUsuario);
    setUserError("");
    try {
      await assignUserRole(user.idUsuario, role, token);
      setUsers((current) =>
        current.map((item) =>
          item.idUsuario === user.idUsuario ? { ...item, role } : item,
        ),
      );
      setUserFeedback(
        `Rol de ${user.nombre} actualizado a ${roleLabels[role]}.`,
      );
    } catch (failure) {
      setUserError(
        failure instanceof ApiError
          ? failure.message
          : "No se pudo asignar el rol.",
      );
    } finally {
      setBusyUser(null);
    }
  }

  async function confirmDeactivation() {
    if (!token || !userToDeactivate || busyUser !== null) return;
    const { idUsuario, nombre } = userToDeactivate;
    setBusyUser(idUsuario);
    setDeactivationError("");
    setUserFeedback("");
    try {
      await deactivateUser(idUsuario, token);
      setUserToDeactivate(null);
      setUsers((current) =>
        current.filter((item) => item.idUsuario !== idUsuario),
      );
      setUserFeedback(`${nombre} quedó dado de baja.`);
      if (userPage > 1 && users.length === 1) {
        setQuery(
          (previous) => {
            const params = new URLSearchParams(previous);
            params.set("userPage", String(userPage - 1));
            return params;
          },
          { replace: true },
        );
      }
      setUsersRevision((revision) => revision + 1);
    } catch (failure) {
      setDeactivationError(
        failure instanceof ApiError
          ? failure.message
          : "No se pudo dar de baja la cuenta.",
      );
    } finally {
      setBusyUser(null);
    }
  }

  async function decide(item: OrganizerRequest, next: "accepted" | "rejected") {
    if (!token || busyRequest !== null) return;
    setBusyRequest(item.id);
    setRequestError("");
    try {
      const answer = await decideOrganizerRequest(item.id, next, token);
      setRequests((current) =>
        current?.key === requestsKey
          ? {
              key: requestsKey,
              value: {
                ...current.value,
                data: current.value.data.map((row) =>
                  row.id === item.id
                    ? { ...row, status: answer.data.status }
                    : row,
                ),
              },
            }
          : current,
      );
      if (next === "accepted") {
        setUsersRevision((revision) => revision + 1);
        notifyRolesChanged();
      }
    } catch (failure) {
      setRequestError(
        failure instanceof ApiError
          ? failure.message
          : "No se pudo guardar la respuesta.",
      );
    } finally {
      setBusyRequest(null);
    }
  }

  const availableRoles: Role[] = roles.length
    ? roles.filter((role) => editableRoles.includes(role.nombre as UserRole))
    : editableRoles.map((nombre, index) => ({ idRol: index, nombre }));
  const roleById = new Map(
    availableRoles.map((role) => [role.idRol, role.nombre] as const),
  );
  const shownRequests = requests?.key === requestsKey ? requests.value : null;

  return (
    <main className="app-shell list-page">
      <header className="list-page-header">
        <div>
          <p className="eyebrow">Administración</p>
          <h1>Panel de administrador</h1>
          <p>
            Gestioná las cuentas y respondé las solicitudes para ser
            organizador.
          </p>
        </div>
      </header>

      <section className="form-card" aria-labelledby="admin-users-title">
        <h2 id="admin-users-title">Usuarios y roles</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const next = searchInput.trim();
            setSearch(next);
            const params = new URLSearchParams(query);
            if (next) params.set("search", next);
            else params.delete("search");
            params.delete("userPage");
            setQuery(params, { replace: true });
          }}
        >
          <div className="form-field">
            <label htmlFor="admin-user-search">Buscar usuario</label>
            <input
              id="admin-user-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Nombre o id del usuario"
            />
            <p className="field-hint">Buscá por nombre o por el id numérico.</p>
          </div>
          <div className="form-actions">
            <button className="primary-button" type="submit" disabled={!token}>
              Buscar
            </button>
          </div>
        </form>
        {userFeedback && (
          <p className="feedback-message feedback-success" role="status">
            {userFeedback}
          </p>
        )}
        {userError && (
          <p className="feedback-message feedback-error" role="alert">
            {userError}
          </p>
        )}
        {!usersLoaded && <p role="status">Cargando usuarios…</p>}
        {usersLoaded && users.length === 0 && (
          <p>No se encontraron usuarios.</p>
        )}
        {users.length > 0 && (
          <div className="resource-list">
            {users.map((user) => {
              const currentRole = user.role ?? roleById.get(user.idRol) ?? "";
              const chosen = roleDraft[user.idUsuario] ?? currentRole;
              return (
                <article className="resource-card" key={user.idUsuario}>
                  <h3>{user.nombre}</h3>
                  <p>
                    {user.email} · ID {user.idUsuario}
                  </p>
                  <div className="form-field">
                    <label htmlFor={`role-${user.idUsuario}`}>Rol</label>
                    <select
                      id={`role-${user.idUsuario}`}
                      value={chosen}
                      onChange={(event) =>
                        changeRole(user, event.target.value as UserRole)
                      }
                    >
                      {availableRoles.map((role) => (
                        <option key={role.nombre} value={role.nombre}>
                          {roleLabels[role.nombre] ?? role.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="detail-actions">
                    <button
                      className="primary-button"
                      type="button"
                      disabled={busyUser !== null || chosen === currentRole}
                      onClick={() => void saveRole(user)}
                    >
                      Guardar rol
                    </button>
                    {(currentRole === "participante" ||
                      currentRole === "organizador") && (
                      <button
                        className="danger-button"
                        type="button"
                        disabled={busyUser !== null}
                        onClick={() => {
                          setDeactivationError("");
                          setUserToDeactivate(user);
                        }}
                        aria-label={`Dar de baja a ${user.nombre}`}
                      >
                        Dar de baja
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <AccountPagination
          page={userPage}
          totalPages={userPages}
          disabled={busyUser !== null}
          onPage={(next) =>
            setQuery({ ...Object.fromEntries(query), userPage: String(next) })
          }
        />
      </section>

      {userToDeactivate && (
        <MatchActionDialog
          title={`¿Dar de baja a ${userToDeactivate.nombre}?`}
          description={`La cuenta ${userToDeactivate.email} perderá el acceso. Sus inscripciones y resultados quedarán guardados.`}
          onCancel={() => {
            if (busyUser === null) setUserToDeactivate(null);
          }}
        >
          {deactivationError && (
            <p className="feedback-message feedback-error" role="alert">
              {deactivationError}
            </p>
          )}
          <div className="match-result-actions">
            <button
              className="secondary-button"
              type="button"
              disabled={busyUser !== null}
              onClick={() => setUserToDeactivate(null)}
            >
              Cancelar
            </button>
            <button
              className="danger-button"
              type="button"
              disabled={busyUser !== null}
              onClick={() => void confirmDeactivation()}
            >
              {busyUser === null ? "Confirmar baja" : "Dando de baja…"}
            </button>
          </div>
        </MatchActionDialog>
      )}

      <section className="form-card" aria-labelledby="admin-requests-title">
        <h2 id="admin-requests-title">Solicitudes de organizador</h2>
        <div className="hero-actions">
          {(
            [
              ["pending", "Pendientes"],
              ["accepted", "Aceptadas"],
              ["rejected", "Rechazadas"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className="secondary-button"
              type="button"
              aria-current={status === value ? "page" : undefined}
              onClick={() =>
                setQuery({
                  ...Object.fromEntries(query),
                  status: value,
                  requestPage: "1",
                })
              }
            >
              {label}
            </button>
          ))}
          <button
            className="secondary-button"
            type="button"
            aria-current={status === undefined ? "page" : undefined}
            onClick={() => {
              const params = new URLSearchParams(query);
              params.delete("status");
              params.set("requestPage", "1");
              setQuery(params);
            }}
          >
            Todas
          </button>
        </div>
        {requestError && (
          <p className="feedback-message feedback-error" role="alert">
            {requestError}
          </p>
        )}
        {!shownRequests && !requestError && (
          <p role="status">Cargando solicitudes…</p>
        )}
        {shownRequests?.data.length === 0 && (
          <p>No hay solicitudes en esta vista.</p>
        )}
        {shownRequests && shownRequests.data.length > 0 && (
          <div className="resource-list">
            {shownRequests.data.map((item) => (
              <article className="resource-card" key={item.id}>
                <h3>
                  {item.userName} <small>(ID {item.userId})</small>
                </h3>
                <p>{item.userEmail}</p>
                <blockquote>{item.message}</blockquote>
                <p role="status">{requestStatusText[item.status]}</p>
                {item.status === "pending" && (
                  <div className="detail-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={busyRequest !== null}
                      onClick={() => void decide(item, "rejected")}
                    >
                      Rechazar
                    </button>
                    <button
                      className="primary-button"
                      type="button"
                      disabled={busyRequest !== null}
                      onClick={() => void decide(item, "accepted")}
                    >
                      Aceptar
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <AccountPagination
          page={requestPage}
          totalPages={shownRequests?.pagination.totalPages ?? 0}
          onPage={(next) =>
            setQuery({
              ...Object.fromEntries(query),
              requestPage: String(next),
            })
          }
        />
      </section>
    </main>
  );
}
