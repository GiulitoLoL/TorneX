import { z } from "zod";

import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import {
  swapKnockoutSeeds,
  swapRoundRobinPositions,
  swapPlayoffPositions,
  swapSwissOpening,
} from "../services/knockout-seeds.service.js";

const entrantId = z.number().int().positive();
const decisionSchema = z.strictObject({
  entrantIds: z
    .tuple([entrantId, entrantId])
    .refine(([first, second]) => first !== second),
  expectedRevision: z.number().int().nonnegative(),
});

export const swapKnockoutSeedsHandler = openingSwapHandler(swapKnockoutSeeds);
export const swapSwissOpeningHandler = openingSwapHandler(swapSwissOpening);
export const swapRoundRobinPositionsHandler = openingSwapHandler(
  swapRoundRobinPositions,
);
export const swapPlayoffPositionsHandler =
  openingSwapHandler(swapPlayoffPositions);

function openingSwapHandler(swap) {
  return async (request, response) => {
    const id = tournamentIdSchema.safeParse(request.params.id);
    const decision = decisionSchema.safeParse(request.body);
    if (!id.success || !decision.success) {
      return response.status(400).json({
        message:
          "Elegí dos participantes distintos e indicá la revisión del sorteo",
      });
    }

    try {
      const result = await swap(
        id.data,
        decision.data,
        response.locals.authUser.idUsuario,
      );
      if (result.outcome === "participating_administrator")
        return response.status(403).json({ message: result.message });
      if (result.outcome === "not_found")
        return response.status(404).json({ message: "Torneo no encontrado" });
      if (result.outcome === "invalid_entrants")
        return response.status(400).json({ message: result.message });
      if (result.outcome === "conflict")
        return response.status(409).json({ message: result.message });
      return response.json({ data: result.data });
    } catch {
      return response
        .status(500)
        .json({ message: "No se pudo guardar el ajuste del sorteo" });
    }
  };
}
