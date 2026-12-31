import { describe, it, expect } from "vitest";
import { checkGame } from "../src/features/editor/checks";
import { seedGames } from "../src/state/store";
describe("submission checklist", () => {
  for (let mask = 0; mask < 8; mask++) {
    it("identifies exactly the missing values " + mask, () => {
      const game = {
        ...seedGames[0],
        name: mask & 1 ? "Sky" : " ",
        description: mask & 2 ? "Fly" : "  ",
        build: mask & 4 ? "Sky.APK" : undefined,
      };
      expect(checkGame(game).map((i) => i.field)).toEqual(
        ["game-name", "description", "apk"].filter(
          (_, i) => !(mask & (1 << i)),
        ),
      );
    });
  }
});
