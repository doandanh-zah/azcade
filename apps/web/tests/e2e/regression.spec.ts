import { expect, test } from "@playwright/test";
test("Back and Forward restore the game as well as the step", async ({
  page: p,
}) => {
  await p.goto("/studio/games");
  await p.getByText("Pixel Courier", { exact: true }).click();
  await p.locator('.editor-v2 a[href="/studio/games"]').first().click();
  await p.getByText("Chill Night", { exact: true }).click();
  await p.locator(".heading-v2").waitFor();
  await p.goBack();
  await p.locator(".ui-table").waitFor();
  await p.goBack();
  await expect(p.getByLabel("Game name")).toHaveValue("Pixel Courier");
  await p.reload();
  await expect(p.getByLabel("Game name")).toHaveValue("Pixel Courier");
  await p.goForward();
  await p.goForward();
  await expect(p.getByLabel("Game name")).toHaveValue("Chill Night");
});
test("changing the sample cancels the previous selection", async ({
  page: p,
}) => {
  await p.goto("/studio/create");
  await p.getByText("Upload APK", { exact: true }).click();
  await p.getByText("Try a sample APK").click();
  await p.locator("details button").evaluateAll((buttons) => {
    (buttons[0] as HTMLElement).click();
    (buttons[2] as HTMLElement).click();
  });
  await expect(p.getByRole("alert")).toContainText("invalid");
  await expect(p.getByText("Create draft")).toBeDisabled();
  await p.goto("/studio/games");
  await expect(p.locator("tbody tr")).toHaveCount(4);
});
test("Create game resumes after login", async ({ page: p }) => {
  await p.goto("/");
  await p.getByText("Create game", { exact: true }).first().click();
  await p.getByText("Continue with Google").click();
  await p.getByText("Enter Studio demo").click();
  await expect(p).toHaveURL(/studio\/create$/);
});
test("developer sign-in has no staff or devnet copy", async ({ page: p }) => {
  await p.goto("/studio/sign-in");
  await p.getByText("Continue with email").click();
  await expect(p.locator("body")).not.toContainText(
    /staff sign in|devnet|Building a game/i,
  );
});
test("review lists only missing APK and focuses its control", async ({
  page: p,
}) => {
  await p.goto("/studio/games");
  await p.getByText("Pixel Courier", { exact: true }).click();
  await p.locator(".steps-v2 a").last().click();
  await p.getByText("Submit for review", { exact: true }).click();
  const errors = p.locator(".review-errors");
  await expect(errors).toContainText("APK");
  await expect(errors).not.toContainText(/description|name/i);
  await errors.locator("a").click();
  await expect(p.getByLabel("Choose APK")).toBeFocused();
});
test("desktop carousel has five named buttons and one current slide", async ({
  page: p,
}) => {
  await p.goto("/");
  const dots = p.getByRole("button", { name: /^Show / });
  await expect(dots).toHaveCount(5);
  await dots.nth(2).press("Enter");
  await expect(dots.nth(2)).toHaveAttribute("aria-pressed", "true");
});
test("A missing ID never opens a different game", async ({ page }) => {
  await page.goto("/editor/listing/absent");
  await expect(page.getByText("Game unavailable")).toBeVisible();
  await expect(page.getByLabel("Game name")).toHaveCount(0);
});
test("A valid APK sample creates a single draft only on confirmation", async ({
  page: p,
}) => {
  await p.goto("/studio/create");
  await p.getByText("Upload APK", { exact: true }).click();
  await p.locator("summary").click();
  await p.getByText("broken-export.apk").click();
  await p.getByText("night-market-1.0.0.apk", { exact: true }).click();
  await expect(p.getByLabel("Game name")).toHaveValue("Night Market");
  await p.getByText("Create draft").click();
  await expect(p).toHaveURL(/editor\/build\/.+/);
  await expect(p.locator(".file-zone")).toContainText("night-market-1.0.0.apk");
  await p.goto("/studio/games");
  await expect(p.locator("tbody tr")).toHaveCount(5);
});
test("Review sends the user to the exact missing fields", async ({
  page: p,
}) => {
  await p.goto("/editor/listing/pixel-courier");
  await p.getByLabel("Game name").fill(" ");
  await p.getByLabel("Short description").fill("");
  await p.locator(".steps-v2 a").last().click();
  const list = p.locator(".review-errors a");
  await expect(list).toHaveCount(3);
  await list.first().click();
  await expect(p.getByLabel("Game name")).toBeFocused();
  await p.getByLabel("Game name").fill("Sky");
  await p.locator(".steps-v2 a").last().click();
  await expect(list).toHaveCount(2);
  await list.first().click();
  await expect(p.getByLabel("Short description")).toBeFocused();
});
for (const width of [390, 1440])
  test("Studio tour and footer " + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 840 });
    await p.goto("/");
    await p
      .getByText(/Explore Studio/)
      .first()
      .click();
    await expect(p.locator("#studio-tour")).toBeInViewport();
    await p.locator("#studio-tour").getByText("Game Editor").click();
    await expect(p.locator("#studio-tour img")).toHaveAttribute(
      "src",
      "/editor.png",
    );
    await expect
      .poll(() =>
        p
          .locator("#studio-tour img")
          .evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    for (const name of [
      "Documentation",
      "Contact",
      "Terms",
      "Privacy",
      "Social",
    ]) {
      await p.getByRole("button", { name, exact: true }).click();
      await expect(p.getByRole("dialog", { name })).toBeVisible();
      await p.keyboard.press("Escape");
    }
    await p.getByText("Start a draft").click();
    await expect(p).toHaveURL(/sign-in.*next=create/);
  });
