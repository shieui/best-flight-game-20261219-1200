// The archipelago: a heightfield of islands over a shallow sea, generated
// from a handful of island seeds plus value noise. The renderer samples
// terrainHeight() for its mesh, physics samples it for ground contact, and
// the scatter functions place trees, rocks and the harbour town.
import { RUNWAY, clamp, hash2, lerp, smoothstep } from './config.js';

// Island seeds: centre, radius and peak height. The big one carries the
// runway and town; the tall ones east and west become snow-capped peaks.
export const ISLANDS = [
  { x: 0, z: 0, r: 1500, h: 46 },        // home island
  { x: 1900, z: -900, r: 1050, h: 150 }, // eastern peak
  { x: -2050, z: -500, r: 950, h: 132 }, // western peak
  { x: 1100, z: 1450, r: 900, h: 74 },
  { x: -1250, z: 1400, r: 850, h: 62 },
  { x: 300, z: -2300, r: 950, h: 88 },
  { x: -300, z: 2600, r: 1100, h: 58 },
  { x: 2900, z: 900, r: 800, h: 96 },
  { x: -3000, z: 1100, r: 850, h: 84 },
  { x: 2600, z: -2100, r: 750, h: 70 },
  { x: -2700, z: -2000, r: 800, h: 78 },
  { x: 0, z: -3800, r: 1200, h: 110 },
  { x: 4200, z: -600, r: 1100, h: 120 },
  { x: -4300, z: -300, r: 1150, h: 104 },
  { x: 900, z: 3900, r: 1200, h: 92 },
  { x: -1600, z: 3800, r: 1000, h: 80 },
];

// Smooth value noise from the coordinate hash, two octaves.
function noise(x, z, scale, salt) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, salt), b = hash2(ix + 1, iz, salt);
  const c = hash2(ix, iz + 1, salt), d = hash2(ix + 1, iz + 1, salt);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}

export function terrainHeight(x, z) {
  let h = -14; // sea floor
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
    if (d2 < 4) h += isl.h * Math.exp(-d2 * 1.9);
  }
  // Rolling detail, stronger on land so coastlines stay smooth.
  const detail = (noise(x, z, 520, 3) - 0.5) * 26 + (noise(x, z, 170, 7) - 0.5) * 9;
  h += detail * smoothstep(-6, 26, h);
  // Flatten a shelf for the airfield and harbour town on the home island.
  const ex = x / 820, ez = z / 1080;
  const shelf = smoothstep(1.3, 0.5, Math.sqrt(ex * ex + ez * ez));
  h = lerp(h, RUNWAY.elevation - 1.5, shelf * 0.94);
  return h;
}

// Colour of one terrain quad, by height, slope and a patchwork-field hash.
// Returns [r,g,b]; the renderer applies sun shading and distance fog.
export function terrainColour(x, z, h, slope) {
  if (h < 0.6) {
    // Sea: shallow turquoise near shore, deep blue further out.
    const t = clamp(-h / 16, 0, 1);
    const sparkle = hash2(Math.floor(x / 90), Math.floor(z / 90), 21) * 14;
    return [
      lerp(56, 22, t) + sparkle * 0.4,
      lerp(158, 92, t) + sparkle,
      lerp(172, 122, t) + sparkle,
    ];
  }
  if (h < 3.1) return [232, 205, 150];                    // sand
  if (h > 96) return [245, 248, 250];                     // snow cap
  if (h > 62 || slope > 0.55) return [132, 118, 106];     // rock
  // Patchwork fields: each ~260 m parcel picks a crop colour, with hedgerow
  // darkening near parcel edges so the farmland reads from altitude.
  const px = Math.floor(x / 260), pz = Math.floor(z / 260);
  const pick = hash2(px, pz, 11);
  const edge = Math.min(
    Math.abs(((x / 260) % 1 + 1) % 1 - 0.5),
    Math.abs(((z / 260) % 1 + 1) % 1 - 0.5),
  );
  let base;
  if (pick < 0.34) base = [106, 168, 84];
  else if (pick < 0.58) base = [140, 186, 92];
  else if (pick < 0.76) base = [198, 180, 96];
  else base = [54, 118, 68];                              // woodland
  const shade = edge > 0.46 ? 0.78 : 1;
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}

export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// Ground height the aircraft rests on: the runway slab where it exists,
// otherwise the terrain (or the sea surface).
export function groundHeight(x, z) {
  if (onRunway(x, z, 6)) return RUNWAY.elevation;
  return Math.max(0, terrainHeight(x, z));
}

// ---- Scatter: trees, rocks and buildings placed by cell hash -------------
// The renderer asks for cells around the aircraft each frame; because the
// placement is a pure function of the cell, objects never pop or move.
export function scatterCell(cx, cz) {
  const cell = 110;
  const x = cx * cell + hash2(cx, cz, 31) * cell;
  const z = cz * cell + hash2(cx, cz, 37) * cell;
  const h = terrainHeight(x, z);
  if (h < 3 || h > 78) return null;
  if (onRunway(x, z, 90)) return null;
  const roll = hash2(cx, cz, 41);
  if (roll < 0.52) {
    return { kind: 'tree', x, z, y: h, size: 13 + hash2(cx, cz, 43) * 12, tone: hash2(cx, cz, 47) };
  }
  if (roll < 0.58 && h > 34) {
    return { kind: 'rock', x, z, y: h, size: 7 + hash2(cx, cz, 53) * 8, tone: hash2(cx, cz, 59) };
  }
  return null;
}

// The harbour town beside the airfield plus a lighthouse on the north point:
// fixed buildings with lit windows, generated once.
export function makeTown() {
  const buildings = [];
  for (let i = 0; i < 46; i++) {
    const gx = i % 8, gz = Math.floor(i / 8);
    const x = 300 + gx * 64 + hash2(i, 3, 61) * 26;
    const z = -420 + gz * 92 + hash2(i, 5, 67) * 34;
    const h = terrainHeight(x, z);
    if (h < 2) continue;
    buildings.push({
      kind: 'building', x, z, y: h,
      w: 26 + hash2(i, 7, 71) * 22,
      height: 18 + hash2(i, 11, 73) * 42,
      tone: hash2(i, 13, 79),
      roof: hash2(i, 17, 83),
    });
  }
  // A second, smaller village on the south-east island.
  for (let i = 0; i < 18; i++) {
    const x = 950 + (i % 5) * 70 + hash2(i, 19, 89) * 30;
    const z = 1250 + Math.floor(i / 5) * 84 + hash2(i, 23, 97) * 30;
    const h = terrainHeight(x, z);
    if (h < 2) continue;
    buildings.push({
      kind: 'building', x, z, y: h,
      w: 24 + hash2(i, 29, 101) * 18,
      height: 14 + hash2(i, 31, 103) * 26,
      tone: hash2(i, 37, 107),
      roof: hash2(i, 41, 109),
    });
  }
  const lx = -260, lz = -980;
  buildings.push({ kind: 'lighthouse', x: lx, z: lz, y: Math.max(2, terrainHeight(lx, lz)), height: 64, w: 16, tone: 0.5, roof: 0.2 });
  return buildings;
}

// Clouds drift slowly east; positions wrap in a box around the aircraft so
// the sky is never empty however far the route takes you.
export function makeClouds(count = 64) {
  const clouds = [];
  for (let i = 0; i < count; i++) {
    clouds.push({
      x: (hash2(i, 1, 113) - 0.5) * 7000,
      y: 300 + hash2(i, 2, 127) * 240,
      z: (hash2(i, 3, 131) - 0.5) * 7000,
      scale: 130 + hash2(i, 4, 137) * 240,
      puffs: 4 + Math.floor(hash2(i, 5, 139) * 4),
      tone: hash2(i, 6, 149),
    });
  }
  return clouds;
}
