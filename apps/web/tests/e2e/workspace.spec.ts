import { test, expect } from "@playwright/test";

test("Icon, cover and their controls align before and after uploading different aspect ratios", async ({
  page,
}) => {
  await page.goto("/editor/media");
  const fields = page.locator(".art-fields");
  await fields.waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const uploaded of [false, true]) {
    if (uploaded) {
      await page
        .getByLabel("Choose icon")
        .setInputFiles("public/assets/1c71229576c2fda3.png");
      await expect(fields.locator("img")).toHaveCount(1);
      await page
        .getByLabel("Choose cover")
        .setInputFiles("public/assets/b60b3ec4979d9868.png");
      await expect(fields.locator("img")).toHaveCount(2);
    }
    for (const width of [
      320, 390, 480, 570, 571, 768, 900, 901, 1024, 1151, 1366, 1520, 1920,
      2560,
    ]) {
      await page.setViewportSize({ width, height: 900 });
      for (const selector of [".game-art", ".upload-v2"]) {
        const [a, b] = await fields
          .locator(selector)
          .evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect().toJSON()),
          );
        expect(Math.abs(a.y - b.y), selector + " top " + width).toBeLessThan(1);
        expect(
          Math.abs(a.bottom - b.bottom),
          selector + " bottom " + width,
        ).toBeLessThan(1);
        if (selector === ".upload-v2") {
          expect(Math.abs(a.width - b.width)).toBeLessThan(1);
          expect(a.height).toBeGreaterThanOrEqual(44);
        }
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
});
test("Studio menu stays mounted and active filters have one neutral selection", async ({
  page,
}) => {
  await page.goto("/studio/dashboard");
  const side = page.locator(".studio-side");
  await side.waitFor();
  const el = await side.elementHandle();
  const initial = await side.boundingBox();
  for (const filter of ["Live", "Draft", "In review", "All"]) {
    const btn = page.locator(".filters button").filter({ hasText: filter });
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toHaveCSS("outline-style", "none");
    await expect(page.locator(".filters [aria-pressed=true]")).toHaveCount(1);
  }
  await page.getByText("Open editor").first().click();
  for (const step of ["Build", "Store listing", "Media", "Review"]) {
    await page.locator(".steps-v2 a").filter({ hasText: step }).click();
    await expect(page.locator(".steps-v2 .active")).toContainText(step);
    expect(await side.boundingBox()).toEqual(initial);
  }
  for (const label of [
    "Dashboard",
    "Analytics & payouts",
    "Builder tools",
    "Account",
    "Games",
  ]) {
    await side.getByText(label).click();
    await expect(side.locator("[aria-current]")).toContainText(label);
    expect(await side.boundingBox()).toEqual(initial);
    expect(await el!.evaluate((node) => node.isConnected)).toBe(true);
  }
});
test("Create draft survives resize, APK selection and drawer navigation", async ({
  page,
}) => {
  await page.goto("/studio/create");
  const name = page.getByLabel("Game name");
  await name.fill("Ocean Orbit");
  await page.getByText("Upload APK", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(name).toHaveValue("Ocean Orbit");
  await page.getByLabel(/Signed APK/).setInputFiles({
    name: "orbit.apk",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("demo"),
  });
  await page.getByText("Create draft", { exact: true }).click();
  await expect(page.getByText("orbit.apk")).toBeVisible();
  await page.getByLabel("Open menu").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).not.toBeVisible();
  await page.getByLabel("Open menu").click();
  await page.locator("dialog").getByText("Dashboard").click();
  await expect(page).toHaveURL(/studio\/dashboard/);
  await expect(page.locator("dialog")).not.toBeVisible();
});

test("Dashboard uses the original revision notice and opens Chill Night media", async ({
  page,
}) => {
  await page.goto("/studio/dashboard");
  await expect(page.locator(".studio-side [aria-current]")).toHaveCSS(
    "background-color",
    "rgb(21, 24, 30)",
  );
  const card = page.locator(".revision-notice");
  await expect(card).toContainText("v3 · changes requested");
  await expect(card).toContainText("v2 stays live while you fix it.");
  const action = card.getByRole("link", { name: "Fix screenshots" });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const box = (await card.boundingBox())!;
    const button = (await action.boundingBox())!;
    expect(button.x + button.width).toBeLessThan(box.x + box.width);
    expect(button.y + button.height).toBeLessThan(box.y + box.height);
    if (width === 1440)
      expect(
        Math.abs(button.y + button.height / 2 - box.y - box.height / 2),
      ).toBeLessThan(1);
  }
  await action.click();
  await expect(page).toHaveURL(/editor\/media/);
  await expect(page.locator(".heading-v2")).toContainText("Chill Night");
});
