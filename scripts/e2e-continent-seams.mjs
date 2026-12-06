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

/** Main-style continent outline colour (#8fd7b0). */
const PALE_GREEN = [143, 215, 176];

function lum([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Stray highlight slivers brighter than normal main-style outline (#8fd7b0). */
function isExtraBrightGreenSeam(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 200) return false;
  return lum([r, g, b]) > lum(PALE_GREEN) + 24;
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

function isPaleGreenOutline(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 180) return false;
  return g >= 155 && g > r + 8 && b >= 125 && r >= 100 && r <= 195;
}

function isDarkBaseInk(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 160) return false;
  return Math.max(r, g, b) < 105 && r >= 40 && r <= 75;
}

function colorDist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function matchesPaleGreenStroke(rgba) {
  return isPaleGreenOutline(rgba) || colorDist3(rgba, PALE_GREEN) < 28;
}

function isBrighterThanPaleGreen(rgba) {
  const [r, g, b, a] = rgba;
  if (a < 180) return false;
  if (!isHighlightFill(rgba) && !isPaleGreenOutline(rgba)) return false;
  return lum([r, g, b]) > lum(PALE_GREEN) + 22;
}

async function zoomToMax(page) {
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 32; i++) {
    await zoomIn.click();
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(450);
}

function assertMainStyleRow(pixels, label) {
  let land = 0;
  let outline = 0;
  for (const px of pixels) {
    if (px[3] < 140) continue;
    if (isExtraBrightGreenSeam(px)) {
      throw new Error(`${label} bright sliver at rgb(${px.join(",")})`);
    }
    if (isPaleGreenOutline(px)) outline++;
    if (isHighlightFill(px)) land++;
  }
  if (land < 6) throw new Error(`${label}: row missed highlight fill (${land} px)`);
  if (outline < 1) throw new Error(`${label}: no pale-green outline pixels`);
  return pixels.length;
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
const maxZoom = 8;

await revealContinent(page, "North America");
await zoomToMax(page);
const na49West = seamLineSamples(
  globe,
  cssW,
  cssH,
  naAnchor,
  [-125, -120, -115, -110, -105],
  49,
  maxZoom,
);
if (na49West.length < 3) throw new Error("not enough western US–Canada 49th sample points");
const naPixels = await readCanvasPixels(page, na49West);
let naBorder = 0;
for (const px of naPixels) {
  if (isExtraBrightGreenSeam(px)) throw new Error(`North America 49th bright sliver at rgb(${px.join(",")})`);
  if (isDarkBaseInk(px)) throw new Error(`North America 49th dark base ink at rgb(${px.join(",")})`);
  if (matchesPaleGreenStroke(px)) naBorder++;
}
if (naBorder < 2) {
  throw new Error(`North America 49th expected pale-green border pixels, got ${naBorder}/${naPixels.length}`);
}
const naFill = naBorder;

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
  if (isExtraBrightGreenSeam(px)) throw new Error(`Antarctica antimeridian seam stroke at rgb(${px.join(",")})`);
}

await startContinentsRound();
await revealContinent(page, "Europe");
await zoomToMax(page);
const euRow = await readRowPixels(page, 0.44, 0.28, 0.72);
const euSamples = assertMainStyleRow(euRow, "Europe PL/SK");

await startContinentsRound();
await revealContinent(page, "Asia");
await zoomToMax(page);
const asiaRow = await readRowPixels(page, 0.5, 0.22, 0.78);
const asiaSamples = assertMainStyleRow(asiaRow, "Asia KZ/UZ");

await startContinentsRound();
await revealContinent(page, "Africa");
await zoomToMax(page);
const africaRow = await readRowPixels(page, 0.52, 0.28, 0.72);
const africaSamples = assertMainStyleRow(africaRow, "Africa Cameroon/CAR");

console.log(
  `continent-seams-ok:na49=${naFill}/${na49West.length},ata=${ataSamples.length},eu=${euSamples},asia=${asiaSamples},af=${africaSamples}`,
);
await browser.close();