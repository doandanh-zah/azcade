import type { Game } from "../../types";
export const steps = ["listing", "media", "build", "review"] as const;
export type Step = (typeof steps)[number];
export function checkGame(game: Game) {
  const issues: { step: Step; field: string; label: string }[] = [];
  if (game.name.trim().length < 2)
    issues.push({
      step: "listing",
      field: "game-name",
      label: game.name.trim()
        ? "Use at least two characters for the game name"
        : "Add a game name",
    });
  if (!game.description.trim())
    issues.push({
      step: "listing",
      field: "description",
      label: "Add a short description",
    });
  if (!game.build || !/\.apk$/i.test(game.build))
    issues.push({ step: "build", field: "apk", label: "Choose a signed APK" });
  return issues;
}
