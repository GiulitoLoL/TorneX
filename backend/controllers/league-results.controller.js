import { z } from "zod";

import { MAX_LEAGUE_SCORE } from "../../shared/league-results.js";
import { LEAGUE_RESCHEDULE_REASON_LIMIT } from "../../shared/league-schedule.js";
import { MAX_TIE_BREAK_REASON_LENGTH } from "../../shared/scored-match.js";
import { tournamentIdSchema } from "../schemas/tournament.schema.js";
import {
  generateGroupPlayoff,
  setGroupResult,
} from "../services/groups-playoff.service.js";
import {
  rescheduleGroupMatch,
  rescheduleLeagueMatch,
  setLeagueResult,
} from "../services/league-results.service.js";

const points = z.number().int().min(0).max(MAX_LEAGUE_SCORE);
const score = z.tuple([points, points]).nullable();
const decisionSchema = z.strictObject({
  roundIndex: z.number().int().nonnegative(),
  matchIndex: z.number().int().nonnegative(),
  score,
  expectedScore: score,
});

const scheduleSchema = z.strictObject({
  roundIndex: z.number().int().nonnegative(),
  matchIndex: z.number().int().nonnegative(),
  dateIndex: z.number().int().nonnegative(),
  expectedRevision: z.number().int().nonnegative(),
  expectedDrawRevision: z.number().int().nonnegative().optional(),
  reason: z.string().trim().min(1).max(LEAGUE_RESCHEDULE_REASON_LIMIT),
});

const groupDecisionSchema = decisionSchema.extend({
  groupIndex: z.number().int().nonnegative(),
});
const groupScheduleSchema = scheduleSchema.extend({
  groupIndex: z.number().int().nonnegative(),
});
const playoffDecisionSchema = z.strictObject({
  tieBreaks: z.array(
    z.strictObject({
      groupIndex: z.number().int().nonnegative(),
      entrantIds: z.array(z.number().int().positive()).min(1),
      reason: z.string().trim().min(1).max(MAX_TIE_BREAK_REASON_LENGTH),
    }),
  ),
});

function drawChangeHandler(schema, operation, invalidMessage, errorMessage) {
  return async (request, response) => {
    const id = tournamentIdSchema.safeParse(request.params.id);
    const decision = schema.safeParse(request.body);
    if (!id.success || !decision.success) {
      return response.status(400).json({ message: invalidMessage });
    }
    try {
      const result = await operation(id.data, decision.data, response.locals);
      if (result.outcome === "participating_administrator")
        return response.status(403).json({ message: result.message });
      if (result.outcome === "not_found")
        return response.status(404).json({ message: "Torneo no encontrado" });
      if (result.outcome === "match_not_found")
        return response.status(404).json({ message: "Partida no encontrada" });
      if (result.outcome === "invalid_date")
        return response.status(400).json({ message: result.message });
      if (result.outcome === "conflict")
        return response.status(409).json({ message: result.message });
      return response.status(200).json({ data: result.data });
    } catch {
      return response.status(500).json({ message: errorMessage });
    }
  };
}

export const setLeagueResultHandler = drawChangeHandler(
  decisionSchema,
  (id, decision) => setLeagueResult(id, decision),
  "El marcador de la liga no es válido",
  "No se pudo actualizar el marcador",
);
export const rescheduleLeagueMatchHandler = drawChangeHandler(
  scheduleSchema,
  (id, decision, { authUser }) =>
    rescheduleLeagueMatch(id, decision, authUser.idUsuario),
  "La reprogramación de la partida no es válida",
  "No se pudo reprogramar la partida",
);
export const rescheduleGroupMatchHandler = drawChangeHandler(
  groupScheduleSchema,
  (id, decision, { authUser }) =>
    rescheduleGroupMatch(id, decision, authUser.idUsuario),
  "La reprogramación de la partida del grupo no es válida",
  "No se pudo reprogramar la partida",
);
export const setGroupResultHandler = drawChangeHandler(
  groupDecisionSchema,
  (id, decision) => setGroupResult(id, decision),
  "El marcador del grupo no es válido",
  "No se pudo actualizar el marcador",
);
export const generateGroupPlayoffHandler = drawChangeHandler(
  playoffDecisionSchema,
  (id, decision) => generateGroupPlayoff(id, decision),
  "Los datos del playoff no son válidos",
  "No se pudo generar el playoff",
);
