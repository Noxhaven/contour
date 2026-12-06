import { chromium } from "playwright";

const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173/contour/";

async function pickOption(picker, name) {
  const option = picker.getByRole("option", { name, exact: true });
  await option.evaluate((el) => el.click());
}

async function assertSelected(picker, name) {
  if ((await picker.getByRole("option", { name, exact: true }).getAttribute("aria-selected")) !== "true") {
    throw new Error(`expected selected option ${name}`);
  }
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

async function dragPicker(picker, deltaY) {
  const box = await picker.boundingBox();
  if (!box) throw new Error("picker has no layout");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + deltaY, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 844 } });

await page.addInitScript(() => localStorage.clear());
await page.goto(base, { waitUntil: "networkidle" });

await page.getByText("Questions per quiz").waitFor({ timeout: 30_000 });
const picker = page.getByRole("listbox", { name: /Questions per quiz/i });
const canvas = page.getByTestId("globe-canvas");

const optionCount = await picker.getByRole("option").count();
if (optionCount !== 7) {
  throw new Error(`expected 7 picker options on fresh load, got ${optionCount}`);
}

await assertSelected(picker, "10");
await assertSelectedCentered(picker, "fresh storage default 10");

await pickOption(picker, "5");
await assertSelected(picker, "5");
await assertSelectedCentered(picker, "after click 5");

await pickOption(picker, "10");
await assertSelectedCentered(picker, "after click 10");

await picker.hover();
await page.waitForTimeout(150);
const globeWheelBefore = await canvas.getAttribute("data-globe-wheel");
await page.mouse.wheel(0, 120);
const globeWheelAfter = await canvas.getAttribute("data-globe-wheel");
if (globeWheelBefore !== globeWheelAfter) {
  throw new Error(`picker wheel reached globe zoom (${globeWheelBefore} -> ${globeWheelAfter})`);
}
await assertSelected(picker, "15");
await assertSelectedCentered(picker, "after wheel");

await picker.focus();
await page.keyboard.press("ArrowDown");
await assertSelected(picker, "20");
await assertSelectedCentered(picker, "after key down");

await dragPicker(picker, -40);
await assertSelected(picker, "25");
await assertSelectedCentered(picker, "after drag up");

await dragPicker(picker, 40);
await assertSelected(picker, "20");
await assertSelectedCentered(picker, "after drag down");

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