import { z } from "zod";

import { MAX_TIE_BREAK_REASON_LENGTH } from "../../shared/scored-match.js";
import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import { setSwissTieBreak } from "../services/swiss-tie-breaks.service.js";

const entrantIds = z.array(z.number().int().positive()).min(2);
const tieBreak = z
  .strictObject({
    order: entrantIds,
    reason: z.string().trim().min(1).max(MAX_TIE_BREAK_REASON_LENGTH),
  })
  .nullable();
const decisionSchema = z.strictObject({
  entrantIds,
  points: z.number().int().nonnegative(),
  scoredPoints: z.number().int().nonnegative(),
  expected: tieBreak,
  tieBreak,
});

export async function setSwissTieBreakHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const decision = decisionSchema.safeParse(request.body);
  if (!id.success || !decision.success) {
    return response
      .status(400)
      .json({ message: "Revisá el orden y la justificación del desempate" });
  }
  try {
    const result = await setSwissTieBreak(id.data, decision.data);
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found")
      return response.status(404).json({ message: "Torneo no encontrado" });
    if (result.outcome === "invalid")
      return response.status(400).json({ message: result.message });
    if (result.outcome === "conflict")
      return response.status(409).json({ message: result.message });
    return response.status(200).json({ data: result.data });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo guardar el desempate" });
  }
}
