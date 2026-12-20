import { z } from "zod";

import {
  MAX_MATCH_SCORE,
  MAX_TIE_BREAK_REASON_LENGTH,
} from "../../shared/scored-match.js";
import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import { setTournamentMatchResult } from "../services/tournament-match-results.service.js";

const entrantId = z.number().int().positive();
const points = z.number().int().min(0).max(MAX_MATCH_SCORE);
const matchFields = {
  roundIndex: z.number().int().nonnegative(),
  matchIndex: z.number().int().nonnegative(),
  expectedWinnerId: entrantId.nullable(),
  entrantIds: z.tuple([entrantId, entrantId]),
};
const decisionSchema = z.union([
  z.strictObject({ ...matchFields, winnerId: z.null() }),
  z.strictObject({
    ...matchFields,
    winnerId: entrantId,
    score: z.tuple([points, points]),
    tieBreakReason: z
      .string()
      .trim()
      .min(1)
      .max(MAX_TIE_BREAK_REASON_LENGTH)
      .optional(),
  }),
]);

export async function setTournamentMatchResultHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const decision = decisionSchema.safeParse(request.body);
  if (!id.success || !decision.success)
    return response
      .status(400)
      .json({ message: "La selección del resultado no es válida" });

  try {
    const result = await setTournamentMatchResult(id.data, decision.data);
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found")
      return response.status(404).json({ message: "Torneo no encontrado" });
    if (result.outcome === "match_not_found")
      return response.status(404).json({ message: "Cruce no encontrado" });
    if (result.outcome === "invalid_score")
      return response.status(400).json({ message: result.message });
    if (result.outcome === "conflict")
      return response.status(409).json({ message: result.message });
    return response.status(200).json({ data: result.data });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo actualizar el resultado del cruce" });
  }
}
