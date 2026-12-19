import { expect, test } from "@playwright/test";

import { admin, participant } from "./settings.js";

async function login(request, { email, password }) {
  const response = await request.post("/api/auth/login", {
    data: { email, password },
  });
  await expect(response).toBeOK();
  return { Authorization: `Bearer ${(await response.json()).token}` };
}

async function registerPlayer(request, tournament, index) {
  const email = `partidas-${tournament.split("/").at(-1)}-${index}@tornex.test`;
  const password = "ClaveLlaveE2E123";
  const registration = await request.post("/api/auth/register", {
    data: { nombre: `Jugador de prueba ${index}`, email, password },
  });
  expect(registration.status()).toBe(201);

  const inbox = await request.get("/__e2e/mail", { params: { email } });
  await expect(inbox).toBeOK();
  const [message] = await inbox.json();
  const link = new URL(
    message.text.split("\n").find((line) => line.includes("/verify-email#")),
  );
  const verification = await request.post("/api/auth/verify-email", {
    data: {
      password,
      token: new URLSearchParams(link.hash.slice(1)).get("token"),
    },
  });
  await expect(verification).toBeOK();
  const headers = await login(request, { email, password });
  const entry = await request.put(`${tournament}/individual-registrations/me`, {
    headers,
  });
  await expect(entry).toBeOK();
  return headers;
}

async function openTournament(
  request,
  headers,
  { name, modality, isTeamTournament = false, swissRounds },
) {
  const created = await request.post("/api/tournaments", {
    headers,
    data: {
      name,
      modality,
      swissRounds,
      isTeamTournament,
      maxParticipants: 4,
      minTeamMembers: isTeamTournament ? 2 : null,
      maxTeamMembers: isTeamTournament ? 2 : null,
      registrationDeadline: "2099-01-01",
      startDate: "2099-01-02",
      endDate: "2099-01-03",
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const {
    data: { id },
  } = await created.json();
  const tournament = `/api/tournaments/${id}`;
  const opened = await request.patch(`${tournament}/status`, {
    headers,
    data: { status: "open" },
  });
  await expect(opened).toBeOK();
  return { id, tournament };
}

async function signInAsAdmin(page) {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(admin.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(
    page.getByRole("button", { name: /^Menú de cuenta de / }),
  ).toBeVisible();
}

test("Elige el duelo inicial de Gauntlet y cambia el desafiante tras confirmar al ganador", async ({
  page,
  request,
}) => {
  const headers = await login(request, admin);
  const { id, tournament } = await openTournament(request, headers, {
    name: "Gauntlet con elección E2E",
    modality: "gauntlet",
  });
  for (const index of [1, 2, 3, 4])
    await registerPlayer(request, tournament, index);

  await signInAsAdmin(page);
  await page.goto(`/tournaments/${id}`);
  await page
    .getByRole("button", { name: "Cerrar inscripciones y sortear" })
    .click();
  await expect(page).toHaveURL(`/tournaments/${id}/matches`);
  const firstSelect = page.getByLabel("Primer participante");
  await expect(firstSelect).toBeVisible();

  const drawUrl = `${tournament}/draw`;
  const response = await request.get(drawUrl);
  await expect(response).toBeOK();
  const { data: draw } = await response.json();
  const [opponent, currentChallenger, waiting, openingWinner] =
    draw.sections[0].slots.flatMap((slot) => slot.participantIds);
  const getName = (id) => draw.participants.find((item) => item.id === id).name;

  await firstSelect.selectOption(String(openingWinner));
  await page.getByLabel("Segundo participante").selectOption(String(opponent));
  await page.getByRole("button", { name: "Guardar duelo inicial" }).click();
  await expect(page.getByText("Duelo inicial guardado.")).toBeVisible();
  await page.getByRole("button", { name: "Confirmar duelo e iniciar" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Iniciar torneo" })
    .click();

  await page
    .getByRole("button", { name: "Cargar marcador de Duelo inicial" })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(`Puntos de ${getName(openingWinner)}`).fill("2");
  await dialog.getByLabel(`Puntos de ${getName(opponent)}`).fill("1");
  await dialog.getByRole("button", { name: "Confirmar resultado" }).click();

  const challenger = page.getByRole("combobox", {
    name: "Desafiante",
    exact: true,
  });
  await expect(challenger).toHaveValue(String(currentChallenger));
  await expect(
    challenger.getByRole("option", { name: getName(opponent) }),
  ).toHaveCount(0);
  await challenger.selectOption(String(waiting));
  await page.getByRole("button", { name: "Guardar desafiante" }).click();
  await expect(page.getByText("Próximo desafiante guardado.")).toBeVisible();

  await page.reload();
  await expect(challenger).toHaveValue(String(waiting));
  const updatedResponse = await request.get(drawUrl);
  await expect(updatedResponse).toBeOK();
  const { data: updated } = await updatedResponse.json();
  expect(updated.sections[0].slots.map((slot) => slot.participantIds)).toEqual([
    [openingWinner, opponent],
    [waiting, currentChallenger],
  ]);
  expect(updated.results).toEqual([
    { roundIndex: 0, matchIndex: 0, winnerId: openingWinner, score: [2, 1] },
  ]);
});

test("Ajusta una llave real antes de iniciar y conserva la nueva posición del pase libre", async ({
  page,
  request,
}) => {
  const headers = await login(request, admin);
  const { id, tournament } = await openTournament(request, headers, {
    name: "Eliminación simple E2E",
    modality: "single_elimination",
  });
  for (const index of [1, 2]) await registerPlayer(request, tournament, index);
  const thirdPlayer = await registerPlayer(request, tournament, 3);

  await signInAsAdmin(page);
  await page.goto(`/tournaments/${id}`);
  await page
    .getByRole("button", { name: "Cerrar inscripciones y sortear" })
    .click();
  await expect(page).toHaveURL(`/tournaments/${id}/matches`);
  const withdrawal = await request.delete(
    `${tournament}/individual-registrations/me`,
    { headers: thirdPlayer },
  );
  expect(withdrawal.status()).toBe(409);

  const initialResponse = await request.get(`${tournament}/draw`);
  await expect(initialResponse).toBeOK();
  const { data: initial } = await initialResponse.json();
  const slots = initial.sections[0].slots;
  const [byeId] = slots.find((slot) => slot.kind === "bye").participantIds;
  const [matchId] = slots.find((slot) => slot.kind === "match").participantIds;
  await page.getByLabel("Primera posición").selectOption(String(byeId));
  await page.getByLabel("Segunda posición").selectOption(String(matchId));
  await page.getByRole("button", { name: "Intercambiar posiciones" }).click();
  await expect(page.getByText("Sorteo ajustado manualmente")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Cargar marcador/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Confirmar llave e iniciar" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Iniciar torneo" })
    .click();
  await expect(
    page.getByRole("button", { name: /^Cargar marcador/ }),
  ).toBeVisible();

  const afterStart = await request.get(`${tournament}/draw`);
  await expect(afterStart).toBeOK();
  const { data: final } = await afterStart.json();
  expect(
    final.sections[0].slots.find((slot) => slot.kind === "bye").participantIds,
  ).toEqual([matchId]);
  const lateSwap = await request.patch(`${tournament}/draw/knockout-seeds`, {
    headers,
    data: { entrantIds: [byeId, matchId], expectedRevision: 1 },
  });
  expect(lateSwap.status()).toBe(409);
});

test("Ajusta el sorteo Suizo y reprograma un cruce sin adelantar la próxima ronda", async ({
  page,
  request,
}) => {
  const headers = await login(request, admin);
  const { id, tournament } = await openTournament(request, headers, {
    name: "Suizo con agenda E2E",
    modality: "swiss",
    swissRounds: 2,
  });
  for (const index of [1, 2, 3, 4])
    await registerPlayer(request, tournament, index);

  await signInAsAdmin(page);
  await page.goto(`/tournaments/${id}`);
  await page
    .getByRole("button", { name: "Cerrar inscripciones y sortear" })
    .click();
  await expect(page).toHaveURL(`/tournaments/${id}/matches`);
  const initialResponse = await request.get(`${tournament}/draw`);
  await expect(initialResponse).toBeOK();
  const { data: initial } = await initialResponse.json();
  const [first, second] = initial.sections[0].slots.map(
    (slot) => slot.participantIds,
  );
  await page.getByLabel("Primera posición").selectOption(String(first[0]));
  await page.getByLabel("Segunda posición").selectOption(String(second[0]));
  await page.getByRole("button", { name: "Intercambiar posiciones" }).click();
  await expect(page.getByText("Sorteo ajustado manualmente")).toBeVisible();
  await page
    .getByRole("button", { name: "Confirmar primera ronda e iniciar" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Iniciar torneo" })
    .click();

  const round = page.getByRole("list", { name: "Cruces de Ronda 1" });
  const firstMatch = round.getByRole("listitem").nth(0);
  const secondMatch = round.getByRole("listitem").nth(1);
  const dialog = page.getByRole("dialog");
  await secondMatch.getByRole("button", { name: /^Programar partida/ }).click();
  await dialog.getByLabel("Fecha y hora local").fill("2099-01-02T15:00");
  await dialog
    .getByLabel("Motivo")
    .fill("Coordinar el horario con los jugadores");
  await dialog.getByRole("button", { name: "Guardar fecha" }).click();
  await secondMatch
    .getByRole("button", { name: /^Reprogramar partida/ })
    .click();
  await expect(dialog.getByLabel("Fecha y hora local")).toHaveValue(
    "2099-01-02T15:00",
  );
  await dialog.getByLabel("Fecha y hora local").fill("2099-01-02T17:00");
  await dialog.getByLabel("Motivo").fill("Cambio solicitado por un jugador");
  await dialog.getByRole("button", { name: "Guardar fecha" }).click();
  await expect(dialog).toBeHidden();
  await expect(secondMatch.locator("time")).toBeVisible();

  const publicResponse = await request.get(`${tournament}/draw`);
  await expect(publicResponse).toBeOK();
  const { data: publicDraw } = await publicResponse.json();
  expect(
    publicDraw.sections[0].slots.map((slot) => slot.participantIds),
  ).toEqual([
    [second[0], first[1]],
    [first[0], second[1]],
  ]);
  expect(publicDraw.swissSchedule).toEqual([
    {
      roundIndex: 0,
      matchIndex: 1,
      revision: 2,
      scheduledAt: await page.evaluate(() =>
        new Date("2099-01-02T17:00").toISOString(),
      ),
    },
  ]);

  for (const match of [firstMatch, secondMatch]) {
    await match.getByRole("button", { name: /^Cargar marcador/ }).click();
    const scores = dialog.getByRole("spinbutton");
    await scores.nth(0).fill("2");
    await scores.nth(1).fill("1");
    await dialog.getByRole("button", { name: "Confirmar resultado" }).click();
    await expect(dialog).toBeHidden();
    if (match === firstMatch) {
      await expect(page.getByText("Cruces por definir")).toBeVisible();
    }
  }
  await expect(
    page.getByRole("list", { name: "Cruces de Ronda 2" }),
  ).toBeVisible();
});

test("Reprograma una partida de Liga y carga su marcador desde la fecha de recuperación", async ({
  page,
  request,
}) => {
  const headers = await login(request, admin);
  const { id, tournament } = await openTournament(request, headers, {
    name: "Liga de reprogramación E2E",
    modality: "league",
  });
  await page.goto("/");
  const occupancy = page.getByRole("region", {
    name: "Ocupación de inscripciones",
  });
  const meter = occupancy.getByRole("meter", {
    name: "Liga de reprogramación E2E",
  });
  await expect(meter).toHaveAttribute(
    "aria-valuetext",
    "0 %, 0 de 4 jugadores",
  );
  for (const index of [1, 2, 3])
    await registerPlayer(request, tournament, index);
  await page.reload();
  await expect(meter).toHaveAttribute(
    "aria-valuetext",
    "75 %, 3 de 4 jugadores",
  );
  const started = await request.patch(`${tournament}/status`, {
    headers,
    data: { status: "in_progress" },
  });
  await expect(started).toBeOK();
  await page.reload();
  await expect(
    occupancy.getByText("Por ahora no hay torneos con inscripción abierta."),
  ).toBeVisible();

  const drawUrl = `${tournament}/draw`;
  const initialResponse = await request.get(drawUrl);
  await expect(initialResponse).toBeOK();
  const { data: initial } = await initialResponse.json();
  const matchIndex = initial.sections[0].slots.findIndex(
    (slot) => slot.kind === "match",
  );
  const [left, right] = initial.sections[0].slots[
    matchIndex
  ].participantIds.map(
    (id) =>
      initial.participants.find((participant) => participant.id === id).name,
  );
  const reason = "El participante pidió reprogramar el cruce.";
  const recovery = "Fecha de recuperación";

  await signInAsAdmin(page);
  await page.goto(`/tournaments/${id}/matches`);
  await page
    .getByRole("button", { name: `Reprogramar ${left} contra ${right}` })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nueva fecha").selectOption({ label: recovery });
  await dialog.getByLabel("Motivo del cambio").fill(reason);
  await dialog
    .getByRole("button", { name: "Confirmar cambio de fecha" })
    .click();
  await expect(page.getByRole("heading", { name: recovery })).toBeVisible();
  await expect(page.getByText(/Reprogramada desde Fecha 1/)).toContainText(
    reason,
  );

  const publicDraw = await request.get(drawUrl);
  await expect(publicDraw).toBeOK();
  const { data: publiclyVisible } = await publicDraw.json();
  expect(publiclyVisible.sections).toEqual(initial.sections);
  expect(publiclyVisible.leagueSchedule).toEqual([
    {
      roundIndex: 0,
      matchIndex,
      dateIndex: initial.sections.length,
      revision: 1,
    },
  ]);

  await page.reload();
  await page.getByLabel("Elegir fecha").selectOption({ label: "Fecha 1" });
  await expect(
    page.getByText("Esta fecha no tiene partidas programadas."),
  ).toBeVisible();
  await page.getByLabel("Elegir fecha").selectOption({ label: recovery });
  await page
    .getByRole("button", { name: `Cargar marcador de ${left} contra ${right}` })
    .click();
  await dialog.getByLabel(left).fill("2");
  await dialog.getByLabel(right).fill("1");
  await dialog.getByRole("button", { name: "Guardar resultado" }).click();
  await expect(page.getByText("Resultado guardado.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Reprogramar ${left} contra ${right}` }),
  ).toHaveCount(0);

  const scoredDraw = await request.get(drawUrl, { headers });
  await expect(scoredDraw).toBeOK();
  const { data: scored } = await scoredDraw.json();
  expect(scored.leagueSchedule[0]).toMatchObject({
    reason,
    updatedBy: expect.any(Number),
  });
  expect(scored.leagueResults).toContainEqual({
    roundIndex: 0,
    matchIndex,
    score: [2, 1],
  });
});

test("Cuenta cada equipo como un cupo y refleja el retiro en el gráfico público", async ({
  page,
  request,
}) => {
  const headers = await login(request, admin);
  const memberHeaders = await login(request, participant);
  const [captainSession, memberSession] = await Promise.all([
    request.get("/api/auth/me", { headers }),
    request.get("/api/auth/me", { headers: memberHeaders }),
  ]);
  await expect(captainSession).toBeOK();
  await expect(memberSession).toBeOK();
  const captainId = (await captainSession.json()).data.idUsuario;
  const memberId = (await memberSession.json()).data.idUsuario;

  const created = await request.post("/api/teams", {
    headers,
    data: { name: "Equipo para ocupación E2E", captainId },
  });
  expect(created.status(), await created.text()).toBe(201);
  const teamId = (await created.json()).data.id;
  await expect(
    await request.post(`/api/teams/${teamId}/members`, {
      headers,
      data: { userId: memberId },
    }),
  ).toBeOK();

  const name = "Copa por equipos E2E";
  const { tournament } = await openTournament(request, headers, {
    name,
    modality: "single_elimination",
    isTeamTournament: true,
  });
  const enrolled = await request.post(`${tournament}/registrations`, {
    headers,
    data: { teamId, memberIds: [captainId, memberId] },
  });
  expect(enrolled.status(), await enrolled.text()).toBe(201);

  await page.goto("/");
  const meter = page.getByRole("meter", { name });
  await expect(meter).toHaveAttribute("aria-valuetext", "25 %, 1 de 4 equipos");
  await expect(
    await request.delete(`${tournament}/registrations/${teamId}`, { headers }),
  ).toBeOK();
  await page.reload();
  await expect(meter).toHaveAttribute("aria-valuetext", "0 %, 0 de 4 equipos");
});
