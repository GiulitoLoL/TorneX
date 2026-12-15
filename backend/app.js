import cors from "cors";
import express from "express";
import helmet from "helmet";
import routes from "./routes/index.js";

import notificationsRouter from "./routes/notifications.routes.js";
import organizerRequestsRouter from "./routes/organizer-requests.routes.js";
import privateMiniTournamentsRouter from "./routes/private-mini-tournaments.routes.js";
import rankingRouter from "./routes/ranking.routes.js";
import teamsRouter from "./routes/teams.routes.js";
import tournamentsRouter from "./routes/tournaments.routes.js";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  }),
);
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "gestion-torneos-api",
  });
});

app.use(routes);
app.use("/api/tournaments", tournamentsRouter);
app.use("/api/teams", teamsRouter);
app.use("/api/ranking", rankingRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/organizer-requests", organizerRequestsRouter);
app.use("/api/torne-xitos", privateMiniTournamentsRouter);

app.use((_request, response) => {
  response.status(404).json({ message: "Recurso no encontrado" });
});

export default app;
