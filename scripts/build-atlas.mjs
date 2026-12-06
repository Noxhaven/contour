/**
 * Builds src/data/atlas.json from Natural Earth (public domain).
 * Reads four Natural Earth GeoJSON files from $GEO_DIR (default /tmp/geo); see README.
 * Re-run: node scripts/build-atlas.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { geoContains, geoCentroid, geoDistance } from "d3-geo";

const GEO = process.env.GEO_DIR ?? "/tmp/geo";

const RENAME = {
  "Bosnia and Herz.": "Bosnia and Herzegovina",
  "Central African Rep.": "Central African Republic",
  Congo: "Republic of the Congo",
  "Dem. Rep. Congo": "Democratic Republic of the Congo",
  "Dominican Rep.": "Dominican Republic",
  "Eq. Guinea": "Equatorial Guinea",
  Macedonia: "North Macedonia",
  "S. Sudan": "South Sudan",
  "Solomon Is.": "Solomon Islands",
  Swaziland: "Eswatini",
  "United States of America": "United States",
  "W. Sahara": "Western Sahara",
  "Falkland Is.": "Falkland Islands",
};

const SKIP_QUIZ = new Set([
  "Antarctica",
  "Fr. S. Antarctic Lands",
  "N. Cyprus",
  "Somaliland",
]);

const ALIAS_OF_NAME = {
  "N. Cyprus": "Cyprus",
  Somaliland: "Somalia",
};

const CONTINENT_OVERRIDE = {
  // Physical-geography split is applied at hit time for Russia and Turkey.
};

const MICROS = [
  ["sgp", "Singapore", "Asia", 103.8198, 1.3521],
  ["bhr", "Bahrain", "Asia", 50.5577, 26.0667],
  ["mdv", "Maldives", "Asia", 73.5093, 4.1755],
  ["mlt", "Malta", "Europe", 14.3754, 35.9375],
  ["and", "Andorra", "Europe", 1.5218, 42.5063],
  ["mco", "Monaco", "Europe", 7.4246, 43.7384],
  ["lie", "Liechtenstein", "Europe", 9.5554, 47.166],
  ["smr", "San Marino", "Europe", 12.4578, 43.9424],
  ["mus", "Mauritius", "Africa", 57.5522, -20.1609],
  ["syc", "Seychelles", "Africa", 55.492, -4.6796],
  ["cpv", "Cabo Verde", "Africa", -23.613, 14.933],
  ["stp", "São Tomé and Príncipe", "Africa", 6.6131, 0.1864],
  ["com", "Comoros", "Africa", 43.2551, -11.6455],
  ["brb", "Barbados", "North America", -59.5432, 13.1939],
  ["grd", "Grenada", "North America", -61.679, 12.1165],
  ["lca", "Saint Lucia", "North America", -60.9789, 13.9094],
  ["dma", "Dominica", "North America", -61.371, 15.415],
  ["atg", "Antigua and Barbuda", "North America", -61.7964, 17.0608],
  ["vct", "Saint Vincent and the Grenadines", "North America", -61.1971, 13.2528],
  ["kna", "Saint Kitts and Nevis", "North America", -62.783, 17.3578],
  ["wsm", "Samoa", "Oceania", -172.1046, -13.759],
  ["ton", "Tonga", "Oceania", -175.1982, -21.179],
  ["kir", "Kiribati", "Oceania", 173.0, 1.87],
  ["fsm", "Micronesia", "Oceania", 158.2, 6.92],
  ["mhl", "Marshall Islands", "Oceania", 171.18, 7.13],
  ["plw", "Palau", "Oceania", 134.58, 7.51],
  ["nru", "Nauru", "Oceania", 166.931, -0.5228],
  ["tuv", "Tuvalu", "Oceania", 179.194, -8.52],
];

const RIVER_ALIAS = {
  nile: "Nile",
  "victoria nile": "Nile",
  "albert nile": "Nile",
  "el bahr el abyad": "Nile",
  "el bahr el azraq": "Nile",
  amazonas: "Amazon",
  yangtze: "Yangtze",
  "chang jiang": "Yangtze",
  jinsha: "Yangtze",
  mississippi: "Mississippi",
  missouri: "Missouri",
  congo: "Congo",
  lualaba: "Congo",
  niger: "Niger",
  danube: "Danube",
  donau: "Danube",
  rhein: "Rhine",
  rhin: "Rhine",
  rhine: "Rhine",
  volga: "Volga",
  ganges: "Ganges",
  mekong: "Mekong",
  lancang: "Mekong",
  indus: "Indus",
  huang: "Yellow River",
  ob: "Ob",
  yenisey: "Yenisei",
  "verkhniy yenisey": "Yenisei",
  "malyy yenisey": "Yenisei",
  lena: "Lena",
  amur: "Amur",
  "heilong jiang": "Amur",
  mackenzie: "Mackenzie",
  yukon: "Yukon",
  murray: "Murray",
  darling: "Darling",
  zambezi: "Zambezi",
  orange: "Orange River",
  orinoco: "Orinoco",
  parana: "Parana",
  "rio grande": "Rio Grande",
  "st lawrence": "St. Lawrence",
  brahmaputra: "Brahmaputra",
  yarlung: "Brahmaputra",
  euphrates: "Euphrates",
  "al furat": "Euphrates",
  firat: "Euphrates",
  tigris: "Tigris",
  dicle: "Tigris",
  ayeyarwady: "Irrawaddy",
  dnipro: "Dnieper",
  dnepre: "Dnieper",
  seine: "Seine",
  loire: "Loire",
  thames: "Thames",
  elbe: "Elbe",
  po: "Po",
  ebro: "Ebro",
  magdalena: "Magdalena",
  "sao francisco": "São Francisco",
  tocantins: "Tocantins",
  columbia: "Columbia",
  nelson: "Nelson",
  ural: "Ural",
  "amu darya": "Amu Darya",
  "syr darya": "Syr Darya",
  salween: "Salween",
  nu: "Salween",
  xi: "Pearl River",
  limpopo: "Limpopo",
  senegal: "Senegal",
  volta: "Volta",
  godavari: "Godavari",
  don: "Don",
  irtysh: "Irtysh",
  ertis: "Irtysh",
  ertix: "Irtysh",
  rhone: "Rhône",
};

const LAKE_ALIAS = {
  "Lake Superior": "Lake Superior",
  "Lake Victoria": "Lake Victoria",
  "Lake Huron": "Lake Huron",
  "Lake Michigan": "Lake Michigan",
  "Lake Tanganyika": "Lake Tanganyika",
  "Lake Baikal": "Lake Baikal",
  "Great Bear Lake": "Great Bear Lake",
  "Lake Malawi": "Lake Malawi",
  "Great Slave Lake": "Great Slave Lake",
  "L. Erie": "Lake Erie",
  "Lake Winnipeg": "Lake Winnipeg",
  "L. Ontario": "Lake Ontario",
  "Lake Balkhash": "Lake Balkhash",
  "Lake Ladoga": "Lake Ladoga",
  "Lake Onega": "Lake Onega",
  "Lago Titicaca": "Lake Titicaca",
  "Lago de Nicaragua": "Lake Nicaragua",
  "Lake Athabasca": "Lake Athabasca",
  "Lake Turkana": "Lake Turkana",
  "Lake Eyre North": "Lake Eyre",
  Vänern: "Vänern",
  "L. Albert": "Lake Albert",
  "Great Salt Lake": "Great Salt Lake",
  "Qinghai Hu": "Qinghai Lake",
  "Issyk-Kul": "Issyk-Kul",
  "Lake Van": "Lake Van",
  "Lake Chad": "Lake Chad",
  "Lake Tana": "Lake Tana",
  "Tonle Sap": "Tonle Sap",
  "Danau Toba": "Lake Toba",
  "Lake Taupo": "Lake Taupo",
  "Lake Geneva": "Lake Geneva",
  Bodensee: "Lake Constance",
  "Lake Balaton": "Lake Balaton",
  "Dead Sea": "Dead Sea",
  "Lake Sevan": "Lake Sevan",
  "Lake Peipus": "Lake Peipus",
  "Lago de Managua": "Lake Managua",
  "Lago de Chapala": "Lake Chapala",
  "Lake Nasser": "Lake Nasser",
  "Lake Kariba": "Lake Kariba",
  "Lake Volta": "Lake Volta",
  "Lake Urmia": "Lake Urmia",
  "Biwa Ko": "Lake Biwa",
  "L. Kivu": "Lake Kivu",
  "Aral Sea": "Aral Sea",
  Vättern: "Vättern",
  "L. Tahoe": "Lake Tahoe",
  "Yellowstone Lake": "Yellowstone Lake",
  "L. Winnipegosis": "Lake Winnipegosis",
  "Lake Winnipegosis": "Lake Winnipegosis",
  "Lake Manitoba": "Lake Manitoba",
};

const SEA_ALIAS = {
  "black sea": "Black Sea",
  "philippine sea": "Philippine Sea",
  "coral sea": "Coral Sea",
  "tasman sea": "Tasman Sea",
  "bay of bengal": "Bay of Bengal",
  "south china sea": "South China Sea",
  "sea of japan": "Sea of Japan",
  "mediterranean sea": "Mediterranean Sea",
  "arabian sea": "Arabian Sea",
  "caribbean sea": "Caribbean Sea",
  "gulf of mexico": "Gulf of Mexico",
  "hudson bay": "Hudson Bay",
  "caspian sea": "Caspian Sea",
  "red sea": "Red Sea",
  "sea of okhotsk": "Sea of Okhotsk",
  "persian gulf": "Persian Gulf",
  "baltic sea": "Baltic Sea",
  "barents sea": "Barents Sea",
  "north sea": "North Sea",
  "norwegian sea": "Norwegian Sea",
  "bering sea": "Bering Sea",
  "yellow sea": "Yellow Sea",
  "east china sea": "East China Sea",
  "andaman sea": "Andaman Sea",
  "adriatic sea": "Adriatic Sea",
  "aegean sea": "Aegean Sea",
  "gulf of guinea": "Gulf of Guinea",
  "java sea": "Java Sea",
  "gulf of thailand": "Gulf of Thailand",
  "ross sea": "Ross Sea",
  "weddell sea": "Weddell Sea",
};

const OCEAN_ANCHORS = {
  "Pacific Ocean": [-150, 0],
  "Atlantic Ocean": [-40, 15],
  "Indian Ocean": [80, -20],
  "Arctic Ocean": [0, 85],
  "Southern Ocean": [20, -62],
};

const RANGES = [
  ["himalayas", "Himalayas", [[74.6, 35.2], [77.2, 33.5], [80.2, 30.8], [83.2, 29.2], [86.9, 28.0], [88.8, 27.8], [91.8, 27.9], [94.5, 28.6], [95.6, 29.6]]],
  ["karakoram", "Karakoram", [[74.2, 36.6], [75.6, 36.2], [76.5, 35.88], [77.6, 35.4], [78.4, 35.1]]],
  ["andes", "Andes", [[-71.2, 10.5], [-73.2, 7.2], [-76.2, 2.8], [-78.6, -1.2], [-78.2, -6.5], [-75.2, -11.0], [-72.2, -15.2], [-69.2, -18.5], [-67.2, -22.5], [-68.6, -27.5], [-70.0, -32.6], [-71.2, -37.5], [-71.6, -42.5], [-72.8, -48.0], [-72.0, -52.5], [-68.5, -55.5]]],
  ["rockies", "Rocky Mountains", [[-136.2, 60.5], [-128.5, 57.5], [-122.5, 53.5], [-118.5, 51.0], [-116.2, 48.5], [-114.5, 45.5], [-111.2, 43.2], [-108.5, 40.2], [-106.2, 37.5], [-105.6, 34.5], [-105.2, 32.2]]],
  ["alps", "Alps", [[6.1, 45.1], [6.9, 45.8], [7.7, 46.0], [8.6, 46.5], [9.8, 46.6], [11.2, 46.9], [12.6, 47.1], [13.8, 47.3], [14.6, 47.5]]],
  ["atlas", "Atlas Mountains", [[-8.2, 31.1], [-6.2, 31.8], [-4.8, 32.8], [-3.2, 33.6], [-1.2, 34.2], [1.5, 35.0], [4.2, 35.6], [7.2, 36.2], [8.8, 36.5]]],
  ["urals", "Ural Mountains", [[59.5, 68.8], [60.2, 65.5], [59.6, 61.5], [59.2, 58.0], [58.8, 55.0], [58.2, 52.0], [58.6, 49.0]]],
  ["appalachians", "Appalachian Mountains", [[-86.2, 34.2], [-84.2, 35.2], [-82.5, 36.2], [-80.8, 37.2], [-79.2, 38.4], [-78.0, 39.8], [-76.8, 41.2], [-74.5, 43.2], [-71.8, 44.8], [-69.2, 46.2]]],
  ["great-dividing", "Great Dividing Range", [[152.6, -26.5], [151.6, -29.5], [150.2, -32.2], [148.6, -35.2], [147.2, -37.2], [146.6, -41.2]]],
  ["caucasus", "Caucasus", [[39.6, 43.6], [41.2, 43.3], [42.7, 43.3], [44.2, 43.0], [45.8, 42.6], [47.6, 42.0], [48.6, 41.6]]],
  ["hindu-kush", "Hindu Kush", [[67.2, 35.6], [69.2, 35.4], [70.8, 35.6], [72.2, 36.0], [73.6, 36.2]]],
  ["tian-shan", "Tian Shan", [[70.5, 40.2], [74.0, 41.6], [78.0, 42.2], [82.0, 42.8], [86.0, 43.2], [90.5, 43.4]]],
  ["altai", "Altai Mountains", [[84.5, 49.8], [87.2, 49.2], [90.2, 48.6], [93.5, 49.2], [97.0, 49.6]]],
  ["drakensberg", "Drakensberg", [[28.2, -28.6], [28.8, -29.6], [29.2, -30.4], [29.0, -31.4]]],
  ["scandes", "Scandinavian Mountains", [[5.8, 60.5], [7.2, 62.0], [9.5, 63.5], [13.0, 65.5], [16.5, 67.5], [19.5, 69.2]]],
  ["pyrenees", "Pyrenees", [[-1.6, 43.3], [-0.2, 42.8], [1.0, 42.7], [2.0, 42.5], [3.1, 42.4]]],
  ["carpathians", "Carpathians", [[18.8, 49.3], [20.5, 49.2], [22.2, 48.6], [23.8, 47.6], [25.2, 46.2], [26.2, 45.6], [25.4, 45.2]]],
  ["zagros", "Zagros Mountains", [[45.5, 36.8], [47.2, 35.2], [48.6, 33.6], [49.8, 31.8], [51.2, 30.0], [53.2, 28.2]]],
  ["kunlun", "Kunlun Mountains", [[76.5, 36.6], [81.0, 36.0], [86.0, 36.0], [91.0, 36.2], [96.0, 36.4], [100.5, 36.0]]],
  ["ethiopia", "Ethiopian Highlands", [[36.8, 13.2], [38.2, 11.5], [39.4, 9.2], [39.0, 7.2], [38.2, 6.0]]],
  ["sierra-madre", "Sierra Madre", [[-109.8, 29.2], [-107.5, 26.5], [-105.5, 24.0], [-103.5, 21.5], [-100.2, 19.2]]],
  ["alaska-range", "Alaska Range", [[-154.5, 62.4], [-151.0, 63.07], [-148.5, 63.3], [-145.2, 63.1]]],
  ["cascades", "Cascade Range", [[-121.8, 48.8], [-121.5, 47.5], [-121.7, 46.2], [-121.8, 44.8], [-122.2, 43.2], [-122.2, 41.8]]],
];

const PEAKS = [
  ["everest", "Mount Everest", 86.925, 27.988],
  ["k2", "K2", 76.513, 35.881],
  ["annapurna", "Annapurna", 83.82, 28.596],
  ["denali", "Denali", -151.007, 63.069],
  ["aconcagua", "Aconcagua", -70.011, -32.653],
  ["kilimanjaro", "Kilimanjaro", 37.355, -3.067],
  ["elbrus", "Mount Elbrus", 42.445, 43.355],
  ["mont-blanc", "Mont Blanc", 6.865, 45.833],
  ["matterhorn", "Matterhorn", 7.658, 45.976],
  ["fuji-peak", "Mount Fuji", 138.727, 35.361],
  ["vinson", "Vinson Massif", -85.617, -78.525],
  ["puncak-jaya", "Puncak Jaya", 137.158, -4.078],
  ["kosciuszko", "Mount Kosciuszko", 148.263, -36.456],
  ["kenya", "Mount Kenya", 37.353, -0.152],
  ["rainier", "Mount Rainier", -121.76, 46.852],
  ["logan", "Mount Logan", -140.405, 60.567],
  ["aoraki", "Aoraki", 170.141, -43.595],
  ["toubkal", "Toubkal", -7.915, 31.059],
  ["ararat", "Mount Ararat", 44.301, 39.702],
  ["olympus", "Mount Olympus", 22.35, 40.085],
  ["chimborazo", "Chimborazo", -78.817, -1.469],
  ["whitney", "Mount Whitney", -118.292, 36.578],
  ["cook-not", null],
];

const VOLCANOES = [
  ["vesuvius", "Vesuvius", 14.426, 40.821],
  ["etna", "Mount Etna", 14.993, 37.751],
  ["stromboli", "Stromboli", 15.213, 38.789],
  ["santorini", "Santorini", 25.397, 36.404],
  ["eyjafjallajokull", "Eyjafjallajökull", -19.621, 63.633],
  ["teide", "Mount Teide", -16.643, 28.272],
  ["fuji", "Mount Fuji", 138.727, 35.361],
  ["krakatoa", "Krakatoa", 105.423, -6.102],
  ["tambora", "Mount Tambora", 118.0, -8.25],
  ["merapi", "Mount Merapi", 110.446, -7.541],
  ["agung", "Mount Agung", 115.507, -8.343],
  ["pinatubo", "Mount Pinatubo", 120.35, 15.13],
  ["mayon", "Mayon", 123.685, 13.257],
  ["st-helens", "Mount St. Helens", -122.194, 46.191],
  ["kilauea", "Kīlauea", -155.292, 19.406],
  ["popocatepetl", "Popocatépetl", -98.627, 19.023],
  ["cotopaxi", "Cotopaxi", -78.436, -0.68],
  ["nevado-del-ruiz", "Nevado del Ruiz", -75.324, 4.892],
  ["villarrica", "Villarrica", -71.939, -39.42],
  ["erebus", "Mount Erebus", 167.167, -77.53],
  ["nyiragongo", "Nyiragongo", 29.25, -1.52],
  ["erta-ale", "Erta Ale", 40.662, 13.606],
  ["cameroon", "Mount Cameroon", 9.17, 4.203],
  ["sakurajima", "Sakurajima", 130.657, 31.585],
  ["ruapehu", "Mount Ruapehu", 175.564, -39.281],
  ["pelee", "Mount Pelée", -61.167, 14.809],
  ["yellowstone", "Yellowstone", -110.588, 44.428],
  ["lengai", "Ol Doinyo Lengai", 35.902, -2.764],
  ["klyuchevskaya", "Klyuchevskaya Sopka", 160.638, 56.056],
  ["fuji-dup", null],
];

function norm(s) {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function slug(s) {
  return norm(s).replace(/ /g, "-");
}

function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function simplify(points, eps) {
  if (points.length < 3) return points.map((p) => [p[0], p[1]]);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(points[i], points[a], points[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx !== -1 && max > eps) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push([points[i][0], points[i][1]]);
  return out;
}

function hasJump(ring) {
  for (let i = 1; i < ring.length; i++) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 40) return true;
  }
  return false;
}

function roundRing(ring, digits, minLen, closed) {
  const f = 10 ** digits;
  const out = [];
  let px;
  let py;
  for (const [x, y] of ring) {
    const rx = Math.round(x * f) / f;
    const ry = Math.round(y * f) / f;
    if (rx === px && ry === py) continue;
    out.push([rx, ry]);
    px = rx;
    py = ry;
  }
  if (out.length < minLen) return null;
  if (closed) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
    if (out.length < 4) return null;
  }
  return out;
}

function cleanRing(ring, eps, closed) {
  if (!ring || ring.length < (closed ? 4 : 2)) return null;
  const base = hasJump(ring) || ring.length < 8 ? ring : simplify(ring, eps);
  return roundRing(base, 2, closed ? 4 : 2, closed);
}

function cleanGeometry(geometry, eps) {
  if (!geometry) return null;
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates.map((r) => cleanRing(r, eps, true)).filter(Boolean);
    if (!rings.length) return null;
    return { type: "Polygon", coordinates: rings };
  }
  if (geometry.type === "MultiPolygon") {
    const polys = [];
    for (const poly of geometry.coordinates) {
      const rings = poly.map((r) => cleanRing(r, eps, true)).filter(Boolean);
      if (rings.length) polys.push(rings);
    }
    if (!polys.length) return null;
    return { type: "MultiPolygon", coordinates: polys };
  }
  return null;
}

function eachLine(geometry, cb) {
  if (!geometry) return;
  if (geometry.type === "LineString") cb(geometry.coordinates);
  else if (geometry.type === "MultiLineString") geometry.coordinates.forEach(cb);
}

function asFeature(geometry) {
  return { type: "Feature", geometry, properties: {} };
}

function allVerts(geometry) {
  const out = [];
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === "number") out.push(node);
    else node.forEach(walk);
  };
  walk(geometry.coordinates);
  return out;
}

function anchorFor(geometry, fallback) {
  const feature = asFeature(geometry);
  try {
    const c = geoCentroid(feature);
    if (c && Number.isFinite(c[0]) && geoContains(feature, c)) {
      return [round1(c[0]), round1(c[1])];
    }
  } catch {
    /* centroid can fail on broken rings */
  }
  const verts = allVerts(geometry).filter((v) => Math.abs(v[0]) < 179);
  if (!verts.length) return fallback;
  let minLon = 180;
  let maxLon = -180;
  let minLat = 90;
  let maxLat = -90;
  for (const [lon, lat] of verts) {
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  for (let i = 0; i < 36; i++) {
    for (let j = 0; j < 18; j++) {
      const lon = minLon + ((maxLon - minLon) * (i + 0.5)) / 36;
      const lat = minLat + ((maxLat - minLat) * (j + 0.5)) / 18;
      if (geoContains(feature, [lon, lat])) return [round1(lon), round1(lat)];
    }
  }
  return fallback ?? [round1(verts[0][0]), round1(verts[0][1])];
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function lineAnchor(lines) {
  let best = lines[0][0];
  let bestLen = -1;
  for (const line of lines) {
    let L = 0;
    for (let i = 1; i < line.length; i++) {
      L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    }
    if (L > bestLen) {
      bestLen = L;
      best = line[Math.floor(line.length / 2)];
    }
  }
  return [round1(best[0]), round1(best[1])];
}

function needsThe(name) {
  return /^(United |Netherlands|Philippines|Bahamas|Gambia|Maldives|Comoros|Seychelles|Solomon |Marshall |Democratic Republic|Republic of the Congo|Micronesia)/.test(
    name,
  );
}

function countryLabel(name) {
  return needsThe(name) ? `the ${name}` : name;
}

function load(name) {
  return JSON.parse(readFileSync(`${GEO}/${name}`, "utf8"));
}

function main() {
  const countriesFc = load("countries.json");
  const riversFc = load("rivers50.json");
  const lakesFc = load("lakes50.json");
  const marineFc = load("marine50.json");

  const land = [];
  for (const f of countriesFc.features) {
    const rawName = f.properties.NAME;
    const id = String(f.properties.ADM0_A3 || f.properties.ISO_A3 || slug(rawName)).toLowerCase();
    const name = RENAME[rawName] ?? rawName;
    const geometry = cleanGeometry(f.geometry, 0.04);
    if (!geometry) {
      console.warn("drop country geom", rawName);
      continue;
    }
    const aliasName = ALIAS_OF_NAME[rawName];
    land.push({
      id,
      name,
      rawName,
      label: countryLabel(name),
      continent: CONTINENT_OVERRIDE[id.toUpperCase()] ?? f.properties.CONTINENT,
      quiz: !SKIP_QUIZ.has(rawName) && !aliasName,
      aliasOfName: aliasName ?? null,
      geometry,
    });
  }
  const byName = new Map(land.map((c) => [c.name, c]));
  for (const c of land) {
    if (c.aliasOfName) {
      const target = byName.get(c.aliasOfName);
      c.aliasOf = target ? target.id : null;
      if (!c.aliasOf) console.warn("missing alias target", c.aliasOfName);
    } else c.aliasOf = null;
    delete c.aliasOfName;
    delete c.rawName;
  }

  const micros = MICROS.filter((m) => m[1]).map(([id, name, continent, lon, lat]) => ({
    id,
    name,
    label: countryLabel(name),
    continent,
    lon,
    lat,
  }));

  const riverBuckets = new Map();
  for (const f of riversFc.features) {
    const raw = f.properties.name;
    if (!raw) continue;
    const key = norm(raw);
    let canon = RIVER_ALIAS[key];
    if (key === "colorado") {
      const verts = [];
      eachLine(f.geometry, (line) => verts.push(...line));
      if (!verts.length) continue;
      const lat = verts.reduce((s, p) => s + p[1], 0) / verts.length;
      const lon = verts.reduce((s, p) => s + p[0], 0) / verts.length;
      if (lat < 20 || lat > 44 || lon > -105 || lon < -120) continue;
      canon = "Colorado River";
    }
    if (!canon) continue;
    const lines = [];
    eachLine(f.geometry, (line) => {
      const clean = cleanRing(line, 0.12, false);
      if (clean && clean.length >= 2) lines.push(clean);
    });
    if (!lines.length) continue;
    if (!riverBuckets.has(canon)) riverBuckets.set(canon, []);
    riverBuckets.get(canon).push(...lines);
  }
  const rivers = [...riverBuckets.entries()].map(([name, lines]) => ({
    id: slug(name),
    name,
    label: `the ${name}`,
    lines,
    anchor: lineAnchor(lines),
  }));

  const lakeBuckets = new Map();
  for (const f of lakesFc.features) {
    const raw = f.properties.name;
    const canon = LAKE_ALIAS[raw];
    if (!canon) continue;
    const geometry = cleanGeometry(f.geometry, 0.05);
    if (!geometry) continue;
    if (!lakeBuckets.has(canon)) lakeBuckets.set(canon, []);
    if (geometry.type === "Polygon") lakeBuckets.get(canon).push(geometry.coordinates);
    else lakeBuckets.get(canon).push(...geometry.coordinates);
  }
  const missingLakes = Object.values(LAKE_ALIAS).filter((n) => !lakeBuckets.has(n));
  if (missingLakes.length) console.warn("missing lakes", [...new Set(missingLakes)]);
  const lakes = [...lakeBuckets.entries()].map(([name, coordinates]) => {
    const geometry = { type: "MultiPolygon", coordinates };
    return {
      id: slug(name),
      name,
      label: name,
      geometry,
      anchor: anchorFor(geometry, [0, 0]),
    };
  });

  const seaBuckets = new Map();
  const oceanBuckets = new Map();
  for (const f of marineFc.features) {
    const raw = (f.properties.name || "").replace(/\s+/g, " ").trim();
    const key = raw.toLowerCase();
    const seaName = SEA_ALIAS[key];
    let oceanName = null;
    if (key.includes("pacific")) oceanName = "Pacific Ocean";
    else if (key.includes("atlantic")) oceanName = "Atlantic Ocean";
    else if (key.includes("indian")) oceanName = "Indian Ocean";
    else if (key.includes("arctic ocean")) oceanName = "Arctic Ocean";
    else if (key.includes("southern")) oceanName = "Southern Ocean";
    if (!seaName && !oceanName) continue;
    const eps = oceanName && !seaName ? 0.4 : 0.1;
    const geometry = cleanGeometry(f.geometry, eps);
    if (!geometry) continue;
    const bucket = seaName ? seaBuckets : oceanBuckets;
    const name = seaName || oceanName;
    if (!bucket.has(name)) bucket.set(name, []);
    if (geometry.type === "Polygon") bucket.get(name).push(geometry.coordinates);
    else bucket.get(name).push(...geometry.coordinates);
  }
  const missingSeas = Object.values(SEA_ALIAS).filter((n) => !seaBuckets.has(n));
  if (missingSeas.length) console.warn("missing seas", [...new Set(missingSeas)]);

  const seas = [...seaBuckets.entries()].map(([name, coordinates]) => {
    const geometry = { type: "MultiPolygon", coordinates };
    return { id: slug(name), name, label: `the ${name}`, geometry, anchor: anchorFor(geometry, [0, 0]) };
  });
  const oceans = [...oceanBuckets.entries()].map(([name, coordinates]) => {
    const geometry = { type: "MultiPolygon", coordinates };
    return {
      id: slug(name),
      name,
      label: `the ${name}`,
      geometry,
      anchor: OCEAN_ANCHORS[name],
    };
  });

  const ranges = RANGES.map(([id, name, line]) => ({
    id,
    name,
    label: `the ${name}`,
    line: line.map(([lon, lat]) => [lon, lat]),
    anchor: line[Math.floor(line.length / 2)],
  }));
  const peaks = PEAKS.filter((p) => p[1]).map(([id, name, lon, lat]) => ({
    id,
    name,
    label: name,
    lon,
    lat,
    anchor: [lon, lat],
  }));
  const volcanoes = VOLCANOES.filter((p) => p[1]).map(([id, name, lon, lat]) => ({
    id,
    name,
    label: name,
    lon,
    lat,
    anchor: [lon, lat],
  }));

  const atlas = { land, micros, rivers, lakes, seas, oceans, ranges, peaks, volcanoes };
  const json = JSON.stringify(atlas);
  writeFileSync(new URL("../src/data/atlas.json", import.meta.url), json);
  console.log(
    "bytes",
    json.length,
    "countries",
    land.filter((c) => c.quiz).length,
    "drawn",
    land.length,
    "micros",
    micros.length,
    "rivers",
    rivers.length,
    "lakes",
    lakes.length,
    "seas",
    seas.length,
    "oceans",
    oceans.length,
    "ranges",
    ranges.length,
    "peaks",
    peaks.length,
    "volcanoes",
    volcanoes.length,
  );

  const featureOf = (geometry) => asFeature(geometry);
  const containsName = (list, lon, lat) => {
    const ll = [lon, lat];
    for (const item of list) {
      if (geoContains(featureOf(item.geometry), ll)) return item.name;
    }
    return null;
  };
  const tests = [
    ["UK", () => containsName(land, -0.12, 51.5), "United Kingdom"],
    ["France", () => containsName(land, 2.35, 48.86), "France"],
    ["Japan", () => containsName(land, 139.7, 35.7), "Japan"],
    ["USA", () => containsName(land, -74, 40.7), "United States"],
    ["Egypt", () => containsName(land, 31.2, 30.04), "Egypt"],
    ["Australia", () => containsName(land, 133, -25), "Australia"],
    ["Brazil", () => containsName(land, -55, -10), "Brazil"],
    ["Med", () => containsName(seas, 18, 35), "Mediterranean Sea"],
    ["Pacific", () => containsName(oceans, -150, 0), "Pacific Ocean"],
    ["Atlantic", () => containsName(oceans, -40, 25), "Atlantic Ocean"],
    ["Indian", () => containsName(oceans, 80, -20), "Indian Ocean"],
    ["Caspian", () => containsName(seas, 50.5, 42), "Caspian Sea"],
    ["Victoria", () => containsName(lakes, 33, -1), "Lake Victoria"],
    ["Baikal", () => containsName(lakes, 108, 53.5), "Lake Baikal"],
  ];
  let failed = 0;
  for (const [name, fn, expect] of tests) {
    const got = fn();
    const ok = got === expect;
    if (!ok) failed++;
    console.log(ok ? "ok" : "FAIL", name, "got", got, "expect", expect);
  }
  const rus = land.find((c) => c.name === "Russia");
  console.log(
    "vladivostok in russia",
    rus && geoContains(featureOf(rus.geometry), [131.9, 43.1]),
    "moscow",
    rus && geoContains(featureOf(rus.geometry), [37.6, 55.75]),
  );
  const km = (a, b) => (geoDistance(a, b) * 6371).toFixed(0);
  const nile = rivers.find((r) => r.name === "Nile");
  if (nile) {
    let best = Infinity;
    for (const line of nile.lines) {
      for (const p of line) best = Math.min(best, geoDistance([31.2, 30.0], p));
    }
    console.log("nile km from cairo", (best * 6371).toFixed(0), "anchor", nile.anchor);
  }
  console.log("singapore-malaysia km check later", km([103.8, 1.35], [101.7, 3.15]));
  if (failed) process.exitCode = 1;
}

main();
