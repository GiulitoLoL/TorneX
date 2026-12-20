import { z } from "zod";

import { SWISS_SCHEDULE_REASON_LIMIT } from "../../shared/swiss-schedule.js";
import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import { scheduleSwissMatch } from "../services/swiss-schedule.service.js";

const index = z.number().int().nonnegative();
const entrantId = z.number().int().positive();
const scheduleSchema = z.strictObject({
  roundIndex: index,
  matchIndex: index,
  entrantIds: z.tuple([entrantId, entrantId]).refine(([a, b]) => a !== b),
  scheduledAt: z.iso.datetime({ offset: true }),
  expectedRevision: index,
  reason: z.string().trim().min(1).max(SWISS_SCHEDULE_REASON_LIMIT),
});

export async function scheduleSwissMatchHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const decision = scheduleSchema.safeParse(request.body);
  if (!id.success || !decision.success) {
    return response
      .status(400)
      .json({ message: "Revisá el cruce, la fecha y el motivo" });
  }

  try {
    const result = await scheduleSwissMatch(
      id.data,
      decision.data,
      response.locals.authUser.idUsuario,
    );
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found") {
      return response.status(404).json({ message: "Torneo no encontrado" });
    }
    if (result.outcome === "match_not_found") {
      return response
        .status(404)
        .json({ message: "Partida del Suizo no encontrada" });
    }
    if (result.outcome === "conflict") {
      return response.status(409).json({ message: result.message });
    }
    return response.json({ data: result.data });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo guardar la fecha de la partida" });
  }
}
