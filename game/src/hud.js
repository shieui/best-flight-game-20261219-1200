// The cockpit layer: lit instrument panel, compass tape, mission card,
// minimap, target arrow and the title / pause / results screens. Drawn over
// the 3D scene every frame; buttons register their rectangles on
// game.buttons so mouse clicks can start routes and restart sorties.
import { COURSES, PALETTE, RUNWAY, clamp, compassName, headingDeg } from './config.js';
import { ISLANDS } from './world.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PALETTE.panel;
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}
function label(ctx, text, x, y, size = 12, colour = '#c9d8e2', align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// One round backlit dial with ticks, a needle and a digital readout.
function dial(ctx, cx, cy, r, value, min, max, title, unit, colour, dangerBelow = null, display = null) {
  const grad = ctx.createRadialGradient(cx, cy - r * 0.3, r * 0.15, cx, cy, r);
  grad.addColorStop(0, '#2c4a63');
  grad.addColorStop(1, '#12242f');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (i / 10) * (a1 - a0);
    const inner = i % 5 === 0 ? r * 0.74 : r * 0.83;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.strokeStyle = 'rgba(255,246,227,0.8)';
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.stroke();
  }
  if (dangerBelow !== null) {
    const da = a0 + clamp((dangerBelow - min) / (max - min), 0, 1) * (a1 - a0);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, a0, da);
    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = a0 + t * (a1 - a0);
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.16, cy - Math.sin(a) * r * 0.16);
  ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#ffb454';
  ctx.fill();
  label(ctx, title, cx, cy - r * 0.42, 10.5, '#9fc3d8');
  label(ctx, display ?? `${Math.round(value)}`, cx, cy + r * 0.58, 19, '#fff6e3', 'center', 800);
  label(ctx, unit, cx, cy + r * 0.58 + 13, 9.5, '#9fc3d8');
}

// Artificial horizon: sky/ground ball that pitches and banks with the plane.
function horizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchPx = clamp(plane.pitch, -0.6, 0.6) * r * 1.15;
  ctx.fillStyle = '#4d84a8';
  ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#7a5c3e';
  ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#fff6e3';
  ctx.fillRect(-r * 1.5, pitchPx - 1.2, r * 3, 2.4);
  for (const step of [-2, -1, 1, 2]) {
    const w = r * (step % 2 === 0 ? 0.52 : 0.34);
    ctx.fillRect(-w / 2, pitchPx + step * r * 0.24 - 1, w, 2);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,214,150,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffb454';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy);
  ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#ffb454';
  ctx.fill();
  label(ctx, 'ATTITUDE', cx, cy - r - 7, 10.5, '#9fc3d8');
}

function barGauge(ctx, x, y, w, h, frac, title, colour, text) {
  label(ctx, title, x + w / 2, y - 6, 10.5, '#9fc3d8');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  const fw = clamp(frac, 0, 1) * w;
  if (fw > 2) {
    ctx.beginPath();
    ctx.roundRect(x, y, fw, h, 5);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  label(ctx, text, x + w / 2, y + h + 15, 12, '#fff6e3', 'center', 800);
}

// Bottom instrument panel: airspeed, altitude, horizon, vertical speed,
// throttle / fuel / hull bars. This is the "instruments lit" readout.
function drawPanel(ctx, W, H, game) {
  const p = game.plane;
  const panelH = 132;
  const y = H - panelH;
  const grad = ctx.createLinearGradient(0, y, 0, H);
  grad.addColorStop(0, 'rgba(16,34,48,0.88)');
  grad.addColorStop(1, 'rgba(8,20,30,0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y, W, panelH);
  ctx.fillStyle = 'rgba(255,180,84,0.85)';
  ctx.fillRect(0, y, W, 2.4);
  const cy = y + panelH / 2 + 4;
  const r = 47;
  const left = Math.max(70, W / 2 - 430);
  dial(ctx, left, cy, r, p.speed * 3.6, 0, 420, 'AIRSPEED', 'km/h', PALETTE.mint, 97);
  dial(ctx, left + 128, cy, r, p.y, 0, 900, 'ALTITUDE', 'metres', '#ffd28a');
  horizon(ctx, W / 2, cy, r + 3, p);
  dial(ctx, W / 2 + 128, cy, r, clamp(p.vy * 3.6, -60, 60) + 60, 0, 120, 'CLIMB', 'm/s', '#9fd8ff',
    null, `${p.vy >= 0 ? '+' : ''}${p.vy.toFixed(1)}`);
  const bx = Math.min(W - 300, W / 2 + 225);
  barGauge(ctx, bx, cy - 34, 128, 13, p.throttle, 'THROTTLE  W/S', PALETTE.amber, `${Math.round(p.throttle * 100)}%`);
  barGauge(ctx, bx + 148, cy - 34, 108, 13, p.fuel / 100, 'FUEL',
    p.fuel < 18 ? PALETTE.coral : PALETTE.mint, `${Math.round(p.fuel)}%`);
  barGauge(ctx, bx, cy + 26, 128, 13, p.hull / 100, 'HULL',
    p.hull < 35 ? PALETTE.coral : '#9fd8ff', `${Math.round(p.hull)}%`);
  label(ctx, `HDG ${String(Math.round(headingDeg(p.heading))).padStart(3, '0')}° ${compassName(headingDeg(p.heading))}`,
    bx + 202, cy + 40, 17, '#fff6e3', 'center', 800);
  label(ctx, 'HEADING', bx + 202, cy + 58, 10, '#9fc3d8');
}

// Compass tape across the top centre, with a marker for the next gate.
function drawCompass(ctx, W, game) {
  const w = Math.min(460, W * 0.42), x = W / 2 - w / 2, y = 14, h = 40;
  panel(ctx, x, y, w, h, 10);
  const hdg = headingDeg(game.plane.heading);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 4, y + 3, w - 8, h - 6, 8);
  ctx.clip();
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const px = W / 2 + (d - (hdg - Math.round(hdg / 5) * 5)) * (w / 150);
    if (deg % 45 === 0) {
      label(ctx, compassName(deg), px, y + 20, 15, deg === 0 ? PALETTE.amber : '#fff6e3', 'center', 800);
      label(ctx, String(deg).padStart(3, '0'), px, y + 35, 9.5, '#9fc3d8');
    } else if (deg % 15 === 0) {
      ctx.fillStyle = 'rgba(255,246,227,0.75)';
      ctx.fillRect(px - 1, y + 9, 2, 9);
    }
  }
  // Next-gate bearing diamond on the tape.
  const target = game.delivered ? RUNWAY : game.rings[game.nextRing];
  if (target) {
    const bearing = headingDeg(Math.atan2(target.x - game.plane.x, -(target.z - game.plane.z)));
    let diff = bearing - hdg;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    if (Math.abs(diff) < 72) {
      const px = W / 2 + diff * (w / 150);
      ctx.fillStyle = PALETTE.amber;
      ctx.beginPath();
      ctx.moveTo(px, y + h - 4);
      ctx.lineTo(px - 6, y + h - 13);
      ctx.lineTo(px + 6, y + h - 13);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.fillStyle = PALETTE.coral;
  ctx.beginPath();
  ctx.moveTo(W / 2, y + 2);
  ctx.lineTo(W / 2 - 7, y - 6);
  ctx.lineTo(W / 2 + 7, y - 6);
  ctx.closePath();
  ctx.fill();
}

// Mission card, top left: route, objective, gates, score and clock.
function drawMission(ctx, game) {
  const x = 16, y = 14, w = 296, h = 118;
  panel(ctx, x, y, w, h);
  label(ctx, '✉ SKYHARBOR POST', x + 16, y + 26, 12, PALETTE.amber, 'left', 800);
  label(ctx, game.course.name, x + 16, y + 50, 21, '#fff6e3', 'left', 800);
  const objective = game.delivered
    ? 'Land at Skyharbor Field'
    : `Deliver gate ${game.nextRing + 1} of ${game.rings.length}`;
  label(ctx, objective, x + 16, y + 72, 14.5, '#cfe6f2', 'left', 600);
  // Gate pips.
  for (let i = 0; i < game.rings.length; i++) {
    ctx.beginPath();
    ctx.arc(x + 22 + i * 17, y + 92, 6, 0, Math.PI * 2);
    ctx.fillStyle = i < game.nextRing ? PALETTE.mint : i === game.nextRing ? PALETTE.amber : 'rgba(255,255,255,0.25)';
    ctx.fill();
  }
  label(ctx, `SCORE ${game.score}`, x + w - 14, y + 50, 16, '#fff6e3', 'right', 800);
  label(ctx, `TIME ${formatTime(game.time)}`, x + w - 14, y + 72, 13, '#cfe6f2', 'right', 700);
  label(ctx, `BEST ${game.best}`, x + w - 14, y + 92, 11.5, '#9fc3d8', 'right', 600);
}

// Minimap, top right: islands, runway, gates and the aircraft arrow.
function drawMinimap(ctx, W, game, time) {
  const size = 176, x = W - size - 16, y = 14;
  panel(ctx, x, y, size, size + 24);
  label(ctx, 'ARCHIPELAGO', x + size / 2, y + 18, 11, '#9fc3d8');
  const mapY = y + 24, range = 3600;
  const toMap = (wx, wz) => ({
    x: x + size / 2 + (wx / range) * (size / 2),
    y: mapY + size / 2 + (wz / range) * (size / 2),
  });
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 5, mapY + 2, size - 10, size - 8, 9);
  ctx.clip();
  ctx.fillStyle = '#1d5a74';
  ctx.fillRect(x, mapY, size, size);
  for (const isl of ISLANDS) {
    const c = toMap(isl.x, isl.z);
    const r = (isl.r / range) * (size / 2) * 0.60;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, r, r * 0.86, 0, 0, Math.PI * 2);
    ctx.fillStyle = isl.h > 100 ? '#8fae7e' : '#6da866';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,205,150,0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  // Route line through the gates.
  ctx.strokeStyle = 'rgba(255,246,227,0.5)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  const start = toMap(0, 0);
  ctx.moveTo(start.x, start.y);
  for (const ring of game.rings) {
    const c = toMap(ring.x, ring.z);
    ctx.lineTo(c.x, c.y);
  }
  ctx.lineTo(start.x, start.y);
  ctx.stroke();
  ctx.setLineDash([]);
  game.rings.forEach((ring, i) => {
    const c = toMap(ring.x, ring.z);
    ctx.beginPath();
    ctx.arc(c.x, c.y, i === game.nextRing && !game.delivered ? 6 + Math.sin(time * 5) * 1.6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = i < game.nextRing ? PALETTE.mint : i === game.nextRing ? PALETTE.amber : '#dbeaf2';
    ctx.fill();
  });
  // Runway.
  const rw = toMap(0, 0);
  ctx.fillStyle = '#fff6e3';
  ctx.fillRect(rw.x - 2, rw.y - 9, 4, 18);
  // Aircraft arrow.
  const me = toMap(game.plane.x, game.plane.z);
  ctx.save();
  ctx.translate(me.x, me.y);
  ctx.rotate(game.plane.heading);
  ctx.fillStyle = PALETTE.coral;
  ctx.strokeStyle = '#fff6e3';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(6.5, 7);
  ctx.lineTo(0, 3.6);
  ctx.lineTo(-6.5, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'N ↑', x + size - 24, y + 18, 11, PALETTE.amber, 'center', 800);
}

// Centre reticle, off-screen target arrow, warnings and message toast.
function drawFlightCues(ctx, W, H, game, renderer, time) {
  const cx = W / 2, cy = H * 0.44;
  ctx.strokeStyle = 'rgba(255,246,227,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 20, cy);
  ctx.moveTo(cx + 20, cy); ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 30); ctx.lineTo(cx, cy - 20);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();

  // Arrow at the screen edge when the next gate (or home) is off-screen.
  const target = game.delivered ? { ...RUNWAY, y: 60 } : game.rings[game.nextRing];
  if (target && game.state === 'flying') {
    const s = renderer.project(target);
    const onScreen = s && s.x > 60 && s.x < W - 60 && s.y > 70 && s.y < H - 170;
    if (!onScreen) {
      const bearing = Math.atan2(target.x - game.plane.x, -(target.z - game.plane.z));
      let diff = bearing - game.plane.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const ax = cx + Math.sin(diff) * Math.min(W, H) * 0.36;
      const ay = cy - Math.cos(diff) * Math.min(W, H) * 0.30;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(diff);
      ctx.fillStyle = PALETTE.amber;
      ctx.strokeStyle = 'rgba(16,32,46,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(14, 12);
      ctx.lineTo(0, 4);
      ctx.lineTo(-14, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      const dist = Math.round(Math.hypot(target.x - game.plane.x, target.z - game.plane.z));
      label(ctx, game.delivered ? `HOME ${dist} m` : `GATE ${dist} m`, ax, ay + 34, 13, '#ffe1ae', 'center', 800);
    }
  }

  const p = game.plane;
  if (p.stalled && game.state === 'flying' && Math.floor(time * 3) % 2 === 0) {
    label(ctx, '⚠ STALL — nose down, add throttle', cx, H * 0.30, 24, PALETTE.coral, 'center', 900);
  } else if (p.fuel < 16 && p.fuel > 0 && game.state === 'flying') {
    label(ctx, 'LOW FUEL', cx, H * 0.30, 20, PALETTE.amber, 'center', 900);
  } else if (p.fuel <= 0 && !p.onGround && game.state === 'flying') {
    label(ctx, 'ENGINE OUT — glide her home', cx, H * 0.30, 20, PALETTE.coral, 'center', 900);
  }
  if (game.message && time < game.messageUntil) {
    ctx.font = `700 20px ${FONT}`;
    const tw = ctx.measureText(game.message).width + 36;
    panel(ctx, cx - tw / 2, 66, tw, 38, 10);
    label(ctx, game.message, cx, 91, 20, '#fff6e3', 'center', 700);
  }
}

const CONTROLS = [
  ['↑ ↓', 'pitch'], ['← →', 'bank / turn'], ['W / S', 'throttle'],
  ['A / D', 'rudder'], ['Shift', 'boost'], ['C', 'brake'],
  ['Mouse', 'drag steer'], ['P', 'pause'], ['M', 'mute'], ['R', 'restart'],
];

function drawTitle(ctx, W, H, game, time) {
  const w = Math.min(520, W * 0.5);
  const x = 30, y = Math.max(52, H * 0.055), h = Math.min(H - 132 - y, 528);
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, 'rgba(13,32,48,0.92)');
  grad.addColorStop(1, 'rgba(13,32,48,0.78)');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 20);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, '✉  THE SKYHARBOR POST PRESENTS', x + 32, y + 38, 12.5, PALETTE.amber, 'left', 800);
  label(ctx, 'SKYHARBOR', x + 30, y + 86, 50, '#fff6e3', 'left', 900);
  label(ctx, 'COURIER', x + 30, y + 134, 50, PALETTE.amber, 'left', 900);
  label(ctx, 'Thread the delivery gates over a sunset archipelago,', x + 32, y + 160, 15.5, '#d7e8f2', 'left', 600);
  label(ctx, 'mind the fuel, and land the Parcel back home.', x + 32, y + 181, 15.5, '#d7e8f2', 'left', 600);

  // Route cards (clickable, or keys 1 and 2).
  COURSES.forEach((course, i) => {
    const cy = y + 198 + i * 76;
    const selected = game.courseIndex === i;
    ctx.beginPath();
    ctx.roundRect(x + 28, cy, w - 56, 66, 13);
    ctx.fillStyle = selected ? 'rgba(255,180,84,0.20)' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = selected ? PALETTE.amber : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = selected ? 2.2 : 1.2;
    ctx.stroke();
    label(ctx, `${i + 1}  ${course.name}`, x + 48, cy + 27, 19, '#fff6e3', 'left', 800);
    label(ctx, course.difficulty.toUpperCase(), x + w - 48, cy + 27, 12,
      course.difficulty === 'Hard' ? PALETTE.coral : PALETTE.mint, 'right', 800);
    label(ctx, course.tagline, x + 48, cy + 49, 13, '#c9d8e2', 'left', 500);
    game.buttons.push({ id: 'course-' + i, x: x + 28, y: cy, w: w - 56, h: 66 });
  });

  // Controls grid.
  const gy = y + 198 + COURSES.length * 76 + 14;
  CONTROLS.forEach(([key, what], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const gx = x + 32 + col * ((w - 64) / 3);
    label(ctx, key, gx, gy + row * 24, 12.5, PALETTE.amber, 'left', 800);
    label(ctx, what, gx + 66, gy + row * 24, 12.5, '#c9d8e2', 'left', 500);
  });

  const by = y + h - 66;
  const pulse = 0.5 + Math.sin(time * 3.2) * 0.5;
  ctx.beginPath();
  ctx.roundRect(x + 28, by, w - 56, 48, 13);
  ctx.fillStyle = `rgba(255,${Math.round(150 + pulse * 30)},70,0.95)`;
  ctx.fill();
  label(ctx, '▶  TAKE OFF  (Enter)', x + w / 2, by + 31, 19, '#2a1c08', 'center', 900);
  game.buttons.push({ id: 'start', x: x + 28, y: by, w: w - 56, h: 48 });
  if (game.best > 0) label(ctx, `Best score ${game.best}`, x + w / 2, by - 10, 12.5, '#9fc3d8');
}

function gradeFor(game) {
  const max = game.rings.length * 400 + 1400;
  const ratio = game.score / max;
  if (ratio > 0.82) return ['S', 'Postmaster of the archipelago'];
  if (ratio > 0.66) return ['A', 'First-class courier'];
  if (ratio > 0.5) return ['B', 'Reliable route pilot'];
  if (ratio > 0.36) return ['C', 'Parcel delivered, mostly'];
  return ['D', 'The crate survived. Probably.'];
}

function drawEndScreen(ctx, W, H, game) {
  const w = 520, h = game.state === 'finished' ? 470 : 330;
  const x = W / 2 - w / 2, y = H / 2 - h / 2 - 30;
  panel(ctx, x, y, w, h, 20);
  if (game.state === 'finished') {
    const [grade, title] = gradeFor(game);
    label(ctx, '✉  DELIVERY COMPLETE', W / 2, y + 48, 14, PALETTE.mint, 'center', 800);
    label(ctx, grade, W / 2, y + 138, 92, PALETTE.amber, 'center', 900);
    label(ctx, title, W / 2, y + 168, 18, '#fff6e3', 'center', 700);
    const rows = [
      ['Gates delivered', `${game.nextRing} / ${game.rings.length}`],
      ['Route time', formatTime(game.time)],
      ['Landing bonus', `+${game.breakdown.landing}`],
      ['Time bonus', `+${game.breakdown.timeBonus}`],
      ['Fuel remaining', `+${game.breakdown.fuelBonus}`],
      ['Hull intact', `+${game.breakdown.hullBonus}`],
      ['FINAL SCORE', `${game.score}`],
    ];
    rows.forEach(([k, v], i) => {
      const ry = y + 206 + i * 30;
      const last = i === rows.length - 1;
      label(ctx, k, x + 56, ry, last ? 17 : 15, last ? PALETTE.amber : '#c9d8e2', 'left', last ? 900 : 600);
      label(ctx, v, x + w - 56, ry, last ? 20 : 15, '#fff6e3', 'right', 800);
    });
  } else if (game.state === 'crashed') {
    label(ctx, '✉  DELIVERY LOST', W / 2, y + 58, 15, PALETTE.coral, 'center', 800);
    label(ctx, 'Down in the archipelago', W / 2, y + 108, 32, '#fff6e3', 'center', 900);
    label(ctx, game.crashReason || 'The Parcel did not make it.', W / 2, y + 146, 16.5, '#c9d8e2');
    label(ctx, `Gates delivered ${game.nextRing} of ${game.rings.length} · score ${game.score}`,
      W / 2, y + 184, 15.5, '#cfe6f2', 'center', 700);
    label(ctx, 'Tip: ease the throttle back and flare before touchdown.', W / 2, y + 216, 13.5, '#9fc3d8');
  } else {
    label(ctx, 'PAUSED', W / 2, y + 110, 44, '#fff6e3', 'center', 900);
    label(ctx, 'The kettle is on at Skyharbor Field.', W / 2, y + 150, 16, '#c9d8e2');
  }
  const by = y + h - 72;
  ctx.beginPath();
  ctx.roundRect(x + 60, by, w - 120, 50, 13);
  ctx.fillStyle = 'rgba(255,170,80,0.95)';
  ctx.fill();
  label(ctx, game.state === 'paused' ? '▶  RESUME  (P)' : '↻  FLY AGAIN  (Enter)',
    W / 2, by + 33, 18, '#2a1c08', 'center', 900);
  game.buttons.push({ id: game.state === 'paused' ? 'resume' : 'start', x: x + 60, y: by, w: w - 120, h: 50 });
}

// Draw the whole cockpit layer for the current state.
export function drawHud(renderer, game, time) {
  const { ctx, W, H } = renderer;
  ctx.setTransform(renderer.dpr, 0, 0, renderer.dpr, 0, 0);
  game.buttons = [];
  if (game.state === 'title') {
    drawCompass(ctx, W, game);
    drawMinimap(ctx, W, game, time);
    drawPanel(ctx, W, H, game);
    drawTitle(ctx, W, H, game, time);
    return;
  }
  drawMission(ctx, game);
  drawCompass(ctx, W, game);
  drawMinimap(ctx, W, game, time);
  drawFlightCues(ctx, W, H, game, renderer, time);
  drawPanel(ctx, W, H, game);
  if (game.state === 'paused' || game.state === 'crashed' || game.state === 'finished') {
    ctx.fillStyle = 'rgba(10,22,34,0.38)';
    ctx.fillRect(0, 0, W, H);
    drawEndScreen(ctx, W, H, game);
  }
  if (game.muted) label(ctx, 'MUTED (M)', W - 70, H - 148, 12, '#9fc3d8', 'center', 800);
}
