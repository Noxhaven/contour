import { chromium } from "playwright";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173/contour/";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(base, { waitUntil: "networkidle" });

await page.getByText("Questions per quiz").waitFor({ timeout: 30_000 });
const picker = page.getByRole("listbox", { name: /Questions per quiz/i });
const canvas = page.getByTestId("globe-canvas");

const optionCount = await picker.getByRole("option").count();
if (optionCount !== 7) {
  throw new Error(`expected 7 picker options on fresh load, got ${optionCount}`);
}

await page.getByRole("option", { name: "5", exact: true }).click();
const fiveSelected = await page.getByRole("option", { name: "5", exact: true }).getAttribute("aria-selected");
if (fiveSelected !== "true") throw new Error("clicking 5 did not select 5");

await picker.getByRole("option", { name: "10", exact: true }).click();
const box = await picker.boundingBox();
if (!box) throw new Error("picker has no layout");
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(400);
const rotateBefore = await canvas.getAttribute("data-rotate-lon");
await page.mouse.wheel(0, 120);
await page.waitForTimeout(300);
const fifteenSelected = await picker.getByRole("option", { name: "15", exact: true }).getAttribute("aria-selected");
if (fifteenSelected !== "true") throw new Error("wheel did not step one value to 15");
const rotateAfter = await canvas.getAttribute("data-rotate-lon");
if (rotateBefore !== rotateAfter) {
  throw new Error(`globe rotated while wheeling picker (${rotateBefore} -> ${rotateAfter})`);
}

await picker.getByRole("option", { name: "15", exact: true }).click();
await page.getByRole("button", { name: "Countries" }).click();
await page.locator("header").getByText(/^0\/15$/).waitFor({ timeout: 20_000 });
const dots = page.locator("footer span.h-1\\.5");
if ((await dots.count()) !== 15) {
  throw new Error(`expected 15 progress dots for countries round, got ${await dots.count()}`);
}

await page.getByRole("button", { name: "Home" }).click();
await page.getByText("Questions per quiz").waitFor({ timeout: 10_000 });
await picker.getByRole("option", { name: "5", exact: true }).click();
await page.getByRole("button", { name: "Start a mixed round" }).click();
await page.locator("header").getByText(/^0\/5$/).waitFor({ timeout: 20_000 });
if ((await dots.count()) !== 5) {
  throw new Error(`expected 5 progress dots for mixed round, got ${await dots.count()}`);
}

console.log("playwright-questions-per-quiz-ok");
await browser.close();