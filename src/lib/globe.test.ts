import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import rawJson from "@/data/atlas.json";
import {
  clampScale,
  continentHighlightMeshes,
  continentOf,
  countryContinentHighlightMeshes,
  dragRotate,
  hitTest,
  lerpAngle,
  lonLatScreen,
  makeProjection,
  onGlobe,
  parseAtlas,
  world,
  type Item,
  type LonLat,
} from "@/lib/globe";

function packedMeshCentroids(meshes: Float32Array[]): LonLat[] {
  const out: LonLat[] = [];
  for (const mesh of meshes) {
    const verts = mesh.length / 3;
    if (!verts) continue;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = 0; i < mesh.length; i += 3) {
      sx += mesh[i];
      sy += mesh[i + 1];
      sz += mesh[i + 2];
    }
    const x = sx / verts;
    const y = sy / verts;
    const z = sz / verts;
    out.push([(Math.atan2(y, x) * 180) / Math.PI, (Math.asin(z) * 180) / Math.PI]);
  }
  return out;
}

function meshesNear(meshes: Float32Array[], lon: number, lat: number, toleranceDeg = 7): boolean {
  for (const [vLon, vLat] of packedMeshCentroids(meshes)) {
    if (Math.hypot(vLon - lon, vLat - lat) <= toleranceDeg) return true;
  }
  return false;
}

const W = 400;
const H = 400;
const BASE = 184;

const item = (id: string) => {
  const found = world.items.find((i) => i.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found as Item;
};

function view(place: LonLat, zoom = 1, center: LonLat = place) {
  const projection = makeProjection(W, H, { rotate: [-center[0], -center[1]], scale: BASE * zoom, base: BASE });
  const point = projection(place);
  if (!point) throw new Error("place is not visible");
  return { projection, x: point[0], y: point[1] };
}

function tap(targetId: string, place: LonLat, zoom = 1, center?: LonLat) {
  const { projection, x, y } = view(place, zoom, center);
  return hitTest(item(targetId), projection, x, y);
}

const PARIS: LonLat = [2.35, 48.85];
const LYON: LonLat = [4.83, 45.76];
const MARSEILLE: LonLat = [5.37, 43.3];
const NICE: LonLat = [7.27, 43.7];
const MONACO: LonLat = [7.4246, 43.7384];
const BERLIN: LonLat = [13.4, 52.52];
const SAHARA: LonLat = [10, 25];
const MID_ATLANTIC: LonLat = [-35, 30];
const MID_PACIFIC: LonLat = [-150, 0];

describe("hitTest: countries", () => {
  it("counts a tap inside the target country as correct", () => {
    expect(tap("country:deu", BERLIN)).toEqual({ status: "correct" });
  });

  it("names the country you hit when it is not the target", () => {
    const hit = tap("country:deu", PARIS);
    expect(hit.status).toBe("wrong");
    expect(hit.status === "wrong" && hit.picked?.id).toBe("country:fra");
  });

  it.each([
    ["Paris", PARIS],
    ["Lyon", LYON],
    ["Marseille", MARSEILLE],
    ["Nice", NICE],
  ])("a tap clearly inside France (%s) is France, not Monaco, at every zoom", (_name, place) => {
    for (const zoom of [1, 4, 8]) {
      expect(tap("country:fra", place as LonLat, zoom)).toEqual({ status: "correct" });
    }
  });

  it("a tap on Monaco itself is Monaco when Monaco is the target", () => {
    for (const zoom of [1, 4, 8]) {
      expect(tap("country:mco", MONACO, zoom)).toEqual({ status: "correct" });
    }
  });

  it("a tap near Monaco counts for Monaco when Monaco is the target (generous cap)", () => {
    expect(tap("country:mco", NICE, 4)).toEqual({ status: "correct" });
  });

  it("a tap in France is wrong, and says France, when Monaco is the target", () => {
    const hit = tap("country:mco", PARIS);
    expect(hit.status === "wrong" && hit.picked?.id).toBe("country:fra");
  });

  it("a tap on a microstate dot over open water finds it (Malta)", () => {
    expect(tap("country:mlt", [14.3754, 35.9375], 4)).toEqual({ status: "correct" });
  });
});

describe("hitTest: oceans, seas and land", () => {
  it("counts open water as the right ocean", () => {
    expect(tap("ocean:atlantic-ocean", MID_ATLANTIC)).toEqual({ status: "correct" });
    expect(tap("ocean:pacific-ocean", MID_PACIFIC)).toEqual({ status: "correct" });
  });

  it("names the other ocean when you tap the wrong one", () => {
    const hit = tap("ocean:pacific-ocean", MID_ATLANTIC);
    expect(hit.status === "wrong" && hit.picked?.id).toBe("ocean:atlantic-ocean");
  });

  it("an ocean tap on land is wrong with nothing picked", () => {
    expect(tap("ocean:atlantic-ocean", SAHARA)).toEqual({ status: "wrong", picked: null });
  });

  it("an inland sea is not an ocean: the sea is named instead", () => {
    const hit = tap("ocean:atlantic-ocean", [18, 34], 2);
    expect(hit.status === "wrong" && hit.picked?.id).toBe("sea:mediterranean-sea");
  });

  it("a sea tap inside the sea is correct", () => {
    expect(tap("sea:mediterranean-sea", [18, 34], 2)).toEqual({ status: "correct" });
  });

  it("continents: a tap in Brazil is South America, not Africa", () => {
    expect(tap("continent:south-america", [-52, -10])).toEqual({ status: "correct" });
    const hit = tap("continent:africa", [-52, -10]);
    expect(hit.status === "wrong" && hit.picked?.id).toBe("continent:south-america");
  });

  it("splits Russia and Turkey by where the tap lands, not by a single continent label", () => {
    expect(tap("continent:europe", [37.62, 55.75])).toEqual({ status: "correct" });
    const vladivostok = tap("continent:europe", [131.89, 43.12]);
    expect(vladivostok.status === "wrong" && vladivostok.picked?.id).toBe("continent:asia");
    expect(tap("continent:asia", [131.89, 43.12])).toEqual({ status: "correct" });

    expect(tap("continent:europe", [26.56, 41.68])).toEqual({ status: "correct" });
    const ankara = tap("continent:europe", [32.85, 39.93]);
    expect(ankara.status === "wrong" && ankara.picked?.id).toBe("continent:asia");
  });
});

describe("hitTest: lines and points", () => {
  it("a tap on the summit counts as the peak, a tap far away does not", () => {
    expect(tap("peak:everest", [86.925, 27.988], 6)).toEqual({ status: "correct" });
    expect(tap("peak:everest", [60, 20], 6, [86.925, 27.988]).status).not.toBe("correct");
  });

  it("a tap on a volcano counts", () => {
    expect(tap("volcano:fuji", [138.727, 35.361], 6)).toEqual({ status: "correct" });
  });

  it("a tap in the middle of a lake is the lake", () => {
    expect(tap("lake:lake-erie", [-81.3, 42.1], 4)).toEqual({ status: "correct" });
  });

  it("a river tap far from the line is wrong, not ambiguous", () => {
    const nile = item("river:nile");
    const hit = tap("river:nile", SAHARA, 2, nile.anchor);
    expect(hit.status).toBe("wrong");
    expect(hit).not.toEqual({ status: "ambiguous" });
  });
});

describe("hitTest: taps in the void around the globe", () => {
  const projection = makeProjection(W, H, { rotate: [0, 0], scale: BASE, base: BASE });
  const corners: [number, number][] = [
    [5, 5],
    [395, 5],
    [5, 395],
    [395, 395],
    [200, 4],
    [8, 200],
    [392, 200],
  ];
  const targets = ["country:fra", "country:mco", "ocean:atlantic-ocean", "sea:mediterranean-sea", "river:nile", "peak:everest", "continent:africa"];

  it.each(targets)("never scores a tap outside the disc (%s)", (id) => {
    for (const [x, y] of corners) {
      expect(hitTest(item(id), projection, x, y)).toEqual({ status: "off" });
    }
  });

  it("onGlobe is true at the centre and just inside the edge, false just outside", () => {
    expect(onGlobe(projection, 200, 200)).toBe(true);
    expect(onGlobe(projection, 200 + BASE - 1, 200)).toBe(true);
    expect(onGlobe(projection, 200 + BASE + 1, 200)).toBe(false);
  });

  it("a tap on the globe itself is still scored", () => {
    expect(hitTest(item("ocean:atlantic-ocean"), projection, 200, 200).status).not.toBe("off");
  });
});

describe("dragRotate (play-mode globe turn)", () => {
  it("changes on-screen position of a volcano anchor like pointer drag", () => {
    const base = BASE;
    const view = { rotate: [-115, -8] as [number, number], scale: base, base };
    const agung: LonLat = [115.508, -8.343];
    const before = lonLatScreen(makeProjection(W, H, view), agung[0], agung[1]);
    view.rotate = dragRotate(view.rotate, 48, 28, view.scale);
    const after = lonLatScreen(makeProjection(W, H, view), agung[0], agung[1]);
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(Math.hypot(before![0] - after![0], before![1] - after![1])).toBeGreaterThan(8);
  });
});

describe("lonLatScreen overlays track rotation", () => {
  const FUJI: LonLat = [138.727, 35.361];
  const MALTA: LonLat = [14.3754, 35.9375];
  const AGUNG: LonLat = [115.508, -8.343];

  it.each([
    ["Mount Agung", AGUNG],
    ["Fuji", FUJI],
    ["Malta", MALTA],
  ])("moves the %s marker when the globe rotates", (_name, place) => {
    const viewA: [number, number] = [-place[0] + 25, -place[1]];
    const viewB: [number, number] = [-place[0] - 25, Math.max(-82, Math.min(82, -place[1] + 10))];
    const pA = makeProjection(W, H, { rotate: viewA, scale: BASE, base: BASE });
    const pB = makeProjection(W, H, { rotate: viewB, scale: BASE, base: BASE });
    const a = lonLatScreen(pA, place[0], place[1]);
    const b = lonLatScreen(pB, place[0], place[1]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    const dist = Math.hypot(a![0] - b![0], a![1] - b![1]);
    expect(dist).toBeGreaterThan(12);
  });

  it("hides markers on the far side of the globe", () => {
    const projection = makeProjection(W, H, { rotate: [80, -35], scale: BASE, base: BASE });
    expect(lonLatScreen(projection, FUJI[0], FUJI[1])).toBeNull();
  });

  it("places a tap where the drawn volcano marker sits after rotation", () => {
    const volcano = item("volcano:fuji");
    const rotate: [number, number] = [-138, -35];
    const projection = makeProjection(W, H, { rotate, scale: BASE * 6, base: BASE });
    const screen = lonLatScreen(projection, volcano.anchor[0], volcano.anchor[1]);
    expect(screen).not.toBeNull();
    const hit = hitTest(volcano, projection, screen![0], screen![1]);
    expect(hit).toEqual({ status: "correct" });
  });
});

describe("view helpers", () => {
  it("clampScale keeps zoom between 0.9x and 8x of base", () => {
    expect(clampScale(1, 100)).toBe(90);
    expect(clampScale(10_000, 100)).toBe(800);
    expect(clampScale(250, 100)).toBe(250);
  });

  it("dragRotate clamps latitude and moves slower when zoomed in", () => {
    expect(dragRotate([0, 80], 0, -1000, 180)[1]).toBe(82);
    expect(dragRotate([0, -80], 0, 1000, 180)[1]).toBe(-82);
    const near = dragRotate([0, 0], 10, 0, 180)[0];
    const far = dragRotate([0, 0], 10, 0, 1440)[0];
    expect(near).toBeGreaterThan(far);
  });

  it("lerpAngle takes the short way round the antimeridian", () => {
    expect(lerpAngle(170, -170, 0.5)).toBeCloseTo(180);
    expect(lerpAngle(0, 90, 0.5)).toBeCloseTo(45);
  });
});

describe("continent highlight meshes", () => {
  const MOSCOW: LonLat = [37.62, 55.75];
  const VLADIVOSTOK: LonLat = [131.89, 43.12];
  const THRACE: LonLat = [26.56, 41.68];
  const ANKARA: LonLat = [32.85, 39.93];

  it("splits Russia and Turkey like continentOf for tap scoring", () => {
    const rus = world.countries.find((c) => c.id === "country:rus");
    const tur = world.countries.find((c) => c.id === "country:tur");
    expect(rus && tur).toBeTruthy();
    expect(continentOf(rus!, MOSCOW)).toBe("Europe");
    expect(continentOf(rus!, VLADIVOSTOK)).toBe("Asia");
    expect(continentOf(tur!, THRACE)).toBe("Europe");
    expect(continentOf(tur!, ANKARA)).toBe("Asia");

    const europeRus = countryContinentHighlightMeshes("country:rus", "Europe");
    const asiaRus = countryContinentHighlightMeshes("country:rus", "Asia");
    const europeTur = countryContinentHighlightMeshes("country:tur", "Europe");
    const asiaTur = countryContinentHighlightMeshes("country:tur", "Asia");
    expect(europeRus.length).toBeGreaterThan(0);
    expect(asiaRus.length).toBeGreaterThan(0);
    expect(europeTur.length).toBeGreaterThan(0);
    expect(asiaTur.length).toBeGreaterThan(0);
    expect(Math.max(...packedMeshCentroids(europeRus).map((c) => c[0]))).toBeLessThanOrEqual(60);
    expect(Math.min(...packedMeshCentroids(asiaRus).map((c) => c[0]))).toBeGreaterThan(60);
    expect(meshesNear(europeTur, THRACE[0], THRACE[1])).toBe(true);
    expect(meshesNear(asiaTur, ANKARA[0], ANKARA[1])).toBe(true);
    for (const c of packedMeshCentroids(europeTur)) {
      expect(continentOf(tur!, c)).toBe("Europe");
    }
    for (const c of packedMeshCentroids(asiaTur)) {
      expect(continentOf(tur!, c)).toBe("Asia");
    }
    for (const c of packedMeshCentroids(europeRus)) {
      expect(continentOf(rus!, c)).toBe("Europe");
    }
    for (const c of packedMeshCentroids(asiaRus)) {
      expect(continentOf(rus!, c)).toBe("Asia");
    }
    expect(continentHighlightMeshes("Europe").length).toBeGreaterThan(europeRus.length);
  });
});

describe("atlas", () => {
  it("accepts the shipped atlas and matches the place count the README states", () => {
    expect(() => parseAtlas(rawJson)).not.toThrow();
    const claimed = readFileSync(new URL("../../README.md", import.meta.url), "utf8").match(/(\d+) places/);
    expect(claimed, 'README must state the place count as "N places"').not.toBeNull();
    expect(world.items.length).toBe(Number(claimed?.[1]));
    const ids = new Set(world.items.map((i) => i.id));
    expect(ids.size).toBe(world.items.length);
  });

  it("rejects a malformed atlas and names the rebuild", () => {
    expect(() => parseAtlas(null)).toThrow(/atlas\.json \(root\): expected an object\. Rebuild src\/data\/atlas\.json with npm run build:atlas\./);
    expect(() => parseAtlas({})).toThrow(/atlas\.json land: expected a non-empty array/);

    const brokenGeom = structuredClone(rawJson) as { land: { geometry: unknown }[] };
    brokenGeom.land[0].geometry = { type: "LineString", coordinates: [] };
    expect(() => parseAtlas(brokenGeom)).toThrow(/atlas\.json land\[0\]\.geometry\.type: expected "Polygon" or "MultiPolygon"/);

    const badAnchor = structuredClone(rawJson) as { peaks: { anchor: number[] }[] };
    badAnchor.peaks[0].anchor = [999, 0];
    expect(() => parseAtlas(badAnchor)).toThrow(/atlas\.json peaks\[0\]\.anchor\[0\]: longitude must be a finite number from -180 to 180/);

    const duplicate = structuredClone(rawJson) as { rivers: { id: string }[] };
    duplicate.rivers[1].id = duplicate.rivers[0].id;
    expect(() => parseAtlas(duplicate)).toThrow(/atlas\.json rivers: duplicate id "/);
  });
});
