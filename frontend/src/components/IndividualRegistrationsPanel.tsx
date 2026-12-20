import { useEffect, useState } from "react";

import { ApiError } from "../api/client";
import {
  getIndividualRegistrations,
  setIndividualRegistration,
  type IndividualRegistrationSummary,
} from "../api/individual-registrations.api";
import type { Tournament } from "../types/tournament";

interface Props {
  tournament: Tournament;
  token?: string;
  canManage: boolean;
  canRegister: boolean;
  drawnParticipants?: { id: number; name: string }[];
  isOpening: boolean;
  onOpen: () => Promise<void>;
  onRegistrationChanged?: (registered: boolean) => void;
}

export default function IndividualRegistrationsPanel({
  tournament,
  token,
  canManage,
  canRegister,
  drawnParticipants,
  isOpening,
  onOpen,
  onRegistrationChanged,
}: Props) {
  const { id, status, maxParticipants } = tournament;
  const [summary, setSummary] = useState<IndividualRegistrationSummary | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const participants = drawnParticipants ?? summary?.participants;

  useEffect(() => {
    const controller = new AbortController();
    void getIndividualRegistrations(id, token, controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setSummary(data);
          onRegistrationChanged?.(data.isRegistered);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setFeedback({
            type: "error",
            message:
              error instanceof ApiError
                ? error.message
                : "No se pudieron cargar las inscripciones.",
          });
        }
      });
    return () => controller.abort();
  }, [id, status, token, onRegistrationChanged]);

  async function changeRegistration(registered: boolean) {
    if (!token || isSubmitting) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const { data } = await setIndividualRegistration(id, registered, token);
      setSummary((previous) => ({ ...previous, ...data }));
      onRegistrationChanged?.(data.isRegistered);
      setFeedback({
        type: "success",
        message: registered
          ? "Ya estás inscrito en el torneo."
          : "Cancelaste tu inscripción.",
      });
    } catch (error) {
      setFeedback({
        type: "error",
        message:
          error instanceof ApiError
            ? error.message
            : "No se pudo actualizar tu inscripción.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section
      className="detail-card registrations-card"
      aria-labelledby="individual-registrations-title"
    >
      <div className="registrations-heading">
        <h2 id="individual-registrations-title">
          {status === "draft" || status === "open"
            ? "Inscripciones individuales"
            : "Participantes"}
        </h2>
        {summary && (
          <strong className="registration-capacity" aria-label="Cupos ocupados">
            {summary.count} / {maxParticipants}
          </strong>
        )}
      </div>

      {canManage && status === "draft" && (
        <div className="registration-gate">
          <p>
            Abrí las inscripciones para que los participantes puedan anotarse.
          </p>
          <button
            className="primary-button"
            type="button"
            disabled={isOpening}
            onClick={() => void onOpen()}
          >
            {isOpening ? "Abriendo…" : "Abrir inscripciones"}
          </button>
        </div>
      )}

      {feedback && (
        <p
          className={`form-feedback feedback-${feedback.type}`}
          role={feedback.type === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      )}
      {!summary && !feedback && <p role="status">Cargando inscripciones…</p>}

      {status === "open" && !token && (
        <p>
          Iniciá sesión con una cuenta de participante o administrador para
          inscribirte.
        </p>
      )}
      {status === "open" && summary?.isRegistered && (
        <div className="registration-gate">
          {feedback?.type !== "success" && (
            <p>Estás inscrito en este torneo.</p>
          )}
          <button
            className="secondary-button"
            type="button"
            disabled={isSubmitting}
            onClick={() => void changeRegistration(false)}
          >
            Cancelar mi inscripción
          </button>
        </div>
      )}
      {status === "open" && canRegister && summary && !summary.isRegistered && (
        <div className="registration-gate">
          <p>
            {summary.count >= maxParticipants
              ? "El torneo alcanzó el cupo."
              : "Tu nombre se mostrará en el sorteo cuando empiece el torneo."}
          </p>
          <button
            className="primary-button"
            type="button"
            disabled={isSubmitting || summary.count >= maxParticipants}
            onClick={() => void changeRegistration(true)}
          >
            Inscribirme
          </button>
        </div>
      )}

      {participants &&
        (participants.length > 0 ? (
          <ul className="member-list tournament-participant-list">
            {participants.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        ) : (
          <p>Todavía no hay participantes inscritos.</p>
        ))}
      {(status === "preparing" || status === "in_progress") &&
        summary?.isRegistered && (
          <p>Estás inscrito. Podés ver el sorteo en el tablero.</p>
        )}
    </section>
  );
}
