// The renderer: a hand-written perspective projection over the heightfield.
// Sky and sun first, then the terrain mesh (painter-sorted quads with sun
// shading and fog), runway, delivery rings, trees, town and clouds, and
// finally the aircraft itself in chase view with contrails and particles.
// No images: every pixel is drawn from the world model each frame.
import { PALETTE, RUNWAY, clamp, lerp, hash2, smoothstep } from './config.js';
import { terrainHeight, terrainColour, scatterCell } from './world.js';

function mixFog(rgb, dist) {
  const t = smoothstep(900, 4200, dist) * 0.82;
  return [
    Math.round(lerp(rgb[0], PALETTE.fog[0], t)),
    Math.round(lerp(rgb[1], PALETTE.fog[1], t)),
    Math.round(lerp(rgb[2], PALETTE.fog[2], t)),
  ];
}
function css(rgb, a = 1) { return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`; }

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 1280; this.H = 720;
    this.cam = { x: 0, y: 60, z: 500, heading: 0, pitch: 0, roll: 0 };
    this.particles = [];
    this.contrail = [];
    this.shake = 0;
    this.flash = 0;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.W = w; this.H = h; this.dpr = dpr;
  }

  // Chase camera: behind and above the aircraft, following heading fully,
  // pitch and roll only partly so the horizon stays readable in a bank.
  updateCamera(plane, dt, cinematic = false) {
    const dist = cinematic ? 44 : 30;
    const back = {
      x: plane.x - Math.sin(plane.heading) * dist,
      y: plane.y + 10.5 - Math.sin(plane.pitch) * 8,
      z: plane.z + Math.cos(plane.heading) * dist,
    };
    const ground = terrainHeight(back.x, back.z) + 4;
    back.y = Math.max(back.y, ground);
    const k = dt > 0 ? 1 - Math.exp(-4.5 * dt) : 1;
    this.cam.x = lerp(this.cam.x, back.x, k);
    this.cam.y = lerp(this.cam.y, back.y, k);
    this.cam.z = lerp(this.cam.z, back.z, k);
    let dh = plane.heading - this.cam.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.cam.heading += dh * k;
    this.cam.pitch = lerp(this.cam.pitch, plane.pitch * 0.55 - 0.045, k);
    this.cam.roll = lerp(this.cam.roll, plane.roll * 0.38, k);
    this.buildBasis();
  }

  buildBasis() {
    const { heading, pitch, roll } = this.cam;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Forward (heading 0 = north = -z), then right and up, rolled together.
    this.fwd = { x: Math.sin(heading) * cp, y: sp, z: -Math.cos(heading) * cp };
    let right = { x: Math.cos(heading), y: 0, z: Math.sin(heading) };
    // up = right × forward (heading north: right is east, up is skyward).
    let up = {
      x: right.y * this.fwd.z - right.z * this.fwd.y,
      y: right.z * this.fwd.x - right.x * this.fwd.z,
      z: right.x * this.fwd.y - right.y * this.fwd.x,
    };
    const cr = Math.cos(roll), sr = Math.sin(roll);
    this.right = {
      x: right.x * cr + up.x * sr, y: right.y * cr + up.y * sr, z: right.z * cr + up.z * sr,
    };
    this.up = {
      x: up.x * cr - right.x * sr, y: up.y * cr - right.y * sr, z: up.z * cr - right.z * sr,
    };
    this.focal = this.H * 1.12;
  }

  // World point -> camera space {x right, y up, z forward} or null values.
  toCam(p) {
    const dx = p.x - this.cam.x, dy = p.y - this.cam.y, dz = p.z - this.cam.z;
    return {
      x: dx * this.right.x + dy * this.right.y + dz * this.right.z,
      y: dx * this.up.x + dy * this.up.y + dz * this.up.z,
      z: dx * this.fwd.x + dy * this.fwd.y + dz * this.fwd.z,
    };
  }
  projectCam(c) {
    return {
      x: this.W / 2 + (this.focal * c.x) / c.z,
      y: this.H / 2 - (this.focal * c.y) / c.z,
      scale: this.focal / c.z,
      dist: c.z,
    };
  }
  project(p) {
    const c = this.toCam(p);
    if (c.z < 1.5) return null;
    return this.projectCam(c);
  }

  // Clip a camera-space polygon against the near plane, then fill it.
  fillPoly(worldPoints, fillStyle) {
    let poly = worldPoints.map((p) => this.toCam(p));
    const clipped = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const aIn = a.z > 2, bIn = b.z > 2;
      if (aIn) clipped.push(a);
      if (aIn !== bIn) {
        const t = (2 - a.z) / (b.z - a.z);
        clipped.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: 2 });
      }
    }
    if (clipped.length < 3) return;
    const ctx = this.ctx;
    ctx.beginPath();
    clipped.forEach((c, i) => {
      const s = this.projectCam(c);
      if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  drawSky(time) {
    const { ctx, W, H } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
    grad.addColorStop(0, PALETTE.skyTop);
    grad.addColorStop(0.45, PALETTE.skyMid);
    grad.addColorStop(0.82, '#e8b07e');
    grad.addColorStop(1, PALETTE.horizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // The sun sits low in the west; project its direction so it tracks
    // correctly as the aircraft turns.
    const sunDir = { x: -0.55, y: 0.27, z: -0.66 };
    const c = {
      x: sunDir.x * this.right.x + sunDir.y * this.right.y + sunDir.z * this.right.z,
      y: sunDir.x * this.up.x + sunDir.y * this.up.y + sunDir.z * this.up.z,
      z: sunDir.x * this.fwd.x + sunDir.y * this.fwd.y + sunDir.z * this.fwd.z,
    };
    if (c.z > 0.05) {
      const sx = W / 2 + (this.focal * c.x) / c.z;
      const sy = H / 2 - (this.focal * c.y) / c.z;
      const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, H * 0.55);
      glow.addColorStop(0, 'rgba(255,240,190,0.95)');
      glow.addColorStop(0.12, 'rgba(255,205,130,0.55)');
      glow.addColorStop(1, 'rgba(255,180,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.beginPath();
      ctx.arc(sx, sy, H * 0.045, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.sun;
      ctx.fill();
    }
    // A few high birds near the coast, for life.
    ctx.strokeStyle = 'rgba(20,40,60,0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const bx = ((hash2(i, 9, 151) * W + time * (14 + i * 3)) % (W + 120)) - 60;
      const by = H * (0.16 + hash2(i, 10, 157) * 0.16) + Math.sin(time * 2 + i * 2.1) * 6;
      const flap = Math.sin(time * 7 + i * 1.7) * 5;
      ctx.beginPath();
      ctx.moveTo(bx - 9, by + flap);
      ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 3, bx + 9, by + flap);
      ctx.stroke();
    }
  }

  drawTerrain(plane) {
    const tile = 115, range = 20; // ~4.6 km of mesh, fogged at the rim
    const cx = Math.round(plane.x / tile), cz = Math.round(plane.z / tile);
    const quads = [];
    const heights = new Map();
    const heightAt = (gx, gz) => {
      const key = gx + ',' + gz;
      let h = heights.get(key);
      if (h === undefined) {
        h = Math.max(0, terrainHeight(gx * tile, gz * tile));
        heights.set(key, h);
      }
      return h;
    };
    for (let gz = cz - range; gz < cz + range; gz++) {
      for (let gx = cx - range; gx < cx + range; gx++) {
        const x0 = gx * tile, z0 = gz * tile;
        const h00 = heightAt(gx, gz), h10 = heightAt(gx + 1, gz);
        const h11 = heightAt(gx + 1, gz + 1), h01 = heightAt(gx, gz + 1);
        const midX = x0 + tile / 2, midZ = z0 + tile / 2;
        const midH = (h00 + h10 + h11 + h01) / 4;
        const dx = midX - this.cam.x, dz = midZ - this.cam.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 4600) continue;
        const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / tile;
        let rgb = terrainColour(midX, midZ, terrainHeight(midX, midZ), slope);
        // Sun shading from the east-west height difference.
        const shade = clamp(1 + (h00 - h10) / tile * 0.4 + (h00 - h01) / tile * 0.15, 0.82, 1.14);
        rgb = mixFog([rgb[0] * shade, rgb[1] * shade, rgb[2] * shade], dist);
        quads.push({
          dist,
          pts: [
            { x: x0, y: h00, z: z0 }, { x: x0 + tile, y: h10, z: z0 },
            { x: x0 + tile, y: h11, z: z0 + tile }, { x: x0, y: h01, z: z0 + tile },
          ],
          fill: css(rgb),
        });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    for (const q of quads) this.fillPoly(q.pts, q.fill);
  }

  drawRunway(time) {
    const { x, z, length, width, elevation } = RUNWAY;
    const y = elevation + 0.35;
    const hw = width / 2, hl = length / 2;
    // Asphalt slab with a pale apron shoulder.
    this.fillPoly([
      { x: x - hw - 9, y: y - 0.15, z: z - hl - 14 }, { x: x + hw + 9, y: y - 0.15, z: z - hl - 14 },
      { x: x + hw + 9, y: y - 0.15, z: z + hl + 14 }, { x: x - hw - 9, y: y - 0.15, z: z + hl + 14 },
    ], '#9aa08e');
    this.fillPoly([
      { x: x - hw, y, z: z - hl }, { x: x + hw, y, z: z - hl },
      { x: x + hw, y, z: z + hl }, { x: x - hw, y, z: z + hl },
    ], '#3c4650');
    // Centreline dashes, threshold bars and edge lights.
    for (let i = 0; i < 15; i++) {
      const zz = z - hl + 40 + i * ((length - 80) / 14);
      this.fillPoly([
        { x: x - 1.6, y: y + 0.1, z: zz }, { x: x + 1.6, y: y + 0.1, z: zz },
        { x: x + 1.6, y: y + 0.1, z: zz + 26 }, { x: x - 1.6, y: y + 0.1, z: zz + 26 },
      ], '#f4ecd8');
    }
    for (const end of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const zz = z + end * (hl - 26);
        this.fillPoly([
          { x: x + i * 8 - 2.2, y: y + 0.1, z: zz - 12 }, { x: x + i * 8 + 2.2, y: y + 0.1, z: zz - 12 },
          { x: x + i * 8 + 2.2, y: y + 0.1, z: zz + 12 }, { x: x + i * 8 - 2.2, y: y + 0.1, z: zz + 12 },
        ], '#f4ecd8');
      }
    }
    const ctx = this.ctx;
    for (let i = 0; i <= 12; i++) {
      const zz = z - hl + (i * length) / 12;
      for (const side of [-1, 1]) {
        const s = this.project({ x: x + side * (hw + 4), y: y + 1.2, z: zz });
        if (!s) continue;
        const r = clamp(s.scale * 1.1, 1.2, 5);
        const pulse = 0.65 + 0.35 * Math.sin(time * 4 - i * 0.7);
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,196,90,${pulse})`;
        ctx.fill();
      }
    }
    // Windsack by the apron.
    const pole = this.project({ x: x + hw + 34, y: elevation + 16, z: z + 120 });
    const base = this.project({ x: x + hw + 34, y: elevation, z: z + 120 });
    if (pole && base) {
      ctx.strokeStyle = '#e8e2d2';
      ctx.lineWidth = Math.max(1.5, pole.scale * 0.5);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(pole.x, pole.y); ctx.stroke();
      ctx.fillStyle = PALETTE.coral;
      ctx.beginPath();
      ctx.moveTo(pole.x, pole.y);
      ctx.lineTo(pole.x + pole.scale * 11, pole.y + pole.scale * 2.2 + Math.sin(time * 3) * 2);
      ctx.lineTo(pole.x, pole.y + pole.scale * 4.4);
      ctx.closePath(); ctx.fill();
    }
  }

  // Delivery rings: the next one burns amber with a light beacon and a
  // pulsing halo; later rings are pale previews; delivered ones fade green.
  drawRings(game, time) {
    const ctx = this.ctx;
    const rings = game.rings;
    const order = rings.map((r, i) => ({ r, i })).sort((a, b) => {
      const da = Math.hypot(a.r.x - this.cam.x, a.r.z - this.cam.z);
      const db = Math.hypot(b.r.x - this.cam.x, b.r.z - this.cam.z);
      return db - da;
    });
    for (const { r, i } of order) {
      const isNext = i === game.nextRing && !game.delivered;
      const done = i < game.nextRing;
      const centre = this.project(r);
      // Beacon column of light so the target reads from kilometres away.
      if (isNext) {
        const top = this.project({ x: r.x, y: r.y + 420, z: r.z });
        const bottom = this.project({ x: r.x, y: 0, z: r.z });
        if (top && bottom) {
          const grad = ctx.createLinearGradient(0, top.y, 0, bottom.y);
          grad.addColorStop(0, 'rgba(255,180,84,0)');
          grad.addColorStop(0.55, 'rgba(255,180,84,0.10)');
          grad.addColorStop(1, 'rgba(255,180,84,0.03)');
          ctx.fillStyle = grad;
          const w = clamp((centre ? centre.scale : 1) * 9, 3, 42);
          ctx.fillRect(bottom.x - w / 2, top.y, w, bottom.y - top.y);
        }
      }
      // Ring circle in its own plane, facing the route direction.
      const pts = [];
      const seg = 40;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        const p = {
          x: r.x + (r.right.x * Math.cos(a)) * r.radius,
          y: r.y + Math.sin(a) * r.radius,
          z: r.z + (r.right.z * Math.cos(a)) * r.radius,
        };
        pts.push(this.project(p));
      }
      if (pts.some((p) => !p)) continue;
      const pulse = isNext ? 1 + Math.sin(time * 5) * 0.12 : 1;
      const passes = isNext
        ? [{ w: 15 * pulse, style: 'rgba(255,150,50,0.30)' },
           { w: 7, style: '#ffb454' },
           { w: 2.6, style: '#fff3d6' }]
        : [{ w: 4.5, style: done ? 'rgba(127,231,196,0.5)' : 'rgba(210,230,245,0.55)' }];
      for (const pass of passes) {
        ctx.beginPath();
        pts.forEach((p, idx) => { if (idx === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
        ctx.strokeStyle = pass.style;
        ctx.lineWidth = clamp((centre ? centre.scale : 1) * pass.w, 1.2, pass.w * 2.4);
        ctx.stroke();
      }
      // Chevrons on the next ring point the way through.
      if (isNext && centre) {
        ctx.fillStyle = '#fff3d6';
        for (let s = 0; s < 4; s++) {
          const a = time * 1.4 + (s * Math.PI) / 2;
          const px = centre.x + Math.cos(a) * centre.scale * r.radius;
          const py = centre.y - Math.sin(a) * centre.scale * r.radius;
          const r2 = clamp(centre.scale * 4.4, 3, 15);
          ctx.beginPath();
          ctx.arc(px, py, r2, 0, Math.PI * 2);
          ctx.fill();
        }
        // Distance label under the ring.
        const dist = Math.round(Math.hypot(r.x - game.plane.x, r.z - game.plane.z));
        ctx.font = '700 17px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(16,32,46,0.65)';
        const label = `GATE ${i + 1} · ${dist} m`;
        const tw = ctx.measureText(label).width + 18;
        const ly = centre.y - centre.scale * r.radius - 20;
        ctx.beginPath();
        ctx.roundRect(centre.x - tw / 2, ly - 15, tw, 24, 7);
        ctx.fill();
        ctx.fillStyle = '#ffe1ae';
        ctx.fillText(label, centre.x, ly + 3);
      }
    }
  }

  // Trees, rocks, town buildings and the lighthouse as lit billboards,
  // painter-sorted with the clouds so depth reads correctly.
  drawObjects(game, time) {
    const plane = game.plane;
    const items = [];
    const cell = 110, span = 15;
    const ccx = Math.round(plane.x / cell), ccz = Math.round(plane.z / cell);
    for (let gz = ccz - span; gz <= ccz + span; gz++) {
      for (let gx = ccx - span; gx <= ccx + span; gx++) {
        const obj = scatterCell(gx, gz);
        if (!obj) continue;
        const dist = Math.hypot(obj.x - this.cam.x, obj.z - this.cam.z);
        if (dist < 2600) items.push({ obj, dist });
      }
    }
    for (const b of game.town) {
      const dist = Math.hypot(b.x - this.cam.x, b.z - this.cam.z);
      if (dist < 3400) items.push({ obj: b, dist });
    }
    items.sort((a, b) => b.dist - a.dist);
    for (const { obj, dist } of items) {
      const base = this.project({ x: obj.x, y: obj.y, z: obj.z });
      if (!base || base.x < -160 || base.x > this.W + 160) continue;
      const fogA = 1 - smoothstep(1500, 3200, dist) * 0.75;
      if (obj.kind === 'tree') this.drawTree(base, obj, fogA);
      else if (obj.kind === 'rock') this.drawRock(base, obj, fogA);
      else if (obj.kind === 'building') this.drawBuilding(base, obj, fogA, time);
      else if (obj.kind === 'lighthouse') this.drawLighthouse(base, obj, fogA, time);
    }
  }

  drawTree(base, obj, alpha) {
    const ctx = this.ctx;
    const h = obj.size * base.scale;
    if (h < 3) return;
    const w = h * 0.52;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#5d4630';
    ctx.fillRect(base.x - w * 0.05, base.y - h * 0.24, w * 0.1, h * 0.24);
    const greens = ['#2e6b3e', '#3a7d46', '#478a4c'];
    for (let i = 0; i < 3; i++) {
      const tw = w * (1 - i * 0.26);
      const ty = base.y - h * (0.18 + i * 0.27);
      ctx.fillStyle = greens[(i + Math.floor(obj.tone * 3)) % 3];
      ctx.beginPath();
      ctx.moveTo(base.x - tw / 2, ty);
      ctx.lineTo(base.x, ty - h * 0.42);
      ctx.lineTo(base.x + tw / 2, ty);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawRock(base, obj, alpha) {
    const ctx = this.ctx;
    const h = obj.size * base.scale;
    if (h < 3) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#7d7268';
    ctx.beginPath();
    ctx.moveTo(base.x - h * 0.7, base.y);
    ctx.lineTo(base.x - h * 0.25, base.y - h * 0.8);
    ctx.lineTo(base.x + h * 0.3, base.y - h);
    ctx.lineTo(base.x + h * 0.75, base.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,240,220,0.35)';
    ctx.beginPath();
    ctx.moveTo(base.x - h * 0.25, base.y - h * 0.8);
    ctx.lineTo(base.x + h * 0.3, base.y - h);
    ctx.lineTo(base.x + h * 0.35, base.y);
    ctx.lineTo(base.x - h * 0.05, base.y);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawBuilding(base, obj, alpha, time) {
    const ctx = this.ctx;
    const w = obj.w * base.scale;
    const h = obj.height * base.scale;
    if (w < 2.5) return;
    ctx.globalAlpha = alpha;
    const walls = ['#e8dcc4', '#dcc7a8', '#cfe0e2', '#e5c9b8'];
    ctx.fillStyle = walls[Math.floor(obj.tone * walls.length) % walls.length];
    ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    // Sunlit side face.
    ctx.fillStyle = 'rgba(255,190,120,0.35)';
    ctx.fillRect(base.x, base.y - h, w / 2, h);
    // Roof.
    ctx.fillStyle = obj.roof > 0.5 ? '#a8503c' : '#5d6d7a';
    ctx.beginPath();
    ctx.moveTo(base.x - w * 0.58, base.y - h);
    ctx.lineTo(base.x, base.y - h - w * 0.34);
    ctx.lineTo(base.x + w * 0.58, base.y - h);
    ctx.closePath();
    ctx.fill();
    // Lit windows: the town is waking up for the evening deliveries.
    if (w > 9) {
      const cols = Math.max(2, Math.floor(w / 11));
      const rows = Math.max(2, Math.floor(h / 13));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (hash2(obj.x + c * 3, obj.z + r * 7, 163) < 0.45) continue;
          ctx.fillStyle = 'rgba(255,205,110,0.92)';
          ctx.fillRect(
            base.x - w / 2 + 3 + c * ((w - 6) / cols),
            base.y - h + 4 + r * ((h - 8) / rows),
            Math.max(1.6, w / cols * 0.42),
            Math.max(1.6, h / rows * 0.42),
          );
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  drawLighthouse(base, obj, alpha, time) {
    const ctx = this.ctx;
    const h = obj.height * base.scale;
    const w = Math.max(3, obj.w * base.scale);
    if (h < 5) return;
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#c94f42' : '#f6efe0';
      const segH = h / 5;
      const shrink = 1 - i * 0.09;
      ctx.fillRect(base.x - (w * shrink) / 2, base.y - segH * (i + 1), w * shrink, segH + 1);
    }
    ctx.fillStyle = '#24343f';
    ctx.fillRect(base.x - w * 0.34, base.y - h - w * 0.5, w * 0.68, w * 0.5);
    // Rotating beam.
    const beam = Math.sin(time * 0.9);
    const grad = ctx.createLinearGradient(base.x, base.y - h, base.x + beam * h * 3.2, base.y - h);
    grad.addColorStop(0, 'rgba(255,240,180,0.5)');
    grad.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y - h - w * 0.25);
    ctx.lineTo(base.x + beam * h * 3.2, base.y - h - h * 0.34);
    ctx.lineTo(base.x + beam * h * 3.2, base.y - h + h * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawClouds(game, time) {
    const ctx = this.ctx;
    const plane = game.plane;
    const span = 7000;
    const list = [];
    for (const cloud of game.clouds) {
      // Wrap clouds in a box around the aircraft; they drift slowly east.
      let x = cloud.x + time * 6 - plane.x;
      let z = cloud.z - plane.z;
      x = ((x % span) + span * 1.5) % span - span / 2;
      z = ((z % span) + span * 1.5) % span - span / 2;
      const wx = plane.x + x, wz = plane.z + z;
      const dist = Math.hypot(wx - this.cam.x, wz - this.cam.z);
      list.push({ cloud, wx, wz, dist });
    }
    list.sort((a, b) => b.dist - a.dist);
    for (const { cloud, wx, wz, dist } of list) {
      if (dist < 620) continue; // never swallow the aircraft in a cloud
      const s = this.project({ x: wx, y: cloud.y, z: wz });
      if (!s || s.x < -420 || s.x > this.W + 420) continue;
      const w = cloud.scale * s.scale * 0.72;
      if (w < 24 || w > 560) continue;
      const alpha = clamp(0.68 - dist / 8000, 0.15, 0.68);
      for (let i = 0; i < cloud.puffs; i++) {
        const off = (i / (cloud.puffs - 1) - 0.5) * w * 0.9;
        const pr = w * (0.20 + hash2(i, cloud.tone * 40, 167) * 0.13);
        const px = s.x + off;
        const py = s.y + Math.sin(i * 2.3 + cloud.tone * 9) * pr * 0.28;
        const grad = ctx.createRadialGradient(px, py - pr * 0.35, pr * 0.15, px, py, pr);
        grad.addColorStop(0, `rgba(255,246,232,${alpha})`);
        grad.addColorStop(0.65, `rgba(250,214,188,${alpha * 0.75})`);
        grad.addColorStop(1, 'rgba(240,190,170,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.35, pr * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Particles: gate bursts, touchdown dust, spray and crash smoke.
  burst(x, y, z, colour, count = 26, speed = 16) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 0.9;
      this.particles.push({
        x, y, z,
        vx: Math.cos(a) * speed * Math.random(),
        vy: up * speed,
        vz: Math.sin(a) * speed * Math.random(),
        life: 0.9 + Math.random() * 0.8,
        age: 0, colour, size: 1.6 + Math.random() * 2.6,
      });
    }
  }
  updateParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy -= 9 * dt;
      p.vx *= 0.985; p.vz *= 0.985;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }
  drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const s = this.project(p);
      if (!s) continue;
      const t = 1 - p.age / p.life;
      ctx.globalAlpha = t * 0.9;
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.arc(s.x, s.y, clamp(p.size * s.scale * (2 - t), 1, 16), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  addShake(amount) { this.shake = Math.min(14, this.shake + amount); }

  // The aircraft, drawn in chase view: cream-and-coral courier plane with a
  // spinning prop, glass canopy, cargo pod, nav lights and wingtip vortices.
  // It banks and pitches with the controls and shudders in a stall.
  drawAircraft(plane, time, offsetX = 0) {
    const ctx = this.ctx;
    const { W, H } = this;
    // Ground shadow: a soft ellipse on the terrain below, shrinking with
    // altitude, so height above the islands is easy to judge.
    const groundY = Math.max(0, terrainHeight(plane.x, plane.z));
    const shadow = this.project({ x: plane.x + 14, y: groundY + 0.6, z: plane.z + 8 });
    if (shadow && plane.y - groundY < 420) {
      const fade = clamp(1 - (plane.y - groundY) / 420, 0, 1);
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, clamp(shadow.scale * 17, 4, 130),
        clamp(shadow.scale * 5.5, 2, 42), 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(18,34,44,${0.34 * fade})`;
      ctx.fill();
    }
    const stallShake = plane.stalled ? Math.sin(time * 46) * 3.2 : 0;
    const bob = plane.onGround ? 0 : Math.sin(time * 2.1) * 2.4;
    const cx = W / 2 + offsetX + Math.sin(plane.roll) * W * 0.018 + stallShake;
    const cy = H * 0.645 + bob + plane.pitch * H * 0.055;
    const s = Math.min(W, H * 1.7) / 1290; // plane scale, ~420 px span at 1280 wide
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll * 0.82);
    ctx.scale(s, s * (1 - Math.abs(plane.pitch) * 0.10));

    // Wingtip vortices and contrail streamers when pulling g or boosting.
    const trail = clamp((plane.gForce - 1.05) * 1.6, 0, 1) + (plane.boost ? 0.7 : 0);
    if (trail > 0.04 && !plane.onGround) {
      ctx.strokeStyle = `rgba(255,252,246,${0.34 * trail})`;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(side * 212, 16);
        ctx.quadraticCurveTo(side * 196, 74, side * 150, 138);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(side * 212, 16);
        ctx.quadraticCurveTo(side * 188, 88, side * 128, 168);
        ctx.stroke();
      }
    }
    // Exhaust glow under boost.
    if (plane.boost) {
      const glow = ctx.createRadialGradient(0, 86, 4, 0, 110, 92);
      glow.addColorStop(0, 'rgba(255,190,90,0.85)');
      glow.addColorStop(0.5, 'rgba(255,120,60,0.35)');
      glow.addColorStop(1, 'rgba(255,110,60,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(0, 104, 34, 74, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const wing = (side) => {
      // Main wing: swept, coral tip, cream upper surface, aileron line.
      const grad = ctx.createLinearGradient(side * 24, 0, side * 216, 0);
      grad.addColorStop(0, '#f7ead2');
      grad.addColorStop(0.72, '#f2ddba');
      grad.addColorStop(0.88, '#ff7a5c');
      grad.addColorStop(1, '#e8543f');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * 20, -16);
      ctx.lineTo(side * 196, 2);
      ctx.quadraticCurveTo(side * 218, 6, side * 214, 18);
      ctx.lineTo(side * 200, 30);
      ctx.lineTo(side * 26, 40);
      ctx.quadraticCurveTo(side * 14, 14, side * 20, -16);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,58,34,0.55)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120,70,40,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side * 118, 12);
      ctx.lineTo(side * 196, 24);
      ctx.stroke();
      // Roundel-style courier badge on each wing.
      ctx.beginPath();
      ctx.arc(side * 138, 13, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#274b7a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(side * 138, 13, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffb454';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(side * 138, 13, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff6e3';
      ctx.fill();
    };
    wing(-1);
    wing(1);

    // Horizontal tailplane.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#f2ddba';
      ctx.beginPath();
      ctx.moveTo(side * 12, 66);
      ctx.lineTo(side * 84, 84);
      ctx.lineTo(side * 80, 97);
      ctx.lineTo(side * 14, 88);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff7a5c';
      ctx.beginPath();
      ctx.moveTo(side * 66, 80);
      ctx.lineTo(side * 84, 84);
      ctx.lineTo(side * 80, 97);
      ctx.lineTo(side * 64, 93);
      ctx.closePath();
      ctx.fill();
    }

    // Fuselage: tapered body from prop hub (top) to tail (bottom of frame).
    const bodyGrad = ctx.createLinearGradient(-34, 0, 34, 0);
    bodyGrad.addColorStop(0, '#e9d3ae');
    bodyGrad.addColorStop(0.38, '#fff6e3');
    bodyGrad.addColorStop(0.62, '#ffeecf');
    bodyGrad.addColorStop(1, '#dcbd8f');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(0, -104);
    ctx.quadraticCurveTo(30, -88, 34, -34);
    ctx.quadraticCurveTo(36, 22, 24, 66);
    ctx.quadraticCurveTo(16, 96, 0, 104);
    ctx.quadraticCurveTo(-16, 96, -24, 66);
    ctx.quadraticCurveTo(-36, 22, -34, -34);
    ctx.quadraticCurveTo(-30, -88, 0, -104);
    ctx.closePath();
    ctx.fill();
    // Coral cheatline along the spine.
    ctx.fillStyle = '#ff6b57';
    ctx.beginPath();
    ctx.moveTo(-7, -96);
    ctx.quadraticCurveTo(0, -102, 7, -96);
    ctx.quadraticCurveTo(9, -20, 6, 58);
    ctx.quadraticCurveTo(0, 66, -6, 58);
    ctx.quadraticCurveTo(-9, -20, -7, -96);
    ctx.closePath();
    ctx.fill();

    // Cargo pod under the belly: this is a courier, after all.
    ctx.fillStyle = '#3f6d8e';
    ctx.beginPath();
    ctx.ellipse(0, 34, 20, 27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,44,64,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffb454';
    ctx.fillRect(-20, 27, 40, 7);
    ctx.fillStyle = '#fff6e3';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POST', 0, 49);

    // Vertical fin at the tail, nearest the camera, with the sun badge.
    ctx.fillStyle = '#e8543f';
    ctx.beginPath();
    ctx.moveTo(-6, 104);
    ctx.lineTo(-3, 52);
    ctx.quadraticCurveTo(0, 42, 5, 50);
    ctx.lineTo(9, 104);
    ctx.quadraticCurveTo(1, 112, -6, 104);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,40,28,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(2, 76, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3c4';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(2, 76, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb454';
    ctx.fill();

    // Glass canopy with a sunset reflection and the pilot's silhouette.
    const glass = ctx.createLinearGradient(-20, -78, 20, -18);
    glass.addColorStop(0, '#bfe6f2');
    glass.addColorStop(0.45, '#4d84a8');
    glass.addColorStop(1, '#274b7a');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.ellipse(0, -48, 17, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,58,84,0.8)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,36,52,0.8)';
    ctx.beginPath();
    ctx.arc(0, -42, 7.5, 0, Math.PI * 2); // pilot's helmet
    ctx.fill();
    ctx.fillStyle = '#ffb454';
    ctx.fillRect(-7.5, -45.5, 15, 3.4);    // visor stripe
    ctx.strokeStyle = 'rgba(255,246,227,0.8)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, -48, 17, 30, 0, Math.PI * 1.1, Math.PI * 1.55);
    ctx.stroke();

    // Engine cowling and spinning propeller disc.
    ctx.fillStyle = '#33475c';
    ctx.beginPath();
    ctx.ellipse(0, -96, 19, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    const propSpeed = 6 + plane.throttle * 46 + plane.speed * 0.12;
    const angle = time * propSpeed;
    ctx.save();
    ctx.translate(0, -104);
    ctx.beginPath();
    ctx.ellipse(0, 0, 66, 14, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(230,238,244,0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,246,250,0.35)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = angle + (i * Math.PI * 2) / 3;
      ctx.save();
      ctx.rotate(a);
      ctx.scale(1, 0.22);
      ctx.fillStyle = 'rgba(38,50,64,0.38)';
      ctx.beginPath();
      ctx.ellipse(38, 0, 34, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,180,84,0.8)';
      ctx.beginPath();
      ctx.ellipse(66, 0, 7, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb454';
    ctx.fill();
    ctx.restore();

    // Landing gear when slow or on the ground.
    if (plane.onGround || plane.speed < 52) {
      ctx.strokeStyle = '#2c3a46';
      ctx.lineWidth = 5;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 30, 34);
        ctx.lineTo(side * 44, 66);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(side * 46, 72, 11, 0, Math.PI * 2);
        ctx.fillStyle = '#1d2831';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(side * 46, 72, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#cfd8dc';
        ctx.fill();
      }
    }

    // Navigation lights: red port, green starboard, white strobe.
    const blink = (time % 1.4) < 0.12;
    const lights = [
      { x: -214, y: 14, c: '#ff4b3e' },
      { x: 214, y: 14, c: '#37e08b' },
      { x: 0, y: 102, c: blink ? '#ffffff' : 'rgba(255,255,255,0.35)' },
    ];
    for (const light of lights) {
      const glow = ctx.createRadialGradient(light.x, light.y, 1, light.x, light.y, 17);
      glow.addColorStop(0, light.c);
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(light.x, light.y, 17, 0, Math.PI * 2);
      ctx.fill();
    }

    // Registration beside the fin.
    ctx.fillStyle = 'rgba(39,75,122,0.9)';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SKY-7', 13, 98);
    ctx.restore();

    // Speed lines at high velocity.
    if (plane.speed > 88 && !plane.onGround) {
      ctx.strokeStyle = `rgba(255,250,240,${clamp((plane.speed - 88) / 90, 0, 0.4)})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const a = hash2(i, Math.floor(time * 9), 173) * Math.PI * 2;
        const r0 = Math.min(W, H) * (0.34 + hash2(i, 3, 179) * 0.2);
        const x0 = W / 2 + Math.cos(a) * r0 * 1.5;
        const y0 = H / 2 + Math.sin(a) * r0;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(a) * 54, y0 + Math.sin(a) * 30);
        ctx.stroke();
      }
    }
  }

  // One full frame of the 3D scene (the HUD is drawn separately on top).
  drawScene(game, time) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.shake > 0.1) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      this.shake *= 0.86;
    }
    this.drawSky(time);
    this.drawTerrain(game.plane);
    this.drawRunway(time);
    this.drawObjects(game, time);
    this.drawRings(game, time);
    this.drawClouds(game, time);
    this.drawParticles();
    this.drawAircraft(game.plane, time, game.state === 'title' ? this.W * 0.16 : 0);
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,236,190,${this.flash})`;
      ctx.fillRect(0, 0, this.W, this.H);
      this.flash *= 0.82;
    }
    // Gentle vignette to seat the scene.
    const vig = ctx.createRadialGradient(
      this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.42,
      this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.78,
    );
    vig.addColorStop(0, 'rgba(10,20,34,0)');
    vig.addColorStop(1, 'rgba(10,20,34,0.30)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.W, this.H);
  }
}
