import { chromium } from "playwright";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173/contour/";

async function pickOption(picker, name) {
  const option = picker.getByRole("option", { name, exact: true });
  await option.evaluate((el) => el.click());
}

async function assertSelectedCentered(picker, label) {
  const deadline = Date.now() + 2500;
  let last = "";
  while (Date.now() < deadline) {
    last = await picker.evaluate((el) => {
      const band = el.querySelector('[data-testid="picker-band"]');
      const selected = el.querySelector('[role="option"][aria-selected="true"]');
      if (!band || !selected) return "missing nodes";
      const br = band.getBoundingClientRect();
      const sr = selected.getBoundingClientRect();
      const bandCy = br.top + br.height / 2;
      const optCy = sr.top + sr.height / 2;
      const delta = Math.abs(bandCy - optCy);
      if (delta <= 2) return "";
      return `off by ${delta.toFixed(2)}px (band ${bandCy.toFixed(1)}, opt ${optCy.toFixed(1)})`;
    });
    if (!last) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`${label}: selected centre ${last}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 844 } });
await page.goto(base, { waitUntil: "networkidle" });

await page.getByText("Questions per quiz").waitFor({ timeout: 30_000 });
const picker = page.getByRole("listbox", { name: /Questions per quiz/i });
const canvas = page.getByTestId("globe-canvas");

const optionCount = await picker.getByRole("option").count();
if (optionCount !== 7) {
  throw new Error(`expected 7 picker options on fresh load, got ${optionCount}`);
}

await assertSelectedCentered(picker, "fresh load");

await pickOption(picker, "5");
if ((await picker.getByRole("option", { name: "5", exact: true }).getAttribute("aria-selected")) !== "true") {
  throw new Error("clicking 5 did not select 5");
}
await assertSelectedCentered(picker, "after click 5");

await pickOption(picker, "10");
await assertSelectedCentered(picker, "after click 10");

const box = await picker.boundingBox();
if (!box) throw new Error("picker has no layout");
await picker.hover();
await page.waitForTimeout(150);
const globeWheelBefore = await canvas.getAttribute("data-globe-wheel");
await page.mouse.wheel(0, 120);
const globeWheelAfter = await canvas.getAttribute("data-globe-wheel");
if (globeWheelBefore !== globeWheelAfter) {
  throw new Error(`picker wheel reached globe zoom (${globeWheelBefore} -> ${globeWheelAfter})`);
}
if ((await picker.getByRole("option", { name: "15", exact: true }).getAttribute("aria-selected")) !== "true") {
  throw new Error("wheel did not step one value to 15");
}
await assertSelectedCentered(picker, "after wheel");

await picker.focus();
await page.keyboard.press("ArrowDown");
if ((await picker.getByRole("option", { name: "20", exact: true }).getAttribute("aria-selected")) !== "true") {
  throw new Error("arrow down did not step to 20");
}
await assertSelectedCentered(picker, "after key down");

await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 36, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
if ((await picker.getByRole("option", { name: "15", exact: true }).getAttribute("aria-selected")) !== "true") {
  throw new Error(`drag down expected 15, got ${await picker.locator('[role="option"][aria-selected="true"]').innerText()}`);
}
await assertSelectedCentered(picker, "after drag down");

await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 36, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
if ((await picker.getByRole("option", { name: "10", exact: true }).getAttribute("aria-selected")) !== "true") {
  throw new Error(`drag up expected 10, got ${await picker.locator('[role="option"][aria-selected="true"]').innerText()}`);
}
await assertSelectedCentered(picker, "after drag up");

await pickOption(picker, "15");
await page.getByRole("button", { name: "Countries" }).click();
await page.locator("header").getByText(/^0\/15$/).waitFor({ timeout: 20_000 });
const dots = page.locator("footer span.h-1\\.5");
if ((await dots.count()) !== 15) {
  throw new Error(`expected 15 progress dots for countries round, got ${await dots.count()}`);
}

await page.getByRole("button", { name: "Home" }).click();
await page.getByText("Questions per quiz").waitFor({ timeout: 10_000 });
await pickOption(picker, "5");
await page.getByRole("button", { name: "Start a mixed round" }).click();
await page.locator("header").getByText(/^0\/5$/).waitFor({ timeout: 20_000 });
if ((await dots.count()) !== 5) {
  throw new Error(`expected 5 progress dots for mixed round, got ${await dots.count()}`);
}

console.log("playwright-questions-per-quiz-ok");
await browser.close();