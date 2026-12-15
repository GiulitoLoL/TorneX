import { apiGet, apiPatch, apiPost } from "./client";

export interface MiniMatch {
  left: number | null;
  right: number | null;
  winner: number | null;
  bye: boolean;
}

export interface TorneXito {
  id: number;
  name: string;
  participants: string[];
  status: "draft" | "active" | "completed" | "cancelled";
  rounds: MiniMatch[][];
}

export interface TorneXitos {
  active: TorneXito | null;
  history: TorneXito[];
}

const base = "/api/torne-xitos";

export function getTorneXitos(token: string, signal?: AbortSignal) {
  return apiGet<TorneXitos>(`${base}/mine`, { token, signal });
}

export function createTorneXito(
  token: string,
  name: string,
  participants: string[],
) {
  return apiPost<TorneXito, { name: string; participants: string[] }>(
    base,
    { name, participants },
    token,
  );
}

export function operateTorneXito(
  token: string,
  id: number,
  operation: "shuffle" | "start" | "close",
) {
  return apiPost<TorneXito, Record<string, never>>(
    `${base}/${id}/${operation}`,
    {},
    token,
  );
}

export function recordTorneXitoWinner(
  token: string,
  id: number,
  round: number,
  match: number,
  winnerId: number,
) {
  return apiPatch<
    TorneXito,
    { round: number; match: number; winnerId: number }
  >(`${base}/${id}/results`, { round, match, winnerId }, token);
}
