// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createTorneXito,
  getTorneXitos,
  operateTorneXito,
  recordTorneXitoWinner,
  type TorneXito,
} from "./api/torne-xitos.api";
import TorneXitosPage from "./pages/TorneXitosPage";

const session = vi.hoisted(() => ({
  status: "signedIn",
  token: "token",
  user: { idUsuario: 7 },
}));

vi.mock("./auth/auth-session", () => ({ useAuthSession: () => ({ session }) }));
vi.mock("./api/torne-xitos.api", () => ({
  getTorneXitos: vi.fn(),
  createTorneXito: vi.fn(),
  operateTorneXito: vi.fn(),
  recordTorneXitoWinner: vi.fn(),
}));

const draft: TorneXito = {
  id: 1,
  name: "Copa",
  participants: ["Ana", "Luis"],
  status: "draft",
  rounds: [[{ left: 0, right: 1, winner: null, bye: false }]],
};

describe("Torne-xitos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTorneXitos).mockResolvedValue({ active: null, history: [] });
  });

  it("prepara, sortea, comienza y registra un campeón", async () => {
    const user = userEvent.setup();
    vi.mocked(createTorneXito).mockResolvedValue(draft);
    vi.mocked(operateTorneXito).mockImplementation(
      async (_token, _id, operation) =>
        operation === "start" ? { ...draft, status: "active" } : draft,
    );
    vi.mocked(recordTorneXitoWinner).mockResolvedValue({
      ...draft,
      status: "completed",
      rounds: [[{ left: 0, right: 1, winner: 0, bye: false }]],
    });
    render(
      <MemoryRouter>
        <TorneXitosPage />
      </MemoryRouter>,
    );
    await user.type(await screen.findByLabelText("Nombre del torneo"), "Copa");
    await user.type(screen.getByLabelText("Nombre 1"), "Ana");
    await user.type(screen.getByLabelText("Nombre 2"), "Luis");
    await user.click(screen.getByRole("button", { name: "Preparar sorteo" }));
    expect(createTorneXito).toHaveBeenCalledWith("token", "Copa", [
      "Ana",
      "Luis",
    ]);
    await user.click(await screen.findByRole("button", { name: "Azar" }));
    await waitFor(() =>
      expect(operateTorneXito).toHaveBeenCalledWith("token", 1, "shuffle"),
    );
    await user.click(screen.getByRole("button", { name: "Comenzar torneo" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Azar" }),
      ).not.toBeInTheDocument(),
    );
    const ana = screen.getByText("Ana").parentElement!;
    await user.click(within(ana).getByRole("button", { name: "Elegir" }));
    expect(await screen.findByText("Campeón: Ana")).toBeInTheDocument();
    expect(recordTorneXitoWinner).toHaveBeenCalledWith("token", 1, 0, 0, 0);
  });

  it("muestra el torneo abierto y evita crear otro", async () => {
    vi.mocked(getTorneXitos).mockResolvedValue({ active: draft, history: [] });
    render(
      <MemoryRouter>
        <TorneXitosPage />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("heading", { name: "Copa" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Preparar sorteo" }),
    ).not.toBeInTheDocument();
  });
});

