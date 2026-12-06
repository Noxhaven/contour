import {
  geoContains,
  geoDistance,
  geoOrthographic,
  type GeoProjection,
} from "d3-geo";
import polygonClipping from "polygon-clipping";

type PcMultiPolygon = [number, number][][][];

export type LonLat = [number, number];

export type Kind =
  | "continent"
  | "ocean"
  | "sea"
  | "country"
  | "river"
  | "lake"
  | "range"
  | "peak"
  | "volcano";

export type Item = {
  id: string;
  kind: Kind;
  name: string;
  label: string;
  anchor: LonLat;
};

type Geom = { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] };

type Country = Item & {
  kind: "country";
  continent: string;
  quiz: boolean;
  aliasOf: string | null;
  geometry: Geom;
};

type Micro = Item & { kind: "country"; continent: string; lon: number; lat: number };

type River = Item & { kind: "river"; lines: LonLat[][] };
type Range = Item & { kind: "range"; line: LonLat[] };
type Lake = Item & { kind: "lake"; geometry: Geom };
type Sea = Item & { kind: "sea"; geometry: Geom };
type Ocean = Item & { kind: "ocean"; geometry: Geom };
type Peak = Item & { kind: "peak"; lon: number; lat: number };
type Volcano = Item & { kind: "volcano"; lon: number; lat: number };

export type World = {
  countries: Country[];
  micros: Micro[];
  rivers: River[];
  lakes: Lake[];
  seas: Sea[];
  oceans: Ocean[];
  ranges: Range[];
  peaks: Peak[];
  volcanoes: Volcano[];
  continents: Item[];
  items: Item[];
};

type RawAtlas = {
  land: {
    id: string;
    name: string;
    label: string;
    continent: string;
    quiz: boolean;
    aliasOf: string | null;
    geometry: Geom;
  }[];
  micros: { id: string; name: string; label: string; continent: string; lon: number; lat: number }[];
  rivers: { id: string; name: string; label: string; lines: LonLat[][]; anchor: LonLat }[];
  lakes: { id: string; name: string; label: string; geometry: Geom; anchor: LonLat }[];
  seas: { id: string; name: string; label: string; geometry: Geom; anchor: LonLat }[];
  oceans: { id: string; name: string; label: string; geometry: Geom; anchor: LonLat }[];
  ranges: { id: string; name: string; label: string; line: LonLat[]; anchor: LonLat }[];
  peaks: { id: string; name: string; label: string; lon: number; lat: number; anchor: LonLat }[];
  volcanoes: { id: string; name: string; label: string; lon: number; lat: number; anchor: LonLat }[];
};

const ATLAS_LISTS = ["land", "micros", "rivers", "lakes", "seas", "oceans", "ranges", "peaks", "volcanoes"] as const;

function atlasError(path: string, problem: string): never {
  throw new Error(`atlas.json ${path}: ${problem}. Rebuild src/data/atlas.json with npm run build:atlas.`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.length === 0) atlasError(`${path}.${key}`, "expected a non-empty string");
  return value;
}

function readDegrees(value: unknown, path: string, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    atlasError(path, `${label} must be a finite number from ${min} to ${max}`);
  }
  return value;
}

function readLonLat(value: unknown, path: string): LonLat {
  if (!Array.isArray(value) || value.length < 2) atlasError(path, "expected [longitude, latitude]");
  return [readDegrees(value[0], `${path}[0]`, -180, 180, "longitude"), readDegrees(value[1], `${path}[1]`, -90, 90, "latitude")];
}

function readPositions(value: unknown, path: string, min: number): LonLat[] {
  if (!Array.isArray(value) || value.length < min) atlasError(path, `expected at least ${min} positions`);
  return value.map((position, index) => readLonLat(position, `${path}[${index}]`));
}

function readGeometry(value: unknown, path: string): Geom {
  if (!isRecord(value)) atlasError(path, "expected a geometry object");
  if (value.type === "Polygon") {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) atlasError(`${path}.coordinates`, "expected polygon rings");
    return { type: "Polygon", coordinates: value.coordinates.map((ring, index) => readPositions(ring, `${path}.coordinates[${index}]`, 4)) };
  }
  if (value.type === "MultiPolygon") {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) atlasError(`${path}.coordinates`, "expected polygons");
    return {
      type: "MultiPolygon",
      coordinates: value.coordinates.map((poly, index) => {
        if (!Array.isArray(poly) || poly.length === 0) atlasError(`${path}.coordinates[${index}]`, "expected rings");
        return poly.map((ring, ringIndex) => readPositions(ring, `${path}.coordinates[${index}][${ringIndex}]`, 4));
      }),
    };
  }
  atlasError(`${path}.type`, 'expected "Polygon" or "MultiPolygon"');
}

function readNamed(entry: unknown, path: string) {
  if (!isRecord(entry)) atlasError(path, "expected an object");
  return { entry, id: readString(entry, "id", path), name: readString(entry, "name", path), label: readString(entry, "label", path) };
}

function uniqueIds(ids: string[], path: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) atlasError(path, `duplicate id "${id}". Ids must be unique so quiz items do not collide`);
    seen.add(id);
  }
}

export function parseAtlas(raw: unknown): RawAtlas {
  if (!isRecord(raw)) atlasError("(root)", "expected an object");
  for (const key of ATLAS_LISTS) {
    if (!Array.isArray(raw[key]) || raw[key].length === 0) atlasError(key, "expected a non-empty array");
  }

  const land = (raw.land as unknown[]).map((entry, index) => {
    const path = `land[${index}]`;
    const named = readNamed(entry, path);
    if (typeof named.entry.quiz !== "boolean") atlasError(`${path}.quiz`, "expected a boolean");
    const alias = named.entry.aliasOf;
    if (alias !== null && (typeof alias !== "string" || alias.length === 0)) atlasError(`${path}.aliasOf`, "expected a country id or null");
    return {
      id: named.id,
      name: named.name,
      label: named.label,
      continent: readString(named.entry, "continent", path),
      quiz: named.entry.quiz,
      aliasOf: alias,
      geometry: readGeometry(named.entry.geometry, `${path}.geometry`),
    };
  });
  uniqueIds(land.map((country) => country.id), "land");
  const landIds = new Set(land.map((country) => country.id));
  for (const country of land) {
    if (country.aliasOf !== null && !landIds.has(country.aliasOf)) {
      atlasError(`land "${country.id}".aliasOf`, `unknown country id "${country.aliasOf}"`);
    }
  }

  const micros = (raw.micros as unknown[]).map((entry, index) => {
    const path = `micros[${index}]`;
    const named = readNamed(entry, path);
    return {
      id: named.id,
      name: named.name,
      label: named.label,
      continent: readString(named.entry, "continent", path),
      lon: readDegrees(named.entry.lon, `${path}.lon`, -180, 180, "longitude"),
      lat: readDegrees(named.entry.lat, `${path}.lat`, -90, 90, "latitude"),
    };
  });
  uniqueIds(micros.map((micro) => micro.id), "micros");
  for (const micro of micros) {
    if (landIds.has(micro.id)) atlasError(`micros "${micro.id}"`, "id collides with a land country id");
  }

  const rivers = (raw.rivers as unknown[]).map((entry, index) => {
    const path = `rivers[${index}]`;
    const named = readNamed(entry, path);
    if (!Array.isArray(named.entry.lines) || named.entry.lines.length === 0) atlasError(`${path}.lines`, "expected one or more lines");
    return {
      id: named.id,
      name: named.name,
      label: named.label,
      lines: named.entry.lines.map((line, lineIndex) => readPositions(line, `${path}.lines[${lineIndex}]`, 2)),
      anchor: readLonLat(named.entry.anchor, `${path}.anchor`),
    };
  });

  const polygons = (key: "lakes" | "seas" | "oceans") =>
    (raw[key] as unknown[]).map((entry, index) => {
      const path = `${key}[${index}]`;
      const named = readNamed(entry, path);
      return {
        id: named.id,
        name: named.name,
        label: named.label,
        geometry: readGeometry(named.entry.geometry, `${path}.geometry`),
        anchor: readLonLat(named.entry.anchor, `${path}.anchor`),
      };
    });

  const ranges = (raw.ranges as unknown[]).map((entry, index) => {
    const path = `ranges[${index}]`;
    const named = readNamed(entry, path);
    return {
      id: named.id,
      name: named.name,
      label: named.label,
      line: readPositions(named.entry.line, `${path}.line`, 2),
      anchor: readLonLat(named.entry.anchor, `${path}.anchor`),
    };
  });

  const points = (key: "peaks" | "volcanoes") =>
    (raw[key] as unknown[]).map((entry, index) => {
      const path = `${key}[${index}]`;
      const named = readNamed(entry, path);
      return {
        id: named.id,
        name: named.name,
        label: named.label,
        lon: readDegrees(named.entry.lon, `${path}.lon`, -180, 180, "longitude"),
        lat: readDegrees(named.entry.lat, `${path}.lat`, -90, 90, "latitude"),
        anchor: readLonLat(named.entry.anchor, `${path}.anchor`),
      };
    });

  const lakes = polygons("lakes");
  const seas = polygons("seas");
  const oceans = polygons("oceans");
  const peaks = points("peaks");
  const volcanoes = points("volcanoes");
  for (const key of ["rivers", "lakes", "seas", "oceans", "ranges", "peaks", "volcanoes"] as const) {
    const list = { rivers, lakes, seas, oceans, ranges, peaks, volcanoes }[key];
    uniqueIds(list.map((item) => item.id), key);
  }

  return { land, micros, rivers, lakes, seas, oceans, ranges, peaks, volcanoes };
}

const CONTINENT_DEFS: { id: string; name: string; anchor: LonLat }[] = [
  { id: "africa", name: "Africa", anchor: [20, 4] },
  { id: "antarctica", name: "Antarctica", anchor: [0, -78] },
  { id: "asia", name: "Asia", anchor: [88, 42] },
  { id: "europe", name: "Europe", anchor: [14, 50] },
  { id: "north-america", name: "North America", anchor: [-100, 46] },
  { id: "south-america", name: "South America", anchor: [-60, -16] },
  { id: "oceania", name: "Oceania", anchor: [134, -23] },
];

function featureOf(geometry: Geom) {
  return { type: "Feature" as const, properties: {}, geometry };
}

function anchorOf(geometry: Geom, fallback: LonLat): LonLat {
  const ring = ringsOf(geometry)[0];
  if (!ring?.length) return fallback;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [lon, lat] of ring) {
    const λ = (lon * Math.PI) / 180;
    const φ = (lat * Math.PI) / 180;
    const c = Math.cos(φ);
    x += c * Math.cos(λ);
    y += c * Math.sin(λ);
    z += Math.sin(φ);
  }
  const h = Math.hypot(x, y, z);
  if (h < 1e-6) return fallback;
  return [Math.round((Math.atan2(y, x) * 180) / Math.PI * 10) / 10, Math.round((Math.asin(z / h) * 180) / Math.PI * 10) / 10];
}

function buildWorld(raw: RawAtlas): World {
  const countries: Country[] = raw.land.map((c) => ({
    id: `country:${c.id}`,
    kind: "country",
    name: c.name,
    label: c.label,
    continent: c.continent,
    quiz: c.quiz,
    aliasOf: c.aliasOf ? `country:${c.aliasOf}` : null,
    geometry: c.geometry,
    anchor: [0, 0],
  }));
  for (const c of countries) c.anchor = anchorOf(c.geometry, [0, 0]);

  const micros: Micro[] = raw.micros.map((m) => ({
    id: `country:${m.id}`,
    kind: "country",
    name: m.name,
    label: m.label,
    continent: m.continent,
    lon: m.lon,
    lat: m.lat,
    anchor: [m.lon, m.lat],
  }));

  const rivers: River[] = raw.rivers.map((r) => ({
    id: `river:${r.id}`,
    kind: "river",
    name: r.name,
    label: r.label,
    lines: r.lines,
    anchor: r.anchor,
  }));

  const lakes: Lake[] = raw.lakes.map((r) => ({
    id: `lake:${r.id}`,
    kind: "lake",
    name: r.name,
    label: r.label,
    geometry: r.geometry,
    anchor: r.anchor,
  }));

  const seas: Sea[] = raw.seas.map((r) => ({
    id: `sea:${r.id}`,
    kind: "sea",
    name: r.name,
    label: r.label,
    geometry: r.geometry,
    anchor: r.anchor,
  }));

  const oceans: Ocean[] = raw.oceans.map((r) => ({
    id: `ocean:${r.id}`,
    kind: "ocean",
    name: r.name,
    label: r.label,
    geometry: r.geometry,
    anchor: r.anchor,
  }));

  const ranges: Range[] = raw.ranges.map((r) => ({
    id: `range:${r.id}`,
    kind: "range",
    name: r.name,
    label: r.label,
    line: r.line,
    anchor: r.anchor,
  }));

  const peaks: Peak[] = raw.peaks.map((r) => ({
    id: `peak:${r.id}`,
    kind: "peak",
    name: r.name,
    label: r.label,
    lon: r.lon,
    lat: r.lat,
    anchor: r.anchor,
  }));

  const volcanoes: Volcano[] = raw.volcanoes.map((r) => ({
    id: `volcano:${r.id}`,
    kind: "volcano",
    name: r.name,
    label: r.label,
    lon: r.lon,
    lat: r.lat,
    anchor: r.anchor,
  }));

  const continents: Item[] = CONTINENT_DEFS.map((c) => ({
    id: `continent:${c.id}`,
    kind: "continent",
    name: c.name,
    label: c.name,
    anchor: c.anchor,
  }));

  const items: Item[] = [
    ...continents,
    ...oceans,
    ...seas,
    ...countries.filter((c) => c.quiz),
    ...micros,
    ...rivers,
    ...lakes,
    ...ranges,
    ...peaks,
    ...volcanoes,
  ];
  uniqueIds(
    items.map((item) => item.id),
    "items",
  );

  return { countries, micros, rivers, lakes, seas, oceans, ranges, peaks, volcanoes, continents, items };
}

export let world!: World;

let worldLoad: Promise<World> | null = null;

let importAtlas: () => Promise<{ default: unknown }> = () => import("@/data/atlas.json");

/** @internal Override atlas import in tests. */
export function setAtlasImporterForTests(importer: () => Promise<{ default: unknown }>) {
  importAtlas = importer;
}

/** Load atlas data in a separate chunk; call once before using the globe. */
export function loadWorld(): Promise<World> {
  if (world) return Promise.resolve(world);
  if (!worldLoad) {
    worldLoad = importAtlas()
      .then((mod) => {
        world = buildWorld(parseAtlas(mod.default));
        initMeshes(world);
        return world;
      })
      .catch((error) => {
        worldLoad = null;
        throw error;
      });
  }
  return worldLoad;
}

/** Clear a failed or partial load so {@link loadWorld} can fetch the atlas chunk again. */
export function resetWorldLoad() {
  worldLoad = null;
}

/** @internal Reset loaded world state in tests. */
export function resetWorldStateForTests() {
  worldLoad = null;
  world = undefined as unknown as World;
}

const RAD = Math.PI / 180;

/** Natural Earth dateline cuts toward the south pole (Antarctica); not ordinary coasts at ±180°. */
function isAntimeridianCutEdge(a: LonLat, b: LonLat): boolean {
  const aCut = Math.abs(Math.abs(a[0]) - 180) < 0.02;
  const bCut = Math.abs(Math.abs(b[0]) - 180) < 0.02;
  if (!aCut || !bCut) return false;
  if (a[0] * b[0] < 0) return false;
  return Math.min(a[1], b[1]) < -80;
}

/** Shared US–Canada border along ~49°N (continent reveal should not stroke it as internal highlight). */
export function isUsCanadaFortyNinthEdge(a: LonLat, b: LonLat): boolean {
  if (Math.abs(a[1] - 49) > 0.45 || Math.abs(b[1] - 49) > 0.45) return false;
  if (Math.abs(a[1] - b[1]) > 0.25) return false;
  const midLon = (a[0] + b[0]) / 2;
  if (midLon < -141 || midLon > -89) return false;
  return Math.abs(b[0] - a[0]) > 0.2;
}

type EdgeSkip = (a: LonLat, b: LonLat) => boolean;

function densify(line: LonLat[], edgeSkip?: EdgeSkip): LonLat[] {
  if (line.length < 2) return line;
  const out: LonLat[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    if (isAntimeridianCutEdge(a, b) || edgeSkip?.(a, b)) {
      out.push(a);
      out.push([Number.NaN, Number.NaN]);
      continue;
    }
    out.push(a);
    let dlon = b[0] - a[0];
    if (dlon > 180) dlon -= 360;
    else if (dlon < -180) dlon += 360;
    const dist = Math.hypot(dlon, b[1] - a[1]);
    if (dist > 6 && dist < 36) {
      const n = Math.ceil(dist / 6);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push([a[0] + dlon * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
  }
  out.push(line[line.length - 1]);
  return out;
}

function packLine(line: LonLat[], edgeSkip?: EdgeSkip): Float32Array {
  const pts = densify(line, edgeSkip);
  const a = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i++) {
    const lon = pts[i][0];
    const lat = pts[i][1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      a[i * 3] = Number.NaN;
      a[i * 3 + 1] = Number.NaN;
      a[i * 3 + 2] = Number.NaN;
      continue;
    }
    const λ = lon * RAD;
    const φ = lat * RAD;
    const c = Math.cos(φ);
    a[i * 3] = c * Math.cos(λ);
    a[i * 3 + 1] = c * Math.sin(λ);
    a[i * 3 + 2] = Math.sin(φ);
  }
  return a;
}

function packGeom(geometry: Geom, edgeSkip?: EdgeSkip): Float32Array[] {
  return ringsOf(geometry)
    .filter((ring) => ring.length > 2)
    .map((ring) => {
      const closed =
        ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...ring, ring[0]];
      return packLine(closed, edgeSkip);
    });
}

const countryMesh = new Map<string, Float32Array[]>();
const lakeMesh = new Map<string, Float32Array[]>();
const seaMesh = new Map<string, Float32Array[]>();
const oceanMesh = new Map<string, Float32Array[]>();
const riverMesh = new Map<string, Float32Array[]>();
const rangeMesh = new Map<string, Float32Array[]>();
const allLand: Float32Array[] = [];
const allLakes: Float32Array[] = [];
const allRivers: Float32Array[] = [];
const allSeas: Float32Array[] = [];
const gratLines: Float32Array[] = [];

function initMeshes(w: World) {
  countryMesh.clear();
  lakeMesh.clear();
  seaMesh.clear();
  oceanMesh.clear();
  riverMesh.clear();
  rangeMesh.clear();
  allLand.length = 0;
  allLakes.length = 0;
  allRivers.length = 0;
  allSeas.length = 0;
  gratLines.length = 0;

  for (const c of w.countries) {
    const mesh = packGeom(c.geometry);
    countryMesh.set(c.id, mesh);
    allLand.push(...mesh);
  }
  for (const lake of w.lakes) {
    const mesh = packGeom(lake.geometry);
    lakeMesh.set(lake.id, mesh);
    allLakes.push(...mesh);
  }
  for (const sea of w.seas) {
    const mesh = packGeom(sea.geometry);
    seaMesh.set(sea.id, mesh);
    allSeas.push(...mesh);
  }
  for (const ocean of w.oceans) oceanMesh.set(ocean.id, packGeom(ocean.geometry));
  for (const river of w.rivers) {
    const mesh = river.lines.filter((line) => line.length > 1).map((line) => packLine(line));
    riverMesh.set(river.id, mesh);
    allRivers.push(...mesh);
  }
  for (const range of w.ranges) rangeMesh.set(range.id, [packLine(range.line)]);
  for (let lat = -80; lat <= 80; lat += 20) {
    const line: LonLat[] = [];
    for (let lon = -180; lon <= 180; lon += 3) line.push([lon, lat]);
    gratLines.push(packLine(line));
  }
  for (let lon = -180; lon < 180; lon += 20) {
    const line: LonLat[] = [];
    for (let lat = -80; lat <= 80; lat += 3) line.push([lon, lat]);
    gratLines.push(packLine(line));
  }
}

/** Globe view after a quiz answer animates to an item anchor (matches contour-app). */
export function revealProjection(width: number, height: number, anchor: LonLat, zoom = 1): GeoProjection {
  const base = Math.min(width, height) * 0.46;
  const scale = clampScale(base * zoom, base);
  return makeProjection(width, height, {
    rotate: [-anchor[0], Math.max(-82, Math.min(82, -anchor[1]))],
    scale,
    base,
  });
}

type Eye = { cl: number; sl: number; cp: number; sp: number; cx: number; cy: number; scale: number };

function eyeOf(width: number, height: number, projection: GeoProjection): Eye {
  const [rotLon, rotLat] = projection.rotate();
  const lon0 = -rotLon * RAD;
  const lat0 = -rotLat * RAD;
  return {
    cl: Math.cos(lon0),
    sl: Math.sin(lon0),
    cp: Math.cos(lat0),
    sp: Math.sin(lat0),
    cx: width / 2,
    cy: height / 2,
    scale: projection.scale(),
  };
}

function eyeFromProjection(projection: GeoProjection): Eye {
  const [cx, cy] = projection.translate();
  const [rotLon, rotLat] = projection.rotate();
  const lon0 = -rotLon * RAD;
  const lat0 = -rotLat * RAD;
  return {
    cl: Math.cos(lon0),
    sl: Math.sin(lon0),
    cp: Math.cos(lat0),
    sp: Math.sin(lat0),
    cx,
    cy,
    scale: projection.scale(),
  };
}

/** Same rotation / back-face rules as mesh drawing (not d3's forward alone). */
export function lonLatScreen(projection: GeoProjection, lon: number, lat: number): [number, number] | null {
  return lonLatToEyeScreen(eyeFromProjection(projection), lon, lat);
}

function lonLatToEyeScreen(eye: Eye, lon: number, lat: number): [number, number] | null {
  const { cl, sl, cp, sp, cx, cy, scale } = eye;
  const λ = lon * RAD;
  const φ = lat * RAD;
  const c = Math.cos(φ);
  const xg = c * Math.cos(λ);
  const yg = c * Math.sin(λ);
  const zg = Math.sin(φ);
  const east = yg * cl - xg * sl;
  const mid = xg * cl + yg * sl;
  const yv = cp * zg - sp * mid;
  const zv = sp * zg + cp * mid;
  if (zv < -0.0008) return null;
  return [cx + scale * east, cy - scale * yv];
}

function limbArc(ctx: CanvasRenderingContext2D, eye: Eye, a0: number, a1: number) {
  let delta = a1 - a0;
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  ctx.arc(eye.cx, eye.cy, eye.scale, a0, a0 + delta, delta < 0);
}

function fillMeshes(ctx: CanvasRenderingContext2D, meshes: Float32Array[], eye: Eye) {
  const { cl, sl, cp, sp, cx, cy, scale } = eye;
  ctx.beginPath();
  for (const mesh of meshes) {
    const n = mesh.length / 3;
    if (n < 2) continue;
    let have = false;
    let pVis = false;
    let px = 0;
    let py = 0;
    let pz = 0;
    let psx = 0;
    let psy = 0;
    let exitAng: number | null = null;
    let openAng: number | null = null;
    for (let i = 0; i < n; i++) {
      const xg = mesh[i * 3];
      const yg = mesh[i * 3 + 1];
      const zg = mesh[i * 3 + 2];
      if (!Number.isFinite(xg)) {
        if (exitAng != null && openAng != null && !Number.isNaN(openAng)) limbArc(ctx, eye, exitAng, openAng);
        exitAng = null;
        openAng = null;
        have = false;
        continue;
      }
      const east = yg * cl - xg * sl;
      const mid = xg * cl + yg * sl;
      const yv = cp * zg - sp * mid;
      const zv = sp * zg + cp * mid;
      const vis = zv >= -0.0008;
      const sx = cx + scale * east;
      const sy = cy - scale * yv;
      if (!have) {
        have = true;
        pVis = vis;
        px = east;
        py = yv;
        pz = zv;
        psx = sx;
        psy = sy;
        continue;
      }
      const dot = px * east + py * yv + pz * zv;
      if (dot < 0.2) {
        if (exitAng != null && openAng != null) limbArc(ctx, eye, exitAng, openAng);
        exitAng = null;
        openAng = null;
        pVis = vis;
        px = east;
        py = yv;
        pz = zv;
        psx = sx;
        psy = sy;
        continue;
      }
      if (pVis && vis) {
        if (openAng == null && exitAng == null) {
          ctx.moveTo(psx, psy);
          openAng = NaN;
        }
        ctx.lineTo(sx, sy);
      } else if (pVis !== vis) {
        const t = pz / (pz - zv);
        let ix = px + t * (east - px);
        let iy = py + t * (yv - py);
        const len = Math.hypot(ix, iy) || 1;
        ix /= len;
        iy /= len;
        const hx = cx + scale * ix;
        const hy = cy - scale * iy;
        const ang = Math.atan2(hy - cy, hx - cx);
        if (pVis) {
          if (openAng == null) ctx.moveTo(psx, psy);
          ctx.lineTo(hx, hy);
          exitAng = ang;
          if (openAng == null) openAng = NaN;
        } else if (exitAng != null) {
          limbArc(ctx, eye, exitAng, ang);
          ctx.lineTo(sx, sy);
          exitAng = null;
        } else {
          ctx.moveTo(hx, hy);
          ctx.lineTo(sx, sy);
          openAng = ang;
        }
      }
      pVis = vis;
      px = east;
      py = yv;
      pz = zv;
      psx = sx;
      psy = sy;
    }
    if (exitAng != null && openAng != null && !Number.isNaN(openAng)) limbArc(ctx, eye, exitAng, openAng);
  }
}

function strokeMeshes(ctx: CanvasRenderingContext2D, meshes: Float32Array[], eye: Eye) {
  const { cl, sl, cp, sp, cx, cy, scale } = eye;
  ctx.beginPath();
  for (const mesh of meshes) {
    const n = mesh.length / 3;
    let have = false;
    let pVis = false;
    let px = 0;
    let py = 0;
    let pz = 0;
    let psx = 0;
    let psy = 0;
    for (let i = 0; i < n; i++) {
      const xg = mesh[i * 3];
      const yg = mesh[i * 3 + 1];
      const zg = mesh[i * 3 + 2];
      if (!Number.isFinite(xg)) {
        have = false;
        continue;
      }
      const east = yg * cl - xg * sl;
      const mid = xg * cl + yg * sl;
      const yv = cp * zg - sp * mid;
      const zv = sp * zg + cp * mid;
      const vis = zv >= -0.0008;
      if (!have) {
        have = true;
        pVis = vis;
        px = east;
        py = yv;
        pz = zv;
        psx = cx + scale * east;
        psy = cy - scale * yv;
        continue;
      }
      const sx = cx + scale * east;
      const sy = cy - scale * yv;
      const dot = px * east + py * yv + pz * zv;
      if (pVis && vis && dot >= 0.2) {
        ctx.moveTo(psx, psy);
        ctx.lineTo(sx, sy);
      }
      pVis = vis;
      px = east;
      py = yv;
      pz = zv;
      psx = sx;
      psy = sy;
    }
  }
}

export type View = { rotate: [number, number]; scale: number; base: number };

export function makeProjection(width: number, height: number, view: View): GeoProjection {
  return geoOrthographic()
    .translate([width / 2, height / 2])
    .scale(view.scale)
    .rotate([view.rotate[0], view.rotate[1]])
    .clipAngle(90)
    .precision(0.5);
}

export function clampScale(scale: number, base: number) {
  return Math.max(base * 0.9, Math.min(base * 8, scale));
}

export function dragRotate(rotate: [number, number], dx: number, dy: number, scale: number): [number, number] {
  const k = 180 / (Math.PI * Math.max(scale, 1));
  const lat = Math.max(-82, Math.min(82, rotate[1] - dy * k));
  return [rotate[0] + dx * k, lat];
}

export function lerpAngle(a: number, b: number, t: number) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
}

export type Scene = {
  focus: Kind | "home";
  highlight: Item | null;
  mark: { ll: LonLat; ok: boolean } | null;
};


const INK = "#3a3126";
const LAND = "#e4d3b4";
const OCEAN = "#1a4a56";
const RIVER = "#215f78";
const LAKE = "#1d5870";
const SEA = "#d7b56a";
const GOOD = "#1f8a55";
const BAD = "#c44b3c";

function kmPerPx(scale: number) {
  return 40075 / (2 * Math.PI * Math.max(scale, 1));
}

function segDistPx(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pointPx(eye: Eye, lon: number, lat: number, x: number, y: number) {
  const p = lonLatToEyeScreen(eye, lon, lat);
  if (!p) return Infinity;
  return Math.hypot(x - p[0], y - p[1]);
}

function linePx(eye: Eye, lines: LonLat[][], x: number, y: number) {
  let min = Infinity;
  for (const line of lines) {
    let prev: [number, number] | null = null;
    for (const [lon, lat] of line) {
      const p = lonLatToEyeScreen(eye, lon, lat);
      if (!p) {
        prev = null;
        continue;
      }
      if (prev) min = Math.min(min, segDistPx(x, y, prev[0], prev[1], p[0], p[1]));
      min = Math.min(min, Math.hypot(x - p[0], y - p[1]));
      prev = p;
    }
  }
  return min;
}

function ringsOf(geometry: Geom): LonLat[][] {
  if (geometry.type === "Polygon") return geometry.coordinates as LonLat[][];
  const out: LonLat[][] = [];
  for (const poly of geometry.coordinates as LonLat[][][]) out.push(...poly);
  return out;
}

/** Exterior shell of each polygon part (skip holes). */
function borderPx(eye: Eye, geometry: Geom, x: number, y: number) {
  return linePx(eye, ringsOf(geometry), x, y);
}

function contains(geometry: Geom, ll: LonLat) {
  return geoContains(featureOf(geometry), ll);
}

export function continentOf(country: Country, ll: LonLat): string | null {
  if (country.continent === "Antarctica" || country.name === "Antarctica") return "Antarctica";
  if (country.continent === "Seven seas (open ocean)") return null;
  if (country.id === "country:rus") return ll[0] > 60 ? "Asia" : "Europe";
  if (country.id === "country:tur") {
    if (ll[0] >= 29) return "Asia";
    if (ll[1] > 40.5) return "Europe";
    if (ll[1] >= 40.0) return "Europe";
    return "Asia";
  }
  if (country.id === "country:fra" && frenchGuianaContains(country.geometry, ll)) return "South America";
  return country.continent;
}

function splitCountryNeedsContinentMesh(country: Country) {
  return country.id === "country:rus" || country.id === "country:tur" || country.id === "country:fra";
}

function appendClippedRing(meshes: Float32Array[], ring: LonLat[], edgeSkip?: EdgeSkip) {
  if (ring.length >= 4) meshes.push(...packGeom({ type: "Polygon", coordinates: [ring] }, edgeSkip));
}

/** West of the Bosphorus (29°E); matches {@link continentOf} Thrace / European Istanbul. */
const EUROPE_TURKEY_BOX: PcMultiPolygon = [[[
  [-180, 40],
  [29, 40],
  [29, 90],
  [-180, 90],
  [-180, 40],
]]];

const EUROPE_RUSSIA_BOX: PcMultiPolygon = [[[
  [-180, -90],
  [60, -90],
  [60, 90],
  [-180, 90],
  [-180, -90],
]]];

const ASIA_RUSSIA_BOX: PcMultiPolygon = [[[
  [60, -90],
  [180, -90],
  [180, 90],
  [60, 90],
  [60, -90],
]]];

function multiPolygonFromGeom(geometry: Geom): PcMultiPolygon {
  const toRing = (ring: LonLat[]) => ring.map(([lon, lat]) => [lon, lat] as [number, number]);
  if (geometry.type === "Polygon") {
    return [(geometry.coordinates as LonLat[][]).map(toRing)];
  }
  return (geometry.coordinates as LonLat[][][]).map((poly) => poly.map(toRing));
}

/** Signed planar area; atlas exteriors are counter-clockwise (negative). */
function planarSignedArea(ring: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area;
}

const MIN_HIGHLIGHT_CLIP_AREA = 1e-4;

/** polygon-clipping rings use the opposite winding from GeoJSON / geoContains — match atlas. */
function rewindPcPolygon(poly: [number, number][][]): [number, number][][] {
  return poly.map((ring, index) => {
    const ccw = planarSignedArea(ring) < 0;
    const wantCcw = index === 0;
    if (ccw === wantCcw) return ring;
    return [...ring].reverse();
  });
}

function isFranceGuianaPolygon(poly: [number, number][][]): boolean {
  const ring = poly[0];
  if (!ring?.length) return false;
  return Math.max(...ring.map((p) => p[0])) < -30;
}

function frenchGuianaPolygons(subject: PcMultiPolygon): PcMultiPolygon {
  return subject.filter(isFranceGuianaPolygon);
}

function franceEuropePolygons(subject: PcMultiPolygon): PcMultiPolygon {
  return subject.filter((poly) => !isFranceGuianaPolygon(poly));
}

function frenchGuianaContains(geometry: Geom, ll: LonLat): boolean {
  for (const geom of geomsFromPcMulti(multiPolygonFromGeom(geometry).filter(isFranceGuianaPolygon))) {
    if (geoContains(featureOf(geom), ll)) return true;
  }
  return false;
}

function geomsFromPcMulti(multi: PcMultiPolygon): Geom[] {
  const geoms: Geom[] = [];
  for (const poly of multi) {
    const rewound = rewindPcPolygon(poly);
    if (!rewound[0]?.length) continue;
    if (Math.abs(planarSignedArea(rewound[0])) < MIN_HIGHLIGHT_CLIP_AREA) continue;
    geoms.push({
      type: "Polygon",
      coordinates: rewound.map((ring) => ring.map(([lon, lat]) => [lon, lat] as LonLat)) as LonLat[][],
    });
  }
  return geoms;
}

/** Non-overlapping Russia / Turkey highlight parts; only for Europe and Asia reveals. */
function splitCountryHighlightGeometries(country: Country, continentName: string): Geom[] {
  if (!splitCountryNeedsContinentMesh(country)) return [];
  if (country.id === "country:fra") {
    if (continentName !== "Europe" && continentName !== "South America") return [];
  } else if (continentName !== "Europe" && continentName !== "Asia") {
    return [];
  }

  const subject = multiPolygonFromGeom(country.geometry);

  if (country.id === "country:rus") {
    const box = continentName === "Europe" ? EUROPE_RUSSIA_BOX : ASIA_RUSSIA_BOX;
    return geomsFromPcMulti(polygonClipping.intersection(subject, box) as PcMultiPolygon);
  }

  if (country.id === "country:tur") {
    if (continentName === "Europe") {
      return geomsFromPcMulti(polygonClipping.intersection(subject, EUROPE_TURKEY_BOX) as PcMultiPolygon);
    }
    return geomsFromPcMulti(polygonClipping.difference(subject, EUROPE_TURKEY_BOX) as PcMultiPolygon);
  }

  if (country.id === "country:fra") {
    if (continentName === "South America") {
      return geomsFromPcMulti(frenchGuianaPolygons(subject));
    }
    if (continentName === "Europe") {
      return geomsFromPcMulti(franceEuropePolygons(subject));
    }
    return [];
  }

  return [];
}

/** Closed exterior rings for one split country's share of a continent highlight. */
export function ringsForCountryContinent(country: Country, geometry: Geom, continentName: string): LonLat[][] {
  void geometry;
  const rings: LonLat[][] = [];
  for (const geom of splitCountryHighlightGeometries(country, continentName)) {
    const shell = (geom.coordinates as LonLat[][])[0];
    if (shell?.length) rings.push(shell);
  }
  return rings;
}

/** Continent scoring for a land point (split rules for Russia / Turkey). */
export function continentAtPoint(ll: LonLat): string | null {
  const country = countryContaining(ll);
  if (!country) return null;
  return continentOf(country, ll);
}

/** True when a lon/lat lies inside any filled polygon for a continent highlight (union of parts). */
export function continentHighlightCovers(continentName: string, ll: LonLat): boolean {
  return continentHighlightCoverCount(continentName, ll) > 0;
}

/** How many highlight polygons cover a point (must stay ≤ 1). */
export function continentHighlightCoverCount(continentName: string, ll: LonLat): number {
  let count = 0;
  for (const geometry of continentHighlightGeometries(continentName)) {
    if (geoContains(featureOf(geometry), ll)) count++;
  }
  return count;
}

function continentHighlightGeometries(continentName: string): Geom[] {
  const geoms: Geom[] = [];
  for (const c of world.countries) {
    if (c.aliasOf) continue;
    if (splitCountryNeedsContinentMesh(c)) {
      geoms.push(...splitCountryHighlightGeometries(c, continentName));
      continue;
    }
    if (continentOf(c, c.anchor) === continentName) geoms.push(c.geometry);
  }
  return geoms;
}

function packGeomForContinent(country: Country, geometry: Geom, continentName: string, edgeSkip?: EdgeSkip): Float32Array[] {
  const meshes: Float32Array[] = [];
  for (const ring of ringsForCountryContinent(country, geometry, continentName)) {
    appendClippedRing(meshes, ring, edgeSkip);
  }
  return meshes;
}

function highlightStrokeEdgeSkip(continentName: string): EdgeSkip | undefined {
  return continentName === "North America" ? isUsCanadaFortyNinthEdge : undefined;
}

/** Land meshes for one split country (Russia / Turkey) on a continent highlight. */
export function countryContinentHighlightMeshes(countryId: string, continentName: string): Float32Array[] {
  const country = world.countries.find((c) => c.id === countryId);
  if (!country || !splitCountryNeedsContinentMesh(country)) return [];
  return packGeomForContinent(country, country.geometry, continentName);
}

/** Land meshes drawn when a continent is highlighted (splits Russia and Turkey like tap scoring). */
export function continentHighlightMeshes(continentName: string): Float32Array[] {
  const meshes: Float32Array[] = [];
  for (const c of world.countries) {
    if (c.aliasOf) continue;
    if (splitCountryNeedsContinentMesh(c)) {
      meshes.push(...packGeomForContinent(c, c.geometry, continentName));
      continue;
    }
    if (continentOf(c, c.anchor) === continentName) meshes.push(...(countryMesh.get(c.id) ?? []));
  }
  return meshes;
}

/** Highlight outline meshes; skips artificial / internal seams (dateline cut, US–Canada 49th on NA). */
export function continentHighlightStrokeMeshes(continentName: string): Float32Array[] {
  const edgeSkip = highlightStrokeEdgeSkip(continentName);
  const meshes: Float32Array[] = [];
  for (const c of world.countries) {
    if (c.aliasOf) continue;
    if (splitCountryNeedsContinentMesh(c)) {
      meshes.push(...packGeomForContinent(c, c.geometry, continentName, edgeSkip));
      continue;
    }
    if (continentOf(c, c.anchor) === continentName) meshes.push(...packGeom(c.geometry, edgeSkip));
  }
  return meshes;
}

function continentItem(name: string | null) {
  if (!name) return null;
  return world.continents.find((c) => c.name === name) ?? null;
}

function countryContaining(ll: LonLat): Country | null {
  for (const c of world.countries) {
    if (c.aliasOf && contains(c.geometry, ll)) {
      return world.countries.find((x) => x.id === c.aliasOf) ?? c;
    }
  }
  for (const c of world.countries) {
    if (c.aliasOf) continue;
    if (contains(c.geometry, ll)) return c;
  }
  return null;
}

export type Hit =
  | { status: "off" }
  | { status: "ambiguous" }
  | { status: "correct" }
  | { status: "wrong"; picked: Item | null };

export function onGlobe(projection: GeoProjection, x: number, y: number) {
  const [tx, ty] = projection.translate();
  return Math.hypot(x - tx, y - ty) <= projection.scale();
}

export function hitTest(item: Item, projection: GeoProjection, x: number, y: number): Hit {
  if (!onGlobe(projection, x, y)) return { status: "off" };
  const ll = projection.invert([x, y]);
  if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return { status: "off" };
  const here: LonLat = [ll[0], ll[1]];
  const scale = projection.scale();
  const eye = eyeFromProjection(projection);

  if (item.kind === "country") return judge(item, identifyCountry(projection, eye, here, x, y, item));
  if (item.kind === "continent") return judge(item, identifyContinent(projection, eye, here, x, y));
  if (item.kind === "lake") return judge(item, identifyPoly(world.lakes, projection, eye, here, x, y));
  if (item.kind === "sea") return judge(item, identifyPoly(world.seas, projection, eye, here, x, y));
  if (item.kind === "ocean") return identifyOcean(item, projection, eye, here, x, y);
  if (item.kind === "river") return judge(item, identifyLines(world.rivers, (r) => r.lines, eye, x, y, scale, 220));
  if (item.kind === "range") return judge(item, identifyLines(world.ranges, (r) => [r.line], eye, x, y, scale, 180));
  if (item.kind === "peak") return judge(item, identifyPoints(world.peaks, eye, here, x, y, scale, 150));
  return judge(item, identifyPoints(world.volcanoes, eye, here, x, y, scale, 150));
}

function judge(target: Item, found: { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item }): Hit {
  if (found.status === "ambiguous") return { status: "ambiguous" };
  if (found.status === "none") return { status: "wrong", picked: null };
  if (found.item.id === target.id) return { status: "correct" };
  return { status: "wrong", picked: found.item };
}

const MICRO_INLAND_KM = 12;

function identifyCountry(
  projection: GeoProjection,
  eye: Eye,
  ll: LonLat,
  x: number,
  y: number,
  target?: Item,
): { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item } {
  const scale = projection.scale();
  const targetMicro = target ? world.micros.some((m) => m.id === target.id) : false;
  const inside = countryContaining(ll);
  const capKm = targetMicro ? 90 : inside ? MICRO_INLAND_KM : 36;
  let nearest: Micro | null = null;
  let nearestKm = Infinity;
  let nearestPx = Infinity;
  for (const m of world.micros) {
    const dKm = geoDistance(ll, [m.lon, m.lat]) * 6371;
    const dPx = pointPx(eye, m.lon, m.lat, x, y);
    if (dKm < nearestKm) {
      nearest = m;
      nearestKm = dKm;
      nearestPx = dPx;
    }
  }
  if (nearest && nearestKm <= capKm && nearestPx < 40) return { status: "item", item: nearest };
  if (
    targetMicro &&
    nearest &&
    nearest.id === target?.id &&
    nearestPx < 18 &&
    nearestKm > capKm &&
    nearestKm < capKm + kmPerPx(scale) * 22
  ) {
    return { status: "ambiguous" };
  }

  if (inside && inside.quiz) return { status: "item", item: inside };
  if (inside && !inside.quiz && inside.name !== "Antarctica") return { status: "item", item: inside };

  let best: Country | null = null;
  let bestPx = 15;
  let second = Infinity;
  for (const c of world.countries) {
    if (!c.quiz || c.aliasOf) continue;
    const d = borderPx(eye, c.geometry, x, y);
    if (d < bestPx) {
      second = bestPx;
      bestPx = d;
      best = c;
    } else if (d < second) second = d;
  }
  if (best && second - bestPx < 4 && second < 15) return { status: "ambiguous" };
  if (best) return { status: "item", item: best };
  if (inside?.name === "Antarctica") return { status: "item", item: inside };
  return { status: "none" };
}

function identifyContinent(
  projection: GeoProjection,
  eye: Eye,
  ll: LonLat,
  x: number,
  y: number,
): { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item } {
  const country = identifyCountry(projection, eye, ll, x, y);
  if (country.status !== "item") return country.status === "ambiguous" ? country : { status: "none" };
  const found = country.item;
  if (found.kind !== "country") return { status: "none" };
  const micro = world.micros.find((m) => m.id === found.id);
  if (micro) return { status: "item", item: continentItem(micro.continent) ?? found };
  const poly = world.countries.find((c) => c.id === found.id);
  if (!poly) return { status: "none" };
  const name = continentOf(poly, ll);
  const item = continentItem(name);
  return item ? { status: "item", item } : { status: "none" };
}

function identifyPoly<T extends Item & { geometry: Geom }>(
  list: T[],
  _projection: GeoProjection,
  eye: Eye,
  ll: LonLat,
  x: number,
  y: number,
): { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item } {
  for (const item of list) {
    if (contains(item.geometry, ll)) return { status: "item", item };
  }
  let best: T | null = null;
  let bestPx = 14;
  let second = Infinity;
  for (const item of list) {
    const d = borderPx(eye, item.geometry, x, y);
    if (d < bestPx) {
      second = bestPx;
      bestPx = d;
      best = item;
    } else if (d < second) second = d;
  }
  if (best && second < 14 && second - bestPx < 4) return { status: "ambiguous" };
  return best ? { status: "item", item: best } : { status: "none" };
}

function identifyOcean(target: Item, projection: GeoProjection, eye: Eye, ll: LonLat, x: number, y: number): Hit {
  const sea = identifyPoly(world.seas, projection, eye, ll, x, y);
  if (sea.status === "item") return { status: "wrong", picked: sea.item };
  if (sea.status === "ambiguous") return { status: "ambiguous" };
  if (countryContaining(ll)) return { status: "wrong", picked: null };
  const ocean = identifyPoly(world.oceans, projection, eye, ll, x, y);
  if (ocean.status === "ambiguous") return { status: "ambiguous" };
  if (ocean.status === "none") return { status: "wrong", picked: null };
  if (ocean.item.id === target.id) return { status: "correct" };
  return { status: "wrong", picked: ocean.item };
}

function identifyLines<T extends Item>(
  list: T[],
  lines: (item: T) => LonLat[][],
  eye: Eye,
  x: number,
  y: number,
  scale: number,
  capKm: number,
): { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item } {
  const scored = list
    .map((item) => {
      const dPx = linePx(eye, lines(item), x, y);
      return { item, dPx, dKm: dPx * kmPerPx(scale) };
    })
    .filter((s) => s.dPx < 22)
    .sort((a, b) => a.dPx - b.dPx);
  if (!scored.length) return { status: "none" };
  const [first, second] = scored;
  if (first.dKm > capKm) return { status: "none" };
  if (second && second.dPx < 18 && second.dKm < capKm && second.dPx < first.dPx * 1.45) {
    return { status: "ambiguous" };
  }
  return { status: "item", item: first.item };
}

function identifyPoints<T extends Item & { lon: number; lat: number }>(
  list: T[],
  eye: Eye,
  ll: LonLat,
  x: number,
  y: number,
  scale: number,
  capKm: number,
): { status: "ambiguous" } | { status: "none" } | { status: "item"; item: Item } {
  const scored = list
    .map((item) => ({
      item,
      dPx: pointPx(eye, item.lon, item.lat, x, y),
      dKm: geoDistance(ll, [item.lon, item.lat]) * 6371,
    }))
    .sort((a, b) => a.dKm - b.dKm);
  const nearest = scored[0];
  if (!nearest) return { status: "none" };
  const second = scored[1];
  if (nearest.dKm <= capKm && nearest.dPx < 32) {
    if (second && second.dKm <= capKm * 1.15 && second.dKm < nearest.dKm * 1.55 && second.dPx < 32) {
      return { status: "ambiguous" };
    }
    return { status: "item", item: nearest.item };
  }
  if (nearest.dPx < 20 && nearest.dKm < capKm + kmPerPx(scale) * 20) return { status: "ambiguous" };
  return { status: "none" };
}

export type Mark = { ll: LonLat; ok: boolean };

function strokeGeomFast(ctx: CanvasRenderingContext2D, meshes: Float32Array[], eye: Eye, width: number, color: string) {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  strokeMeshes(ctx, meshes, eye);
  ctx.stroke();
}

function fillGeomFast(ctx: CanvasRenderingContext2D, meshes: Float32Array[], eye: Eye, color: string) {
  fillMeshes(ctx, meshes, eye);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawPeak(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, heavy: boolean) {
  ctx.beginPath();
  ctx.moveTo(x, y - 8);
  ctx.lineTo(x - 6.5, y + 5);
  ctx.lineTo(x + 6.5, y + 5);
  ctx.closePath();
  ctx.lineWidth = heavy ? 2 : 1.25;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function drawVolcano(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, heavy: boolean) {
  ctx.beginPath();
  ctx.moveTo(x, y - 7);
  ctx.lineTo(x - 6.5, y + 5);
  ctx.lineTo(x + 6.5, y + 5);
  ctx.closePath();
  ctx.lineWidth = heavy ? 2 : 1.25;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 1, y - 7);
  ctx.quadraticCurveTo(x + 3, y - 12, x + 1, y - 14);
  ctx.stroke();
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  projection: GeoProjection,
  scene: Scene,
) {
  const eye = eyeOf(width, height, projection);
  const cx = eye.cx;
  const cy = eye.cy;
  const r = eye.scale;
  const focus = scene.focus;

  ctx.clearRect(0, 0, width, height);

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = OCEAN;
  ctx.fill();

  ctx.lineWidth = 0.6;
  ctx.strokeStyle = "rgba(244, 239, 228, 0.14)";
  strokeMeshes(ctx, gratLines, eye);
  ctx.stroke();

  fillGeomFast(ctx, allLand, eye, LAND);

  const lakesOn = focus === "lake" || focus === "home" || focus === "river" || focus === "country";
  if (lakesOn) fillGeomFast(ctx, allLakes, eye, LAKE);

  ctx.lineWidth = focus === "country" ? 1.05 : 0.65;
  ctx.strokeStyle = focus === "continent" ? "rgba(58, 49, 38, 0.28)" : "rgba(58, 49, 38, 0.72)";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  strokeMeshes(ctx, allLand, eye);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "rgba(244, 239, 228, 0.38)";
  ctx.stroke();

  const riverStrong = focus === "river";
  if (riverStrong || focus === "home" || focus === "country" || focus === "lake") {
    ctx.lineWidth = riverStrong ? 1.7 : 0.8;
    ctx.strokeStyle = riverStrong ? RIVER : "rgba(33, 95, 120, 0.55)";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    strokeMeshes(ctx, allRivers, eye);
    ctx.stroke();
  }

  if (focus === "sea" || focus === "ocean") {
    ctx.lineWidth = focus === "sea" ? 1.35 : 0.7;
    ctx.strokeStyle = focus === "sea" ? SEA : "rgba(215, 181, 106, 0.45)";
    ctx.lineJoin = "round";
    strokeMeshes(ctx, allSeas, eye);
    ctx.stroke();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const shade = ctx.createRadialGradient(cx - r * 0.36, cy - r * 0.4, r * 0.12, cx, cy, r);
  shade.addColorStop(0, "rgba(255, 252, 245, 0.2)");
  shade.addColorStop(0.48, "rgba(255, 252, 245, 0)");
  shade.addColorStop(1, "rgba(4, 16, 18, 0.55)");
  ctx.fillStyle = shade;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  if (focus === "range" || focus === "peak") {
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const lines: Float32Array[] = [];
    for (const range of world.ranges) lines.push(...(rangeMesh.get(range.id) ?? []));
    strokeMeshes(ctx, lines, eye);
    ctx.stroke();
    for (const peak of world.peaks) {
      const p = lonLatToEyeScreen(eye, peak.lon, peak.lat);
      if (p) drawPeak(ctx, p[0], p[1], INK, false);
    }
  }

  if (focus === "volcano") {
    for (const v of world.volcanoes) {
      const p = lonLatToEyeScreen(eye, v.lon, v.lat);
      if (p) drawVolcano(ctx, p[0], p[1], "#8d3d32", false);
    }
  }

  if (focus === "country") {
    for (const m of world.micros) {
      const p = lonLatToEyeScreen(eye, m.lon, m.lat);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = LAND;
      ctx.stroke();
    }
  }

  if (scene.highlight) paintHighlight(ctx, eye, projection, scene.highlight);

  if (scene.mark) {
    const p = lonLatToEyeScreen(eye, scene.mark.ll[0], scene.mark.ll[1]);
    if (p) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 6.5, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = scene.mark.ok ? GOOD : BAD;
      ctx.stroke();
    }
  }
}

function meshesFor(map: Map<string, Float32Array[]>, id: string) {
  return map.get(id) ?? [];
}

function paintHighlight(ctx: CanvasRenderingContext2D, eye: Eye, _projection: GeoProjection, item: Item) {
  const fill = "rgba(31, 138, 85, 0.38)";
  const stroke = "#8fd7b0";

  if (item.kind === "continent") {
    const meshes = continentHighlightMeshes(item.name);
    fillGeomFast(ctx, meshes, eye, fill);
    const strokes = continentHighlightStrokeMeshes(item.name);
    strokeGeomFast(ctx, strokes, eye, 1.6, stroke);
    return;
  }

  if (item.kind === "country") {
    const micro = world.micros.find((m) => m.id === item.id);
    if (micro) {
      const p = lonLatToEyeScreen(eye, micro.lon, micro.lat);
      if (!p) return;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 8, 0, Math.PI * 2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      return;
    }
    const meshes: Float32Array[] = [];
    for (const c of world.countries) {
      if (c.id === item.id || c.aliasOf === item.id) meshes.push(...(countryMesh.get(c.id) ?? []));
    }
    fillGeomFast(ctx, meshes, eye, fill);
    strokeGeomFast(ctx, meshes, eye, 2, stroke);
    return;
  }

  if (item.kind === "lake" || item.kind === "sea" || item.kind === "ocean") {
    const map = item.kind === "lake" ? lakeMesh : item.kind === "sea" ? seaMesh : oceanMesh;
    const meshes = meshesFor(map, item.id);
    if (!meshes.length) return;
    if (item.kind !== "ocean") fillGeomFast(ctx, meshes, eye, fill);
    strokeGeomFast(ctx, meshes, eye, item.kind === "ocean" ? 2.4 : 2, stroke);
    return;
  }

  if (item.kind === "river" || item.kind === "range") {
    const meshes = item.kind === "river" ? meshesFor(riverMesh, item.id) : meshesFor(rangeMesh, item.id);
    strokeGeomFast(ctx, meshes, eye, 3, stroke);
    return;
  }

  const point =
    item.kind === "peak"
      ? world.peaks.find((p) => p.id === item.id)
      : world.volcanoes.find((p) => p.id === item.id);
  if (!point) return;
  const p = lonLatToEyeScreen(eye, point.lon, point.lat);
  if (!p) return;
  ctx.beginPath();
  ctx.arc(p[0], p[1], 11, 0, Math.PI * 2);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}
