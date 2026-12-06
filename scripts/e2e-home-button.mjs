import { chromium, devices } from "playwright";

const base = process.env.CONTOUR_E2E_BASE ?? "http://127.0.0.1:4173/contour/";

async function homeButtonFlow(page, label) {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start a mixed round" }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Start a mixed round" }).click();
  const home = page.getByRole("button", { name: "Home" });
  await home.waitFor({ timeout: 10_000 });
  await home.click();
  await page.getByRole("button", { name: "Start a mixed round" }).waitFor({ timeout: 10_000 });

  await page.getByRole("button", { name: "Continents" }).click();
  await home.waitFor({ timeout: 10_000 });
  for (let i = 0; i < 12; i++) {
    const seeScore = page.getByRole("button", { name: "See score" });
    if (await seeScore.isVisible()) {
      await seeScore.click();
      break;
    }
    const dontKnow = page.getByRole("button", { name: "Don't know" });
    if (await dontKnow.isVisible()) await dontKnow.click();
    const next = page.getByRole("button", { name: "Next" });
    if (await next.isVisible()) await next.click();
  }
  await page.getByRole("button", { name: "New round" }).waitFor({ timeout: 10_000 });
  await home.waitFor({ timeout: 5_000 });
  await home.click();
  await page.getByRole("button", { name: "Start a mixed round" }).waitFor({ timeout: 10_000 });
  console.log(`home-button-ok:${label}`);
}

const browser = await chromium.launch();

const desktop = await browser.newPage();
await homeButtonFlow(desktop, "desktop");

const phone = await browser.newPage(devices["iPhone 13"]);
await homeButtonFlow(phone, "phone");

await browser.close();