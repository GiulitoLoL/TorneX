import { Router } from "express";
import { z } from "zod";

import { requireSession } from "../middlewares/auth.middleware.js";
import { entityIdSchema } from "../schemas/id.schema.js";
import {
  createMiniTournament,
  getMyMiniTournaments,
  MiniTournamentError,
  updateMiniTournament,
} from "../services/private-mini-tournaments.service.js";

const router = Router();
const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) =>
    [...value].every(
      (character) =>
        character.codePointAt(0) >= 32 && character.codePointAt(0) !== 127,
    ),
  );
const createSchema = z.strictObject({
  name: label,
  participants: z
    .array(label)
    .min(2)
    .max(16)
    .refine(
      (names) =>
        new Set(names.map((name) => name.toLocaleLowerCase("es"))).size ===
        names.length,
    ),
});
const resultSchema = z.strictObject({
  round: z.number().int().min(0).max(3),
  match: z.number().int().min(0).max(7),
  winnerId: z.number().int().min(0).max(15),
});

function handle(action) {
  return async (request, response) => {
    try {
      const data = await action(request, response.locals.authUser.idUsuario);
      return response
        .status(request.method === "POST" && request.path === "/" ? 201 : 200)
        .json(data);
    } catch (error) {
      if (error instanceof z.ZodError)
        return response
          .status(400)
          .json({
            message:
              "Revisá los datos. Ingresá un nombre y de 2 a 16 participantes con nombres distintos.",
          });
      if (error instanceof MiniTournamentError)
        return response.status(error.status).json({ message: error.message });
      return response
        .status(500)
        .json({ message: "No se pudo completar la operación del Torne-xito." });
    }
  };
}

router.use(requireSession);
router.get(
  "/mine",
  handle((_request, ownerId) => getMyMiniTournaments(ownerId)),
);
router.post(
  "/",
  handle((request, ownerId) =>
    createMiniTournament(ownerId, createSchema.parse(request.body)),
  ),
);
for (const operation of ["shuffle", "start", "close"]) {
  router.post(
    `/:id/${operation}`,
    handle((request, ownerId) =>
      updateMiniTournament(
        ownerId,
        entityIdSchema.parse(request.params.id),
        operation,
      ),
    ),
  );
}
router.patch(
  "/:id/results",
  handle((request, ownerId) =>
    updateMiniTournament(
      ownerId,
      entityIdSchema.parse(request.params.id),
      "result",
      resultSchema.parse(request.body),
    ),
  ),
);

export default router;
