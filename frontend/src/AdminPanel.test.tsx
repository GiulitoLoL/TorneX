// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";

const token = "token-de-prueba-admin-panel";

const profiles = {
  participante: {
    idUsuario: 6,
    nombre: "Niko",
    email: "niko@example.test",
    idRol: 3,
    role: "participante",
  },
  administrador: {
    idUsuario: 1,
    nombre: "Admin",
    email: "admin@example.test",
    idRol: 1,
    role: "administrador",
  },
};

function renderSession(path: string, role: keyof typeof profiles) {
  window.sessionStorage.setItem("gestion-torneos.session", token);
  let participantActive = true;
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost:3000");
    const endpoint = url.pathname;

    if (endpoint === "/api/auth/me")
      return Response.json({ data: profiles[role] });
    if (endpoint === "/api/organizer-requests/mine")
      return Response.json({ state: "none" });
    if (endpoint === "/api/organizer-requests" && options?.method === "POST")
      return Response.json(
        { data: { id: 1, status: "pending" } },
        { status: 201 },
      );
    if (endpoint === "/api/roles")
      return Response.json({
        success: true,
        data: [
          { idRol: 1, nombre: "administrador" },
          { idRol: 2, nombre: "organizador" },
          { idRol: 3, nombre: "participante" },
        ],
      });
    if (endpoint === "/api/users")
      return Response.json({
        success: true,
        data: participantActive
          ? [
              {
                idUsuario: 6,
                nombre: "Niko",
                email: "niko@example.test",
                idRol: 3,
                role: "participante",
              },
            ]
          : [],
        totalUsers: participantActive ? 1 : 0,
        totalPages: participantActive ? 1 : 0,
        currentPage: 1,
      });
    if (endpoint === "/api/users/6" && options?.method === "DELETE") {
      participantActive = false;
      return Response.json({ success: true, message: "Usuario dado de baja" });
    }
    if (
      endpoint.startsWith("/api/organizer-requests/") &&
      options?.method === "PATCH"
    )
      return Response.json({ data: { id: 1, status: "accepted" } });
    if (endpoint === "/api/organizer-requests")
      return Response.json({
        data: [
          {
            id: 1,
            userId: 6,
            userName: "Niko",
            userEmail: "niko@example.test",
            message: "Tengo experiencia organizando torneos",
            status: "pending",
          },
        ],
        pagination: { page: 1, limit: 5, total: 1, totalPages: 1 },
      });

    return Response.json({
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
  });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return fetchMock;
}

describe("Panel de administración y solicitudes de organizador", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("muestra el botón de solicitud y explicación solo al participante", async () => {
    renderSession("/tournaments", "participante");

    expect(
      await screen.findByRole("button", { name: "Solicitar ser organizador" }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/Un administrador la va a revisar/),
    ).toBeInTheDocument();
  });

  it("envía la solicitud con el mensaje escrito", async () => {
    const user = userEvent.setup();
    const fetchMock = renderSession("/tournaments", "participante");

    await user.click(
      await screen.findByRole("button", { name: "Solicitar ser organizador" }),
    );
    await user.type(
      screen.getByLabelText("¿Por qué querés ser organizador?"),
      "Tengo experiencia organizando torneos",
    );
    await user.click(screen.getByRole("button", { name: "Enviar solicitud" }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([input, options]) =>
          new URL(String(input), "http://localhost:3000").pathname ===
            "/api/organizer-requests" && options?.method === "POST",
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        message: "Tengo experiencia organizando torneos",
      });
    });
    expect(await screen.findByText(/Solicitud enviada/)).toBeInTheDocument();
  });

  it("el administrador ve la solicitud y puede aprobarla", async () => {
    const user = userEvent.setup();
    const fetchMock = renderSession("/admin", "administrador");

    expect(
      await screen.findByRole("heading", { name: "Panel de administrador" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Tengo experiencia organizando torneos"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Aceptar" }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([input, options]) =>
          new URL(String(input), "http://localhost:3000").pathname ===
            "/api/organizer-requests/1" && options?.method === "PATCH",
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        status: "accepted",
      });
    });
  });

  it("el administrador busca usuarios por nombre o id", async () => {
    const user = userEvent.setup();
    const fetchMock = renderSession("/admin", "administrador");

    const search = await screen.findByLabelText("Buscar usuario");
    await user.type(search, "Niko");
    await user.click(screen.getByRole("button", { name: "Buscar" }));

    await waitFor(() => {
      const call = fetchMock.mock.calls
        .filter(
          ([input]) =>
            new URL(String(input), "http://localhost:3000").pathname ===
            "/api/users",
        )
        .at(-1);
      expect(call).toBeDefined();
      expect(
        new URL(String(call?.[0]), "http://localhost:3000").searchParams.get(
          "search",
        ),
      ).toBe("Niko");
    });
    const usersSection = screen.getByRole("region", {
      name: "Usuarios y roles",
    });
    expect(
      await within(usersSection).findByText(/niko@example.test/),
    ).toBeInTheDocument();
  });

  it("el participante no puede acceder al panel", async () => {
    renderSession("/admin", "participante");

    expect(
      await screen.findByRole("heading", { name: "Torneos" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Panel de administrador" }),
    ).not.toBeInTheDocument();
  });

  it("confirma la baja antes de retirar a la cuenta de la lista", async () => {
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
    try {
      const user = userEvent.setup();
      const fetchMock = renderSession("/admin", "administrador");
      const deactivation = await screen.findByRole("button", {
        name: "Dar de baja a Niko",
      });
      await user.click(deactivation);
      expect(screen.getByRole("dialog")).toHaveAccessibleName(
        "¿Dar de baja a Niko?",
      );
      await user.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(
        fetchMock.mock.calls.some(
          ([, options]) => options?.method === "DELETE",
        ),
      ).toBe(false);

      await user.click(deactivation);
      await user.click(screen.getByRole("button", { name: "Confirmar baja" }));
      expect(
        await screen.findByText("Niko quedó dado de baja."),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Dar de baja a Niko" }),
      ).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/users\/6$/),
        expect.objectContaining({ method: "DELETE" }),
      );
    } finally {
      Reflect.deleteProperty(prototype, "showModal");
      Reflect.deleteProperty(prototype, "close");
    }
  });
});
