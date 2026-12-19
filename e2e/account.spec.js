import { expect, test } from "@playwright/test";

import { admin, baseURL, participant, recoveryAccount } from "./settings.js";

async function submitLogin(page, { email, password }) {
  await expect(
    page.getByRole("heading", { name: "Iniciar sesión" }),
  ).toBeVisible();
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

async function signIn(page, account) {
  await page.goto("/login");
  await submitLogin(page, account);
  await expect(
    page.getByRole("button", { name: /^Menú de cuenta de / }),
  ).toBeVisible();
}

async function emailLink(request, email, subject, pathname) {
  const response = await request.get("/__e2e/mail", { params: { email } });
  await expect(response).toBeOK();
  const matching = (await response.json()).filter(
    (message) => message.subject === subject,
  );
  expect(matching).toHaveLength(1);
  const url = new URL(
    matching[0].text.split("\n").find((line) => line.startsWith(baseURL)),
  );
  expect(url.origin).toBe(baseURL);
  expect(url.pathname).toBe(pathname);
  expect(new URLSearchParams(url.hash.slice(1)).get("token")).toBeTruthy();
  return url.href;
}

async function submitNewPassword(page, password) {
  await page.getByLabel("Contraseña nueva").fill(password);
  await page.getByLabel("Repetir contraseña").fill(password);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
}

test("Registra una cuenta, verifica el correo y habilita el inicio de sesión", async ({
  page,
  request,
}) => {
  const account = {
    name: "Nuevo participante E2E",
    email: "registro@tornex.test",
    password: "ClaveRegistroE2E123",
  };
  await page.goto("/register");
  await page.getByLabel("Nombre", { exact: true }).fill(account.name);
  await page.getByLabel("Correo electrónico").fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page).toHaveURL("/login");
  await expect(
    page.getByText("Tu cuenta se creó. Revisá tu correo para confirmarla."),
  ).toBeVisible();
  await expect(page.getByLabel("Correo electrónico")).toHaveValue(
    account.email,
  );

  await submitLogin(page, account);
  await expect(page.getByRole("alert")).toHaveText(
    "Confirmá tu correo electrónico antes de iniciar sesión.",
  );

  const link = await emailLink(
    request,
    account.email,
    "Confirmá tu correo en TorneX",
    "/verify-email",
  );
  await page.goto(link);
  await page
    .getByLabel("Contraseña que elegiste al registrarte")
    .fill(account.password);
  await page.getByRole("button", { name: "Confirmar correo" }).click();
  await expect(page).toHaveURL("/login");
  await expect(
    page.getByText("Tu correo quedó confirmado. Ya podés iniciar sesión."),
  ).toBeVisible();

  await submitLogin(page, account);
  await expect(
    page.getByRole("button", { name: /^Menú de cuenta de / }),
  ).toBeVisible();
  await expect(page.getByText(account.name, { exact: true })).toBeVisible();
});

test("Recupera la cuenta e invalida la sesión, contraseña y enlace anteriores", async ({
  browser,
  page,
  request,
}) => {
  await signIn(page, recoveryAccount);
  await page.getByRole("button", { name: /^Menú de cuenta de / }).click();
  await page.getByRole("link", { name: "Mis equipos" }).click();
  await expect(page).toHaveURL("/my-teams");

  const recovery = await browser.newPage({ baseURL });
  try {
    await recovery.goto("/login");
    await recovery.getByRole("link", { name: "Olvidé mi contraseña" }).click();
    await recovery.getByLabel("Correo electrónico").fill(recoveryAccount.email);
    await recovery.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(recovery.getByText(/recibirás un enlace/)).toBeVisible();

    const link = await emailLink(
      request,
      recoveryAccount.email,
      "Restablecé tu contraseña de TorneX",
      "/reset-password",
    );
    const newPassword = "ClaveRenovadaE2E456";
    await recovery.goto(link);
    await submitNewPassword(recovery, newPassword);
    await expect(recovery).toHaveURL("/login");
    await expect(
      recovery.getByText(
        "Tu contraseña se actualizó. Ya podés iniciar sesión.",
      ),
    ).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL("/login");
    await submitLogin(recovery, recoveryAccount);
    await expect(recovery.getByRole("alert")).toHaveText(
      "Correo o contraseña incorrectos",
    );

    await recovery.goto(link);
    await submitNewPassword(recovery, "OtroIntentoE2E789");
    await expect(recovery.getByRole("alert")).toHaveText(
      "El enlace ya no es válido. Solicitá uno nuevo.",
    );
    await signIn(recovery, { ...recoveryAccount, password: newPassword });
    await expect(
      recovery.getByText(recoveryAccount.name, { exact: true }),
    ).toBeVisible();
  } finally {
    await recovery.close();
  }
});

function upcomingDate(days) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

test("El administrador otorga el rol y el participante crea su primer torneo como organizador", async ({
  browser,
  page,
}) => {
  await signIn(page, participant);
  await page.goto("/tournaments/new");
  await expect(page).toHaveURL("/tournaments");
  await expect(page.getByRole("link", { name: "Crear torneo" })).toHaveCount(0);

  const administration = await browser.newPage({ baseURL });
  try {
    await signIn(administration, admin);
    await administration
      .getByRole("button", { name: /^Menú de cuenta de / })
      .click();
    await administration.getByRole("link", { name: "Administración" }).click();
    const users = administration.getByRole("region", {
      name: "Usuarios y roles",
    });
    await users.getByLabel("Buscar usuario").fill(participant.name);
    await users.getByRole("button", { name: "Buscar" }).click();
    const row = users
      .getByRole("article")
      .filter({ hasText: participant.email });
    await expect(row.getByLabel("Rol")).toHaveValue("participante");
    await row.getByLabel("Rol").selectOption("organizador");
    await row.getByRole("button", { name: "Guardar rol" }).click();
    await expect(
      users.getByText(`Rol de ${participant.name} actualizado a Organizador.`),
    ).toBeVisible();
  } finally {
    await administration.close();
  }

  await page.reload();
  await page.getByRole("link", { name: "Crear torneo" }).click();
  const name = "Liga de prueba E2E";
  await page.getByLabel("Nombre del torneo").fill(name);
  await page.getByRole("radio", { name: "Individual" }).check();
  await page.getByLabel("Cupo máximo de personas").fill("4");
  await page.getByLabel("Cierre de inscripción").fill(upcomingDate(5));
  await page.getByLabel("Fecha de inicio").fill(upcomingDate(6));
  await page.getByLabel("Fecha de finalización").fill(upcomingDate(7));
  await page.getByRole("button", { name: "Crear torneo" }).click();
  await expect(page).toHaveURL(/\/tournaments\/\d+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: /^Menú de cuenta de / }).click();
  await page.getByRole("link", { name: "Mis torneos" }).click();
  await expect(page).toHaveURL("/my-tournaments");
  await expect(
    page.getByRole("link", { name: `Ver detalle de ${name}` }),
  ).toBeVisible();
});
