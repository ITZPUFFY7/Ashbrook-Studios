const { chromium } = require("playwright"),
  fs = require("fs");
process.env.DATA_DIR = fs.mkdtempSync(
  require("path").join(require("os").tmpdir(), "ashbrook-ui-"),
);
process.env.PORT = "33215";
process.env.ORIGIN = "http://localhost:33215";
const server = require("./server").listen(33215, "127.0.0.1");
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    let p = await browser.newPage();
    p.on("pageerror", (e) => console.log(e.message));
    p.setDefaultTimeout(4000);
    await p.goto("http://localhost:33215");
    for (let width of [1360, 390]) {
      await p.setViewportSize({ width, height: 900 });
      await p.waitForSelector("h1");
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({
        path: process.env.TEMP + "/store" + width + ".jpg",
      });
      console.log(await p.evaluate(() => document.documentElement.scrollWidth));
    }
    await p.click('[data-filter="1"]');
    await p.waitForSelector(".none");
    await p.click('[data-filter="0"]');
    await p.click("header button");
    await p.click("[data-login=register]");
    await p.fill("dialog input[name=name]", "example@example.com");
    await p.fill("dialog input[type=password]", "example-password-test");
    await p.click("dialog .primary");
    await p.waitForSelector(".account-menu summary");
    await p.click(".account-menu summary");
    await p.click("[data-login=logout]");
    await p.waitForSelector("header [data-login=login]");
    await p.click(".entry");
    await p.waitForSelector(".meta");
    if (await p.locator("[data-shot]").count() !== 5) throw Error("Expected five gallery screenshots");
    await p.locator("[data-shot]").nth(2).click();
    if (!(await p.locator(".gallery-main img").getAttribute("src")).includes("night-road")) throw Error("Gallery selection failed");
    await p.locator("[data-enlarge]").click();
    await p.locator("dialog .gallery-expanded img").waitFor({state: "visible"});
    await p.keyboard.press("Escape");
    await p.locator("[data-shot]").first().focus();
    await p.keyboard.press("Enter");
    if (await p.locator("[data-shot]").first().getAttribute("aria-pressed") !== "true") throw Error("Gallery keyboard selection failed");
    for (const image of await p.locator(".gallery img").all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(img => img.decode());
    }
    console.log("Five gallery images, selection, enlarged view and keyboard controls passed");
    const olderRelease = p.locator(
      '.versions a[href*="StillOpen-0.1.2-Setup.exe"]',
    );
    if (await olderRelease.isVisible())
      throw Error("Older version should be collapsed");
    await p.click(".versions summary");
    await olderRelease.waitFor({ state: "visible" });
    if (
      !(await p
        .locator('main .intro a[href*="StillOpen-0.1.3-Setup.exe"]')
        .count())
    )
      throw Error("Main download must point to v0.1.3");
    for (const width of [1360, 390]) {
      await p.setViewportSize({ width, height: 1000 });
      if (
        (await p.evaluate(() => document.documentElement.scrollWidth)) > width
      )
        throw Error("Versions overflow");
      await p.screenshot({
        path: process.env.TEMP + "/ashbrook-versions-" + width + ".png",
        fullPage: true,
      });
    }
    await p.locator(".versions summary").press("Enter");
    if (await olderRelease.isVisible()) throw Error("Keyboard collapse failed");
    console.log(
      "Versions dropdown, v0.1.3 primary and v0.1.2 archived downloads passed",
    );
    await p.route("**/downloads.json", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          1: {
            version: "0.1.2",
            url: "https://example.com/StillOpen-0.1.2-Setup.exe",
          },
        }),
      }),
    );
    await p.reload();
    await p.waitForSelector(
      'a[href="https://example.com/StillOpen-0.1.2-Setup.exe"]',
    );
    await p.unroute("**/downloads.json");
    await p.click("footer a");
    await p.fill(
      "[name=password]",
      fs.readFileSync(process.env.DATA_DIR + "/admin-key.txt", "utf8"),
    );
    await p.click("form button");
    await p.waitForSelector("[name=build]");
    console.log(
      "dashboard",
      await p.evaluate(() => document.documentElement.scrollWidth),
    );
    await p.fill(
      'form[data-task="tester"] input[type=email]',
      "example@example.com",
    );
    p.once("dialog", (d) => d.accept());
    await p.click('form[data-task="tester"] button');
    await p.waitForSelector('form[data-task="tester"] button:enabled');
    await p.click('[href="#admin/new"]');
    await p.waitForSelector("[name=title]");
    await p.click(".account-menu summary");
    await p.click("[data-login=logout]");
    await p.waitForSelector(".entry");
    const deviceRequest = (action, body) =>
      fetch(process.env.ORIGIN + "/device/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const device = await deviceRequest("start", {}).then((r) => r.json());
    await p.goto(process.env.ORIGIN + "/#connect");
    await p.fill("main input[name=name]", "example@example.com");
    await p.fill("main input[type=password]", "example-password-test");
    await p.click("main .primary");
    await p.fill("[name=code]", device.code);
    await p.click("main .primary");
    await p.waitForSelector("text=Game connected");
    const session = await deviceRequest("poll", device);
    if (!session.ok || !(await session.json()).ticket)
      throw Error("Pair failed");
    console.log("Browser pairing passed");
  } finally {
    server.close();
    await browser.close();
  }
})();
