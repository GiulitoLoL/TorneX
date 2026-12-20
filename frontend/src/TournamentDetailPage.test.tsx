// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { testToken } from "../test/signed-in";
import App from "./App";
import { ApiError } from "./api/client";
import {
  getIndividualRegistrations,
  setIndividualRegistration,
} from "./api/individual-registrations.api";
import IndividualRegistrationsPanel from "./components/IndividualRegistrationsPanel";
import {
  getTournamentInitialDraw,
  swapKnockoutSeeds,
  type TournamentInitialDraw,
  updateTournamentMatchResult,
  updateLeagueResult,
  updateSwissTieBreak,
} from "./api/matches.api";
import {
  listTournamentRegistrations,
  registerTeamInTournament,
  withdrawTeamFromTournament,
} from "./api/registrations.api";
import { listTeamMembers, listTeams } from "./api/teams.api";
import {
  deleteTournament,
  downloadTournamentReport,
  getTournament,
  listTournaments,
  updateTournament,
  updateTournamentArchive,
  updateTournamentStatus,
} from "./api/tournaments.api";

const testRole = vi.hoisted(() => ({
  value: "organizador" as "organizador" | "administrador",
}));

vi.mock("./auth/AuthProvider", async () => {
  const { SignedInTestProvider } = await import("../test/signed-in");
  return {
    default: ({ children }: { children: ReactNode }) => (
      <SignedInTestProvider role={testRole.value}>
        {children}
      </SignedInTestProvider>
    ),
  };
});

vi.mock("./api/matches.api", () => ({
  getTournamentInitialDraw: vi.fn(),
  swapKnockoutSeeds: vi.fn(),
  updateTournamentMatchResult: vi.fn(),
  updateLeagueResult: vi.fn(),
  updateSwissTieBreak: vi.fn(),
}));
vi.mock("./api/individual-registrations.api", () => ({
  getIndividualRegistrations: vi.fn(),
  setIndividualRegistration: vi.fn(),
}));

vi.mock("./api/tournaments.api", () => ({
  createTournament: vi.fn(),
  deleteTournament: vi.fn(),
  downloadTournamentReport: vi.fn(),
  getTournament: vi.fn(),
  listTournaments: vi.fn(),
  updateTournament: vi.fn(),
  updateTournamentArchive: vi.fn(),
  updateTournamentStatus: vi.fn(),
}));

vi.mock("./api/teams.api", () => ({
  listTeamMembers: vi.fn(),
  listTeams: vi.fn(),
}));

vi.mock("./api/registrations.api", () => ({
  listTournamentRegistrations: vi.fn(),
  registerTeamInTournament: vi.fn(),
  withdrawTeamFromTournament: vi.fn(),
}));

const tournament = {
  id: 101,
  name: "Torneo Apertura",
  description: "Competencia de prueba",
  modality: "league" as const,
  maxParticipants: 16,
  isTeamTournament: true,
  minTeamMembers: 2,
  maxTeamMembers: 5,
  registrationDeadline: "2026-11-01",
  startDate: "2026-11-05",
  endDate: "2026-12-10",
  status: "draft" as const,
  organizerId: 1,
  organizerAccountId: 1,
  createdAt: "2026-10-13T12:00:00.000Z",
  updatedAt: "2026-10-13T12:00:00.000Z",
};

const groupsPlayoffTournament = {
  ...tournament,
  modality: "groups_playoff" as const,
  maxParticipants: 20,
  playoffSpots: 8,
  groupCount: 4,
  maxParticipantsPerGroup: 5,
};

const swissTournament = {
  ...tournament,
  modality: "swiss" as const,
  maxParticipants: 16,
  swissRounds: 5,
};

it("cierra inscripciones, ajusta la llave y habilita marcadores al confirmarla", async () => {
  const open = {
    ...tournament,
    modality: "single_elimination",
    status: "open",
  } as const;
  const preparing = { ...open, status: "preparing" } as const;
  const draw: TournamentInitialDraw = {
    format: "single_elimination",
    createdAt: tournament.createdAt,
    teams: [
      { id: 21, name: "Equipo A" },
      { id: 22, name: "Equipo B" },
      { id: 23, name: "Equipo C" },
    ],
    sections: [
      {
        title: "Primera ronda",
        slots: [
          { kind: "match", teamIds: [21, 22] },
          { kind: "bye", teamIds: [23] },
        ],
      },
    ],
  };
  vi.mocked(getTournament)
    .mockResolvedValueOnce({ data: open })
    .mockResolvedValue({ data: preparing });
  vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
  vi.mocked(listTournamentRegistrations).mockResolvedValue({
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  });
  vi.mocked(updateTournamentStatus).mockImplementation(async (_id, status) => ({
    message: "Estado actualizado",
    data: { ...open, status },
  }));
  vi.mocked(swapKnockoutSeeds).mockResolvedValue({
    data: {
      ...draw,
      sections: [
        {
          title: "Primera ronda",
          slots: [
            { kind: "match", teamIds: [23, 22] },
            { kind: "bye", teamIds: [21] },
          ],
        },
      ],
      knockoutAdjustment: {
        revision: 1,
        updatedBy: 1,
        updatedAt: tournament.createdAt,
      },
    },
  });
  const user = userEvent.setup();
  const prototype = HTMLDialogElement.prototype;
  Object.defineProperties(prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
  const view = renderPage();
  try {
    await user.click(
      await screen.findByRole("button", {
        name: "Cerrar inscripciones y sortear",
      }),
    );
    expect(updateTournamentStatus).toHaveBeenCalledWith(
      101,
      "preparing",
      testToken,
    );
    await user.selectOptions(
      await screen.findByLabelText("Primera posición"),
      "21",
    );
    await user.selectOptions(screen.getByLabelText("Segunda posición"), "23");
    expect(
      screen.queryByRole("button", { name: /^Cargar marcador/ }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Intercambiar posiciones" }),
    );
    expect(
      await screen.findByText("Sorteo ajustado manualmente"),
    ).toBeVisible();
    expect(swapKnockoutSeeds).toHaveBeenCalledWith(101, [21, 23], 0, testToken);
    await user.click(
      screen.getByRole("button", { name: "Confirmar llave e iniciar" }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Iniciar torneo",
      }),
    );
    expect(updateTournamentStatus).toHaveBeenLastCalledWith(
      101,
      "in_progress",
      testToken,
      1,
    );
    expect(
      await screen.findByRole("button", { name: /^Cargar marcador/ }),
    ).toBeVisible();
  } finally {
    view.unmount();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
    vi.mocked(updateTournamentStatus).mockReset();
  }
});

function renderPage(path = "/tournaments/101") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe("TournamentDetailPage", () => {
  beforeEach(() => {
    testRole.value = "organizador";
    vi.clearAllMocks();
    vi.mocked(getTournament).mockResolvedValue({ data: tournament });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: null });
    vi.mocked(getIndividualRegistrations).mockResolvedValue({
      data: { count: 0, isRegistered: false, participants: [] },
    });
    vi.mocked(listTournaments).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
    vi.mocked(listTeams).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });
    vi.mocked(listTeamMembers).mockResolvedValue({
      data: [
        {
          id: 501,
          userId: 1,
          isCaptain: true,
          joinedAt: "2026-10-01T10:00:00.000Z",
        },
        {
          id: 502,
          userId: 2,
          isCaptain: false,
          joinedAt: "2026-10-02T10:00:00.000Z",
        },
      ],
    });
    vi.mocked(listTournamentRegistrations).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });
  });

  it("confirma el marcador, lleva al ganador a la final y permite deshacerlo", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    const draw = {
      format: "single_elimination" as const,
      createdAt: "2026-11-29T11:00:00.000Z",
      teams: [
        { id: 201, name: "Halcones" },
        { id: 202, name: "Pumas" },
        { id: 203, name: "Lobos" },
      ],
      sections: [
        {
          title: "Primera ronda",
          slots: [
            { kind: "bye" as const, teamIds: [201] },
            { kind: "match" as const, teamIds: [202, 203] },
          ],
        },
      ],
    };
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        modality: "single_elimination",
        status: "in_progress",
      },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
    vi.mocked(updateTournamentMatchResult)
      .mockResolvedValueOnce({
        data: {
          ...draw,
          results: [
            { roundIndex: 0, matchIndex: 1, winnerId: 202, score: [3, 1] },
          ],
        },
      })
      .mockResolvedValueOnce({ data: { ...draw, results: [] } });

    const view = renderPage("/tournaments/101/matches");
    try {
      const choose = await screen.findByRole("button", {
        name: "Cargar marcador de Semifinales · cruce 2",
      });
      await user.click(choose);
      const prompt = within(
        screen.getByRole("dialog", { name: "Cargar marcador" }),
      );
      expect(
        prompt.getByRole("spinbutton", { name: "Puntos de Pumas" }),
      ).toBeInTheDocument();
      await user.click(prompt.getByRole("button", { name: "Cancelar" }));
      expect(updateTournamentMatchResult).not.toHaveBeenCalled();

      await user.click(choose);
      const scoring = within(
        screen.getByRole("dialog", { name: "Cargar marcador" }),
      );
      await user.type(
        scoring.getByRole("spinbutton", { name: "Puntos de Pumas" }),
        "3",
      );
      await user.type(
        scoring.getByRole("spinbutton", { name: "Puntos de Lobos" }),
        "1",
      );
      expect(scoring.getByRole("status")).toHaveTextContent(
        "Avanza Pumas al confirmar.",
      );
      expect(updateTournamentMatchResult).not.toHaveBeenCalled();
      await user.click(
        scoring.getByRole("button", { name: "Confirmar resultado" }),
      );
      expect(updateTournamentMatchResult).toHaveBeenCalledWith(
        101,
        {
          roundIndex: 0,
          matchIndex: 1,
          winnerId: 202,
          score: [3, 1],
          expectedWinnerId: null,
          entrantIds: [202, 203],
        },
        testToken,
      );
      expect(
        await screen.findByRole("button", {
          name: "Cargar marcador de Final",
        }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("3 puntos")).toHaveTextContent("3");
      expect(
        screen.queryByRole("button", { name: "Finalizar torneo" }),
      ).not.toBeInTheDocument();

      await user.click(
        screen.getByRole("button", {
          name: /Deshacer resultado de Semifinales/,
        }),
      );
      const undo = within(
        screen.getByRole("dialog", { name: /Deshacer resultado/ }),
      );
      await user.click(
        undo.getByRole("button", { name: "Deshacer resultado" }),
      );
      expect(updateTournamentMatchResult).toHaveBeenLastCalledWith(
        101,
        {
          roundIndex: 0,
          matchIndex: 1,
          winnerId: null,
          expectedWinnerId: 202,
          entrantIds: [202, 203],
        },
        testToken,
      );
      expect(
        await screen.findByText("Ganador del cruce 2"),
      ).toBeInTheDocument();
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("pide elegir ganador y justificar el empate antes de guardar", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    const draw: TournamentInitialDraw = {
      format: "single_elimination",
      createdAt: tournament.createdAt,
      teams: [
        { id: 201, name: "Halcones" },
        { id: 202, name: "Pumas" },
      ],
      sections: [
        {
          title: "Primera ronda",
          slots: [{ kind: "match", teamIds: [201, 202] }],
        },
      ],
    };
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        modality: "single_elimination",
        status: "in_progress",
      },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
    vi.mocked(updateTournamentMatchResult).mockResolvedValue({
      data: {
        ...draw,
        results: [
          {
            roundIndex: 0,
            matchIndex: 0,
            winnerId: 202,
            score: [0, 0],
            tieBreakReason: "Ganó en penales",
          },
        ],
      },
    });
    const view = renderPage("/tournaments/101/matches");
    try {
      await user.click(
        await screen.findByRole("button", { name: "Cargar marcador de Final" }),
      );
      const dialog = within(
        screen.getByRole("dialog", { name: "Cargar marcador" }),
      );
      await user.type(
        dialog.getByRole("spinbutton", { name: "Puntos de Halcones" }),
        "0",
      );
      await user.type(
        dialog.getByRole("spinbutton", { name: "Puntos de Pumas" }),
        "0",
      );
      const confirm = dialog.getByRole("button", {
        name: "Confirmar resultado",
      });
      expect(confirm).toBeDisabled();
      await user.selectOptions(
        dialog.getByRole("combobox", { name: "Ganador del desempate" }),
        "202",
      );
      expect(confirm).toBeDisabled();
      await user.type(
        dialog.getByRole("textbox", { name: "Motivo del desempate" }),
        "  Ganó en penales  ",
      );
      expect(dialog.getByRole("status")).toHaveTextContent(
        "Avanza Pumas al confirmar.",
      );
      await user.click(confirm);
      expect(updateTournamentMatchResult).toHaveBeenCalledWith(
        101,
        {
          roundIndex: 0,
          matchIndex: 0,
          entrantIds: [201, 202],
          expectedWinnerId: null,
          winnerId: 202,
          score: [0, 0],
          tieBreakReason: "Ganó en penales",
        },
        testToken,
      );
      await user.click(await screen.findByText("Motivo del desempate"));
      expect(screen.getByText("Ganó en penales")).toBeVisible();
      expect(screen.getAllByLabelText("0 puntos")).toHaveLength(2);
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("permite cerrar una Eliminación simple con un ganador ya guardado", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    const playedTournament = {
      ...tournament,
      modality: "single_elimination" as const,
      status: "in_progress" as const,
      isTeamTournament: false,
    };
    vi.mocked(getTournament).mockResolvedValue({ data: playedTournament });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({
      data: {
        format: "single_elimination",
        createdAt: "2026-11-29T11:00:00.000Z",
        participants: [
          { id: 11, name: "Alex" },
          { id: 12, name: "Bela" },
          { id: 13, name: "Cristi" },
          { id: 14, name: "Dani" },
        ],
        sections: [
          {
            title: "Primera ronda",
            slots: [
              { kind: "match", participantIds: [11, 12] },
              { kind: "match", participantIds: [13, 14] },
            ],
          },
        ],
        results: [
          { roundIndex: 0, matchIndex: 0, winnerId: 11 },
          { roundIndex: 0, matchIndex: 1, winnerId: 13 },
          { roundIndex: 1, matchIndex: 0, winnerId: 11 },
        ],
      },
    });
    vi.mocked(updateTournamentStatus).mockResolvedValue({
      message: "Torneo finalizado",
      data: { ...playedTournament, status: "finished" },
    });

    const view = renderPage("/tournaments/101/matches");
    try {
      const finish = await screen.findByRole("button", {
        name: "Finalizar torneo",
      });
      await user.click(finish);
      const dialog = () =>
        within(screen.getByRole("dialog", { name: "¿Finalizar el torneo?" }));
      await user.click(dialog().getByRole("button", { name: "Cancelar" }));
      expect(updateTournamentStatus).not.toHaveBeenCalled();
      expect(
        screen.getByRole("button", { name: /Deshacer resultado de Final/ }),
      ).toBeInTheDocument();
      await user.click(finish);
      await user.click(
        dialog().getByRole("button", { name: "Confirmar cierre" }),
      );
      expect(updateTournamentStatus).toHaveBeenCalledWith(
        101,
        "finished",
        testToken,
      );
      expect(await screen.findByText("Torneo finalizado.")).toBeInTheDocument();
      expect(screen.getByText("Ganador del torneo")).toHaveTextContent("Alex");
      expect(
        screen.queryByRole("button", { name: /Deshacer resultado/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Finalizar torneo" }),
      ).not.toBeInTheDocument();
      expect(updateTournamentMatchResult).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("muestra todos los datos principales del torneo", async () => {
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Torneo Apertura" }),
    ).toBeInTheDocument();
    expect(screen.getByText("“Competencia de prueba”")).toBeInTheDocument();
    expect(screen.getByText("Liga")).toBeInTheDocument();
    expect(screen.getByText("Por equipos")).toBeInTheDocument();
    expect(screen.getByText("16 equipos")).toBeInTheDocument();
    expect(screen.getByText("De 2 a 5 integrantes")).toBeInTheDocument();
    expect(screen.getByText("Usuario #1")).toBeInTheDocument();
    expect(getTournament).toHaveBeenCalledWith(101, testToken);
  });

  it("muestra el nombre del organizador cuando viene en la respuesta", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, organizerName: "Niko" },
    });

    renderPage();

    expect(await screen.findByText("Niko")).toBeInTheDocument();
  });

  it("descarga el reporte exportable del torneo", async () => {
    const user = userEvent.setup();
    const report = new Blob(["%PDF-1.3"], { type: "application/pdf" });
    const createObjectURL = vi.fn(() => "blob:reporte");
    const revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    vi.mocked(downloadTournamentReport).mockResolvedValue(report);
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Exportar reporte" }),
    );

    expect(downloadTournamentReport).toHaveBeenCalledWith(101, testToken);
    expect(createObjectURL).toHaveBeenCalledWith(report);
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:reporte");
    expect(
      await screen.findByText("Reporte descargado correctamente"),
    ).toBeInTheDocument();
  });

  it("oculta las acciones de gestión al abrir un torneo ajeno", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "open", organizerAccountId: 2 },
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: tournament.name }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Editar torneo" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Exportar reporte" }),
    ).not.toBeInTheDocument();
    expect(listTournamentRegistrations).not.toHaveBeenCalled();
  });

  it("edita los datos permitidos y actualiza la vista", async () => {
    const user = userEvent.setup();
    const updatedTournament = {
      ...tournament,
      name: "Torneo Apertura renovado",
      maxParticipants: 20,
      updatedAt: "2026-10-30T12:00:00.000Z",
    };
    vi.mocked(updateTournament).mockResolvedValue({
      message: "Torneo actualizado correctamente",
      data: updatedTournament,
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    const nameInput = screen.getByLabelText("Nombre del torneo");
    const capacityInput = screen.getByLabelText("Cupo máximo de equipos");
    await user.clear(nameInput);
    await user.type(nameInput, "Torneo Apertura renovado");
    await user.clear(capacityInput);
    await user.type(capacityInput, "20");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).toHaveBeenCalledWith(
      101,
      {
        name: "Torneo Apertura renovado",
        description: "Competencia de prueba",
        modality: "league",
        maxParticipants: 20,
        playoffSpots: null,
        groupCount: null,
        maxParticipantsPerGroup: null,
        swissRounds: null,
        isTeamTournament: true,
        minTeamMembers: 2,
        maxTeamMembers: 5,
        registrationDeadline: "2026-11-01",
        startDate: "2026-11-05",
        endDate: "2026-12-10",
      },
      testToken,
    );
    expect(
      await screen.findByText("Torneo actualizado correctamente"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Torneo Apertura renovado" }),
    ).toBeInTheDocument();
  });

  it("muestra la configuracion guardada de Grupos + Playoff", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: groupsPlayoffTournament,
    });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Torneo Apertura" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Grupos + Playoff")).toBeInTheDocument();
    expect(
      screen.getByText("Lugares en el playoff").parentElement,
    ).toHaveTextContent("8");
    expect(
      screen.getByText("Cantidad de grupos").parentElement,
    ).toHaveTextContent("4");
    expect(
      screen.getByText("Máximo por grupo").parentElement,
    ).toHaveTextContent("5");
    expect(
      screen.getByText("Clasificados por grupo").parentElement,
    ).toHaveTextContent("2");
  });

  it("edita Grupos + Playoff y recalcula el cupo", async () => {
    const user = userEvent.setup();
    const updatedTournament = {
      ...groupsPlayoffTournament,
      maxParticipants: 24,
      maxParticipantsPerGroup: 6,
      updatedAt: "2026-11-13T12:00:00.000Z",
    };
    vi.mocked(getTournament).mockResolvedValue({
      data: groupsPlayoffTournament,
    });
    vi.mocked(updateTournament).mockResolvedValue({
      message: "Torneo actualizado correctamente",
      data: updatedTournament,
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    expect(screen.getByLabelText("Lugares en el playoff")).toHaveValue(8);
    expect(screen.getByLabelText("Cantidad de grupos")).toHaveValue(4);
    const maximumPerGroup = screen.getByLabelText(
      "Máximo de participantes por grupo",
    );
    await user.clear(maximumPerGroup);
    await user.type(maximumPerGroup, "6");

    expect(screen.getByLabelText("Cupo máximo de equipos")).toHaveValue(24);
    expect(screen.getByLabelText("Cupo máximo de equipos")).toHaveAttribute(
      "readonly",
    );
    expect(
      screen.getByRole("status", { name: "Resumen de grupos y playoff" }),
    ).toHaveTextContent("Clasifican 2 por grupo · Cupo máximo total: 24");

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).toHaveBeenCalledWith(
      101,
      expect.objectContaining({
        modality: "groups_playoff",
        maxParticipants: 24,
        playoffSpots: 8,
        groupCount: 4,
        maxParticipantsPerGroup: 6,
      }),
      testToken,
    );
  });

  it("propone configuracion para un Grupos + Playoff anterior", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...groupsPlayoffTournament,
        maxParticipants: 16,
        playoffSpots: null,
        groupCount: null,
        maxParticipantsPerGroup: null,
      },
    });
    renderPage();

    expect(await screen.findAllByText("Configuración pendiente")).toHaveLength(
      4,
    );
    await user.click(screen.getByRole("button", { name: "Editar torneo" }));

    expect(screen.getByLabelText("Lugares en el playoff")).toHaveValue(8);
    expect(screen.getByLabelText("Cantidad de grupos")).toHaveValue(4);
    expect(
      screen.getByLabelText("Máximo de participantes por grupo"),
    ).toHaveValue(4);
    expect(screen.getByLabelText("Cupo máximo de equipos")).toHaveValue(16);
  });

  it("muestra la cantidad de rondas guardada para un torneo Suizo", async () => {
    vi.mocked(getTournament).mockResolvedValue({ data: swissTournament });
    renderPage();

    expect(await screen.findByText("Suizo")).toBeInTheDocument();
    expect(
      screen.getByText("Rondas del sistema Suizo").parentElement,
    ).toHaveTextContent("5");
  });

  it("permite ajustar las rondas Suizas mientras las inscripciones estan abiertas", async () => {
    const user = userEvent.setup();
    const openSwissTournament = {
      ...swissTournament,
      status: "open" as const,
    };
    vi.mocked(getTournament).mockResolvedValue({ data: openSwissTournament });
    vi.mocked(updateTournament).mockResolvedValue({
      message: "Torneo actualizado correctamente",
      data: { ...openSwissTournament, swissRounds: 6 },
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    expect(screen.getByLabelText("Modalidad")).toBeDisabled();
    expect(screen.getByLabelText("Cupo máximo de equipos")).toBeDisabled();
    const roundsInput = screen.getByLabelText("Cantidad de rondas");
    expect(roundsInput).toBeEnabled();
    await user.clear(roundsInput);
    await user.type(roundsInput, "6");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).toHaveBeenCalledWith(
      101,
      expect.objectContaining({
        modality: "swiss",
        maxParticipants: 16,
        swissRounds: 6,
      }),
      testToken,
    );
  });

  it("bloquea las rondas Suizas cuando el torneo ya comenzo", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...swissTournament, status: "in_progress" },
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );

    expect(screen.getByLabelText("Cantidad de rondas")).toBeDisabled();
  });

  it("permite convertir un torneo en borrador a participación individual", async () => {
    const user = userEvent.setup();
    const updatedTournament = {
      ...tournament,
      isTeamTournament: false,
      minTeamMembers: null,
      maxTeamMembers: null,
    };
    vi.mocked(updateTournament).mockResolvedValue({
      message: "Torneo actualizado correctamente",
      data: updatedTournament,
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    await user.click(screen.getByLabelText("Individual"));

    expect(
      screen.getByLabelText("Cupo máximo de personas"),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Mínimo de integrantes por equipo"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).toHaveBeenCalledWith(
      101,
      expect.objectContaining({
        isTeamTournament: false,
        minTeamMembers: null,
        maxTeamMembers: null,
      }),
      testToken,
    );
  });

  it("valida los límites de integrantes antes de guardar", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    const minimumInput = screen.getByLabelText(
      "Mínimo de integrantes por equipo",
    );
    const maximumInput = screen.getByLabelText(
      "Máximo de integrantes por equipo",
    );
    await user.clear(minimumInput);
    await user.type(minimumInput, "6");
    await user.clear(maximumInput);
    await user.type(maximumInput, "4");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "El máximo de integrantes no puede ser menor que el mínimo.",
    );
  });

  it("impide guardar fechas inconsistentes", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );
    const deadlineInput = screen.getByLabelText("Cierre de inscripción");
    await user.clear(deadlineInput);
    await user.type(deadlineInput, "2026-11-20");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateTournament).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "La fecha límite de inscripción no puede ser posterior al inicio.",
    );
  });

  it("solicita confirmación y elimina un torneo en borrador", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteTournament).mockResolvedValue({
      message: "Torneo eliminado correctamente",
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Eliminar torneo" }),
    );
    expect(
      screen.getByRole("heading", { name: "¿Eliminar este torneo?" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));

    expect(deleteTournament).toHaveBeenCalledWith(101, testToken);
    expect(
      await screen.findByText("Torneo eliminado correctamente"),
    ).toBeInTheDocument();
  });

  it("permite al administrador retirar y restaurar un torneo finalizado", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    testRole.value = "administrador";
    const user = userEvent.setup();
    const finalized = {
      ...tournament,
      status: "finished" as const,
      organizerAccountId: 27,
    };
    vi.mocked(getTournament).mockResolvedValue({ data: finalized });
    vi.mocked(updateTournamentArchive)
      .mockResolvedValueOnce({
        message: "Torneo retirado.",
        data: {
          ...finalized,
          isArchived: true,
          archiveRecord: {
            administratorId: 1,
            reason: "Duplicado",
            archivedAt: tournament.createdAt,
          },
        },
      })
      .mockResolvedValueOnce({
        message: "Torneo restaurado.",
        data: { ...finalized, isArchived: false },
      });

    const view = renderPage();
    try {
      await user.click(
        await screen.findByRole("button", { name: "Retirar torneo" }),
      );
      const retire = within(
        screen.getByRole("dialog", { name: "¿Retirar el torneo?" }),
      );
      expect(
        retire.getByRole("button", { name: "Retirar torneo" }),
      ).toBeDisabled();
      await user.type(
        retire.getByRole("textbox", { name: "Motivo del retiro" }),
        "Duplicado",
      );
      await user.click(retire.getByRole("button", { name: "Retirar torneo" }));
      expect(updateTournamentArchive).toHaveBeenCalledWith(
        101,
        "Duplicado",
        testToken,
      );
      expect(await screen.findByText("Duplicado")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Torneos retirados" }),
      ).toHaveAttribute("href", "/tournaments/archived");
      expect(
        screen.queryByRole("button", { name: "Editar torneo" }),
      ).not.toBeInTheDocument();
      expect(deleteTournament).not.toHaveBeenCalled();

      await user.click(
        screen.getByRole("button", { name: "Restaurar torneo" }),
      );
      const restore = within(
        screen.getByRole("dialog", { name: "¿Restaurar el torneo?" }),
      );
      await user.click(
        restore.getByRole("button", { name: "Restaurar torneo" }),
      );
      expect(updateTournamentArchive).toHaveBeenLastCalledWith(
        101,
        null,
        testToken,
      );
      expect(
        await screen.findByRole("link", { name: /Ver tablero de partidas/ }),
      ).toHaveTextContent("Finalizado");
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("explica por qué un torneo abierto no se puede eliminar", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "open" },
    });
    renderPage();

    expect(
      await screen.findByText(/ya no puede eliminarse/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Eliminar torneo" }),
    ).not.toBeInTheDocument();
  });

  it("bloquea las reglas de participación cuando el torneo está abierto", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "open" },
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );

    expect(screen.getByLabelText("Individual")).toBeDisabled();
    expect(screen.getByLabelText("Por equipos")).toBeDisabled();
    expect(screen.getByLabelText("Cupo máximo de equipos")).toBeDisabled();
    expect(
      screen.getByText(/quedó bloqueada al abrir las inscripciones/),
    ).toBeInTheDocument();
  });

  it("bloquea la configuracion de grupos cuando el torneo esta abierto", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...groupsPlayoffTournament, status: "open" },
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Editar torneo" }),
    );

    expect(screen.getByLabelText("Modalidad")).toBeDisabled();
    expect(screen.getByLabelText("Lugares en el playoff")).toBeDisabled();
    expect(screen.getByLabelText("Cantidad de grupos")).toBeDisabled();
    expect(
      screen.getByLabelText("Máximo de participantes por grupo"),
    ).toBeDisabled();
  });

  it("muestra el detalle individual sin controles de equipos", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        isTeamTournament: false,
        minTeamMembers: null,
        maxTeamMembers: null,
      },
    });
    renderPage();

    expect(await screen.findByText("Individual")).toBeInTheDocument();
    expect(screen.getByText("16 personas")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Inscripciones individuales" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir inscripciones" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Inscribir equipo" }),
    ).not.toBeInTheDocument();
  });

  it("permite inscribirse y retirarse de un torneo individual desde el detalle", async () => {
    const user = userEvent.setup();
    vi.mocked(getIndividualRegistrations).mockResolvedValue({
      data: { count: 2, isRegistered: false },
    });
    vi.mocked(setIndividualRegistration)
      .mockResolvedValueOnce({ data: { count: 3, isRegistered: true } })
      .mockResolvedValueOnce({ data: { count: 2, isRegistered: false } });

    render(
      <IndividualRegistrationsPanel
        tournament={{ ...tournament, status: "open", isTeamTournament: false }}
        token={testToken}
        canRegister
        canManage={false}
        isOpening={false}
        onOpen={async () => {}}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: "Inscribirme" }),
    );
    expect(setIndividualRegistration).toHaveBeenCalledWith(
      101,
      true,
      testToken,
    );
    expect(await screen.findByText("3 / 16")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Cancelar mi inscripción" }),
    );
    expect(setIndividualRegistration).toHaveBeenCalledWith(
      101,
      false,
      testToken,
    );
    expect(await screen.findByText("2 / 16")).toBeInTheDocument();
  });

  it("bloquea la gestión de un administrador al inscribirse y la recupera al cancelar", async () => {
    testRole.value = "administrador";
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        status: "open",
        isTeamTournament: false,
        viewerIsParticipating: false,
      },
    });
    vi.mocked(getIndividualRegistrations).mockResolvedValue({
      data: { count: 2, isRegistered: false },
    });
    vi.mocked(setIndividualRegistration)
      .mockResolvedValueOnce({ data: { count: 3, isRegistered: true } })
      .mockResolvedValueOnce({ data: { count: 2, isRegistered: false } });
    renderPage();
    expect(
      await screen.findByRole("button", { name: "Editar torneo" }),
    ).toBeVisible();
    await user.click(
      await screen.findByRole("button", { name: "Inscribirme" }),
    );
    expect(
      await screen.findByRole("button", { name: "Cancelar mi inscripción" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Editar torneo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Retirar torneo" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Cerrar inscripciones y sortear" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Cancelar mi inscripción" }),
    );
    expect(
      await screen.findByRole("button", { name: "Editar torneo" }),
    ).toBeVisible();
  });

  it("muestra el tablero sin acciones de marcador para un administrador inscrito", async () => {
    testRole.value = "administrador";
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        status: "in_progress",
        viewerIsParticipating: true,
      },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({
      data: {
        format: "league",
        teams: [
          { id: 1, name: "Halcones" },
          { id: 2, name: "Pumas" },
        ],
        sections: [
          { title: "Fecha 1", slots: [{ kind: "match", teamIds: [1, 2] }] },
        ],
        createdAt: tournament.createdAt,
      },
    });
    renderPage("/tournaments/101/matches");
    expect(
      await screen.findByRole("table", { name: "Tabla de posiciones" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Cargar marcador/ }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reprogramar/ })).toBeNull();
  });

  it("abre las inscripciones desde el detalle del torneo", async () => {
    const user = userEvent.setup();
    const openTournament = { ...tournament, status: "open" as const };
    vi.mocked(updateTournamentStatus).mockResolvedValue({
      message: "Estado del torneo actualizado correctamente",
      data: openTournament,
    });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Abrir inscripciones" }),
    );

    expect(updateTournamentStatus).toHaveBeenCalledWith(101, "open", testToken);
    expect(
      await screen.findByText("Estado del torneo actualizado correctamente"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Inscribir equipo" }),
    ).toBeDisabled();
  });

  it("cierra las inscripciones de una Liga por equipos y muestra el calendario en preparación", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValueOnce({
      data: { ...tournament, status: "open" },
    });
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "preparing" },
    });
    vi.mocked(updateTournamentStatus).mockResolvedValue({
      message: "Estado del torneo actualizado correctamente",
      data: { ...tournament, status: "preparing" },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({
      data: {
        format: "league",
        teams: [
          { id: 201, name: "Halcones" },
          { id: 202, name: "Pumas" },
          { id: 203, name: "Lobos" },
        ],
        sections: [
          {
            title: "Fecha 1",
            slots: [
              { kind: "bye", teamIds: [203] },
              { kind: "match", teamIds: [201, 202] },
            ],
          },
        ],
        createdAt: "2026-11-28T11:00:00.000Z",
      },
    });
    renderPage();

    const summary = await screen.findByRole("link", {
      name: "Ver tablero de partidas de Torneo Apertura",
    });
    expect(summary).toHaveAttribute("href", "/tournaments/101/matches");
    const openDates = summary.querySelectorAll("time");
    expect(Array.from(openDates, (date) => date.dateTime)).toEqual([
      "2026-11-01",
    ]);
    expect(getTournamentInitialDraw).not.toHaveBeenCalled();

    await user.click(
      await screen.findByRole("button", {
        name: "Cerrar inscripciones y sortear",
      }),
    );

    expect(updateTournamentStatus).toHaveBeenCalledWith(
      101,
      "preparing",
      testToken,
    );
    const board = within(
      await screen.findByRole("region", { name: "Partidas" }),
    );
    expect(
      await board.findByRole("heading", { name: "Preparar calendario" }),
    ).toBeVisible();
    expect(
      board.queryByRole("button", { name: /^Cargar marcador/ }),
    ).toBeNull();
    expect(
      board.getByRole("button", { name: "Confirmar calendario e iniciar" }),
    ).toBeVisible();
    const table = await board.findByRole("table", {
      name: "Tabla de posiciones",
    });
    expect(
      within(table).getByRole("rowheader", { name: "Lobos" }),
    ).toBeInTheDocument();
    const fixtures = within(
      board.getByRole("list", { name: "Cruces de Fecha 1" }),
    );
    expect(fixtures.getAllByRole("listitem")).toHaveLength(1);
    expect(fixtures.getByRole("listitem")).toHaveTextContent(/Halcones.*Pumas/);
    expect(
      board.getByRole("button", { name: "Reprogramar Halcones contra Pumas" }),
    ).toBeVisible();
  });

  it("muestra el avance de la llave y la lista del sorteo individual", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        organizerAccountId: 2,
        modality: "single_elimination",
        status: "in_progress",
        isTeamTournament: false,
      },
    });
    vi.mocked(getIndividualRegistrations).mockResolvedValue({
      data: { count: 4, isRegistered: false },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({
      data: {
        format: "single_elimination",
        createdAt: "2026-11-05T10:00:00Z",
        participants: [
          { id: 21, name: "Alex" },
          { id: 22, name: "Bela" },
          { id: 23, name: "Cristi" },
          { id: 24, name: "Dani" },
        ],
        sections: [
          {
            title: "Primera ronda",
            slots: [
              { kind: "match", participantIds: [21, 22] },
              { kind: "match", participantIds: [23, 24] },
            ],
          },
        ],
        results: [{ roundIndex: 0, matchIndex: 0, winnerId: 21 }],
      },
    });
    renderPage();

    const hero = within(
      await screen.findByRole("link", {
        name: "Ver tablero de partidas de Torneo Apertura",
      }),
    );
    expect(await hero.findByText("Final")).toBeInTheDocument();
    expect(hero.getAllByText("Alex")).toHaveLength(2);
    expect(hero.getByText("Por definir")).toBeInTheDocument();

    const roster = within(
      screen.getByRole("region", { name: "Participantes" }),
    );
    expect(
      roster.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["Alex", "Bela", "Cristi", "Dani"]);
    expect(getTournamentInitialDraw).toHaveBeenCalledTimes(1);
  });

  it("abre el tablero del torneo desde su propia URL", async () => {
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        modality: "free_for_all",
        status: "in_progress",
        isTeamTournament: false,
      },
    });
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({
      data: {
        format: "free_for_all",
        participants: [
          { id: 1, name: "Alex" },
          { id: 2, name: "Bela" },
          { id: 3, name: "Cristi" },
        ],
        sections: [
          {
            title: "Partida inicial",
            slots: [{ kind: "match", participantIds: [1, 2, 3] }],
          },
        ],
        createdAt: "2026-11-29T11:00:00.000Z",
      },
    });
    renderPage("/tournaments/101/matches");

    expect(
      await screen.findByRole("heading", { name: "Partida única" }),
    ).toBeInTheDocument();
    const table = within(
      screen.getByRole("table", { name: "Participantes en partida" }),
    );
    expect(
      table.getAllByRole("rowheader").map((row) => row.textContent),
    ).toEqual(["Alex", "Bela", "Cristi"]);
    expect(screen.queryByText("vs.")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Volver al detalle/ }),
    ).toHaveAttribute("href", "/tournaments/101");
  });

  it("hace avanzar al ganador de Gauntlet y habilita el cierre al resolver el último duelo", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    const gauntlet = {
      ...tournament,
      modality: "gauntlet" as const,
      isTeamTournament: false,
      status: "in_progress" as const,
    };
    vi.mocked(getTournament).mockResolvedValue({ data: gauntlet });
    const draw: TournamentInitialDraw = {
      format: "gauntlet",
      createdAt: tournament.createdAt,
      participants: [
        { id: 1, name: "Alex" },
        { id: 2, name: "Bela" },
        { id: 3, name: "Dani" },
      ],
      sections: [
        {
          title: "Primer duelo",
          slots: [
            { kind: "match", participantIds: [1, 2] },
            { kind: "queue", participantIds: [3] },
          ],
        },
      ],
    };
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
    vi.mocked(updateTournamentMatchResult).mockImplementation(
      async (_id, decision) => {
        if (decision.winnerId === null)
          throw new Error("El recorrido solo registra marcadores");
        draw.results = [
          ...(draw.results ?? []),
          {
            roundIndex: decision.roundIndex,
            matchIndex: decision.matchIndex,
            winnerId: decision.winnerId,
            score: decision.score,
          },
        ];
        return { data: { ...draw } };
      },
    );
    vi.mocked(updateTournamentStatus).mockResolvedValue({
      message: "Torneo finalizado",
      data: { ...gauntlet, status: "finished" },
    });
    const view = renderPage("/tournaments/101/matches");
    try {
      const first = await screen.findByRole("button", {
        name: "Cargar marcador de Duelo inicial",
      });
      expect(
        screen.queryByRole("button", { name: "Cargar marcador de Desafío 2" }),
      ).not.toBeInTheDocument();
      await user.click(first);
      const enter = async (
        left: string,
        right: string,
        score: [string, string],
      ) => {
        const dialog = within(
          screen.getByRole("dialog", { name: "Cargar marcador" }),
        );
        await user.type(
          dialog.getByRole("spinbutton", { name: `Puntos de ${left}` }),
          score[0],
        );
        await user.type(
          dialog.getByRole("spinbutton", { name: `Puntos de ${right}` }),
          score[1],
        );
        await user.click(
          dialog.getByRole("button", { name: "Confirmar resultado" }),
        );
      };
      await enter("Alex", "Bela", ["3", "1"]);
      expect(
        screen.queryByRole("button", { name: "Finalizar torneo" }),
      ).not.toBeInTheDocument();
      await user.click(
        await screen.findByRole("button", {
          name: "Cargar marcador de Desafío 2",
        }),
      );
      await enter("Alex", "Dani", ["0", "2"]);
      expect(updateTournamentMatchResult).toHaveBeenLastCalledWith(
        101,
        {
          roundIndex: 1,
          matchIndex: 0,
          entrantIds: [1, 3],
          expectedWinnerId: null,
          winnerId: 3,
          score: [0, 2],
        },
        testToken,
      );
      expect(screen.getByText("Ganador del torneo")).toHaveTextContent("Dani");
      expect(
        screen.queryByRole("button", {
          name: "Deshacer resultado de Duelo inicial",
        }),
      ).not.toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Finalizar torneo" }),
      );
      await user.click(
        within(
          screen.getByRole("dialog", { name: "¿Finalizar el torneo?" }),
        ).getByRole("button", { name: "Confirmar cierre" }),
      );
      expect(updateTournamentStatus).toHaveBeenCalledWith(
        101,
        "finished",
        testToken,
      );
      expect(await screen.findByText("Torneo finalizado.")).toBeInTheDocument();
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("ordena un empate final del Suizo con justificación y vuelve al puesto compartido", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: {
        ...tournament,
        modality: "swiss",
        swissRounds: 1,
        status: "in_progress",
      },
    });
    const draw: TournamentInitialDraw = {
      format: "swiss",
      createdAt: tournament.createdAt,
      teams: [
        { id: 1, name: "Pumas" },
        { id: 2, name: "Zorros" },
        { id: 3, name: "Halcones" },
        { id: 4, name: "Lobos" },
      ],
      sections: [
        {
          title: "Ronda 1",
          slots: [
            { kind: "match", teamIds: [1, 2] },
            { kind: "match", teamIds: [3, 4] },
          ],
        },
      ],
      results: [
        { roundIndex: 0, matchIndex: 0, winnerId: 1, score: [5, 1] },
        { roundIndex: 0, matchIndex: 1, winnerId: 3, score: [5, 1] },
      ],
    };
    const tieBreak = {
      order: [3, 1],
      reason: "Criterio de desempate del torneo.",
    };
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
    vi.mocked(updateSwissTieBreak)
      .mockResolvedValueOnce({ data: { ...draw, swissTieBreaks: [tieBreak] } })
      .mockResolvedValueOnce({ data: draw });

    const view = renderPage("/tournaments/101/matches");
    try {
      await user.click(
        await screen.findByRole("button", { name: "Desempatar el puesto 1" }),
      );
      const modal = () =>
        within(screen.getByRole("dialog", { name: "Desempatar el puesto 1" }));
      const save = modal().getByRole("button", { name: "Guardar desempate" });
      expect(save).toBeDisabled();
      await user.click(
        modal().getByRole("button", { name: "Subir a Halcones" }),
      );
      await user.type(
        modal().getByRole("textbox", { name: "Justificación del orden" }),
        tieBreak.reason,
      );
      await user.click(save);
      const group = { entrantIds: [1, 3], points: 1, scoredPoints: 5 };
      expect(updateSwissTieBreak).toHaveBeenLastCalledWith(
        101,
        { ...group, expected: null, tieBreak },
        testToken,
      );
      const table = within(
        screen.getByRole("table", { name: "Clasificación del Suizo" }),
      );
      const place = (name: RegExp) =>
        within(table.getByRole("row", { name })).getAllByRole("cell")[0];
      expect(place(/Halcones/)).toHaveTextContent(/^1$/);
      expect(place(/Pumas/)).toHaveTextContent(/^2$/);
      expect(place(/Lobos/)).toHaveTextContent(/^3$/);
      expect(place(/Zorros/)).toHaveTextContent(/^3$/);

      await user.click(screen.getByText("Justificación del puesto 1"));
      expect(screen.getByText(tieBreak.reason)).toBeVisible();
      await user.click(
        screen.getByRole("button", { name: "Editar desempate del puesto 1" }),
      );
      await user.click(
        modal().getByRole("button", { name: "Compartir puesto" }),
      );
      expect(updateSwissTieBreak).toHaveBeenLastCalledWith(
        101,
        { ...group, expected: tieBreak, tieBreak: null },
        testToken,
      );
      expect(place(/Pumas/)).toHaveTextContent(/^1$/);
      expect(
        screen.getByRole("button", { name: "Finalizar torneo" }),
      ).toBeEnabled();
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it("avanza una liga individual y muestra su tabla final al cerrarla", async () => {
    const prototype = HTMLDialogElement.prototype;
    Object.defineProperties(prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    const user = userEvent.setup();
    const league = {
      ...tournament,
      isTeamTournament: false,
      status: "in_progress" as const,
    };
    vi.mocked(getTournament).mockResolvedValue({ data: league });
    const draw: TournamentInitialDraw = {
      format: "league",
      createdAt: "2026-11-05T10:00:00Z",
      participants: [
        { id: 21, name: "Alex" },
        { id: 22, name: "Bela" },
        { id: 23, name: "Cristi" },
      ],
      sections: [
        [21, 22, 23],
        [23, 21, 22],
        [22, 23, 21],
      ].map(([left, right, free], index) => ({
        title: `Fecha ${index + 1}`,
        slots: [
          { kind: "bye", participantIds: [free] },
          { kind: "match", participantIds: [left, right] },
        ],
      })),
    };
    vi.mocked(getTournamentInitialDraw).mockResolvedValue({ data: draw });
    vi.mocked(updateLeagueResult).mockImplementation(async (_id, decision) => {
      const { roundIndex, matchIndex, score } = decision;
      draw.leagueResults = (draw.leagueResults ?? []).filter(
        (item) =>
          item.roundIndex !== roundIndex || item.matchIndex !== matchIndex,
      );
      if (score) draw.leagueResults.push({ roundIndex, matchIndex, score });
      return { data: { ...draw } };
    });
    vi.mocked(updateTournamentStatus).mockResolvedValue({
      message: "Liga finalizada",
      data: { ...league, status: "finished" },
    });

    const view = renderPage("/tournaments/101/matches");
    try {
      const dates = await screen.findByRole("combobox", {
        name: "Elegir fecha",
      });
      const positions = within(
        screen.getByRole("table", { name: "Tabla de posiciones" }),
      );
      const alexPoints = () =>
        within(positions.getByRole("row", { name: /^Alex/ }))
          .getAllByRole("cell")
          .at(-1);
      async function record(
        left: string,
        right: string,
        score: [number, number],
        editing = false,
      ) {
        await user.click(
          screen.getByRole("button", {
            name: `${editing ? "Editar" : "Cargar"} marcador de ${left} contra ${right}`,
          }),
        );
        const modal = within(
          screen.getByRole("dialog", { name: "Confirmar marcador" }),
        );
        const scoreInputs = [
          modal.getByRole("spinbutton", { name: left }),
          modal.getByRole("spinbutton", { name: right }),
        ];
        for (const [index, input] of scoreInputs.entries()) {
          await user.clear(input);
          await user.type(input, String(score[index]));
        }
        await user.click(
          modal.getByRole("button", { name: "Guardar resultado" }),
        );
      }

      expect(
        screen.queryByRole("button", { name: "Finalizar liga" }),
      ).not.toBeInTheDocument();
      await record("Alex", "Bela", [2, 0]);
      expect(updateLeagueResult).toHaveBeenCalledWith(
        101,
        { roundIndex: 0, matchIndex: 1, score: [2, 0], expectedScore: null },
        testToken,
      );
      expect(dates).toHaveValue("1");
      expect(alexPoints()).toHaveTextContent("3");

      await user.selectOptions(dates, "0");
      await record("Alex", "Bela", [0, 0], true);
      expect(alexPoints()).toHaveTextContent("1");
      await user.click(
        screen.getByRole("button", {
          name: "Deshacer resultado de Alex contra Bela",
        }),
      );
      const undo = within(
        screen.getByRole("dialog", { name: "¿Deshacer resultado?" }),
      );
      await user.click(
        undo.getByRole("button", { name: "Deshacer resultado" }),
      );
      expect(alexPoints()).toHaveTextContent("0");

      await record("Alex", "Bela", [2, 0]);
      await user.selectOptions(dates, "1");
      await record("Cristi", "Alex", [0, 0]);
      await user.selectOptions(dates, "2");
      await record("Bela", "Cristi", [1, 0]);
      expect(alexPoints()).toHaveTextContent("4");

      await user.click(screen.getByRole("button", { name: "Finalizar liga" }));
      await user.click(
        within(
          screen.getByRole("dialog", { name: "¿Finalizar la liga?" }),
        ).getByRole("button", { name: "Confirmar cierre" }),
      );
      expect(updateTournamentStatus).toHaveBeenCalledWith(
        101,
        "finished",
        testToken,
      );
      expect(
        await screen.findByRole("table", { name: "Tabla final de posiciones" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Editar marcador/ }),
      ).not.toBeInTheDocument();
    } finally {
      view.unmount();
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });

  it.each(["organizador", "administrador"] as const)(
    "inscribe un equipo disponible como %s y actualiza el listado",
    async (role) => {
      testRole.value = role;
      const user = userEvent.setup();
      vi.mocked(getTournament).mockResolvedValue({
        data: { ...tournament, status: "open" },
      });
      vi.mocked(listTeams).mockResolvedValue({
        data: [
          {
            id: 201,
            name: "Los Halcones",
            description: null,
            captainId: 1,
            createdAt: "2026-10-30T10:00:00.000Z",
            updatedAt: "2026-10-30T10:00:00.000Z",
          },
        ],
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      });
      vi.mocked(registerTeamInTournament).mockResolvedValue({
        message: "Equipo inscrito correctamente",
        data: {
          id: 301,
          tournamentId: 101,
          teamId: 201,
          status: "registered",
          createdAt: "2026-10-30T12:00:00.000Z",
          updatedAt: "2026-10-30T12:00:00.000Z",
        },
      });
      renderPage();

      await user.selectOptions(
        await screen.findByLabelText("Equipo a inscribir"),
        "201",
      );
      await user.click(await screen.findByLabelText(/Usuario #1/));
      await user.click(screen.getByLabelText(/Usuario #2/));
      await user.click(
        screen.getByRole("button", { name: "Inscribir equipo" }),
      );

      expect(registerTeamInTournament).toHaveBeenCalledWith(
        101,
        201,
        [1, 2],
        testToken,
      );
      expect(
        await screen.findByText("Equipo inscrito correctamente"),
      ).toBeInTheDocument();
      if (role === "administrador") {
        expect(
          screen.queryByRole("button", { name: "Editar torneo" }),
        ).toBeNull();
        expect(
          screen.queryByRole("button", { name: "Inscribir equipo" }),
        ).toBeNull();
        expect(
          screen.getByRole("heading", { name: "Equipos inscritos" }),
        ).toBeVisible();
      }
    },
  );

  it("muestra los nombres de los integrantes al inscribir", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "open" },
    });
    vi.mocked(listTeams).mockResolvedValue({
      data: [
        {
          id: 201,
          name: "Los Halcones",
          description: null,
          captainId: 1,
          createdAt: "2026-10-30T10:00:00.000Z",
          updatedAt: "2026-10-30T10:00:00.000Z",
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(listTeamMembers).mockResolvedValue({
      data: [
        {
          id: 501,
          userId: 1,
          nombre: "Niko",
          isCaptain: true,
          joinedAt: "2026-10-01T10:00:00.000Z",
        },
        {
          id: 502,
          userId: 2,
          nombre: "Ana",
          isCaptain: false,
          joinedAt: "2026-10-02T10:00:00.000Z",
        },
      ],
    });

    renderPage();

    await user.selectOptions(
      await screen.findByLabelText("Equipo a inscribir"),
      "201",
    );

    expect(await screen.findByText(/Niko/)).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
  });

  it("muestra los nombres del plantel en las inscripciones", async () => {
    vi.mocked(listTournamentRegistrations).mockResolvedValue({
      data: [
        {
          id: 301,
          status: "registered",
          registeredAt: "2026-10-30T12:00:00.000Z",
          updatedAt: "2026-10-30T12:00:00.000Z",
          memberIds: [1, 2],
          memberNames: ["Niko", "Ana"],
          team: { id: 201, name: "Los Halcones" },
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });

    renderPage();

    expect(await screen.findByText(/Niko/)).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
  });

  it("retira un equipo inscrito desde el detalle", async () => {
    const user = userEvent.setup();
    vi.mocked(getTournament).mockResolvedValue({
      data: { ...tournament, status: "open" },
    });
    vi.mocked(listTournamentRegistrations).mockResolvedValue({
      data: [
        {
          id: 301,
          status: "registered",
          registeredAt: "2026-10-30T12:00:00.000Z",
          updatedAt: "2026-10-30T12:00:00.000Z",
          memberIds: [1, 2],
          team: { id: 201, name: "Los Halcones" },
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(withdrawTeamFromTournament).mockResolvedValue({
      message: "Equipo retirado correctamente",
      data: {
        id: 301,
        tournamentId: 101,
        teamId: 201,
        status: "withdrawn",
        createdAt: "2026-10-30T12:00:00.000Z",
        updatedAt: "2026-10-30T13:00:00.000Z",
      },
    });
    renderPage();

    expect(await screen.findByText("Los Halcones")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retirar" }));

    expect(withdrawTeamFromTournament).toHaveBeenCalledWith(
      101,
      201,
      testToken,
    );
    expect(
      await screen.findByText("Equipo retirado correctamente"),
    ).toBeInTheDocument();
  });

  it("muestra el conflicto si el estado cambia antes del borrado", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteTournament).mockRejectedValue(
      new ApiError(409, {
        message: "Solo se pueden eliminar torneos en estado draft",
      }),
    );
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Eliminar torneo" }),
    );
    await user.click(screen.getByRole("button", { name: "Sí, eliminar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Solo se pueden eliminar torneos en estado draft",
    );
  });

  it("muestra un error entendible cuando el torneo no existe", async () => {
    vi.mocked(getTournament).mockRejectedValue(
      new ApiError(404, { message: "Torneo no encontrado" }),
    );
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Torneo no encontrado",
    );
  });

  it("rechaza un identificador inválido sin consultar la API", () => {
    renderPage("/tournaments/no-es-un-id");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "El identificador del torneo no es válido.",
    );
    expect(getTournament).not.toHaveBeenCalled();
  });
});
