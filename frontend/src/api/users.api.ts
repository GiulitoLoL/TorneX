import type { PaginatedResponse } from "../types/api";
import { apiDelete, apiGet, apiPatch } from "./client";

export type UserRole = "administrador" | "participante" | "organizador";

export interface AdminUser {
  idUsuario: number;
  nombre: string;
  email: string;
  idRol: number;
  role?: string;
}

export interface ListUsersParams {
  search?: string;
  page?: number;
  limit?: number;
}

interface UsersResponse extends PaginatedResponse<AdminUser> {
  success: boolean;
  totalUsers: number;
  totalPages: number;
  currentPage: number;
}

export function listUsers(
  { search, page = 1, limit = 10 }: ListUsersParams = {},
  token?: string,
) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search) query.set("search", search);

  return apiGet<UsersResponse>(`/api/users?${query.toString()}`, { token });
}

export function assignUserRole(userId: number, role: UserRole, token: string) {
  return apiPatch<
    {
      success: boolean;
      data: { idUsuario: number; idRol: number; role: UserRole };
    },
    { role: UserRole }
  >(`/api/users/${userId}/role`, { role }, token);
}

export function deactivateUser(userId: number, token: string) {
  return apiDelete<{ success: boolean; message: string }>(
    `/api/users/${userId}`,
    token,
  );
}
