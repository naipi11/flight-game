// world.js — the archipelago itself: deterministic terrain height, biome
// colour, airport flattening and runway geometry. Pure functions, no DOM,
// so the logic test can fly over the same world the renderer draws.
import { AIRPORTS, REGIONS } from './data.js';

export const WORLD = { width: 13300, depth: 10000, seaLevel: 0 };

// Smooth value noise from layered sines — cheap, deterministic, no tables.
function ridge(x, z, a, b, c) {
  return Math.sin(x * a + Math.cos(z * b) * 2.1) * Math.cos(z * c + Math.sin(x * b) * 1.7);
}

export function rawHeight(x, z) {
  let h = 0;
  h += ridge(x, z, 0.00042, 0.00031, 0.00038) * 150;
  h += ridge(x + 4000, z - 2500, 0.0011, 0.0009, 0.0013) * 74;
  h += ridge(x - 1800, z + 3200, 0.0028, 0.0023, 0.0031) * 30;
  h += ridge(x + 900, z + 700, 0.0075, 0.0061, 0.0082) * 8;
  // Island falloff toward the world edges so the map reads as an archipelago.
  const ex = Math.min(x, WORLD.width - x) / 2600;
  const ez = Math.min(z, WORLD.depth - z) / 2200;
  const edge = Math.max(0, Math.min(1, Math.min(ex, ez)));
  return h * (0.25 + 0.75 * edge) - 26 * (1 - edge);
}

// Airports sit on flattened pads; blend terrain to pad elevation nearby.
export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  for (const a of AIRPORTS) {
    const dx = x - a.x, dz = z - a.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 900 * 900) continue;
    const d = Math.sqrt(d2);
    if (d < 460) {
      const t = d <= 300 ? 0 : (d - 300) / 160;
      const s = t * t * (3 - 2 * t);
      h = a.elevation * (1 - s) + h * s;
    }
  }
  return h;
}

export function regionAt(x, z) {
  const row = Math.max(0, Math.min(5, Math.floor(z / (WORLD.depth / 6))));
  return REGIONS[row];
}

function mix(c1, c2, t) {
  const p = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const a = p(c1), b = p(c2);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

// Colour of a terrain quad by height, slope and the region it lies in.
export function terrainColor(x, z, h, slope, sun = 0.75) {
  const region = regionAt(x, z);
  let base;
  if (h < 2) base = mix('#c9b183', region.land, 0.25);            // beach
  else if (h < 55) base = mix(region.land, '#4a7d3a', region.biome === 'desert' ? 0.05 : 0.45);
  else if (h < 130) base = mix(region.land, '#6e5a44', 0.55);     // high ground
  else if (h < 210) base = mix('#7d7468', '#a89a86', 0.5);        // rock
  else base = '#eef3f7';                                          // snowcap
  if (region.biome === 'snow' && h >= 2) base = mix(base, '#e8f0f6', 0.72);
  if (region.biome === 'night' && h >= 2) base = mix(base, '#1c2a44', 0.55);
  if (slope > 0.55 && h >= 2) base = mix(base, '#5e5248', 0.6);
  const shade = Math.max(0.42, Math.min(1.18, sun));
  const m = base.match(/\d+/g).map(Number);
  return `rgb(${m.map((v) => Math.min(255, Math.round(v * shade))).join(',')})`;
}

export function seaColor(x, z, t, night = false) {
  const sparkle = 0.5 + 0.5 * Math.sin(x * 0.021 + z * 0.017 + t * 1.6);
  if (night) return mix('#0a2444', '#17456e', sparkle * 0.5);
  return mix('#175d7d', '#227b9c', 0.3 + sparkle * 0.28);
}

// Runway strip geometry for an airport: centreline endpoints + corners.
export function runwayOf(airport) {
  const rad = (airport.runwayHeading * Math.PI) / 180;
  const dirX = Math.sin(rad), dirZ = Math.cos(rad);
  const half = airport.runwayLength / 2;
  const width = 46;
  const px = dirZ, pz = -dirX;
  const c = (along, side) => ({
    x: airport.x + dirX * along + px * side,
    z: airport.z + dirZ * along + pz * side,
    y: airport.elevation,
  });
  return {
    airport, dirX, dirZ, heading: airport.runwayHeading, half, width,
    threshold: c(-half, 0), farEnd: c(half, 0),
    corners: [c(-half, -width / 2), c(-half, width / 2), c(half, width / 2), c(half, -width / 2)],
  };
}

// Where is (x,z) relative to a runway? along/lateral in metres.
export function runwayFrame(runway, x, z) {
  const dx = x - runway.airport.x, dz = z - runway.airport.z;
  const along = dx * runway.dirX + dz * runway.dirZ;
  const lateral = dx * runway.dirZ - dz * runway.dirX;
  return {
    along, lateral,
    onStrip: Math.abs(along) <= runway.half && Math.abs(lateral) <= runway.width / 2,
    nearStrip: Math.abs(along) <= runway.half + 90 && Math.abs(lateral) <= runway.width,
  };
}

// Checkpoint rings strung along the great arc from origin to destination.
export function ringsForRoute(route, from, to) {
  const rings = [];
  for (let i = 0; i < route.rings; i++) {
    const t = (i + 1) / (route.rings + 1);
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const ground = Math.max(terrainHeight(x, z), 0);
    rings.push({
      x, z,
      y: Math.max(from.elevation, to.elevation) + 150 + Math.sin(t * Math.PI) * 190 + ground * 0.35,
      radius: 42, taken: false,
    });
  }
  return rings;
}

// Clouds: a fixed field of puffs the renderer projects; recycled by main.
export function makeClouds(count, seed = 7) {
  const clouds = [];
  let s = seed * 7919;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = 0; i < count; i++) {
    clouds.push({
      x: rnd() * WORLD.width, z: rnd() * WORLD.depth,
      y: 540 + rnd() * 540, scale: 140 + rnd() * 280, puffs: 4 + Math.floor(rnd() * 4),
      seed: rnd() * 100,
    });
  }
  return clouds;
}

// City / harbour lights sprinkled near airports for dusk and night flying.
const townLightCache = new Map();
export function townLights(airport, count = 46) {
  if (townLightCache.has(airport.id)) return townLightCache.get(airport.id);
  const lights = [];
  let s = (airport.id + 3) * 104729;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = 0; i < count; i++) {
    const ang = rnd() * Math.PI * 2, dist = 260 + rnd() * 620;
    const x = airport.x + Math.cos(ang) * dist;
    const z = airport.z + Math.sin(ang) * dist;
    lights.push({ x, z, y: Math.max(terrainHeight(x, z), 1) + 3, warm: rnd() > 0.3 });
  }
  townLightCache.set(airport.id, lights);
  return lights;
}
