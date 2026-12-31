import axios from "axios";
import { useStore } from "../state/store";
import type { Game } from "../types";
export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  timeout: 15000,
});
// Mock adapter only. Replace these methods when the backend team provides its contract.
export const gameApi = {
  list: async (): Promise<Game[]> => structuredClone(useStore.getState().games),
  create: async (
    name: string,
    category: string,
    build?: string,
  ): Promise<Game> => useStore.getState().createGame(name, category, build),
  update: async (id: string, values: Partial<Game>): Promise<void> =>
    useStore.getState().updateGame(id, values),
};
