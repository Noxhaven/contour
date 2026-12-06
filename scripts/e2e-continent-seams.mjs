import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const base = process.env.CONTOUR_E2E_BASE ?? "http://127.0.0.1:4173/contour/";
const root = fileURLToPath(new URL("..", import.meta.url));

async function loadGlobeModule() {
  const server = await createServer({
    root,
    configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
    logLevel: "error",
  });
  await server.pluginContainer.buildStart({});
  const mod = await server.ssrLoadModule("/src/lib/globe.ts");
  await mod.loadWorld();
  await server.close();
  return mod;
}

function isHighlightFill(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 200) return false;
  return g > r && g > b && g >= 165 && r >= 120 && r <= 195;
}

function isStrokeSeam(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 200) return false;
  return g > 200 && r >= 130 && r < 180 && b > 165;
}

function seamLineSamples(globe, width, height, anchor, lons, lat, zoom = 1) {
  const projection = globe.revealProjection(width, height, anchor, zoom);
  const pts = [];
  for (const lon of lons) {
    const p = globe.lonLatScreen(projection, lon, lat);
    if (p) pts.push(p);
  }
  return pts;
}

const FILL_REF = [153, 183, 144];
const BORDER_REF = [75, 70, 62];

function lum([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function isBrighterThanFillAndBorder(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 180) return false;
  if (isStrokeSeam(rgba)) return true;
  const L = lum([r, g, b]);
  return L > lum(FILL_REF) + 20 && L > lum(BORDER_REF) + 28;
}

async function zoomToMax(page) {
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 32; i++) {
    await zoomIn.click();
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(450);
}

function assertNoBrightOnPixels(pixels, label) {
  for (const px of pixels) {
    if (isBrighterThanFillAndBorder(px)) {
      throw new Error(`${label} bright seam glitch at rgb(${px.join(",")})`);
    }
  }
  return pixels.length;
}

async function assertNoBrightSeams(page, points, label) {
  const pixels = await readCanvasPixels(page, points);
  return assertNoBrightOnPixels(pixels, label);
}

async function readRowPixels(page, yRatio, xStart, xEnd, steps = 28) {
  return page.evaluate(
    ({ yRatio, xStart, xEnd, steps }) => {
      const canvas = document.querySelector("canvas");
      if (!canvas) throw new Error("canvas missing");
      const rect = canvas.getBoundingClientRect();
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("2d context missing");
      const sx = canvas.width / rect.width;
      const sy = canvas.height / rect.height;
      const out = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = (xStart + (xEnd - xStart) * t) * rect.width;
        const y = yRatio * rect.height;
        const d = ctx.getImageData(Math.round(x * sx), Math.round(y * sy), 1, 1).data;
        out.push([d[0], d[1], d[2], d[3]]);
      }
      return out;
    },
    { yRatio, xStart, xEnd, steps },
  );
}

async function assertInternalBordersVisibleRow(page, yRatio, xStart, xEnd, label) {
  const pixels = await readRowPixels(page, yRatio, xStart, xEnd);
  const onLand = pixels.filter((px) => isHighlightFill(px) || lum(px) > lum(BORDER_REF) - 15);
  if (onLand.length < 8) throw new Error(`${label}: row missed highlight (${onLand.length} land px)`);
  const lums = onLand.map((px) => lum(px));
  const spread = Math.max(...lums) - Math.min(...lums);
  if (spread < 9) {
    throw new Error(`${label}: internal borders not visible (luma spread ${spread.toFixed(1)})`);
  }
  const darkest = onLand.reduce((a, b) => (lum(a) < lum(b) ? a : b));
  const brightest = onLand.reduce((a, b) => (lum(a) > lum(b) ? a : b));
  if (colorDist(darkest, brightest) < 12) {
    throw new Error(`${label}: border/fill contrast too low`);
  }
}

async function advanceIfLocked(page) {
  const next = page.getByRole("button", { name: "Next", exact: true });
  if (await next.isVisible()) {
    await next.click();
    await page.waitForTimeout(450);
  }
}

async function revealContinent(page, name) {
  for (let attempt = 0; attempt < 14; attempt++) {
    await advanceIfLocked(page);
    const dontKnow = page.getByRole("button", { name: "Don't know" });
    await dontKnow.waitFor({ timeout: 15_000 });
    await dontKnow.click();
    await page.waitForTimeout(700);
    const title = await page.locator("p.font-display").first().textContent();
    if (title?.includes(name)) return;
    await advanceIfLocked(page);
  }
  throw new Error(`could not reveal ${name}`);
}

async function canvasCssSize(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) throw new Error("canvas missing");
    const rect = canvas.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
}

async function readCanvasPixels(page, points) {
  return page.evaluate(
    ({ points: pts }) => {
      const canvas = document.querySelector("canvas");
      if (!canvas) throw new Error("canvas missing");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("2d context missing");
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return pts.map(([x, y]) => {
        const data = ctx.getImageData(Math.round(x * scaleX), Math.round(y * scaleY), 1, 1).data;
        return [data[0], data[1], data[2], data[3]];
      });
    },
    { points },
  );
}

async function waitForCanvasReady(page) {
  await page.locator("canvas").waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas");
    return Boolean(canvas && canvas.width > 0 && canvas.height > 0);
  });
}

const globe = await loadGlobeModule();
const viewport = { width: 480, height: 720 };

const naAnchor = globe.world.continents.find((c) => c.name === "North America")?.anchor ?? [-100, 46];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport });
await context.addInitScript(() => {
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
});
const page = await context.newPage();

async function startContinentsRound() {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start a mixed round" }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continents" }).click();
  await waitForCanvasReady(page);
}

await startContinentsRound();
const { width: cssW, height: cssH } = await canvasCssSize(page);
const naLine = seamLineSamples(globe, cssW, cssH, naAnchor, [-125, -115, -105, -95, -85, -75], 49);
if (naLine.length < 4) throw new Error("not enough North America seam sample points on screen");

await revealContinent(page, "North America");
const naPixels = await readCanvasPixels(page, naLine);
let naFill = 0;
for (const px of naPixels) {
  if (isStrokeSeam(px)) throw new Error(`North America 49th-parallel seam stroke at rgb(${px.join(",")})`);
  if (isHighlightFill(px)) naFill++;
}
if (naFill < Math.floor(naLine.length * 0.55)) {
  throw new Error(`North America seam samples expected mostly highlight fill, got ${naFill}/${naLine.length}`);
}

const ataBase = Math.min(cssW, cssH) * 0.46;
const ataProjection = globe.makeProjection(cssW, cssH, { rotate: [180, 72], scale: ataBase, base: ataBase });
const ataSamples = [];
for (const lat of [-89.2, -88, -86.5, -85, -83.5]) {
  for (const lon of [180, -180]) {
    const p = globe.lonLatScreen(ataProjection, lon, lat);
    if (p) ataSamples.push(p);
  }
}
if (ataSamples.length < 4) throw new Error("not enough Antarctica seam sample points on screen");

await startContinentsRound();
await revealContinent(page, "Antarctica");
const box = await page.locator("canvas").boundingBox();
if (!box) throw new Error("canvas box missing");
await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.48);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.48, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(500);
const ataPixels = await readCanvasPixels(page, ataSamples);
for (const px of ataPixels) {
  if (isStrokeSeam(px)) throw new Error(`Antarctica antimeridian seam stroke at rgb(${px.join(",")})`);
}

await startContinentsRound();
await revealContinent(page, "Europe");
await zoomToMax(page);
const euRow = await readRowPixels(page, 0.44, 0.28, 0.72);
assertNoBrightOnPixels(euRow, "Europe Poland/Slovakia row");
await assertInternalBordersVisibleRow(page, 0.44, 0.28, 0.72, "Europe");
const euSamples = euRow.length;

await startContinentsRound();
await revealContinent(page, "Asia");
await zoomToMax(page);
const asiaRow = await readRowPixels(page, 0.5, 0.22, 0.78);
assertNoBrightOnPixels(asiaRow, "Asia Kazakhstan/Uzbekistan row");
const asiaSamples = asiaRow.length;

console.log(
  `continent-seams-ok:na=${naFill}/${naLine.length},ata=${ataSamples.length},eu=${euSamples},asia=${asiaSamples}`,
);
await browser.close();