import { z } from "zod";

import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import { changeGauntletOrder } from "../services/gauntlet-order.service.js";

const entrantId = z.number().int().positive();
const expectedRevision = z.number().int().nonnegative();
const orderSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("opening"),
    entrantIds: z
      .tuple([entrantId, entrantId])
      .refine(([first, second]) => first !== second),
    expectedRevision,
  }),
  z.strictObject({
    kind: z.literal("challenger"),
    roundIndex: z.number().int().positive(),
    entrantId,
    expectedIncumbentId: entrantId,
    expectedRevision,
  }),
]);

export async function changeGauntletOrderHandler(request, response) {
  const id = tournamentIdSchema.safeParse(request.params.id);
  const order = orderSchema.safeParse(request.body);
  if (!id.success || !order.success) {
    return response
      .status(400)
      .json({ message: "La selección de Gauntlet no es válida" });
  }

  try {
    const result = await changeGauntletOrder(
      id.data,
      order.data,
      response.locals.authUser.idUsuario,
    );
    if (result.outcome === "participating_administrator")
      return response.status(403).json({ message: result.message });
    if (result.outcome === "not_found")
      return response.status(404).json({ message: "Torneo no encontrado" });
    if (result.outcome === "conflict")
      return response.status(409).json({ message: result.message });
    return response.json({ data: result.data });
  } catch {
    return response
      .status(500)
      .json({ message: "No se pudo guardar el orden de Gauntlet" });
  }
}
