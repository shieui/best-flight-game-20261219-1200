// Skyharbor Courier — game state and main loop.
// You fly the SKY-7 "Parcel" for the Skyharbor post: take off from the home
// field, thread every glowing delivery gate over the archipelago in order,
// then land back on the runway. Score rewards centred gates, a gentle
// touchdown, fuel left in the tank and a fast route.
import { COURSES, clamp } from './config.js';
import { makeClouds, makeTown } from './world.js';
import { createPlane, stepFlight, parkedOnRunway } from './physics.js';
import { Renderer } from './render.js';
import { drawHud } from './hud.js';
import { FlightAudio } from './audio.js';
import { Input } from './input.js';

const canvas = document.getElementById('game-canvas');
const renderer = new Renderer(canvas);
renderer.resize();
window.addEventListener('resize', () => renderer.resize());
window.__skyharborBooted = true;

// Build the ring objects for a course, each facing along the route so the
// renderer can draw it and the game can test gate crossings.
function buildRings(course) {
  return course.rings.map((r, i) => {
    const prev = i === 0 ? { x: 0, z: 0 } : course.rings[i - 1];
    const next = course.rings[i + 1] || { x: 0, z: 0 };
    let dx = next.x - prev.x, dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    return {
      ...r,
      radius: course.ringRadius,
      normal: { x: dx, z: dz },
      right: { x: -dz, z: dx },
    };
  });
}

export const game = {
  state: 'title', // title | flying | paused | crashed | finished
  courseIndex: 0,
  course: COURSES[0],
  plane: createPlane(COURSES[0]),
  rings: buildRings(COURSES[0]),
  town: makeTown(),
  clouds: makeClouds(),
  nextRing: 0,
  delivered: false,
  score: 0,
  time: 0,
  message: '',
  messageUntil: 0,
  best: Number(localStorage.getItem('skyharbor-best') || 0),
  buttons: [],
  muted: false,
  crashReason: '',
  breakdown: { landing: 0, timeBonus: 0, fuelBonus: 0, hullBonus: 0 },
};

const audio = new FlightAudio();

function startCourse(index) {
  game.courseIndex = index;
  game.course = COURSES[index];
  game.plane = createPlane(game.course);
  game.rings = buildRings(game.course);
  game.nextRing = 0;
  game.delivered = false;
  game.score = 0;
  game.time = 0;
  game.state = 'flying';
  renderer.cam.x = game.plane.x;
  renderer.cam.y = game.plane.y + 11;
  renderer.cam.z = game.plane.z + 32;
  renderer.cam.heading = 0;
  showMessage('Throttle up with W — rotate at 120 km/h', 4);
}

function showMessage(text, seconds = 2.6) {
  game.message = text;
  game.messageUntil = performance.now() / 1000 + seconds;
}

// Gate crossing: the aircraft crossed the ring's plane this step and passed
// within its radius. Centre accuracy is worth up to 300 points.
function checkGate(prev) {
  if (game.delivered) return;
  const ring = game.rings[game.nextRing];
  if (!ring) return;
  const side = (p) => (p.x - ring.x) * ring.normal.x + (p.z - ring.z) * ring.normal.z;
  const a = side(prev), b = side(game.plane);
  if (a === 0 || Math.sign(a) === Math.sign(b)) return;
  const t = a / (a - b);
  const cx = prev.x + (game.plane.x - prev.x) * t;
  const cy = prev.y + (game.plane.y - prev.y) * t;
  const cz = prev.z + (game.plane.z - prev.z) * t;
  const radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  if (radial <= ring.radius) {
    const accuracy = 1 - radial / ring.radius;
    const points = Math.round(120 + accuracy * 280);
    game.score += points;
    game.nextRing += 1;
    renderer.burst(ring.x, ring.y, ring.z, '#ffb454', 34, 20);
    renderer.burst(ring.x, ring.y, ring.z, '#7fe7c4', 18, 13);
    renderer.flash = 0.16;
    audio.gateChime(accuracy);
    if (game.nextRing >= game.rings.length) {
      game.delivered = true;
      showMessage('All gates delivered — bring her home to Skyharbor Field', 5);
    } else {
      showMessage(`Gate ${game.nextRing} delivered  +${points}`, 2.4);
    }
  }
}

function finishSortie() {
  const timeBonus = Math.max(0, Math.round((game.course.parTime - game.time) * 4));
  const fuelBonus = Math.round(game.plane.fuel * 3);
  const hullBonus = Math.round(game.plane.hull * 2);
  game.score += 500 + timeBonus + fuelBonus + hullBonus;
  game.breakdown = { landing: 500, timeBonus, fuelBonus, hullBonus };
  game.state = 'finished';
  audio.successJingle();
  renderer.burst(game.plane.x, game.plane.y + 14, game.plane.z, '#ffb454', 42, 18);
  if (game.score > game.best) {
    game.best = game.score;
    localStorage.setItem('skyharbor-best', String(game.best));
  }
}

// Discrete actions (keys and clicks) sit apart from the continuous flight
// controls that Input.read() samples every frame.
function onAction(code, event) {
  audio.ensure();
  if (code === 'Click' && event) {
    const hit = game.buttons.find((b) =>
      event.clientX >= b.x && event.clientX <= b.x + b.w &&
      event.clientY >= b.y && event.clientY <= b.y + b.h);
    if (!hit) return;
    if (hit.id === 'start') startCourse(game.courseIndex);
    else if (hit.id === 'resume') game.state = 'flying';
    else if (hit.id.startsWith('course-')) {
      game.courseIndex = Number(hit.id.slice('course-'.length));
      game.course = COURSES[game.courseIndex];
      game.rings = buildRings(game.course);
      game.plane = createPlane(game.course);
    }
    return;
  }
  if (code === 'Enter' && game.state !== 'flying') {
    if (game.state === 'paused') game.state = 'flying';
    else startCourse(game.courseIndex);
  }
  if (code === 'Digit1' && game.state === 'title') { game.courseIndex = 0; game.course = COURSES[0]; game.rings = buildRings(game.course); }
  if (code === 'Digit2' && game.state === 'title') { game.courseIndex = 1; game.course = COURSES[1]; game.rings = buildRings(game.course); }
  if (code === 'KeyR' && game.state !== 'title') startCourse(game.courseIndex);
  if (code === 'KeyP' && (game.state === 'flying' || game.state === 'paused')) {
    game.state = game.state === 'flying' ? 'paused' : 'flying';
  }
  if (code === 'KeyM') game.muted = audio.toggleMute();
  if (code === 'Escape' && game.state === 'flying') game.state = 'paused';
}
const input = new Input(canvas, onAction);

// Deterministic screenshot scenes (?shot=cover / ring / landing / title /
// end): the aircraft is placed in a photogenic moment — gate ahead, terrain
// below, instruments lit — and physics is held so the frame is stable while
// the propeller, clouds and beacon keep animating.
function snapCamera() {
  const p = game.plane;
  renderer.cam.x = p.x - Math.sin(p.heading) * 30;
  renderer.cam.y = p.y + 10.5;
  renderer.cam.z = p.z + Math.cos(p.heading) * 30;
  renderer.cam.heading = p.heading;
  renderer.cam.pitch = p.pitch * 0.55 - 0.045;
  renderer.cam.roll = p.roll * 0.38;
  renderer.buildBasis();
}
function placeBeforeGate(gateIndex, distance, roll) {
  const ring = game.rings[gateIndex];
  const p = game.plane;
  p.x = ring.x - ring.normal.x * distance;
  p.z = ring.z - ring.normal.z * distance;
  p.y = ring.y - 10;
  p.heading = Math.atan2(ring.normal.x, -ring.normal.z);
  p.roll = roll;
  p.pitch = 0.045;
  p.onGround = false;
  p.airborne = true;
}
function setupShot(name) {
  game.shot = name;
  if (name === 'title' || name === 'start') {
    game.state = 'title';
    game.best = 2850;
    snapCamera();
    return;
  }
  startCourse(0);
  const p = game.plane;
  if (name === 'cover' || name === 'play') {
    game.nextRing = 1;
    placeBeforeGate(1, 335, -0.24);
    p.speed = 74; p.throttle = 0.82; p.fuel = 76; p.vy = 3.3;
    game.score = 760; game.time = 52;
    showMessage('Gate 1 delivered  +380', 9999);
  } else if (name === 'ring') {
    game.nextRing = 4;
    placeBeforeGate(4, 255, 0.44);
    p.speed = 84; p.throttle = 0.9; p.fuel = 58; p.vy = 3.8; p.boost = true;
    game.score = 1890; game.time = 118;
    const ring = game.rings[4];
    renderer.burst(ring.x, ring.y, ring.z, '#ffb454', 26, 15);
    showMessage('Gate 4 delivered  +340', 9999);
  } else if (name === 'landing') {
    game.nextRing = game.rings.length;
    game.delivered = true;
    p.x = -185; p.y = 84; p.z = 1010; p.heading = 0.11; p.roll = 0.12; p.pitch = -0.055;
    p.speed = 47; p.throttle = 0.3; p.fuel = 34; p.vy = -2.6;
    p.onGround = false; p.airborne = true;
    game.score = 2640; game.time = 171;
    showMessage('All gates delivered — bring her home', 9999);
  } else if (name === 'end') {
    game.nextRing = game.rings.length;
    game.delivered = true;
    p.speed = 0; p.throttle = 0; p.fuel = 41; p.hull = 92;
    game.score = 3410; game.time = 186;
    game.breakdown = { landing: 500, timeBonus: 96, fuelBonus: 123, hullBonus: 184 };
    game.best = 3410;
    game.state = 'finished';
  }
  snapCamera();
}
const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam) setupShot(shotParam);

let last = performance.now() / 1000;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now() / 1000;
  const dt = clamp(now - last, 0, 0.05);
  last = now;
  if (game.state === 'flying' && !game.shot) {
    const prev = { ...game.plane };
    const events = stepFlight(game.plane, input.read(), dt, game.course, now);
    game.time += dt;
    checkGate(prev);
    for (const event of events) {
      if (event === 'liftoff') showMessage('Airborne — follow the amber beacon', 3);
      if (event === 'touchdown') {
        showMessage(game.delivered ? 'Touchdown — roll to a stop to finish' : 'Touchdown', 2.4);
        audio.touchdownThud(false);
        renderer.burst(game.plane.x, game.plane.y, game.plane.z, '#d8c9a8', 16, 7);
      }
      if (event === 'hard-landing') {
        renderer.addShake(7);
        audio.touchdownThud(true);
        showMessage('Hard landing — hull damaged', 3);
        renderer.burst(game.plane.x, game.plane.y, game.plane.z, '#c9b896', 26, 10);
      }
      if (event === 'rough-field') showMessage('Rough field — the gear took a beating', 3);
      if (event === 'crash' || event === 'splash') {
        game.state = 'crashed';
        game.crashReason = event === 'splash' ? 'You ditched in the sea.' : 'You flew into the island.';
        renderer.addShake(13);
        audio.crashNoise();
        renderer.burst(game.plane.x, game.plane.y + 3, game.plane.z, '#8a8f94', 40, 13);
        renderer.burst(game.plane.x, game.plane.y + 3, game.plane.z, '#ff8a5c', 22, 9);
      }
    }
    if (game.plane.hull <= 0 && game.state === 'flying') {
      game.state = 'crashed';
      game.crashReason = 'The airframe gave up.';
    }
    if (game.delivered && parkedOnRunway(game.plane)) finishSortie();
    if (game.plane.stalled) audio.stallWarning(now);
  }
  audio.update(game.plane, game.state === 'flying');
  renderer.updateCamera(game.plane, dt, game.state === 'title');
  renderer.updateParticles(dt);
  renderer.drawScene(game, now);
  drawHud(renderer, game, now);
}

requestAnimationFrame(frame);
