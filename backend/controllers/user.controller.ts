import { Request, Response } from "express";
import { Op } from "sequelize";

import database from "../config/database.js";
import Role from "../models/role.js";
import User from "../models/user.js";
import { entityIdSchema } from "../schemas/id.schema.js";

// --- OBTENER TODOS ---
export const getAllUsers = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    // Obtener paginacion (ej: /user?page=1&limit=10)
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const offset = (page - 1) * limit;

    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const searchById = /^\d+$/.test(search);

    const { count, rows: users } = await User.findAndCountAll({
      attributes: { exclude: ["password"] },
      where: search
        ? searchById
          ? { idUsuario: Number(search) }
          : { nombre: { [Op.iLike]: `%${search}%` } }
        : undefined,
      limit: limit,
      offset: offset,
      order: [["createdAt", "DESC"]],
    });

    const roles = await Role.findAll({
      attributes: ["idRol", "nombre"],
    });
    const roleNames = new Map(roles.map((role) => [role.idRol, role.nombre]));

    return res.status(200).json({
      success: true,
      totalUsers: count,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      data: users.map((user) => ({
        ...user.toJSON(),
        role: roleNames.get(user.idRol),
      })),
    });
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Error desconocido";

    return res.status(500).json({
      success: false,
      message: "Error al obtener los usuarios",
      error: errorMessage,
    });
  }
};

// --- OBTENER POR ID ---
export const getUserById = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    // Recupero el usuario del middleware
    const user = res.locals.user;

    return res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Error desconocido";

    return res.status(500).json({
      success: false,
      message: "Error al obtener el usuario",
      error: errorMessage,
    });
  }
};

// --- ACTUALIZAR USUARIO ---
export const updateUser = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  try {
    // Recupero el usuario del middleware
    const user = res.locals.user;

    const { nombre, email, idRol } = req.body ?? {};

    if (idRol !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Para asignar un rol usá la ruta de asignación de roles",
      });
    }

    await user.update({
      nombre: nombre ?? user.nombre,
      email: email ?? user.email,
    });

    const userResponse = user.toJSON();
    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message: "Usuario actualizado con exito",
      data: userResponse,
    });
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Error desconocido";
    return res.status(500).json({
      success: false,
      message: "Error al actualizar el usuario",
      error: errorMessage,
    });
  }
};

export const deleteUser = async (
  req: Request,
  res: Response,
): Promise<Response> => {
  const target = entityIdSchema.max(2_147_483_647).safeParse(req.params.id);
  if (!target.success) {
    return res.status(400).json({
      success: false,
      message: "El identificador del usuario no es válido",
    });
  }
  if (target.data === res.locals.authUser.idUsuario) {
    return res.status(403).json({
      success: false,
      message: "No podés dar de baja tu propia cuenta",
    });
  }

  try {
    const outcome = await database.transaction(async (transaction) => {
      const user = await User.findByPk(target.data, {
        attributes: ["idUsuario", "idRol", "sessionVersion"],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) return "not_found";

      const role = await Role.findByPk(user.idRol, { transaction });
      if (role?.nombre !== "participante" && role?.nombre !== "organizador") {
        return "forbidden";
      }

      await user.increment("sessionVersion", { transaction });
      await user.destroy({ transaction });
      return "deactivated";
    });

    if (outcome === "not_found") {
      return res.status(404).json({
        success: false,
        message: "El usuario especificado no existe o ya fue dado de baja",
      });
    }
    if (outcome === "forbidden") {
      return res.status(403).json({
        success: false,
        message:
          "Solo se pueden dar de baja cuentas de participantes u organizadores",
      });
    }
    return res.status(200).json({
      success: true,
      message: "Usuario dado de baja",
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "No se pudo dar de baja la cuenta",
    });
  }
};
