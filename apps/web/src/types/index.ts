export type GameStatus = "Draft" | "In review" | "Live" | "Changes requested";
export interface Game {
  id: string;
  name: string;
  category: string;
  description: string;
  status: GameStatus;
  build?: string;
  media?: string[];
  icon?: string;
  cover?: string;
  maker?: string;
  appeal?: string;
  revision?: number;
}
export interface Feedback {
  gameId: string;
  reasons: string[];
  areas: string[];
  note: string;
}
export interface Session {
  email: string;
  role: "builder" | "admin";
}
