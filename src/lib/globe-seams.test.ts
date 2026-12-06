import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import {
  continentDrawMeshes,
  continentHighlightMeshes,
  drawScene,
  lonLatScreen,
  makeProjection,
  revealProjection,
  world,
  type Scene,
} from "@/lib/globe";

const W = 420;
const H = 420;

function isHighlightFill(r: number, g: number, b: number, a: number) {
  if (a < 200) return false;
  return g > r && g > b && g >= 165 && r >= 120 && r <= 195;
}

function isStrokeSeam(r: number, g: number, b: number, a: number) {
  if (a < 200) return false;
  return g > 200 && r >= 130 && r < 180 && b > 165;
}

function sampleLine(projection: ReturnType<typeof makeProjection>, lons: number[], lat: number) {
  const points: [number, number][] = [];
  for (const lon of lons) {
    const p = lonLatScreen(projection, lon, lat);
    if (p) points.push(p);
  }
  return points;
}

type Ctx2D = CanvasRenderingContext2D;

function renderScene(scene: Scene, projection: ReturnType<typeof makeProjection>): Ctx2D {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d") as unknown as Ctx2D;
  drawScene(ctx, W, H, projection, scene);
  return ctx;
}

function readPixels(ctx: Ctx2D, points: [number, number][]) {
  return points.map(([x, y]) => {
    const data = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    return [data[0], data[1], data[2], data[3]] as [number, number, number, number];
  });
}

describe("continent reveal seams", () => {
  it("unions North America highlight meshes so internal borders are not stroked separately", () => {
    const merged = continentDrawMeshes("North America");
    const parts = continentHighlightMeshes("North America");
    expect(merged.length).toBeGreaterThan(0);
    expect(merged.length).toBeLessThan(parts.length);
  });

  it("does not draw a 49th-parallel seam on North America reveal", () => {
    const item = world.continents.find((c) => c.name === "North America");
    expect(item).toBeTruthy();
    const scene: Scene = { focus: "continent", highlight: item!, mark: null };
    const projection = revealProjection(W, H, item!.anchor);
    const line = sampleLine(projection, [-125, -115, -105, -95, -85, -75], 49);
    expect(line.length).toBeGreaterThan(3);
    const ctx = renderScene(scene, projection);
    const pixels = readPixels(ctx, line);
    let fillCount = 0;
    for (const [r, g, b, a] of pixels) {
      expect(isStrokeSeam(r, g, b, a)).toBe(false);
      if (isHighlightFill(r, g, b, a)) fillCount++;
    }
    expect(fillCount).toBeGreaterThanOrEqual(Math.floor(line.length * 0.55));
  });

  it("does not draw the Antarctica antimeridian cut seam on reveal", () => {
    const item = world.continents.find((c) => c.name === "Antarctica");
    expect(item).toBeTruthy();
    const scene: Scene = { focus: "continent", highlight: item!, mark: null };
    const base = Math.min(W, H) * 0.46;
    const projection = makeProjection(W, H, { rotate: [180, 72], scale: base, base });
    const samples: [number, number][] = [];
    for (const lat of [-89.2, -88, -86.5, -85, -83.5]) {
      for (const lon of [180, -180]) {
        const p = lonLatScreen(projection, lon, lat);
        if (p) samples.push(p);
      }
    }
    expect(samples.length).toBeGreaterThan(4);
    const ctx = renderScene(scene, projection);
    for (const [r, g, b, a] of readPixels(ctx, samples)) {
      expect(isStrokeSeam(r, g, b, a)).toBe(false);
    }
  });
});