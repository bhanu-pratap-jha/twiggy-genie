import { test, expect } from "@playwright/test";
test.use({ launchOptions: { channel: "chrome" } });
for (let width of [1440, 390])
  test("Order at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    page.on("pageerror", (e) => console.log(e.message));
    await page.goto(process.env.BASE_URL || "http://127.0.0.1:8787");
    await expect(page.locator("#suggestions button")).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "test-results/" + width + ".png" });
    await page.locator("#suggestions button").first().click();
    await expect(page.locator("#count")).toHaveText("1 item");
    await page.locator(".choices button").first().click();
    await expect(page.locator("#thread")).toContainText("Order placed");
    await page.locator("#past").click();
    await expect(page.locator("#panel")).toContainText("PLACED");
    await page.locator("#close").click();
    await page.locator("#city").click();
    await page.selectOption("[name=city]", "Delhi");
    await page.locator("#settings .primary").click();
    await expect(page.locator("#city")).toHaveText("Delhi");
  });
