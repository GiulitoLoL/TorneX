import { z } from "zod";

import {
  MAX_MATCH_SCORE,
  MAX_TIE_BREAK_REASON_LENGTH,
} from "../../shared/scored-match.js";
import { entityIdSchema } from "../schemas/id.schema.js";
import { updateFreeForAllResult } from "../services/free-for-all-results.service.js";

const revision = z.number().int().nonnegative();
const decisionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("scores"),
    expectedRevision: revision,
    scores: z
      .array(
        z.strictObject({
          entrantId: z.number().int().positive(),
          points: z.number().int().nonnegative().max(MAX_MATCH_SCORE),
        }),
      )
      .min(2),
    tieBreak: z
      .strictObject({
        winnerId: z.number().int().positive(),
        reason: z.string().trim().min(1).max(MAX_TIE_BREAK_REASON_LENGTH),
      })
      .optional(),
  }),
  z.strictObject({
    kind: z.literal("eliminate"),
    expectedRevision: revision,
    entrantId: z.number().int().positive(),
  }),
  z.strictObject({
    kind: z.literal("undo_elimination"),
    expectedRevision: revision,
  }),
]);

export async function updateFreeForAllResultHandler(request, response) {
  const id = entityIdSchema.safeParse(request.params.id);
  const decision = decisionSchema.safeParse(request.body);
  if (!id.success || !decision.success) {
    return response.status(400).json({
      message: "Los datos del resultado de Free-for-All no son válidos",
    });
  }
  try {
    const result = await updateFreeForAllResult(id.data, decision.data);
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found") {
      return response.status(404).json({ message: "Torneo no encontrado" });
    }
    if (result.outcome === "conflict") {
      return response.status(409).json({ message: result.message });
    }
    return response.status(200).json({ data: result.data });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo guardar el resultado de Free-for-All" });
  }
}
