// Skyharbor Courier — shared constants, course definitions and small math helpers.
// Everything in the game is drawn and synthesised in code: no images, no fonts,
// no libraries and no network requests of any kind.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
// Frame-rate independent approach: move `a` toward `b` with time constant `rate`.
export function approach(a, b, rate, dt) { return lerp(a, b, 1 - Math.exp(-rate * dt)); }
export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
export function headingDeg(heading) {
  return ((heading / DEG) % 360 + 360) % 360;
}
export function compassName(deg) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(deg / 45) % 8];
}

// Deterministic 2D hash in [0,1): the archipelago, fields, trees and town are
// all generated from coordinates, so the world is identical on every load and
// nothing has to be stored or downloaded.
export function hash2(x, z, salt = 0) {
  let h = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
export function seededRandom(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Warm late-afternoon palette: the whole scene (sky, sea, islands, panel)
// is painted from these few colours so it reads as one place.
export const PALETTE = {
  skyTop: '#2e639b',
  skyMid: '#8fc0dc',
  horizon: '#f6c177',
  sun: '#fff3c4',
  fog: [246, 193, 119],
  seaDeep: [24, 92, 120],
  seaShallow: [52, 152, 168],
  sand: [232, 205, 150],
  fieldA: [106, 168, 84],
  fieldB: [140, 186, 92],
  fieldC: [196, 178, 96],
  forest: [52, 116, 66],
  rock: [128, 116, 108],
  snow: [245, 248, 250],
  ink: '#10202e',
  panel: 'rgba(13, 30, 43, 0.82)',
  panelEdge: 'rgba(255, 214, 150, 0.55)',
  cream: '#fff6e3',
  amber: '#ffb454',
  mint: '#7fe7c4',
  coral: '#ff6b57',
};

// The home field: a single runway on the main island, running north-south.
export const RUNWAY = {
  x: 0, z: 0, length: 920, width: 48, elevation: 14,
  name: 'Skyharbor Field',
};

// Two courier routes over the same archipelago. Rings are delivery gates:
// fly through each glowing ring in order, then bring the crate home and land.
// Coordinates are metres east (x) and south (z) of the runway centre;
// altitude is metres above the sea.
export const COURSES = [
  {
    id: 'harbour-dawn',
    name: 'Harbour Dawn',
    tagline: 'Eight gates over the home islands. A gentle first route.',
    difficulty: 'Easy',
    parTime: 210,
    fuel: 100,
    wind: 0,
    ringRadius: 34,
    rings: [
      { x: 0, y: 150, z: -1150 },
      { x: 780, y: 190, z: -1900 },
      { x: 1750, y: 240, z: -1500 },
      { x: 2250, y: 210, z: -420 },
      { x: 1750, y: 280, z: 760 },
      { x: 700, y: 230, z: 1500 },
      { x: -650, y: 190, z: 1350 },
      { x: -720, y: 160, z: 150 },
    ],
  },
  {
    id: 'storm-archipelago',
    name: 'Storm Archipelago',
    tagline: 'Twelve tighter gates, gusting crosswind, less fuel to spare.',
    difficulty: 'Hard',
    parTime: 300,
    fuel: 82,
    wind: 7,
    ringRadius: 27,
    rings: [
      { x: 0, y: 140, z: -1050 },
      { x: -950, y: 260, z: -1750 },
      { x: -2100, y: 330, z: -1150 },
      { x: -2450, y: 240, z: 250 },
      { x: -1650, y: 380, z: 1250 },
      { x: -350, y: 300, z: 1900 },
      { x: 950, y: 420, z: 1750 },
      { x: 2150, y: 330, z: 950 },
      { x: 2550, y: 250, z: -250 },
      { x: 1850, y: 360, z: -1350 },
      { x: 750, y: 260, z: -2050 },
      { x: -150, y: 180, z: -1250 },
    ],
  },
];

export const PLANE = {
  name: 'SKY-7 “Parcel”',
  stallSpeed: 27,      // m/s — below this the wing stops holding you up
  rotateSpeed: 34,     // m/s — enough speed to lift off the runway
  maxSpeed: 118,
  cruiseSpeed: 72,
};
