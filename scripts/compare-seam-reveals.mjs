import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const mediaDir = process.env.SEAM_MEDIA_DIR ?? "/cursor/stores/self/media";

async function captureEuropeReveal(page, base, label) {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start a mixed round" }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continents" }).click();
  await page.locator("canvas").waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: "Don't know" }).click();
  await page.waitForTimeout(800);
  for (let i = 0; i < 40; i++) {
    const title = await page.locator("p.font-display").first().textContent();
    if (title?.includes("Europe")) break;
    await page.getByRole("button", { name: "Next", exact: true }).click().catch(() => {});
    await page.getByRole("button", { name: "Don't know" }).click();
    await page.waitForTimeout(500);
  }
  const box = await page.locator("canvas").boundingBox();
  if (!box) throw new Error("canvas missing");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
  for (let i = 0; i < 38; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(600);
  const path = `${mediaDir}/europe-reveal-${label}.png`;
  await page.locator("canvas").screenshot({ path });
  return path;
}

const base = process.env.CONTOUR_E2E_BASE ?? "http://127.0.0.1:4173/contour/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 480, height: 720 } });
await mkdir(mediaDir, { recursive: true });
const path = await captureEuropeReveal(page, base, process.env.SEAM_LABEL ?? "branch");
await browser.close();
console.log(`screenshot:${path}`);