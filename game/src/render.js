// render.js — everything the pilot sees, drawn in code on one canvas:
// sunset sky, a projected terrain mesh (coast, snow, dunes, highlands,
// night atolls), sea sparkle, clouds, lit runways, glowing checkpoint
// rings, town lights, the aircraft large in chase view, and a lit
// instrument panel with attitude, speed, altitude, heading and fuel.
import { AIRPORTS, REGIONS, TOTALS } from './data.js';
import { terrainHeight, terrainColor, seaColor, runwayOf, regionAt, townLights } from './world.js';
import { headingDeg, bearingTo, distanceTo } from './physics.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Camera basis from the flight state; project() maps world -> screen.
export function makeCamera(f, W, H) {
  const back = f.onGround ? 46 : 40;
  const up = f.onGround ? 15 : 13.5;
  const fx = Math.sin(f.heading), fz = Math.cos(f.heading);
  const cam = { x: f.x - fx * back, y: f.y + up, z: f.z - fz * back };
  const pitchCam = clamp(f.pitch * 0.5, -0.4, 0.4) - 0.105;
  const cp = Math.cos(pitchCam), sp = Math.sin(pitchCam);
  const fwd = { x: fx * cp, y: sp, z: fz * cp };
  const right = { x: fz, y: 0, z: -fx };
  const upv = { // fwd x right = world up in view space
    x: fwd.y * right.z - fwd.z * right.y,
    y: fwd.z * right.x - fwd.x * right.z,
    z: fwd.x * right.y - fwd.y * right.x,
  };
  const focal = H * 0.92;
  const rollTilt = -f.roll * 0.5;
  const cosR = Math.cos(rollTilt), sinR = Math.sin(rollTilt);
  function project(x, y, z) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const cz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
    if (cz < 3) return null;
    const cx = dx * right.x + dy * right.y + dz * right.z;
    const cy = dx * upv.x + dy * upv.y + dz * upv.z;
    const s = focal / cz;
    const sx = cx * s, sy = -cy * s;
    return {
      x: W / 2 + sx * cosR - sy * sinR,
      y: H * 0.46 + sx * sinR + sy * cosR,
      scale: s, depth: cz,
    };
  }
  return { cam, fx, fz, right, project, pitchCam };
}

export function drawSky(ctx, W, H, f, t) {
  const region = regionAt(f.x, f.z);
  const night = region.biome === 'night';
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  grad.addColorStop(0, region.sky[0]);
  grad.addColorStop(0.55, region.sky[1]);
  grad.addColorStop(1, region.sky[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Stars at night / high altitude.
  const starAlpha = night ? 0.9 : clamp((f.y - 700) / 900, 0, 0.5);
  if (starAlpha > 0.03) {
    ctx.fillStyle = `rgba(255,255,255,${starAlpha})`;
    for (let i = 0; i < 130; i++) {
      const sx = ((i * 173.3 + f.heading * -140) % W + W) % W;
      const sy = (i * 97.7) % (H * 0.42);
      ctx.fillRect(sx, sy, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
    }
  }
  // Sun low over the horizon, placed by heading so it tracks the turn.
  const sunBearing = 4.45; // west-northwest, golden hour
  let rel = sunBearing - f.heading;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (Math.abs(rel) < 1.5) {
    const sx = W / 2 + Math.tan(rel) * H * 0.92;
    const sy = H * (night ? 0.26 : 0.385);
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, night ? 90 : 260);
    glow.addColorStop(0, night ? 'rgba(220,230,255,0.85)' : 'rgba(255,214,150,0.95)');
    glow.addColorStop(0.18, night ? 'rgba(160,180,255,0.28)' : 'rgba(255,150,90,0.4)');
    glow.addColorStop(1, 'rgba(255,120,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 300, sy - 300, 600, 600);
    ctx.beginPath();
    ctx.arc(sx, sy, night ? 22 : 34, 0, Math.PI * 2);
    ctx.fillStyle = night ? '#e8eeff' : '#ffe9bb';
    ctx.fill();
  }
  // Distant ridge silhouettes, parallaxed by heading.
  for (const [layer, alpha, amp, base] of [[0, 0.32, 46, 0.5], [1, 0.5, 70, 0.545]]) {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const a = f.heading * (2.2 + layer) + x / W * 2.4 + layer * 9;
      const y = H * base - Math.abs(Math.sin(a * 2.7) * amp + Math.sin(a * 6.1) * amp * 0.4);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = night ? `rgba(10,18,44,${alpha})` : `rgba(64,38,74,${alpha})`;
    ctx.fill();
  }
  void t;
}

function fogMix(rgb, fogHex, t) {
  const m = rgb.match(/\d+/g).map(Number);
  const n = parseInt(fogHex.slice(1), 16);
  const fr = (n >> 16) & 255, fg = (n >> 8) & 255, fb = n & 255;
  return `rgb(${Math.round(m[0] + (fr - m[0]) * t)},${Math.round(m[1] + (fg - m[1]) * t)},${Math.round(m[2] + (fb - m[2]) * t)})`;
}

// Projected terrain mesh: rows of quads in view space, far to near, with
// atmospheric fog so the archipelago melts into the sunset horizon.
export function drawTerrain(ctx, W, H, f, camera, t) {
  const night = regionAt(f.x, f.z).biome === 'night';
  const rows = [];
  const rowCount = 38;
  for (let i = 0; i < rowCount; i++) {
    const d = 40 * Math.pow(1.145, i); // 40 m .. ~6 km
    rows.push(d);
  }
  const cols = 31;
  const grid = rows.map((d) => {
    const pts = [];
    for (let j = 0; j < cols; j++) {
      const lat = (j / (cols - 1) - 0.5) * 2 * d * 1.35;
      const wx = camera.cam.x + camera.fx * d + camera.right.x * lat;
      const wz = camera.cam.z + camera.fz * d + camera.right.z * lat;
      const h = terrainHeight(wx, wz);
      pts.push({ wx, wz, h, p: camera.project(wx, Math.max(h, 0), wz) });
    }
    return pts;
  });
  for (let i = rowCount - 2; i >= 0; i--) {
    const d = rows[i];
    for (let j = 0; j < cols - 1; j++) {
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], e = grid[i + 1][j];
      if (!a.p || !b.p || !c.p || !e.p) continue;
      const hAvg = (a.h + b.h + c.h + e.h) / 4;
      const spacing = Math.max(30, d * 0.185);
      const slope = Math.abs(c.h - a.h) / spacing;
      const sunShade = 0.82 + clamp((e.h - a.h) / spacing, -0.5, 0.5) * 0.55;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
      ctx.lineTo(c.p.x, c.p.y); ctx.lineTo(e.p.x, e.p.y);
      ctx.closePath();
      let fill = hAvg < 0.5
        ? seaColor(a.wx, a.wz, t, night)
        : terrainColor(a.wx, a.wz, hAvg, slope, sunShade * (night ? 0.55 : 1));
      // Subtle per-quad variation so fields and shoals read as texture.
      const hash = Math.abs(Math.sin(a.wx * 0.013 + a.wz * 0.017)) * 0.05 - 0.025;
      fill = fogMix(fill, hash > 0 ? '#ffffff' : '#0a1428', Math.abs(hash));
      if (hAvg < 0.5) fill = fogMix(fill, '#0d3a56', clamp(1 - d / 2400, 0, 1) * 0.38);
      const fogT = Math.pow(clamp((d - 800) / 4300, 0, 1), 1.35) * 0.85;
      if (fogT > 0.02) fill = fogMix(fill, regionAt(f.x, f.z).sky[2], fogT);
      ctx.fillStyle = fill;
      ctx.fill();
      // Sun glitter streaks on near sea quads.
      if (hAvg < 0.5 && d < 1700) {
        const seed = Math.abs(Math.sin(a.wx * 0.07 + a.wz * 0.09 + t * 0.7));
        if (seed > 0.55) {
          ctx.strokeStyle = `rgba(255,214,160,${0.1 + seed * 0.22})`;
          ctx.lineWidth = clamp(500 / d, 1, 3);
          const mx = (a.p.x + c.p.x) / 2, my = (a.p.y + c.p.y) / 2;
          const len = clamp(2600 / d, 4, 30);
          ctx.beginPath(); ctx.moveTo(mx - len / 2, my); ctx.lineTo(mx + len / 2, my); ctx.stroke();
        }
      }
      // Tree / rock speckle near the camera so fields have texture.
      if (d < 1100 && hAvg >= 2) {
        const seed = Math.abs(Math.sin(a.wx * 0.11 + a.wz * 0.13));
        if (seed > 0.35) {
          ctx.fillStyle = regionAt(a.wx, a.wz).biome === 'desert'
            ? 'rgba(120,84,44,0.5)' : 'rgba(24,64,36,0.55)';
          const mx = (a.p.x + c.p.x) / 2, my = (a.p.y + c.p.y) / 2;
          const r = clamp(900 / d, 1, 5);
          ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(mx + r * 2.2, my + r * 0.7, r * 0.7, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }
}

export function drawClouds(ctx, W, H, f, camera, clouds, t) {
  const sorted = clouds
    .map((c) => ({ c, d: Math.hypot(c.x - f.x, c.z - f.z) }))
    .filter(({ d }) => d < 9000)
    .sort((a, b) => b.d - a.d);
  for (const { c } of sorted) {
    const p = camera.project(c.x, c.y, c.z);
    if (!p || p.x < -400 || p.x > W + 400 || p.y < -200 || p.y > H) continue;
    const s = c.scale * p.scale * 0.5;
    if (s < 4) continue;
    const warm = regionAt(f.x, f.z).biome !== 'night';
    for (let i = 0; i < c.puffs; i++) {
      const ox = Math.sin(c.seed + i * 2.4) * s * 0.55;
      const oy = Math.cos(c.seed * 2 + i * 1.7) * s * 0.12;
      const r = s * (0.34 + 0.16 * Math.sin(c.seed + i));
      const g = ctx.createRadialGradient(p.x + ox, p.y + oy - r * 0.3, r * 0.1, p.x + ox, p.y + oy, r);
      g.addColorStop(0, warm ? 'rgba(255,236,220,0.5)' : 'rgba(150,165,220,0.42)');
      g.addColorStop(0.7, warm ? 'rgba(240,190,190,0.35)' : 'rgba(90,105,170,0.28)');
      g.addColorStop(1, 'rgba(240,190,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r * 1.5, r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    }
    void t;
  }
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// One lit runway: asphalt, threshold bars, centreline, edge lights, beacon.
export function drawRunway(ctx, camera, airport, t, highlight = false) {
  const rw = runwayOf(airport);
  const corners = rw.corners.map((c) => camera.project(c.x, c.y + 0.4, c.z));
  if (corners.some((p) => !p)) return;
  poly(ctx, corners, highlight ? '#3a3f4a' : '#33363e');
  // Centreline dashes
  ctx.strokeStyle = 'rgba(255,244,200,0.9)';
  for (let s = -rw.half + 40; s < rw.half - 30; s += 90) {
    const a = camera.project(airport.x + rw.dirX * s, airport.elevation + 0.6, airport.z + rw.dirZ * s);
    const b = camera.project(airport.x + rw.dirX * (s + 42), airport.elevation + 0.6, airport.z + rw.dirZ * (s + 42));
    if (!a || !b) continue;
    ctx.lineWidth = clamp(a.scale * 1.6, 1, 7);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // Threshold piano keys
  for (let k = -2; k <= 2; k++) {
    const side = k * 7.5;
    const a = camera.project(
      airport.x - rw.dirX * (rw.half - 6) + rw.dirZ * side, airport.elevation + 0.6,
      airport.z - rw.dirZ * (rw.half - 6) - rw.dirX * side);
    const b = camera.project(
      airport.x - rw.dirX * (rw.half - 46) + rw.dirZ * side, airport.elevation + 0.6,
      airport.z - rw.dirZ * (rw.half - 46) - rw.dirX * side);
    if (!a || !b) continue;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = clamp(a.scale * 2.4, 1, 9);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // Edge lights + green threshold / red far-end
  const blink = 0.65 + 0.35 * Math.sin(t * 4);
  for (let s = -rw.half; s <= rw.half; s += rw.half / 7) {
    for (const side of [-rw.width / 2 - 3, rw.width / 2 + 3]) {
      const p = camera.project(
        airport.x + rw.dirX * s + rw.dirZ * side, airport.elevation + 1.2,
        airport.z + rw.dirZ * s - rw.dirX * side);
      if (!p) continue;
      const r = clamp(p.scale * 1.5, 1.2, 5);
      ctx.fillStyle = s <= -rw.half + 1 ? '#51ff8a' : s >= rw.half - 1 ? '#ff5a5a' : `rgba(255,220,150,${blink})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Airport beacon tower
  const tower = camera.project(airport.x + 90, airport.elevation + 42, airport.z + 60);
  const towerBase = camera.project(airport.x + 90, airport.elevation, airport.z + 60);
  if (tower && towerBase) {
    ctx.strokeStyle = 'rgba(230,235,245,0.85)';
    ctx.lineWidth = clamp(tower.scale * 2, 1, 5);
    ctx.beginPath(); ctx.moveTo(towerBase.x, towerBase.y); ctx.lineTo(tower.x, tower.y); ctx.stroke();
    const flash = (t % 1.6) < 0.18;
    ctx.fillStyle = flash ? '#aef2ff' : 'rgba(120,200,255,0.35)';
    ctx.beginPath(); ctx.arc(tower.x, tower.y, clamp(tower.scale * 3, 2, 8), 0, Math.PI * 2); ctx.fill();
  }
}

export function drawTownLights(ctx, camera, airport, t) {
  for (const l of townLights(airport)) {
    const p = camera.project(l.x, l.y, l.z);
    if (!p) continue;
    const tw = 0.55 + 0.45 * Math.sin(t * 3 + l.x * 0.01);
    ctx.fillStyle = l.warm ? `rgba(255,196,110,${tw})` : `rgba(190,225,255,${tw})`;
    const r = clamp(p.scale * 1.6, 0.8, 3.4);
    ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
  }
}

// Glowing checkpoint rings; the next one pulses gold.
export function drawRings(ctx, camera, rings, t) {
  const nextIdx = rings.findIndex((r) => !r.taken);
  rings.forEach((ring, i) => {
    if (ring.taken) return;
    const p = camera.project(ring.x, ring.y, ring.z);
    if (!p) return;
    const r = ring.radius * p.scale;
    if (r < 3) return;
    const isNext = i === nextIdx;
    const pulse = isNext ? 1 + Math.sin(t * 5) * 0.05 : 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1, 0.94);
    ctx.beginPath(); ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = isNext ? 'rgba(255,205,90,0.13)' : 'rgba(120,220,255,0.08)';
    ctx.fill();
    ctx.lineWidth = clamp(r * 0.09, 2, 13);
    ctx.strokeStyle = isNext ? '#ffd24d' : 'rgba(140,225,255,0.85)';
    ctx.shadowColor = isNext ? '#ffb36b' : '#5ec8ff';
    ctx.shadowBlur = isNext ? 26 : 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.82 * pulse, 0, Math.PI * 2);
    ctx.lineWidth = clamp(r * 0.03, 1, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
    // Orbiting sparkles on the next ring
    if (isNext) {
      for (let k = 0; k < 8; k++) {
        const a = t * 2.2 + (k / 8) * Math.PI * 2;
        ctx.fillStyle = '#fff3c9';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * pulse, Math.sin(a) * r * pulse, clamp(r * 0.045, 1.5, 5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    if (r > 26 && isNext) {
      ctx.fillStyle = 'rgba(10,16,32,0.72)';
      const label = `RING ${i + 1}`;
      ctx.font = `700 ${clamp(r * 0.3, 11, 26)}px system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 16;
      ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - r - 30, w, 24, 7); ctx.fill();
      ctx.fillStyle = isNext ? '#ffd24d' : '#bfeaff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, p.x, p.y - r - 17);
    }
  });
}

// The aircraft, large in chase view, banked and pitched with the flight.
export function drawAircraft(ctx, W, H, f, t) {
  const ac = f.aircraft;
  const cx = W / 2 + clamp(-f.roll, -1, 1) * 26;
  const cy = H * 0.615 + clamp(f.pitch, -0.6, 0.6) * -46 + Math.sin(t * 2.1) * 2.5;
  const span = Math.min(W * 0.42, 540);
  const u = span / 100; // unit: wingspan = 100u
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(f.roll * 0.82);
  ctx.scale(1, 1 - Math.abs(f.pitch) * 0.16);

  const wingY = 2 * u, tipY = (ac.kind === 'glider' ? -9.5 : -7) * u;
  // Contrails / exhaust
  if (!f.onGround && f.speed > ac.maxSpeed * 0.55) {
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(side * 46 * u, tipY, side * 30 * u, 34 * u);
      grad.addColorStop(0, 'rgba(255,255,255,0.5)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(side * 47 * u, tipY);
      ctx.quadraticCurveTo(side * 42 * u, 16 * u, side * 30 * u, 36 * u);
      ctx.stroke();
    }
  }
  // Main wing (swept for jets)
  const sweep = ac.kind === 'jet' ? 9 * u : 2.5 * u;
  const wingGrad = ctx.createLinearGradient(-50 * u, 0, 50 * u, 0);
  wingGrad.addColorStop(0, shade(ac.color, 0.62));
  wingGrad.addColorStop(0.5, shade(ac.color, 1.12));
  wingGrad.addColorStop(1, shade(ac.color, 0.62));
  ctx.beginPath();
  ctx.moveTo(-50 * u, tipY);
  ctx.lineTo(-9 * u, wingY - 3.2 * u);
  ctx.lineTo(9 * u, wingY - 3.2 * u);
  ctx.lineTo(50 * u, tipY);
  ctx.lineTo(47 * u, tipY + 4.6 * u + sweep * 0.4);
  ctx.lineTo(10 * u, wingY + 4.4 * u);
  ctx.lineTo(-10 * u, wingY + 4.4 * u);
  ctx.lineTo(-47 * u, tipY + 4.6 * u + sweep * 0.4);
  ctx.closePath();
  ctx.fillStyle = wingGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,28,0.55)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Wing trim stripes + aileron lines
  ctx.fillStyle = ac.trim;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 50 * u, tipY);
    ctx.lineTo(side * 41 * u, tipY + 1.2 * u);
    ctx.lineTo(side * 40 * u, tipY + 5.4 * u);
    ctx.lineTo(side * 47 * u, tipY + 4.6 * u + sweep * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(20,16,28,0.4)';
    ctx.beginPath();
    ctx.moveTo(side * 20 * u, wingY + 3.6 * u);
    ctx.lineTo(side * 38 * u, tipY + 4.2 * u);
    ctx.stroke();
  }
  // Engines: prop discs, twin/quad nacelles, jet exhausts, floats
  const engines = ac.kind === 'twin' || ac.kind === 'jet' ? [-19, 19] : ac.kind === 'quad' ? [-32, -14, 14, 32] : [0];
  for (const ex of engines) {
    if (ac.kind === 'jet') {
      ctx.beginPath();
      ctx.ellipse(ex * u, 7.5 * u, 4.6 * u, 3.4 * u, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#2b2f3a'; ctx.fill();
      const flame = ctx.createRadialGradient(ex * u, 7.5 * u, 1, ex * u, 7.5 * u, 4.2 * u);
      flame.addColorStop(0, f.throttle > 0.05 ? '#fff3c9' : '#5a6274');
      flame.addColorStop(0.5, f.throttle > 0.05 ? '#ff9a4d' : '#3a4050');
      flame.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = flame;
      ctx.beginPath(); ctx.ellipse(ex * u, 7.5 * u, 3.6 * u, 2.6 * u, 0, 0, Math.PI * 2); ctx.fill();
    } else if (ac.kind !== 'glider') {
      // Propeller blur disc
      const spin = t * (6 + f.throttle * 40);
      ctx.beginPath();
      ctx.ellipse(ex * u, -1 * u, 10.5 * u, 10.5 * u, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(230,238,248,${0.05 + f.throttle * 0.1})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(230,238,248,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      for (let b = 0; b < 3; b++) {
        const a = spin + (b / 3) * Math.PI * 2;
        ctx.strokeStyle = 'rgba(40,36,48,0.55)';
        ctx.lineWidth = 2.2 * u;
        ctx.beginPath();
        ctx.moveTo(ex * u, -1 * u);
        ctx.lineTo(ex * u + Math.cos(a) * 10 * u, -1 * u + Math.sin(a) * 10 * u);
        ctx.stroke();
      }
      if (ex !== 0) { // nacelle
        ctx.beginPath();
        ctx.ellipse(ex * u, 3.4 * u, 3.6 * u, 5.4 * u, 0, 0, Math.PI * 2);
        ctx.fillStyle = shade(ac.color, 0.8); ctx.fill();
      }
    }
  }
  if (ac.kind === 'float') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = shade(ac.trim, 0.9);
      ctx.beginPath();
      ctx.roundRect(side * 15 * u - 2.4 * u, 12 * u, 4.8 * u, 9 * u, 2.4 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,16,28,0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(side * 13 * u, 6 * u); ctx.lineTo(side * 15 * u, 12 * u);
      ctx.moveTo(side * 19 * u, 5 * u); ctx.lineTo(side * 16 * u, 12 * u);
      ctx.stroke();
    }
  }
  // Fuselage (rear three-quarter)
  const bodyGrad = ctx.createLinearGradient(-9 * u, 0, 9 * u, 0);
  bodyGrad.addColorStop(0, shade(ac.color, 0.55));
  bodyGrad.addColorStop(0.38, shade(ac.color, 1.18));
  bodyGrad.addColorStop(0.62, shade(ac.color, 1.02));
  bodyGrad.addColorStop(1, shade(ac.color, 0.5));
  ctx.beginPath();
  ctx.moveTo(0, -13.5 * u);
  ctx.bezierCurveTo(6.5 * u, -12 * u, 8.6 * u, -4 * u, 8.2 * u, 4 * u);
  ctx.bezierCurveTo(7.8 * u, 11 * u, 4.5 * u, 15.5 * u, 0, 16.5 * u);
  ctx.bezierCurveTo(-4.5 * u, 15.5 * u, -7.8 * u, 11 * u, -8.2 * u, 4 * u);
  ctx.bezierCurveTo(-8.6 * u, -4 * u, -6.5 * u, -12 * u, 0, -13.5 * u);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,28,0.5)';
  ctx.stroke();
  // Mail stripe + roundel
  ctx.fillStyle = ac.trim;
  ctx.fillRect(-8.1 * u, 8.6 * u, 16.2 * u, 2.2 * u);
  ctx.beginPath(); ctx.arc(0, 13.4 * u, 2.6 * u, 0, Math.PI * 2);
  ctx.fillStyle = '#fff7e0'; ctx.fill();
  ctx.fillStyle = ac.trim;
  ctx.font = `900 ${3.4 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('✉', 0, 13.6 * u);
  // Canopy glass with sky reflection
  const glass = ctx.createLinearGradient(0, -13 * u, 0, -3 * u);
  glass.addColorStop(0, '#cfeaff');
  glass.addColorStop(0.55, '#4a7db8');
  glass.addColorStop(1, '#1c3350');
  ctx.beginPath();
  ctx.ellipse(0, -8.6 * u, 4.1 * u, 4.9 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(-1.6 * u, -10.4 * u, 1.7 * u, 3 * u, -0.4, 0, Math.PI * 2);
  ctx.stroke();
  // Tailplane + fin
  ctx.beginPath();
  ctx.moveTo(-17 * u, 13.8 * u); ctx.lineTo(-4 * u, 11.8 * u);
  ctx.lineTo(4 * u, 11.8 * u); ctx.lineTo(17 * u, 13.8 * u);
  ctx.lineTo(15.5 * u, 16.6 * u); ctx.lineTo(-15.5 * u, 16.6 * u);
  ctx.closePath();
  ctx.fillStyle = shade(ac.color, 0.78);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-1.9 * u, 16.2 * u);
  ctx.lineTo(-1.15 * u, 1.5 * u);
  ctx.quadraticCurveTo(0, -0.6 * u, 1.15 * u, 1.5 * u);
  ctx.lineTo(1.9 * u, 16.2 * u);
  ctx.closePath();
  ctx.fillStyle = ac.trim;
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,247,224,0.9)';
  ctx.fillRect(-0.55 * u, 3.5 * u, 1.1 * u, 11 * u);
  // Landing gear
  if (f.gear && ac.kind !== 'float') {
    ctx.strokeStyle = '#22242e';
    ctx.lineWidth = 2 * u;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 6 * u, 9 * u); ctx.lineTo(side * 8.5 * u, 16 * u);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(side * 8.5 * u, 17.4 * u, 2.5 * u, 3.4 * u, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#171922'; ctx.fill();
      ctx.beginPath();
      ctx.ellipse(side * 8.5 * u, 17.4 * u, 1.1 * u, 1.6 * u, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#9aa4b5'; ctx.fill();
    }
  }
  // Navigation lights: red left, green right, white strobe
  const strobe = (t % 1.1) < 0.07;
  for (const [x, color] of [[-50, '#ff4d5e'], [50, '#51ff8a']]) {
    ctx.beginPath(); ctx.arc(x * u, tipY + 2 * u, 1.7 * u, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = 16;
    ctx.fill(); ctx.shadowBlur = 0;
  }
  if (strobe) {
    ctx.beginPath(); ctx.arc(0, 16.8 * u, 2 * u, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 24;
    ctx.fill(); ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * k), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * k), 0, 255);
  const b = clamp(Math.round((n & 255) * k), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// Side-profile aircraft for hangar cards.
export function drawAircraftSide(ctx, x, y, w, ac, t = 0) {
  const u = w / 100;
  ctx.save();
  ctx.translate(x, y);
  // wing
  ctx.beginPath();
  ctx.moveTo(-6 * u, 2 * u); ctx.lineTo(16 * u, 12 * u); ctx.lineTo(24 * u, 12 * u); ctx.lineTo(8 * u, 0);
  ctx.closePath(); ctx.fillStyle = shade(ac.color, 0.72); ctx.fill();
  // fuselage
  const grad = ctx.createLinearGradient(0, -12 * u, 0, 10 * u);
  grad.addColorStop(0, shade(ac.color, 1.15)); grad.addColorStop(1, shade(ac.color, 0.6));
  ctx.beginPath();
  ctx.moveTo(-48 * u, 2 * u);
  ctx.quadraticCurveTo(-30 * u, -9 * u, 4 * u, -9 * u);
  ctx.quadraticCurveTo(38 * u, -8 * u, 48 * u, 0);
  ctx.quadraticCurveTo(40 * u, 7 * u, 8 * u, 8 * u);
  ctx.lineTo(-34 * u, 7 * u);
  ctx.quadraticCurveTo(-46 * u, 6 * u, -48 * u, 2 * u);
  ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,28,0.45)'; ctx.stroke();
  // tail fin + plane
  ctx.beginPath();
  ctx.moveTo(-48 * u, 2 * u); ctx.lineTo(-44 * u, -16 * u); ctx.lineTo(-34 * u, -15 * u); ctx.lineTo(-32 * u, -4 * u);
  ctx.closePath(); ctx.fillStyle = ac.trim; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-48 * u, 4 * u); ctx.lineTo(-36 * u, 10 * u); ctx.lineTo(-30 * u, 8 * u); ctx.lineTo(-38 * u, 3 * u);
  ctx.closePath(); ctx.fillStyle = shade(ac.color, 0.8); ctx.fill();
  // canopy + windows
  ctx.beginPath(); ctx.ellipse(20 * u, -6.5 * u, 9 * u, 4.4 * u, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#8fc4e8'; ctx.fill();
  ctx.fillStyle = 'rgba(220,240,255,0.9)';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.arc((-16 + i * 8) * u, -2.5 * u, 1.9 * u, 0, Math.PI * 2); ctx.fill();
  }
  // stripe + prop / jet
  ctx.fillStyle = ac.trim; ctx.fillRect(-40 * u, 3.4 * u, 80 * u, 2.4 * u);
  if (ac.kind === 'jet') {
    ctx.beginPath(); ctx.ellipse(-2 * u, 8 * u, 13 * u, 3.6 * u, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(ac.color, 0.66); ctx.fill();
  } else if (ac.kind !== 'glider') {
    const spin = t * 18;
    ctx.strokeStyle = 'rgba(40,36,48,0.65)'; ctx.lineWidth = 2.4 * u;
    for (let b = 0; b < 2; b++) {
      const a = spin + b * Math.PI;
      ctx.beginPath();
      ctx.moveTo(48 * u, 0);
      ctx.lineTo(48 * u + Math.cos(a) * 2 * u, Math.sin(a) * 15 * u);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(48 * u, 0, 2.6 * u, 0, Math.PI * 2);
    ctx.fillStyle = ac.trim; ctx.fill();
  }
  if (ac.kind === 'float') {
    ctx.fillStyle = shade(ac.trim, 0.9);
    ctx.beginPath(); ctx.roundRect(-18 * u, 13 * u, 44 * u, 5 * u, 2.5 * u); ctx.fill();
  } else {
    ctx.fillStyle = '#171922';
    for (const wx of [10, -26]) {
      ctx.beginPath(); ctx.arc(wx * u, 13 * u, 4.2 * u, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

// --- HUD ---------------------------------------------------------------------

function gauge(ctx, x, y, r, label, valueText, frac, color, ticks = 9) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#101623'; ctx.fill();
  ctx.lineWidth = 2.4; ctx.strokeStyle = '#3d4a63'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(140,200,255,0.16)'; ctx.lineWidth = 5; ctx.stroke();
  for (let i = 0; i < ticks; i++) {
    const a = Math.PI * 0.75 + (i / (ticks - 1)) * Math.PI * 1.5;
    ctx.strokeStyle = i % 2 ? '#5e708c' : '#aebfd8';
    ctx.lineWidth = i % 2 ? 1.2 : 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8));
    ctx.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(a) * (r - 10), y + Math.sin(a) * (r - 10));
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#dfe9f7'; ctx.fill();
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '700 9px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#fff3c9';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText(valueText, x, y + r * 0.52 + 13);
}

function attitudeBall(ctx, x, y, r, f) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-f.roll);
  const pitchPx = clamp(f.pitch, -0.7, 0.7) * r * 1.5;
  ctx.fillStyle = '#3f7db8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.4;
  for (const d of [-0.35, -0.18, 0.18, 0.35]) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, pitchPx + d * r * 1.5);
    ctx.lineTo(r * 0.34, pitchPx + d * r * 1.5);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = 2.4; ctx.strokeStyle = '#3d4a63'; ctx.stroke();
  // Fixed aircraft symbol
  ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.2, y); ctx.lineTo(x - r * 0.2, y + 5);
  ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.2, y + 5);
  ctx.stroke();
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '700 9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', x, y + r + 11);
}

export function drawHUD(ctx, W, H, f, rings, t, opts = {}) {
  const ac = f.aircraft;
  const hdg = headingDeg(f);
  const altAgl = Math.max(0, f.y - Math.max(terrainHeight(f.x, f.z), 0));

  // Top strip: title + the big numbers, always readable in screenshots.
  ctx.fillStyle = 'rgba(8,12,26,0.78)';
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = '#ffd24d';
  ctx.font = '900 19px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('✉ THE LAST MAIL PILOT', 16, 24);
  ctx.fillStyle = '#eaf2ff';
  ctx.font = '800 16.5px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${TOTALS.routes} ROUTES · ${TOTALS.airports} AIRPORTS · ${TOTALS.aircraft} AIRCRAFT · ${TOTALS.storms} STORMS · ${TOTALS.endings} ENDINGS`,
    W - 16, 24);

  // Compass tape
  const tapeW = Math.min(520, W * 0.44), tapeX = W / 2 - tapeW / 2, tapeY = 56;
  ctx.fillStyle = 'rgba(8,12,26,0.66)';
  ctx.beginPath(); ctx.roundRect(tapeX, tapeY, tapeW, 34, 9); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(tapeX, tapeY, tapeW, 34, 9); ctx.clip();
  const pxPerDeg = tapeW / 90;
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = W / 2 + (Math.round(hdg / 5) * 5 + d - hdg) * pxPerDeg;
    const major = deg % 30 === 0;
    const labelled = deg % 10 === 0;
    ctx.strokeStyle = major ? '#eaf2ff' : 'rgba(190,210,235,0.55)';
    ctx.lineWidth = major ? 2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, tapeY + 22); ctx.lineTo(x, tapeY + (major ? 12 : 17)); ctx.stroke();
    if (labelled) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] ?? String(deg / 10).padStart(2, '0');
      ctx.fillStyle = deg === 0 ? '#ffd24d' : '#dbe8fa';
      ctx.font = '800 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, tapeY + 9);
    }
  }
  // Destination bearing bug
  const destBearing = bearingTo(f, f.to);
  let relB = ((destBearing - hdg + 540) % 360) - 180;
  if (Math.abs(relB) < 58) {
    const x = W / 2 + relB * pxPerDeg;
    ctx.fillStyle = '#51ff8a';
    ctx.beginPath();
    ctx.moveTo(x, tapeY + 33); ctx.lineTo(x - 6, tapeY + 24); ctx.lineTo(x + 6, tapeY + 24);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.moveTo(W / 2, tapeY + 36); ctx.lineTo(W / 2 - 7, tapeY + 27); ctx.lineTo(W / 2 + 7, tapeY + 27);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(8,12,26,0.8)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 34, tapeY + 38, 68, 22, 6); ctx.fill();
  ctx.fillStyle = '#fff3c9';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, tapeY + 50);

  // Route card, top-left
  const distKm = (distanceTo(f, f.to) / 1000).toFixed(1);
  ctx.fillStyle = 'rgba(8,12,26,0.72)';
  ctx.beginPath(); ctx.roundRect(14, 56, 292, 104, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,77,0.5)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd24d';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.fillText(`ROUTE ${f.route.id + 1} / ${TOTALS.routes}  ${f.from.code} → ${f.to.code}`, 28, 76);
  ctx.fillStyle = '#eaf2ff';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(`${f.from.name} → ${f.to.name}`, 28, 98);
  ctx.fillStyle = '#aebfd8';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(`✉ ${f.route.cargo} · ${distKm} km to go`, 28, 119);
  ctx.fillText(
    f.storm ? `⛈ ${f.storm.name} · wind ${f.storm.wind} m/s` : `☀ clear skies · par ${Math.floor(f.route.par / 60)}:${String(f.route.par % 60).padStart(2, '0')}`,
    28, 140);
  // Ring pips
  rings.forEach((ring, i) => {
    ctx.beginPath(); ctx.arc(268 + 0, 70 + i * 17, 6, 0, Math.PI * 2);
    ctx.fillStyle = ring.taken ? '#51ff8a' : 'rgba(140,225,255,0.25)';
    ctx.fill();
    ctx.strokeStyle = ring.taken ? '#51ff8a' : '#8ce1ff'; ctx.lineWidth = 1.6; ctx.stroke();
  });

  // Speed + altitude tapes
  drawTape(ctx, 26, H * 0.34, 74, H * 0.3, 'SPEED', f.speed * 1.944, 'kt', 10, 20);
  drawTape(ctx, W - 100, H * 0.34, 74, H * 0.3, 'ALTITUDE', f.y * 3.281, 'ft', 100, 500);

  // Centre flight-path marker + next-ring arrow
  const next = rings.find((r) => !r.taken);
  ctx.strokeStyle = 'rgba(255,243,201,0.85)';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.46, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, H * 0.46); ctx.lineTo(W / 2 - 15, H * 0.46);
  ctx.moveTo(W / 2 + 15, H * 0.46); ctx.lineTo(W / 2 + 30, H * 0.46);
  ctx.stroke();
  if (next && !f.onGround) {
    const ang = Math.atan2(next.x - f.x, next.z - f.z) - f.heading;
    const rel = Math.atan2(Math.sin(ang), Math.cos(ang));
    const ax = W / 2 + Math.sin(rel) * 120, ay = H * 0.46 - 64 + Math.abs(rel) * 30;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rel);
    ctx.fillStyle = '#ffd24d';
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(9, 8); ctx.lineTo(0, 3); ctx.lineTo(-9, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // Warnings
  const warnings = [];
  if (f.stalled) warnings.push(['STALL — nose down, add power!', '#ff5a5a']);
  if (f.fuel < ac.fuel * 0.15 && !f.onGround) warnings.push(['LOW FUEL', '#ffb36b']);
  if (!f.onGround && altAgl < 45 && f.vy < -6) warnings.push(['SINK RATE — pull up!', '#ff5a5a']);
  if (!f.gear && !f.onGround && altAgl < 160) warnings.push(['GEAR UP — press G to land', '#ffd24d']);
  warnings.slice(0, 2).forEach(([text, color], i) => {
    if ((t * 2 + i) % 1 < 0.72) {
      ctx.font = '900 21px system-ui, sans-serif';
      const w = ctx.measureText(text).width + 36;
      ctx.fillStyle = 'rgba(40,8,14,0.78)';
      ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 128 + i * 40, w, 34, 9); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.fillStyle = color; ctx.textAlign = 'center';
      ctx.fillText(text, W / 2, 146 + i * 40);
    }
  });

  drawInstrumentPanel(ctx, W, H, f, t);
  drawMinimap(ctx, W, H, f, rings);
  if (opts.message !== false && f.message) {
    ctx.font = '700 15px system-ui, sans-serif';
    const w = ctx.measureText(f.message).width + 34;
    ctx.fillStyle = 'rgba(8,12,26,0.74)';
    ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, H - 158, w, 30, 9); ctx.fill();
    ctx.fillStyle = '#eaf2ff'; ctx.textAlign = 'center';
    ctx.fillText(f.message, W / 2, H - 142);
  }
}

function drawTape(ctx, x, y, w, h, label, value, unit, step, majorStep) {
  ctx.fillStyle = 'rgba(8,12,26,0.62)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  const pxPerUnit = h / (majorStep * 3.2);
  const base = Math.floor(value / majorStep) * majorStep;
  for (let v = base - majorStep * 2; v <= base + majorStep * 2; v += step) {
    if (v < 0) continue;
    const yy = y + h / 2 - (v - value) * pxPerUnit;
    if (yy < y - 6 || yy > y + h + 6) continue;
    const major = v % majorStep === 0;
    ctx.strokeStyle = major ? '#eaf2ff' : 'rgba(190,210,235,0.5)';
    ctx.lineWidth = major ? 2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x + w - (major ? 18 : 11), yy); ctx.lineTo(x + w - 4, yy); ctx.stroke();
    if (major) {
      ctx.fillStyle = '#dbe8fa';
      ctx.font = '700 11.5px system-ui, sans-serif';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(String(v), x + w - 22, yy);
    }
  }
  ctx.restore();
  // Value box
  ctx.fillStyle = '#0d1526';
  ctx.beginPath(); ctx.roundRect(x + 3, y + h / 2 - 17, w - 6, 34, 7); ctx.fill();
  ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = '#fff3c9';
  ctx.font = '900 17px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(value)}`, x + w / 2, y + h / 2 - 3);
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.fillText(`${label} ${unit}`, x + w / 2, y + h / 2 + 11);
}

function drawInstrumentPanel(ctx, W, H, f, t) {
  const ac = f.aircraft;
  const panelH = 122, panelY = H - panelH;
  const grad = ctx.createLinearGradient(0, panelY, 0, H);
  grad.addColorStop(0, 'rgba(16,22,38,0.94)');
  grad.addColorStop(1, 'rgba(7,10,20,0.97)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, panelY, W, panelH);
  ctx.fillStyle = '#ffd24d';
  ctx.fillRect(0, panelY, W, 2.5);
  // Rivets
  ctx.fillStyle = 'rgba(174,191,216,0.5)';
  for (let x = 18; x < W; x += 64) {
    ctx.beginPath(); ctx.arc(x, panelY + 11, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  const cy = panelY + 62, r = 40;
  const startX = W / 2 - 252;
  attitudeBall(ctx, startX, cy - 4, r, f);
  gauge(ctx, startX + 104, cy - 4, r, 'AIRSPEED kt', String(Math.round(f.speed * 1.944)),
    f.speed / (ac.maxSpeed * 1.25), '#8ce1ff');
  gauge(ctx, startX + 208, cy - 4, r, 'ALTITUDE ft', String(Math.round(f.y * 3.281)),
    (f.y % 1000) / 1000, '#b8e986');
  gauge(ctx, startX + 312, cy - 4, r, 'VERT SPEED', `${f.vy >= 0 ? '+' : ''}${f.vy.toFixed(1)}`,
    0.5 + clamp(f.vy, -18, 18) / 36, '#ffb36b');
  gauge(ctx, startX + 416, cy - 4, r, 'FUEL', `${Math.round((f.fuel / ac.fuel) * 100)}%`,
    f.fuel / ac.fuel, f.fuel < ac.fuel * 0.15 ? '#ff5a5a' : '#ffd24d');
  gauge(ctx, startX + 520, cy - 4, r, 'HEADING', `${String(Math.round(headingDeg(f))).padStart(3, '0')}°`,
    headingDeg(f) / 360, '#c9a8ff', 13);

  // Throttle quadrant, left of panel
  const qx = 42, qy = panelY + 24, qh = 76;
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('THROTTLE', qx + 16, qy - 8);
  ctx.fillStyle = '#101623';
  ctx.beginPath(); ctx.roundRect(qx, qy, 32, qh, 8); ctx.fill();
  ctx.strokeStyle = '#3d4a63'; ctx.lineWidth = 2; ctx.stroke();
  const fillH = qh * f.throttle;
  const tgrad = ctx.createLinearGradient(0, qy + qh, 0, qy);
  tgrad.addColorStop(0, '#51c878'); tgrad.addColorStop(0.7, '#ffd24d'); tgrad.addColorStop(1, '#ff5a5a');
  ctx.fillStyle = tgrad;
  ctx.beginPath(); ctx.roundRect(qx + 4, qy + qh - fillH, 24, fillH, 5); ctx.fill();
  ctx.fillStyle = '#fff3c9';
  ctx.font = '900 14px system-ui, sans-serif';
  ctx.fillText(`${Math.round(f.throttle * 100)}%`, qx + 16, qy + qh + 15);

  // Aircraft name + state lamps, right of panel
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eaf2ff';
  ctx.font = '900 16px system-ui, sans-serif';
  ctx.fillText(ac.name, W - 300, panelY + 34);
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '600 12.5px system-ui, sans-serif';
  ctx.fillText(`${REGIONS[f.to.region].name} · hull ${Math.round(f.hull)}% · ${Math.floor(f.time / 60)}:${String(Math.floor(f.time % 60)).padStart(2, '0')}`, W - 300, panelY + 54);
  const lamps = [
    ['GEAR', f.gear, '#51ff8a'], ['FLAPS', f.flaps, '#8ce1ff'],
    ['BRAKE', f.brakes, '#ffb36b'], ['STALL', f.stalled && (t * 3) % 1 < 0.6, '#ff5a5a'],
  ];
  lamps.forEach(([label, on, color], i) => {
    const lx = W - 300 + i * 74, ly = panelY + 76;
    ctx.fillStyle = on ? color : 'rgba(70,84,110,0.5)';
    ctx.beginPath(); ctx.roundRect(lx, ly, 64, 24, 6); ctx.fill();
    ctx.fillStyle = on ? '#0d1526' : '#8fa5c4';
    ctx.font = '900 11.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, lx + 32, ly + 13);
  });
  // Controls reminder, far left bottom
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(174,191,216,0.85)';
  ctx.font = '600 11.5px system-ui, sans-serif';
  ctx.fillText('W/S pitch · A/D bank', 100, panelY + 40);
  ctx.fillText('Shift/Ctrl throttle', 100, panelY + 57);
  ctx.fillText('F flaps · G gear · Space brake', 100, panelY + 74);
  ctx.fillText('P pause · drag steers · wheel throttle', 100, panelY + 91);
}

function drawMinimap(ctx, W, H, f, rings) {
  const r = 74, cx = W - r - 22, cy = H - 122 - r - 18;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8,16,30,0.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,225,255,0.55)'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); ctx.clip();
  const range = 3600; // metres across the scope
  const toMap = (x, z) => {
    const dx = x - f.x, dz = z - f.z;
    const cos = Math.cos(-f.heading), sin = Math.sin(-f.heading);
    const rx = dx * cos - dz * sin, rz = dx * sin + dz * cos;
    return [cx + (rx / range) * r, cy - (rz / range) * r];
  };
  // Range rings + sweep
  ctx.strokeStyle = 'rgba(120,200,255,0.22)';
  for (const rr of [r * 0.36, r * 0.68]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
  }
  const [ox, oy] = toMap(f.from.x, f.from.z);
  const [dx2, dy2] = toMap(f.to.x, f.to.z);
  ctx.strokeStyle = 'rgba(255,210,77,0.65)'; ctx.lineWidth = 1.8; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(dx2, dy2); ctx.stroke(); ctx.setLineDash([]);
  for (const a of AIRPORTS) {
    const [x, y] = toMap(a.x, a.z);
    if (Math.hypot(x - cx, y - cy) > r) continue;
    ctx.fillStyle = a.id === f.to.id ? '#51ff8a' : a.id === f.from.id ? '#ffd24d' : 'rgba(190,220,255,0.8)';
    ctx.beginPath(); ctx.arc(x, y, a.id === f.to.id ? 4.4 : 2.6, 0, Math.PI * 2); ctx.fill();
  }
  for (const ring of rings) {
    if (ring.taken) continue;
    const [x, y] = toMap(ring.x, ring.z);
    if (Math.hypot(x - cx, y - cy) > r) continue;
    ctx.strokeStyle = '#ffd24d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 4.6, 0, Math.PI * 2); ctx.stroke();
  }
  // Own ship triangle pointing up (heading-up scope)
  ctx.fillStyle = '#fff3c9';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 9); ctx.lineTo(cx - 6, cy + 7); ctx.lineTo(cx + 6, cy + 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#8fa5c4';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('48 AIRPORTS', cx, cy + r + 13);
}

// Rain streaks + storm vignette.
export function drawWeather(ctx, W, H, f, t, flash = 0) {
  if (f.storm && f.storm.rain > 0.15) {
    ctx.strokeStyle = `rgba(190,220,255,${0.12 + f.storm.rain * 0.3})`;
    ctx.lineWidth = 1.4;
    const slant = f.windX * 1.6;
    ctx.beginPath();
    for (let i = 0; i < 170 * f.storm.rain; i++) {
      const x = ((i * 137.5 + t * (300 + slant * 8)) % (W + 120)) - 60;
      const y = ((i * 89.3 + t * 880) % (H + 60)) - 30;
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant * 1.4, y + 17);
    }
    ctx.stroke();
  }
  if (flash > 0) {
    ctx.fillStyle = `rgba(230,238,255,${flash * 0.55})`;
    ctx.fillRect(0, 0, W, H);
  }
  // Soft vignette for depth
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(4,6,16,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

// Full flight frame.
export function drawFlightScene(ctx, W, H, f, rings, clouds, t, opts = {}) {
  drawSky(ctx, W, H, f, t);
  const camera = makeCamera(f, W, H);
  drawTerrain(ctx, W, H, f, camera, t);
  // Nearby runways + town lights (destination highlighted)
  for (const a of AIRPORTS) {
    const d = Math.hypot(a.x - f.x, a.z - f.z);
    if (d > 6500) continue;
    drawRunway(ctx, camera, a, t, a.id === f.to.id);
    if (d < 4200) drawTownLights(ctx, camera, a, t);
  }
  drawRings(ctx, camera, rings, t);
  drawClouds(ctx, W, H, f, camera, clouds, t);
  drawAircraft(ctx, W, H, f, t);
  drawWeather(ctx, W, H, f, t, opts.flash || 0);
  if (opts.hud !== false) drawHUD(ctx, W, H, f, rings, t, opts);
  return camera;
}

export { lerp };
