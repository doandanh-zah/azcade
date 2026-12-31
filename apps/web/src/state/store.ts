import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Feedback, Game, Session } from "../types";
export const seedGames: Game[] = [
  {
    id: "chill-night",
    name: "Chill Night",
    revision: 3,
    category: "Adventure",
    description: "A quiet night adventure.",
    status: "Changes requested",
    build: "chill-night-1.2.0.apk",
  },
  {
    id: "pixel-courier",
    name: "Pixel Courier",
    category: "Arcade",
    description: "Deliver parcels across a pixel world.",
    status: "Draft",
  },
  {
    id: "rook-rush",
    name: "Rook Rush",
    category: "Board",
    description: "Chess puzzles against the clock.",
    build: "rook-rush-2.3.1.apk",
    maker: "Quiet Pawn",
    revision: 2,
    status: "In review",
  },
  {
    id: "neon-garden",
    name: "Neon Garden",
    category: "Puzzle",
    maker: "Neon Studio",
    description: "Grow a garden of light.",
    revision: 1,
    build: "neon-garden-1.0.apk",
    status: "In review",
  },
];
interface State {
  games: Game[];
  session: Session | null;
  selectedId: string;
  feedback: Feedback[];
  wallet: string;
  signIn: (s: Session) => void;
  signOut: () => void;
  select: (id: string) => void;
  createGame: (name: string, category: string, build?: string) => Game;
  updateGame: (id: string, values: Partial<Game>) => void;
  sendFeedback: (f: Feedback) => void;
  setWallet: (s: string) => void;
}
export const useStore = create<State>()(
  persist(
    (set, get) => ({
      games: seedGames,
      session: null,
      selectedId: "chill-night",
      feedback: [],
      wallet: "",
      signIn: (session) => set({ session }),
      signOut: () => set({ session: null }),
      select: (selectedId) => set({ selectedId }),
      createGame: (name, category, build) => {
        const game: Game = {
          id: crypto.randomUUID(),
          name,
          category,
          description: "",
          status: "Draft",
          build,
        };
        set((s) => ({ games: [...s.games, game], selectedId: game.id }));
        return game;
      },
      updateGame: (id, values) =>
        set((s) => ({
          games: s.games.map((g) => (g.id === id ? { ...g, ...values } : g)),
        })),
      sendFeedback: (f) =>
        set((s) => ({
          feedback: [...s.feedback, f],
          games: s.games.map((g) =>
            g.id === f.gameId ? { ...g, status: "Changes requested" } : g,
          ),
        })),
      setWallet: (wallet) => set({ wallet }),
    }),
    {
      name: "azcade-web-demo-v1",
      merge: (persisted, current) => {
        const old = persisted as Partial<State> | undefined;
        const games = old?.games || current.games;
        return {
          ...current,
          ...old,
          games: [
            ...games.map((g) =>
              g.id === "chill-night" && g.revision == null
                ? { ...g, revision: 3 }
                : g,
            ),
            ...seedGames.filter((x) => !games.some((y) => y.id === x.id)),
          ],
        };
      },
    },
  ),
);
export const useUi = create<{
  slide: number;
  setSlide: (slide: number) => void;
  filter: string;
  setFilter: (filter: string) => void;
}>((set) => ({
  slide: 0,
  setSlide: (slide) => set({ slide }),
  filter: "All",
  setFilter: (filter) => set({ filter }),
}));
