// @vitest-environment jsdom

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import TournamentMatchBoard from "./components/TournamentMatchBoard";
import type { TournamentInitialDraw } from "./api/matches.api";

const teams = [
  { id: 1, name: "Halcones" },
  { id: 2, name: "Pumas" },
  { id: 3, name: "Cóndores" },
  { id: 4, name: "Lobos" },
];
const createdAt = "2026-11-29T11:00:00.000Z";

function teamDraw(
  format: TournamentInitialDraw["format"],
  sections: Extract<TournamentInitialDraw, { teams: unknown }>["sections"],
) {
  return { format, teams, sections, createdAt };
}

function mockMatchDialogs(onTestFinished: (cleanup: () => void) => void) {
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
  onTestFinished(() => {
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
  });
}

describe("tableros de partidas", () => {
  it("carga puntajes de Free-for-All y limita el desempate a los líderes", async ({
    onTestFinished,
  }) => {
    mockMatchDialogs(onTestFinished);
    const save = vi.fn().mockResolvedValue(undefined);
    const draw = teamDraw("free_for_all", [
      {
        title: "Partida inicial",
        slots: [{ kind: "match", teamIds: [1, 2, 3] }],
      },
    ]);
    render(
      <TournamentMatchBoard
        draw={draw}
        settings={{ freeForAllWinMethod: "points" }}
        freeForAllActions={{ save, finish: vi.fn(), refresh: vi.fn() }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cargar puntajes" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Halcones"), {
      target: { value: "8" },
    });
    fireEvent.change(dialog.getByLabelText("Pumas"), {
      target: { value: "8" },
    });
    fireEvent.change(dialog.getByLabelText("Cóndores"), {
      target: { value: "0" },
    });
    expect(dialog.queryByRole("option", { name: "Cóndores" })).toBeNull();
    fireEvent.change(dialog.getByLabelText("Ganador del desempate"), {
      target: { value: "2" },
    });
    fireEvent.change(dialog.getByLabelText("Motivo del desempate"), {
      target: { value: "Desempate presencial" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Guardar puntajes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledWith({
      kind: "scores",
      expectedRevision: 0,
      scores: [
        { entrantId: 1, points: 8 },
        { entrantId: 2, points: 8 },
        { entrantId: 3, points: 0 },
      ],
      tieBreak: { winnerId: 2, reason: "Desempate presencial" },
    });
  });

  it("coloca el pase directo en la ronda siguiente de la llave", () => {
    const draw = teamDraw("single_elimination", [
      {
        title: "Primera ronda",
        slots: [
          { kind: "bye", teamIds: [1] },
          { kind: "match", teamIds: [2, 3] },
        ],
      },
    ]);
    render(<TournamentMatchBoard draw={draw} settings={{}} />);

    const firstRound = within(
      screen.getByRole("heading", { name: "Semifinales" }).closest("section")!,
    );
    expect(firstRound.getByText("Pasa de ronda")).toBeInTheDocument();
    const final = within(
      screen.getByRole("heading", { name: "Final" }).closest("section")!,
    );
    expect(final.getByText("Halcones")).toBeInTheDocument();
    expect(final.getByText(/Ganador.*cruce 2/)).toBeInTheDocument();
  });

  it("muestra los grupos sorteados y reserva los cupos de la llave para clasificados", () => {
    const draw = teamDraw("groups_playoff", [
      { title: "Grupo 1", slots: [{ kind: "group", teamIds: [1, 3] }] },
      { title: "Grupo 2", slots: [{ kind: "group", teamIds: [2, 4] }] },
    ]);
    render(<TournamentMatchBoard draw={draw} settings={{ playoffSpots: 4 }} />);

    const group = within(screen.getByRole("table", { name: "Grupo A" }));
    expect(
      group.getAllByRole("rowheader").map((row) => row.textContent),
    ).toEqual(["Halcones", "Cóndores"]);
    const bracket = within(
      screen.getByRole("region", { name: "Llave eliminatoria" }),
    );
    expect(bracket.getAllByText("Por clasificar")).toHaveLength(4);
    expect(bracket.queryByText("Halcones")).not.toBeInTheDocument();
  });

  it("permite reprogramar un cruce de grupo durante la preparación sin habilitar marcadores", async ({
    onTestFinished,
  }) => {
    mockMatchDialogs(onTestFinished);
    const draw = {
      ...teamDraw("groups_playoff", [
        { title: "Grupo A", slots: [{ kind: "group", teamIds: [1, 3] }] },
        { title: "Grupo B", slots: [{ kind: "group", teamIds: [2, 4] }] },
      ]),
      groupFixtures: [
        [
          {
            title: "Fecha 1",
            slots: [{ kind: "match" as const, teamIds: [1, 3] }],
          },
        ],
        [
          {
            title: "Fecha 1",
            slots: [{ kind: "match" as const, teamIds: [2, 4] }],
          },
        ],
      ],
      roundRobinAdjustment: { revision: 2, updatedBy: 1, updatedAt: createdAt },
    };
    const reschedule = vi.fn().mockResolvedValue(undefined);
    render(
      <TournamentMatchBoard
        draw={draw}
        settings={{ playoffSpots: 2, status: "preparing" }}
        groupActions={{ reschedule, refresh: vi.fn() }}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /^Cargar marcador/ }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Generar playoff" }),
    ).toBeNull();
    fireEvent.click(
      within(screen.getByRole("region", { name: "Grupo B" })).getByRole(
        "button",
        { name: "Reprogramar Pumas contra Lobos" },
      ),
    );
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Nueva fecha"), {
      target: { value: "1" },
    });
    expect(
      dialog.getByLabelText("Motivo del cambio (opcional)"),
    ).not.toBeRequired();
    fireEvent.submit(dialog.getByLabelText("Nueva fecha").closest("form")!);
    await waitFor(() =>
      expect(reschedule).toHaveBeenCalledWith({
        groupIndex: 1,
        roundIndex: 0,
        matchIndex: 0,
        dateIndex: 1,
        expectedRevision: 0,
        expectedDrawRevision: 2,
        reason: "Ajuste durante la preparación",
      }),
    );
  });

  it("muestra ambos grupos y permite guardar el marcador de uno y desempatar el otro", async ({
    onTestFinished,
  }) => {
    mockMatchDialogs(onTestFinished);
    const draw = {
      ...teamDraw("groups_playoff", [
        { title: "Grupo 1", slots: [{ kind: "group", teamIds: [1, 3] }] },
        { title: "Grupo 2", slots: [{ kind: "group", teamIds: [2, 4] }] },
      ]),
      groupFixtures: [
        [{ title: "Fecha 1", slots: [{ kind: "match", teamIds: [1, 3] }] }],
        [{ title: "Fecha 1", slots: [{ kind: "match", teamIds: [2, 4] }] }],
      ],
      groupResults: [
        {
          groupIndex: 0,
          roundIndex: 0,
          matchIndex: 0,
          score: [0, 0] as [number, number],
        },
        {
          groupIndex: 1,
          roundIndex: 0,
          matchIndex: 0,
          score: [0, 2] as [number, number],
        },
      ],
    };
    const generatePlayoff = vi.fn().mockResolvedValue(undefined);
    const saveResult = vi.fn().mockResolvedValue(undefined);
    render(
      <TournamentMatchBoard
        draw={draw}
        settings={{ playoffSpots: 2 }}
        groupActions={{
          generatePlayoff,
          saveResult,
          refresh: vi.fn(),
        }}
      />,
    );
    const [groupA, groupB] = screen.getAllByRole("region", {
      name: /^Grupo [AB]$/,
    });
    expect(
      within(groupA).getByRole("table", { name: "Grupo A" }),
    ).toBeInTheDocument();
    expect(within(groupB).getAllByRole("rowheader")[0]).toHaveTextContent(
      "Lobos",
    );
    fireEvent.click(
      within(groupB).getByRole("button", {
        name: "Editar marcador de Pumas contra Lobos",
      }),
    );
    const scoreDialog = within(screen.getByRole("dialog"));
    fireEvent.change(scoreDialog.getByLabelText("Lobos"), {
      target: { value: "3" },
    });
    fireEvent.click(
      scoreDialog.getByRole("button", { name: "Guardar resultado" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(saveResult).toHaveBeenCalledWith({
      groupIndex: 1,
      roundIndex: 0,
      matchIndex: 0,
      score: [0, 3],
      expectedScore: [0, 2],
    });
    fireEvent.click(screen.getByRole("button", { name: "Generar playoff" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("checkbox", { name: "Cóndores" }));
    fireEvent.change(dialog.getByLabelText("Motivo del desempate"), {
      target: { value: "Ganó el desempate presencial" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Confirmar playoff" }));
    await waitFor(() =>
      expect(generatePlayoff).toHaveBeenCalledWith({
        tieBreaks: [
          {
            groupIndex: 0,
            entrantIds: [3],
            reason: "Ganó el desempate presencial",
          },
        ],
      }),
    );
  });

  it("muestra los cruces iniciales del Suizo y deja las demás rondas pendientes", () => {
    const draw = teamDraw("swiss", [
      {
        title: "Ronda 1",
        slots: [
          { kind: "match", teamIds: [1, 3] },
          { kind: "match", teamIds: [2, 4] },
        ],
      },
    ]);
    render(<TournamentMatchBoard draw={draw} settings={{ swissRounds: 3 }} />);

    expect(screen.getByText("0–0 · Inicio")).toBeInTheDocument();
    expect(screen.getAllByText("vs.")).toHaveLength(2);
    expect(screen.getAllByText("Cruces por definir")).toHaveLength(2);
  });

  it("conserva el orden sorteado de desafiantes en Gauntlet", () => {
    const draw = teamDraw("gauntlet", [
      {
        title: "Primer duelo",
        slots: [
          { kind: "match", teamIds: [1, 3] },
          { kind: "queue", teamIds: [4, 2] },
        ],
      },
    ]);
    render(<TournamentMatchBoard draw={draw} settings={{}} />);

    const steps = within(
      screen.getByRole("list", { name: "Escalera de desafíos" }),
    ).getAllByRole("listitem");
    expect(steps[0]).toHaveTextContent(/Halcones.*Cóndores/);
    expect(steps[1]).toHaveTextContent(/Ganador del duelo anterior.*Lobos/);
    expect(steps[2]).toHaveTextContent(/Ganador del duelo anterior.*Pumas/);
  });

  it("muestra los puntos acumulados y habilita los cruces sorteados del Suizo", () => {
    const draw = {
      ...teamDraw("swiss", [
        {
          title: "Ronda 1",
          slots: [
            { kind: "match", teamIds: [1, 2] },
            { kind: "match", teamIds: [3, 4] },
          ],
        },
        {
          title: "Ronda 2",
          slots: [
            { kind: "match", teamIds: [1, 3] },
            { kind: "match", teamIds: [2, 4] },
          ],
        },
      ]),
      results: [
        {
          roundIndex: 0,
          matchIndex: 0,
          winnerId: 1,
          score: [7, 1] as [number, number],
        },
        {
          roundIndex: 0,
          matchIndex: 1,
          winnerId: 3,
          score: [2, 1] as [number, number],
        },
      ],
    };
    const onDecision = vi.fn();
    render(
      <TournamentMatchBoard
        draw={draw}
        settings={{ swissRounds: 3 }}
        onDecision={onDecision}
      />,
    );
    const table = within(
      screen.getByRole("table", { name: "Clasificación del Suizo" }),
    );
    const points = (name: RegExp) =>
      within(table.getByRole("row", { name })).getAllByRole("cell").at(-1);
    expect(points(/Halcones/)).toHaveTextContent("1");
    expect(points(/Cóndores/)).toHaveTextContent("1");
    expect(points(/Pumas/)).toHaveTextContent("0");
    expect(screen.getByText("7 - 1")).toBeInTheDocument();
    expect(screen.getAllByText("Cruces por definir")).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Cargar marcador de Ronda 2 · cruce 1",
      }),
    );
    expect(onDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        format: "swiss",
        roundIndex: 1,
        entrantIds: [1, 3],
      }),
    );
  });
});
