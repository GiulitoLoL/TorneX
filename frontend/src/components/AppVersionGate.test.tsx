// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AppVersionGate from "./AppVersionGate";

function renderNavigation(onReload: () => void) {
  return render(
    <MemoryRouter initialEntries={["/tournaments/new"]}>
      <nav>
        <Link to="/tournaments/new?example=1">Cambiar filtro</Link>
        <Link to="/teams">Equipos</Link>
        <Link to="/ranking">Ranking</Link>
      </nav>
      <AppVersionGate version="version-actual" onReload={onReload}>
        <Routes>
          <Route
            path="/tournaments/new"
            element={<input aria-label="Nombre del torneo" />}
          />
          <Route path="/teams" element={<h1>Equipos</h1>} />
          <Route path="/ranking" element={<h1>Ranking</h1>} />
        </Routes>
      </AppVersionGate>
    </MemoryRouter>,
  );
}

describe("Actualización al cambiar de pantalla", () => {
  beforeEach(() => window.sessionStorage.clear());

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("conserva el formulario y comprueba la versión al entrar en otra pantalla", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ version: "version-actual" }));
    vi.stubGlobal("fetch", fetchMock);
    const onReload = vi.fn();
    const user = userEvent.setup();
    renderNavigation(onReload);

    await user.type(screen.getByLabelText("Nombre del torneo"), "Copa TorneX");
    await user.click(screen.getByRole("link", { name: "Cambiar filtro" }));
    expect(screen.getByLabelText("Nombre del torneo")).toHaveValue(
      "Copa TorneX",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("link", { name: "Equipos" }));
    expect(
      await screen.findByRole("heading", { name: "Equipos" }),
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/app-version.json",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(onReload).not.toHaveBeenCalled();
  });

  it("recarga al detectar una versión nueva durante la navegación", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ version: "version-nueva" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onReload = vi.fn();
    const user = userEvent.setup();
    renderNavigation(onReload);

    await user.type(screen.getByLabelText("Nombre del torneo"), "Torneo");
    expect(onReload).not.toHaveBeenCalled();

    await user.click(screen.getByRole("link", { name: "Equipos" }));
    expect(
      await screen.findByRole("heading", { name: "Equipos" }),
    ).toBeVisible();
    expect(onReload).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("link", { name: "Ranking" }));
    expect(
      await screen.findByRole("heading", { name: "Ranking" }),
    ).toBeVisible();
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("permite seguir navegando cuando la comprobación falla", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Sin conexión")),
    );
    const onReload = vi.fn();
    const user = userEvent.setup();
    renderNavigation(onReload);

    await user.click(screen.getByRole("link", { name: "Equipos" }));
    expect(
      await screen.findByRole("heading", { name: "Equipos" }),
    ).toBeVisible();
    expect(onReload).not.toHaveBeenCalled();
  });
});
