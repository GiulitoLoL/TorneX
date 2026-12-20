import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import {
  DEFAULT_FREE_FOR_ALL_WIN_METHOD,
  FREE_FOR_ALL_WIN_METHOD_LABELS,
  type FreeForAllWinMethod,
} from "../../../shared/free-for-all.ts";
import {
  getGroupsPlayoffCapacity,
  getMaxSwissRounds,
  MIN_GROUP_COUNT,
  MIN_KNOCKOUT_SLOTS,
  MIN_SWISS_ROUNDS,
  MIN_TOURNAMENT_PARTICIPANTS,
} from "../../../shared/tournament-format-rules.ts";

import { ApiError } from "../api/client";
import {
  deleteTournament,
  downloadTournamentReport,
  getTournament,
  updateTournament,
  updateTournamentStatus,
} from "../api/tournaments.api";
import {
  getCompetitionManagerToken,
  useAuthSession,
} from "../auth/auth-session";
import IndividualRegistrationsPanel from "../components/IndividualRegistrationsPanel";
import FreeForAllWinMethodField from "../components/FreeForAllWinMethodField";
import ResourceListSkeleton from "../components/ResourceListSkeleton";
import TournamentArchiveAction from "../components/TournamentArchiveAction";
import TournamentDeadlineAction from "../components/TournamentDeadlineAction";
import { tournamentDeadlinePassed } from "../../../shared/tournament-deadline.ts";
import TournamentDetailHero from "../components/TournamentDetailHero";
import TournamentRegistrationsPanel from "../components/TournamentRegistrationsPanel";
import {
  getGroupsPlayoffConfigurationError,
  getRecommendedSwissRounds,
  getSwissConfigurationError,
  getTournamentFormatParticipantError,
  getTournamentFormatUiRule,
} from "../config/tournament-format-rules";
import { useTournamentDraw } from "../hooks/useTournamentDraw";
import {
  TOURNAMENT_MODALITIES,
  TOURNAMENT_MODALITY_LABELS,
  type Tournament,
  type TournamentModality,
  type TournamentResponse,
  type UpdateTournamentInput,
} from "../types/tournament";

const statusLabels: Record<Tournament["status"], string> = {
  draft: "Borrador",
  open: "Inscripción abierta",
  preparing: "En preparación",
  in_progress: "En curso",
  finished: "Finalizado",
  cancelled: "Cancelado",
};

function tournamentStatusLabel(tournament: Tournament) {
  return tournament.closedForDeadline
    ? "Cerrado sin campeón"
    : statusLabels[tournament.status];
}

interface TournamentFormData {
  name: string;
  description: string;
  modality: TournamentModality;
  maxParticipants: number;
  playoffSpots: number | null;
  groupCount: number | null;
  maxParticipantsPerGroup: number | null;
  swissRounds: number | null;
  freeForAllWinMethod: FreeForAllWinMethod | null;
  isTeamTournament: boolean;
  minTeamMembers: number | null;
  maxTeamMembers: number | null;
  registrationDeadline: string;
  startDate: string;
  endDate: string;
}

type DetailState =
  | { status: "loading"; requestKey: string }
  | { status: "success"; requestKey: string; tournament: Tournament }
  | { status: "error"; requestKey: string; message: string };

type Notice =
  | { type: "success"; message: string }
  | { type: "error"; message: string; details?: string[] }
  | null;

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(date: string) {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

function formatDateTime(date: string) {
  return dateTimeFormatter.format(new Date(date));
}

function toFormData(
  tournament: Tournament,
  prepareLegacyGroupConfiguration = false,
  prepareLegacySwissConfiguration = false,
): TournamentFormData {
  const isLegacyGroupsPlayoff =
    tournament.modality === "groups_playoff" &&
    (tournament.playoffSpots === null ||
      tournament.playoffSpots === undefined ||
      tournament.groupCount === null ||
      tournament.groupCount === undefined ||
      tournament.maxParticipantsPerGroup === null ||
      tournament.maxParticipantsPerGroup === undefined);
  const groupCount =
    prepareLegacyGroupConfiguration && isLegacyGroupsPlayoff
      ? 4
      : (tournament.groupCount ?? null);
  const playoffSpots =
    prepareLegacyGroupConfiguration && isLegacyGroupsPlayoff
      ? 8
      : (tournament.playoffSpots ?? null);
  const maxParticipantsPerGroup =
    prepareLegacyGroupConfiguration && isLegacyGroupsPlayoff
      ? Math.max(3, Math.ceil(tournament.maxParticipants / 4))
      : (tournament.maxParticipantsPerGroup ?? null);
  const maxParticipants =
    prepareLegacyGroupConfiguration &&
    isLegacyGroupsPlayoff &&
    groupCount !== null &&
    maxParticipantsPerGroup !== null
      ? getGroupsPlayoffCapacity(groupCount, maxParticipantsPerGroup)
      : tournament.maxParticipants;
  const swissRounds =
    prepareLegacySwissConfiguration &&
    tournament.modality === "swiss" &&
    (tournament.swissRounds === null || tournament.swissRounds === undefined)
      ? getRecommendedSwissRounds(maxParticipants)
      : (tournament.swissRounds ?? null);

  return {
    name: tournament.name,
    description: tournament.description ?? "",
    modality: tournament.modality,
    maxParticipants,
    playoffSpots,
    groupCount,
    maxParticipantsPerGroup,
    swissRounds,
    freeForAllWinMethod:
      tournament.modality === "free_for_all"
        ? (tournament.freeForAllWinMethod ?? DEFAULT_FREE_FOR_ALL_WIN_METHOD)
        : null,
    isTeamTournament: tournament.isTeamTournament,
    minTeamMembers: tournament.minTeamMembers,
    maxTeamMembers: tournament.maxTeamMembers,
    registrationDeadline: tournament.registrationDeadline,
    startDate: tournament.startDate,
    endDate: tournament.endDate,
  };
}

function validateDates(form: TournamentFormData) {
  if (form.registrationDeadline > form.startDate) {
    return "La fecha límite de inscripción no puede ser posterior al inicio.";
  }

  if (form.startDate > form.endDate) {
    return "La fecha de finalización no puede ser anterior al inicio.";
  }

  return null;
}

function validateParticipation(form: TournamentFormData) {
  if (!form.isTeamTournament) {
    return null;
  }

  if (form.minTeamMembers === null || form.maxTeamMembers === null) {
    return "Debés indicar el mínimo y el máximo de integrantes por equipo.";
  }

  if (form.minTeamMembers < 2 || form.maxTeamMembers < 2) {
    return "Los equipos deben admitir al menos 2 integrantes.";
  }

  if (form.maxTeamMembers < form.minTeamMembers) {
    return "El máximo de integrantes no puede ser menor que el mínimo.";
  }

  return null;
}

function validateFormat(form: TournamentFormData) {
  const participantError = getTournamentFormatParticipantError(
    form.modality,
    form.maxParticipants,
  );

  if (participantError) {
    return participantError;
  }

  if (form.modality === "free_for_all" && !form.freeForAllWinMethod) {
    return "Elegí el método de victoria de Free-for-All.";
  }
  if (form.modality === "swiss") {
    if (form.swissRounds === null) {
      return "Debés indicar la cantidad de rondas del torneo Suizo.";
    }

    return getSwissConfigurationError({
      maxParticipants: form.maxParticipants,
      swissRounds: form.swissRounds,
    });
  }

  if (form.modality !== "groups_playoff") {
    return null;
  }

  if (
    form.playoffSpots === null ||
    form.groupCount === null ||
    form.maxParticipantsPerGroup === null
  ) {
    return "Debés completar la configuración de grupos y playoff.";
  }

  return getGroupsPlayoffConfigurationError({
    playoffSpots: form.playoffSpots,
    groupCount: form.groupCount,
    maxParticipantsPerGroup: form.maxParticipantsPerGroup,
  });
}

function formatTeamMemberLimits(tournament: Tournament) {
  const { minTeamMembers, maxTeamMembers } = tournament;

  if (minTeamMembers === null || maxTeamMembers === null) {
    return "Sin límites definidos";
  }

  if (minTeamMembers === maxTeamMembers) {
    return `${minTeamMembers} integrantes`;
  }

  return `De ${minTeamMembers} a ${maxTeamMembers} integrantes`;
}

function getQualifiersPerGroup(tournament: Tournament) {
  const { playoffSpots, groupCount } = tournament;

  if (
    playoffSpots === null ||
    playoffSpots === undefined ||
    groupCount === null ||
    groupCount === undefined ||
    groupCount < MIN_GROUP_COUNT ||
    playoffSpots % groupCount !== 0
  ) {
    return null;
  }

  return playoffSpots / groupCount;
}

function getRequestErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.message;
  }

  if (error instanceof TypeError) {
    return "No pudimos conectarnos con el servidor.";
  }

  return "No se pudo obtener el torneo.";
}

export default function TournamentDetailPage() {
  const { session } = useAuthSession();
  const isAdministrator =
    session.status === "signedIn" && session.user.role === "administrador";
  const viewToken = getCompetitionManagerToken(session);
  const isCheckingSession = session.status === "checking";
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const tournamentId = Number(id);
  const hasValidId = Number.isInteger(tournamentId) && tournamentId > 0;
  const requestKey = id;
  const [result, setResult] = useState<DetailState>({
    status: "loading",
    requestKey,
  });
  const [form, setForm] = useState<TournamentFormData | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<
    "open" | "preparing" | "in_progress" | null
  >(null);
  const [isExporting, setIsExporting] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const state: DetailState =
    result.requestKey === requestKey
      ? result
      : { status: "loading", requestKey };

  const token =
    state.status === "success" &&
    !state.tournament.isArchived &&
    !state.tournament.viewerIsParticipating &&
    session.status === "signedIn" &&
    (session.user.role === "administrador" ||
      (session.user.role === "organizador" &&
        state.tournament.organizerAccountId === session.user.idUsuario))
      ? viewToken
      : undefined;
  const participatingAdministrator =
    isAdministrator &&
    state.status === "success" &&
    state.tournament.viewerIsParticipating === true;
  const reportToken = participatingAdministrator ? viewToken : token;

  const hasDraw =
    state.status === "success" &&
    !state.tournament.isArchived &&
    state.tournament.status !== "draft" &&
    state.tournament.status !== "open";
  const preparesDraw =
    state.status === "success" &&
    [
      "single_elimination",
      "gauntlet",
      "swiss",
      "league",
      "groups_playoff",
    ].includes(state.tournament.modality);
  const { state: drawState } = useTournamentDraw(
    hasDraw ? tournamentId : undefined,
    viewToken,
  );
  const draw = drawState.status === "success" ? drawState.draw : null;

  useEffect(() => {
    if (!hasValidId || isCheckingSession) {
      return;
    }

    let active = true;

    void getTournament(tournamentId, viewToken)
      .then((response) => {
        if (!active) {
          return;
        }

        setResult({
          status: "success",
          requestKey,
          tournament: response.data,
        });
        setForm(toFormData(response.data));
        if (response.data.viewerIsParticipating) {
          setIsEditing(false);
          setShowDeleteConfirmation(false);
        }
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        setResult({
          status: "error",
          requestKey,
          message: getRequestErrorMessage(error),
        });
      });

    return () => {
      active = false;
    };
  }, [hasValidId, isCheckingSession, requestKey, viewToken, tournamentId]);

  function updateField<Key extends keyof TournamentFormData>(
    field: Key,
    value: TournamentFormData[Key],
  ) {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    setNotice(null);
  }

  function updateParticipationType(isTeamTournament: boolean) {
    setForm((current) => {
      if (!current) {
        return current;
      }

      return isTeamTournament
        ? {
            ...current,
            isTeamTournament: true,
            minTeamMembers: current.minTeamMembers ?? 2,
            maxTeamMembers: current.maxTeamMembers ?? 2,
          }
        : {
            ...current,
            isTeamTournament: false,
            minTeamMembers: null,
            maxTeamMembers: null,
          };
    });
    setNotice(null);
  }

  function updateModality(modality: TournamentModality) {
    const rule = getTournamentFormatUiRule(modality);

    setForm((current) => {
      if (!current) {
        return current;
      }

      const playoffSpots = current.playoffSpots ?? 8;
      const groupCount = current.groupCount ?? 4;
      const maxParticipantsPerGroup =
        current.maxParticipantsPerGroup ??
        Math.max(3, Math.floor(playoffSpots / groupCount) + 1);
      const maxParticipants =
        modality === "groups_playoff"
          ? getGroupsPlayoffCapacity(groupCount, maxParticipantsPerGroup)
          : Math.max(current.maxParticipants, rule.minParticipants);

      return {
        ...current,
        modality,
        maxParticipants,
        playoffSpots,
        groupCount,
        maxParticipantsPerGroup,
        swissRounds:
          modality === "swiss"
            ? (current.swissRounds ??
              getRecommendedSwissRounds(maxParticipants))
            : current.swissRounds,
      };
    });
    setNotice(null);
  }

  function updateGroupConfiguration(
    field: "playoffSpots" | "groupCount" | "maxParticipantsPerGroup",
    value: number | null,
  ) {
    setForm((current) => {
      if (!current) {
        return current;
      }

      const next = { ...current, [field]: value };
      const maxParticipants =
        next.groupCount !== null && next.maxParticipantsPerGroup !== null
          ? getGroupsPlayoffCapacity(
              next.groupCount,
              next.maxParticipantsPerGroup,
            )
          : next.maxParticipants;

      return { ...next, maxParticipants };
    });
    setNotice(null);
  }

  function startEditing(tournament: Tournament) {
    setForm(
      toFormData(
        tournament,
        tournament.status === "draft",
        tournament.status === "draft" || tournament.status === "open",
      ),
    );
    setNotice(null);
    setShowDeleteConfirmation(false);
    setIsEditing(true);
  }

  function cancelEditing(tournament: Tournament) {
    setForm(toFormData(tournament));
    setNotice(null);
    setIsEditing(false);
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!token || !form || state.status !== "success") {
      return;
    }

    const dateError = validateDates(form);

    if (dateError) {
      setNotice({ type: "error", message: dateError });
      return;
    }

    const participationError =
      state.tournament.status === "draft" ? validateParticipation(form) : null;

    if (participationError) {
      setNotice({ type: "error", message: participationError });
      return;
    }

    const hasUnsetLegacyFormatConfiguration =
      (form.modality === "groups_playoff" &&
        form.playoffSpots === null &&
        form.groupCount === null &&
        form.maxParticipantsPerGroup === null) ||
      (form.modality === "swiss" && form.swissRounds === null);
    const shouldValidateFormat =
      state.tournament.status === "draft" ||
      state.tournament.status === "open" ||
      !hasUnsetLegacyFormatConfiguration;
    const formatError = shouldValidateFormat ? validateFormat(form) : null;

    if (formatError) {
      setNotice({ type: "error", message: formatError });
      return;
    }

    const { freeForAllWinMethod, ...commonForm } = form;
    const payload: UpdateTournamentInput = {
      ...commonForm,
      name: form.name.trim(),
      description: form.description.trim() || null,
      playoffSpots:
        form.modality === "groups_playoff" ? form.playoffSpots : null,
      groupCount: form.modality === "groups_playoff" ? form.groupCount : null,
      maxParticipantsPerGroup:
        form.modality === "groups_playoff"
          ? form.maxParticipantsPerGroup
          : null,
      swissRounds: form.modality === "swiss" ? form.swissRounds : null,
      ...(form.modality === "free_for_all" ? { freeForAllWinMethod } : {}),
    };

    setIsSaving(true);
    setNotice(null);

    try {
      const response = await updateTournament(tournamentId, payload, token);
      setResult({
        status: "success",
        requestKey,
        tournament: response.data,
      });
      setForm(toFormData(response.data));
      setIsEditing(false);
      setNotice({ type: "success", message: response.message });
    } catch (error) {
      if (error instanceof ApiError) {
        setNotice({
          type: "error",
          message: error.message,
          details: error.details?.map((detail) => detail.message),
        });
      } else {
        setNotice({
          type: "error",
          message:
            error instanceof TypeError
              ? "No pudimos conectarnos con el servidor."
              : "No se pudo actualizar el torneo.",
        });
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!token) return;

    setIsDeleting(true);
    setNotice(null);

    try {
      const response = await deleteTournament(tournamentId, token);
      navigate("/tournaments", {
        replace: true,
        state: { feedback: response.message },
      });
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof ApiError
            ? error.message
            : "No se pudo eliminar el torneo.",
      });
      setShowDeleteConfirmation(false);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleStatusChange(
    nextStatus: "open" | "preparing" | "in_progress",
  ) {
    if (!token || state.status !== "success" || pendingStatus) {
      return;
    }

    setPendingStatus(nextStatus);
    setNotice(null);

    try {
      const response = await updateTournamentStatus(
        tournamentId,
        nextStatus,
        token,
      );
      if (nextStatus === "preparing") {
        navigate(`/tournaments/${tournamentId}/matches`);
        return;
      }
      setResult({
        status: "success",
        requestKey,
        tournament: response.data,
      });
      setForm(toFormData(response.data));
      setShowDeleteConfirmation(false);
      setNotice({
        type: "success",
        message:
          nextStatus === "in_progress"
            ? "Torneo iniciado y sorteo guardado."
            : response.message,
      });
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof ApiError
            ? error.message
            : nextStatus === "open"
              ? "No se pudieron abrir las inscripciones."
              : nextStatus === "preparing"
                ? "No se pudo preparar el torneo."
                : "No se pudo iniciar el torneo.",
      });
    } finally {
      setPendingStatus(null);
    }
  }

  function handleTournamentChange(response: TournamentResponse) {
    const organizerName =
      state.status === "success" ? state.tournament.organizerName : undefined;
    setResult({
      status: "success",
      requestKey,
      tournament: { ...response.data, organizerName },
    });
    setForm(toFormData(response.data));
    setNotice({ type: "success", message: response.message });
  }

  const handleViewerParticipation = useCallback(
    (registered: boolean) => {
      if (!isAdministrator) return;
      if (registered) {
        setIsEditing(false);
        setShowDeleteConfirmation(false);
      }
      setResult((current) =>
        current.status === "success" &&
        current.requestKey === requestKey &&
        current.tournament.viewerIsParticipating !== registered
          ? {
              ...current,
              tournament: {
                ...current.tournament,
                viewerIsParticipating: registered,
              },
            }
          : current,
      );
    },
    [isAdministrator, requestKey],
  );

  async function handleReportDownload() {
    if (!reportToken || state.status !== "success") {
      return;
    }

    setIsExporting(true);
    setNotice(null);

    try {
      const report = await downloadTournamentReport(tournamentId, reportToken);
      const url = URL.createObjectURL(report);
      const link = document.createElement("a");
      const date = new Date().toISOString().slice(0, 10);

      link.href = url;
      link.download = `reporte-torneo-${tournamentId}-${date}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice({
        type: "success",
        message: "Reporte descargado correctamente",
      });
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof ApiError
            ? error.message
            : "No se pudo descargar el reporte.",
      });
    } finally {
      setIsExporting(false);
    }
  }

  const isGroupsPlayoff = form?.modality === "groups_playoff";
  const isSwiss = form?.modality === "swiss";
  const maxSwissRounds = form
    ? Math.max(MIN_SWISS_ROUNDS, getMaxSwissRounds(form.maxParticipants))
    : MIN_SWISS_ROUNDS;
  const editableQualifiersPerGroup =
    isGroupsPlayoff &&
    form.playoffSpots !== null &&
    form.groupCount !== null &&
    form.groupCount >= MIN_GROUP_COUNT &&
    form.playoffSpots % form.groupCount === 0
      ? form.playoffSpots / form.groupCount
      : null;
  const groupConfigurationError =
    isGroupsPlayoff &&
    form.playoffSpots !== null &&
    form.groupCount !== null &&
    form.maxParticipantsPerGroup !== null
      ? getGroupsPlayoffConfigurationError({
          playoffSpots: form.playoffSpots,
          groupCount: form.groupCount,
          maxParticipantsPerGroup: form.maxParticipantsPerGroup,
        })
      : isGroupsPlayoff
        ? "Debés completar la configuración de grupos y playoff."
        : null;

  if (!hasValidId) {
    return (
      <main className="app-shell detail-page">
        <Link className="back-link" to="/tournaments">
          Torneos
        </Link>
        <div className="feedback-message feedback-error" role="alert">
          El identificador del torneo no es válido.
        </div>
      </main>
    );
  }

  if (state.status === "success" && state.tournament.isArchived) {
    const { tournament } = state;
    const archive = tournament.archiveRecord;
    return (
      <main className="app-shell detail-page">
        <Link
          className="back-link"
          to={isAdministrator ? "/tournaments/archived" : "/tournaments"}
        >
          {isAdministrator ? "Torneos retirados" : "Torneos"}
        </Link>
        {isAdministrator && viewToken ? (
          <section className="detail-card">
            <h1>{tournament.name}</h1>
            <p>Torneo retirado</p>
            {notice?.type === "success" && (
              <p className="feedback-message feedback-success" role="status">
                {notice.message}
              </p>
            )}
            <dl className="detail-grid">
              <div>
                <dt>Estado antes del retiro</dt>
                <dd>{tournamentStatusLabel(tournament)}</dd>
              </div>
              {archive && (
                <>
                  <div>
                    <dt>Fecha del retiro</dt>
                    <dd>{formatDateTime(archive.archivedAt)}</dd>
                  </div>
                  <div>
                    <dt>Motivo</dt>
                    <dd className="archive-reason">{archive.reason}</dd>
                  </div>
                  <div>
                    <dt>Retirado por</dt>
                    <dd>Administrador #{archive.administratorId}</dd>
                  </div>
                </>
              )}
            </dl>
            {!participatingAdministrator ? (
              <div className="detail-actions tournament-management-actions">
                <TournamentArchiveAction
                  tournament={tournament}
                  token={viewToken}
                  onUpdated={handleTournamentChange}
                />
              </div>
            ) : (
              <p>
                Participaste en este torneo. Otro administrador puede
                restaurarlo.
              </p>
            )}
          </section>
        ) : (
          <p className="feedback-message feedback-error" role="alert">
            Torneo no encontrado.
          </p>
        )}
      </main>
    );
  }

  return (
    <main className="app-shell detail-page">
      <Link className="back-link" to="/tournaments">
        Torneos
      </Link>

      {state.status === "loading" && (
        <section className="detail-card">
          <ResourceListSkeleton label="Cargando torneo…" items={2} />
        </section>
      )}

      {state.status === "error" && (
        <section className="detail-card">
          <div className="feedback-message feedback-error" role="alert">
            {state.message}
          </div>
        </section>
      )}

      {state.status === "success" && form && (
        <>
          {isEditing ? (
            <header className="detail-header">
              <div>
                <span className="eyebrow">Torneo #{state.tournament.id}</span>
                <h1>{state.tournament.name}</h1>
                <span
                  className={`status-badge status-${state.tournament.status}`}
                >
                  {tournamentStatusLabel(state.tournament)}
                </span>
              </div>
            </header>
          ) : (
            <TournamentDetailHero
              tournament={state.tournament}
              statusLabel={tournamentStatusLabel(state.tournament)}
              preview={
                !hasDraw
                  ? preparesDraw
                    ? "El sorteo se realiza al cerrar las inscripciones."
                    : "El sorteo se realiza al iniciar el torneo."
                  : drawState.status === "loading"
                    ? "Cargando partidas…"
                    : drawState.status === "error"
                      ? "No se pudo cargar la vista previa."
                      : (draw ?? "Este torneo no tiene un sorteo guardado.")
              }
            />
          )}

          {participatingAdministrator && !isEditing && (
            <div className="detail-rule-note">
              Estás inscrito en este torneo. Otro administrador u organizador a
              cargo debe gestionarlo.
              <button
                className="secondary-button"
                type="button"
                onClick={() => void handleReportDownload()}
                disabled={isExporting}
              >
                {isExporting ? "Generando…" : "Exportar reporte"}
              </button>
            </div>
          )}
          {isAdministrator &&
            !participatingAdministrator &&
            !isEditing &&
            state.tournament.status === "open" && (
              <p className="detail-rule-note">
                Si te inscribís como jugador o integrás un plantel, la gestión
                de este torneo quedará a cargo de otra cuenta habilitada.
              </p>
            )}

          {token &&
            !isEditing &&
            tournamentDeadlinePassed(state.tournament) && (
              <TournamentDeadlineAction
                key={state.tournament.id}
                tournament={state.tournament}
                token={token}
                onUpdated={handleTournamentChange}
              />
            )}

          {token && !isEditing && (
            <div className="detail-actions tournament-management-actions">
              {state.tournament.status === "open" && (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() =>
                    void handleStatusChange(
                      preparesDraw ? "preparing" : "in_progress",
                    )
                  }
                  disabled={pendingStatus !== null}
                  aria-describedby="tournament-start-note"
                >
                  {pendingStatus
                    ? "Sorteando…"
                    : preparesDraw
                      ? "Cerrar inscripciones y sortear"
                      : "Iniciar torneo y sortear"}
                </button>
              )}
              {state.tournament.status === "preparing" && (
                <Link
                  className="primary-link"
                  to={`/tournaments/${tournamentId}/matches`}
                >
                  {state.tournament.modality === "gauntlet"
                    ? "Preparar duelo inicial"
                    : state.tournament.modality === "swiss"
                      ? "Preparar primera ronda"
                      : state.tournament.modality === "league"
                        ? "Preparar calendario"
                        : state.tournament.modality === "groups_playoff"
                          ? "Preparar grupos"
                          : "Preparar llave"}
                </Link>
              )}
              <button
                className="secondary-button"
                type="button"
                onClick={() => void handleReportDownload()}
                disabled={isExporting}
              >
                {isExporting ? "Generando…" : "Exportar reporte"}
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => startEditing(state.tournament)}
              >
                Editar torneo
              </button>
              {isAdministrator && pendingStatus === null && (
                <TournamentArchiveAction
                  tournament={state.tournament}
                  token={token}
                  onUpdated={handleTournamentChange}
                />
              )}
              {!isAdministrator && state.tournament.status === "draft" && (
                <button
                  className="danger-button"
                  type="button"
                  onClick={() => setShowDeleteConfirmation(true)}
                >
                  Eliminar torneo
                </button>
              )}
            </div>
          )}

          {token && !isEditing && state.tournament.status === "open" && (
            <p className="detail-rule-note" id="tournament-start-note">
              {preparesDraw
                ? "Al cerrar las inscripciones se guarda el sorteo. Podés ajustar el inicio antes de jugar."
                : "Al iniciar el torneo se cierran las inscripciones y se guarda el sorteo."}
            </p>
          )}

          {notice && (
            <div
              className={`form-feedback feedback-${notice.type}`}
              role={notice.type === "error" ? "alert" : "status"}
            >
              <strong>{notice.message}</strong>
              {notice.type === "error" &&
                notice.details &&
                notice.details.length > 0 && (
                  <ul>
                    {notice.details.map((detail) => (
                      <li key={detail}>{detail}</li>
                    ))}
                  </ul>
                )}
            </div>
          )}

          {showDeleteConfirmation && !isAdministrator && (
            <section
              className="delete-confirmation"
              aria-labelledby="delete-title"
            >
              <div>
                <h2 id="delete-title">¿Eliminar este torneo?</h2>
                <p>
                  Esta acción es definitiva. Solo se permite porque el torneo
                  todavía está en estado borrador.
                </p>
              </div>
              <div className="detail-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setShowDeleteConfirmation(false)}
                  disabled={isDeleting}
                >
                  Cancelar
                </button>
                <button
                  className="danger-button"
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={isDeleting}
                >
                  {isDeleting ? "Eliminando…" : "Sí, eliminar"}
                </button>
              </div>
            </section>
          )}

          {isEditing && (
            <form className="form-card detail-card" onSubmit={handleUpdate}>
              <div className="form-grid">
                <div className="form-field field-full">
                  <label htmlFor="detail-name">Nombre del torneo</label>
                  <input
                    id="detail-name"
                    type="text"
                    minLength={3}
                    maxLength={120}
                    value={form.name}
                    onChange={(event) =>
                      updateField("name", event.target.value)
                    }
                    required
                    disabled={isSaving}
                  />
                </div>

                <div className="form-field field-full">
                  <label htmlFor="detail-description">Descripción</label>
                  <textarea
                    id="detail-description"
                    rows={4}
                    maxLength={2000}
                    value={form.description}
                    onChange={(event) =>
                      updateField("description", event.target.value)
                    }
                    disabled={isSaving}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="detail-modality">Modalidad</label>
                  <select
                    id="detail-modality"
                    value={form.modality}
                    onChange={(event) =>
                      updateModality(event.target.value as TournamentModality)
                    }
                    disabled={isSaving || state.tournament.status !== "draft"}
                  >
                    {TOURNAMENT_MODALITIES.map((modality) => (
                      <option key={modality} value={modality}>
                        {TOURNAMENT_MODALITY_LABELS[modality]}
                      </option>
                    ))}
                  </select>
                </div>

                {isGroupsPlayoff && (
                  <fieldset className="format-configuration field-full">
                    <legend>Configuración de grupos y playoff</legend>
                    <div className="format-configuration-grid">
                      <div className="form-field">
                        <label htmlFor="detail-playoff-spots">
                          Lugares en el playoff
                        </label>
                        <input
                          id="detail-playoff-spots"
                          type="number"
                          min={MIN_KNOCKOUT_SLOTS}
                          step={1}
                          value={form.playoffSpots ?? ""}
                          onChange={(event) =>
                            updateGroupConfiguration(
                              "playoffSpots",
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                            )
                          }
                          required={state.tournament.status === "draft"}
                          disabled={
                            isSaving || state.tournament.status !== "draft"
                          }
                        />
                        <span className="field-hint">
                          Debe ser 2, 4, 8, 16 u otra potencia de dos.
                        </span>
                      </div>

                      <div className="form-field">
                        <label htmlFor="detail-group-count">
                          Cantidad de grupos
                        </label>
                        <input
                          id="detail-group-count"
                          type="number"
                          min={MIN_GROUP_COUNT}
                          max={form.playoffSpots ?? undefined}
                          step={1}
                          value={form.groupCount ?? ""}
                          onChange={(event) =>
                            updateGroupConfiguration(
                              "groupCount",
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                            )
                          }
                          required={state.tournament.status === "draft"}
                          disabled={
                            isSaving || state.tournament.status !== "draft"
                          }
                        />
                        <span className="field-hint">
                          Debe dividir exactamente los lugares del playoff.
                        </span>
                      </div>

                      <div className="form-field">
                        <label htmlFor="detail-max-participants-per-group">
                          Máximo de participantes por grupo
                        </label>
                        <input
                          id="detail-max-participants-per-group"
                          type="number"
                          min={(editableQualifiersPerGroup ?? 1) + 1}
                          step={1}
                          value={form.maxParticipantsPerGroup ?? ""}
                          onChange={(event) =>
                            updateGroupConfiguration(
                              "maxParticipantsPerGroup",
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                            )
                          }
                          required={state.tournament.status === "draft"}
                          disabled={
                            isSaving || state.tournament.status !== "draft"
                          }
                        />
                        <span className="field-hint">
                          El coordinador decide el límite de cada grupo.
                        </span>
                      </div>
                    </div>

                    <div
                      className={`format-configuration-summary${
                        groupConfigurationError ? " summary-warning" : ""
                      }`}
                      role="status"
                      aria-label="Resumen de grupos y playoff"
                      aria-live="polite"
                    >
                      {groupConfigurationError ? (
                        groupConfigurationError
                      ) : (
                        <>
                          Clasifican{" "}
                          <strong>{editableQualifiersPerGroup}</strong> por
                          grupo · Cupo máximo total:{" "}
                          <strong>{form.maxParticipants}</strong>
                        </>
                      )}
                    </div>
                  </fieldset>
                )}

                {form.modality === "free_for_all" && (
                  <FreeForAllWinMethodField
                    value={form.freeForAllWinMethod}
                    onChange={(method) =>
                      updateField("freeForAllWinMethod", method)
                    }
                    disabled={
                      isSaving ||
                      !["draft", "open"].includes(state.tournament.status)
                    }
                  />
                )}

                {isSwiss && (
                  <fieldset className="format-configuration field-full">
                    <legend>Configuración del sistema Suizo</legend>
                    <div className="format-configuration-grid">
                      <div className="form-field">
                        <label htmlFor="detail-swiss-rounds">
                          Cantidad de rondas
                        </label>
                        <input
                          id="detail-swiss-rounds"
                          type="number"
                          min={MIN_SWISS_ROUNDS}
                          max={maxSwissRounds}
                          step={1}
                          value={form.swissRounds ?? ""}
                          onChange={(event) =>
                            updateField(
                              "swissRounds",
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                            )
                          }
                          required={
                            state.tournament.status === "draft" ||
                            state.tournament.status === "open"
                          }
                          disabled={
                            isSaving ||
                            !["draft", "open"].includes(state.tournament.status)
                          }
                        />
                        <span className="field-hint">
                          Recomendación para {form.maxParticipants}{" "}
                          participantes:{" "}
                          {getRecommendedSwissRounds(form.maxParticipants)}
                          {` `}
                          rondas.
                        </span>
                      </div>
                    </div>

                    <div
                      className={`format-configuration-summary${
                        form.swissRounds === null ||
                        getSwissConfigurationError({
                          maxParticipants: form.maxParticipants,
                          swissRounds: form.swissRounds,
                        })
                          ? " summary-warning"
                          : ""
                      }`}
                      role="status"
                      aria-label="Resumen del formato Suizo"
                      aria-live="polite"
                    >
                      {form.swissRounds === null
                        ? "Debés indicar la cantidad de rondas del torneo Suizo."
                        : (getSwissConfigurationError({
                            maxParticipants: form.maxParticipants,
                            swissRounds: form.swissRounds,
                          }) ??
                          `Máximo sin repetir rivales: ${maxSwissRounds} rondas.`)}
                    </div>
                  </fieldset>
                )}

                <fieldset className="form-field participation-field field-full">
                  <legend>Tipo de participación</legend>
                  <div className="participation-options">
                    <label className="participation-option">
                      <input
                        type="radio"
                        name="detailParticipationType"
                        value="individual"
                        aria-label="Individual"
                        checked={!form.isTeamTournament}
                        onChange={() => updateParticipationType(false)}
                        disabled={
                          isSaving || state.tournament.status !== "draft"
                        }
                      />
                      <span>
                        <strong>Individual</strong>
                        <small>
                          Cada inscripción representa a una persona.
                        </small>
                      </span>
                    </label>
                    <label className="participation-option">
                      <input
                        type="radio"
                        name="detailParticipationType"
                        value="team"
                        aria-label="Por equipos"
                        checked={form.isTeamTournament}
                        onChange={() => updateParticipationType(true)}
                        disabled={
                          isSaving || state.tournament.status !== "draft"
                        }
                      />
                      <span>
                        <strong>Por equipos</strong>
                        <small>Cada inscripción representa a un equipo.</small>
                      </span>
                    </label>
                  </div>
                  {state.tournament.status !== "draft" && (
                    <span className="field-hint">
                      Esta configuración quedó bloqueada al abrir las
                      inscripciones.
                    </span>
                  )}
                </fieldset>

                <div className="form-field">
                  <label htmlFor="detail-max-participants">
                    {form.isTeamTournament
                      ? "Cupo máximo de equipos"
                      : "Cupo máximo de personas"}
                  </label>
                  <input
                    id="detail-max-participants"
                    type="number"
                    min={MIN_TOURNAMENT_PARTICIPANTS}
                    step={1}
                    value={form.maxParticipants}
                    onChange={(event) =>
                      updateField("maxParticipants", Number(event.target.value))
                    }
                    required
                    readOnly={isGroupsPlayoff}
                    disabled={isSaving || state.tournament.status !== "draft"}
                  />
                  {isGroupsPlayoff && (
                    <span className="field-hint">
                      Se calcula automáticamente con la cantidad de grupos y su
                      límite.
                    </span>
                  )}
                </div>

                {form.isTeamTournament && (
                  <>
                    <div className="form-field">
                      <label htmlFor="detail-min-team-members">
                        Mínimo de integrantes por equipo
                      </label>
                      <input
                        id="detail-min-team-members"
                        type="number"
                        min={2}
                        step={1}
                        value={form.minTeamMembers ?? ""}
                        onChange={(event) =>
                          updateField(
                            "minTeamMembers",
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                          )
                        }
                        required={state.tournament.status === "draft"}
                        disabled={
                          isSaving || state.tournament.status !== "draft"
                        }
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="detail-max-team-members">
                        Máximo de integrantes por equipo
                      </label>
                      <input
                        id="detail-max-team-members"
                        type="number"
                        min={2}
                        step={1}
                        value={form.maxTeamMembers ?? ""}
                        onChange={(event) =>
                          updateField(
                            "maxTeamMembers",
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                          )
                        }
                        required={state.tournament.status === "draft"}
                        disabled={
                          isSaving || state.tournament.status !== "draft"
                        }
                      />
                    </div>
                  </>
                )}

                <div className="form-field">
                  <label htmlFor="detail-registration-deadline">
                    Cierre de inscripción
                  </label>
                  <input
                    id="detail-registration-deadline"
                    type="date"
                    value={form.registrationDeadline}
                    onChange={(event) =>
                      updateField("registrationDeadline", event.target.value)
                    }
                    required
                    disabled={isSaving}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="detail-start-date">Fecha de inicio</label>
                  <input
                    id="detail-start-date"
                    type="date"
                    value={form.startDate}
                    onChange={(event) =>
                      updateField("startDate", event.target.value)
                    }
                    required
                    disabled={isSaving}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="detail-end-date">Fecha de finalización</label>
                  <input
                    id="detail-end-date"
                    type="date"
                    value={form.endDate}
                    onChange={(event) =>
                      updateField("endDate", event.target.value)
                    }
                    required
                    disabled={isSaving}
                  />
                </div>
              </div>

              <div className="form-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => cancelEditing(state.tournament)}
                  disabled={isSaving}
                >
                  Cancelar
                </button>
                <button
                  className="primary-button"
                  type="submit"
                  disabled={isSaving}
                >
                  {isSaving ? "Guardando…" : "Guardar cambios"}
                </button>
              </div>
            </form>
          )}

          {viewToken &&
            (token || participatingAdministrator) &&
            !isEditing &&
            state.tournament.isTeamTournament && (
              <TournamentRegistrationsPanel
                token={viewToken}
                canManage={Boolean(token)}
                onRosterRegistered={(memberIds) => {
                  if (
                    session.status === "signedIn" &&
                    memberIds.includes(session.user.idUsuario)
                  ) {
                    handleViewerParticipation(true);
                  }
                }}
                tournamentId={tournamentId}
                tournamentStatus={state.tournament.status}
                maxParticipants={state.tournament.maxParticipants}
                minTeamMembers={state.tournament.minTeamMembers}
                maxTeamMembers={state.tournament.maxTeamMembers}
                isOpening={pendingStatus === "open"}
                onOpenRegistrations={() => handleStatusChange("open")}
              />
            )}

          {!token &&
            !participatingAdministrator &&
            !isEditing &&
            state.tournament.isTeamTournament &&
            draw &&
            "teams" in draw && (
              <section
                className="detail-card tournament-participants"
                aria-labelledby="tournament-teams-title"
              >
                <h2 id="tournament-teams-title">Equipos inscritos</h2>
                <ul className="member-list tournament-participant-list">
                  {draw.teams.map(({ id, name }) => (
                    <li key={id}>{name}</li>
                  ))}
                </ul>
              </section>
            )}

          {!isEditing && !state.tournament.isTeamTournament && (
            <IndividualRegistrationsPanel
              key={`${tournamentId}:${session.status === "signedIn" ? session.user.idUsuario : "guest"}`}
              tournament={state.tournament}
              token={session.status === "signedIn" ? session.token : undefined}
              canManage={Boolean(token)}
              canRegister={
                session.status === "signedIn" &&
                (session.user.role === "participante" ||
                  session.user.role === "administrador")
              }
              onRegistrationChanged={handleViewerParticipation}
              drawnParticipants={
                draw && "participants" in draw ? draw.participants : undefined
              }
              isOpening={pendingStatus === "open"}
              onOpen={() => handleStatusChange("open")}
            />
          )}

          {!isEditing && (
            <details className="detail-card tournament-extra-details">
              <summary>Reglas y datos del torneo</summary>
              <dl className="detail-grid">
                <div>
                  <dt>
                    {state.tournament.isTeamTournament
                      ? "Cupo máximo de equipos"
                      : "Cupo máximo de personas"}
                  </dt>
                  <dd>
                    {state.tournament.maxParticipants}{" "}
                    {state.tournament.isTeamTournament ? "equipos" : "personas"}
                  </dd>
                </div>
                {state.tournament.isTeamTournament && (
                  <div>
                    <dt>Integrantes por equipo</dt>
                    <dd>{formatTeamMemberLimits(state.tournament)}</dd>
                  </div>
                )}
                {state.tournament.modality === "groups_playoff" && (
                  <>
                    <div>
                      <dt>Lugares en el playoff</dt>
                      <dd>
                        {state.tournament.playoffSpots ??
                          "Configuración pendiente"}
                      </dd>
                    </div>
                    <div>
                      <dt>Cantidad de grupos</dt>
                      <dd>
                        {state.tournament.groupCount ??
                          "Configuración pendiente"}
                      </dd>
                    </div>
                    <div>
                      <dt>Máximo por grupo</dt>
                      <dd>
                        {state.tournament.maxParticipantsPerGroup ??
                          "Configuración pendiente"}
                      </dd>
                    </div>
                    <div>
                      <dt>Clasificados por grupo</dt>
                      <dd>
                        {getQualifiersPerGroup(state.tournament) ??
                          "Configuración pendiente"}
                      </dd>
                    </div>
                  </>
                )}
                {state.tournament.modality === "free_for_all" && (
                  <div>
                    <dt>Método de victoria</dt>
                    <dd>
                      {
                        FREE_FOR_ALL_WIN_METHOD_LABELS[
                          state.tournament.freeForAllWinMethod ??
                            DEFAULT_FREE_FOR_ALL_WIN_METHOD
                        ]
                      }
                    </dd>
                  </div>
                )}
                {state.tournament.modality === "swiss" && (
                  <div>
                    <dt>Rondas del sistema Suizo</dt>
                    <dd>
                      {state.tournament.swissRounds ??
                        "Configuración pendiente"}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Cierre de inscripción</dt>
                  <dd>{formatDate(state.tournament.registrationDeadline)}</dd>
                </div>
                <div>
                  <dt>Fecha de inicio</dt>
                  <dd>{formatDate(state.tournament.startDate)}</dd>
                </div>
                <div>
                  <dt>Fecha de finalización</dt>
                  <dd>{formatDate(state.tournament.endDate)}</dd>
                </div>
                <div>
                  <dt>Organizador</dt>
                  <dd>
                    {state.tournament.organizerName ??
                      (state.tournament.organizerAccountId
                        ? `Usuario #${state.tournament.organizerAccountId}`
                        : "Sin cuenta vinculada")}
                  </dd>
                </div>
                <div>
                  <dt>Creado</dt>
                  <dd>{formatDateTime(state.tournament.createdAt)}</dd>
                </div>
                <div>
                  <dt>Última actualización</dt>
                  <dd>{formatDateTime(state.tournament.updatedAt)}</dd>
                </div>
              </dl>

              {token &&
                !isAdministrator &&
                state.tournament.status !== "draft" && (
                  <p className="detail-rule-note">
                    Este torneo conserva su historial y ya no puede eliminarse
                    porque dejó de estar en borrador.
                  </p>
                )}
            </details>
          )}
        </>
      )}
    </main>
  );
}
