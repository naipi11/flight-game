// physics.js — the flight model. Pure state + step function (no DOM), so
// the headless logic test flies takeoffs, stalls, landings and crashes
// through exactly the code the game runs.
//
// Conventions: x east, z north, y up (metres). heading 0 = north, clockwise.
// pitch > 0 = nose up. roll > 0 = banked right. speed = airspeed m/s.
import { terrainHeight, runwayOf, runwayFrame } from './world.js';

const G = 9.81;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createFlight({ aircraft, from, to, route, storm = null, airborne = false }) {
  const runway = runwayOf(from);
  const heading = airborne
    ? Math.atan2(to.x - from.x, to.z - from.z)
    : (from.runwayHeading * Math.PI) / 180;
  return {
    aircraft, from, to, route, storm,
    x: airborne ? from.x + Math.sin(heading) * 700 : runway.threshold.x + runway.dirX * 60,
    z: airborne ? from.z + Math.cos(heading) * 700 : runway.threshold.z + runway.dirZ * 60,
    y: airborne ? Math.max(from.elevation, to.elevation) + 260 : from.elevation + 2,
    heading, pitch: 0, roll: 0,
    speed: airborne ? aircraft.maxSpeed * 0.72 : 0,
    vy: 0, throttle: airborne ? 0.72 : 0,
    fuel: aircraft.fuel, hull: aircraft.hull,
    flaps: false, gear: true, brakes: false,
    onGround: !airborne, airborneOnce: airborne, stalled: false,
    time: 0, distanceFlown: 0, maxAltitude: 0, maxSpeedSeen: 0,
    ringsTaken: 0, outcome: null, landingQuality: null, touchdownSink: 0,
    windX: storm ? Math.sin((storm.windDir * Math.PI) / 180) * storm.wind : 0,
    windZ: storm ? Math.cos((storm.windDir * Math.PI) / 180) * storm.wind : 0,
    gustPhase: Math.random() * 100,
    message: airborne ? 'Airborne — follow the rings' : 'Throttle up (Shift), then pull up (W) past rotate speed',
  };
}

// input: { pitch: -1..1 (1 = climb), roll: -1..1, throttleDelta, flaps, gear, brakes }
export function stepFlight(f, input, dt) {
  if (f.outcome) return f;
  dt = clamp(dt, 0, 0.05);
  f.time += dt;
  const ac = f.aircraft;
  f.flaps = !!input.flaps;
  f.gear = input.gear !== false;
  f.brakes = !!input.brakes;
  f.throttle = clamp(f.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  if (f.fuel <= 0) { f.fuel = 0; f.throttle = 0; f.message = 'Fuel exhausted — glide her in!'; }

  const stallSpeed = ac.stall * (f.flaps ? 0.82 : 1) * (1 + Math.abs(f.roll) * 0.25);
  const liftRatio = clamp(f.speed / Math.max(stallSpeed, 1), 0, 1.6);
  f.stalled = !f.onGround && f.speed < stallSpeed && f.y > terrainHeight(f.x, f.z) + 6;

  // --- attitude -----------------------------------------------------------
  const authority = clamp(f.speed / (ac.stall * 1.6), 0.15, 1);
  if (f.onGround) {
    f.roll += (0 - f.roll) * Math.min(1, dt * 6);
    const rotateSpeed = stallSpeed * 1.12;
    if (input.pitch > 0 && f.speed > rotateSpeed) {
      f.pitch = clamp(f.pitch + input.pitch * 0.45 * dt, -0.05, 0.34);
    } else {
      f.pitch += (0 - f.pitch) * Math.min(1, dt * 5);
    }
    // Nose-wheel steering at taxi speed, rudder as speed builds.
    f.heading += (input.roll || 0) * clamp(f.speed / 40, 0, 0.5) * dt * 0.9;
  } else {
    const pitchRate = 0.62 * authority * (f.stalled ? 0.35 : 1);
    f.pitch = clamp(f.pitch + (input.pitch || 0) * pitchRate * dt, -0.72, 0.55);
    if (!input.pitch) f.pitch += (0.02 - f.pitch) * Math.min(1, dt * 0.3); // gentle trim
    if (f.stalled) f.pitch = clamp(f.pitch - 0.5 * dt, -0.72, 0.55); // nose drops
    const targetRoll = (input.roll || 0) * 1.05;
    f.roll += (targetRoll - f.roll) * Math.min(1, dt * 3.2 * authority + dt * 0.4);
    // Coordinated turn: bank turns the aircraft, faster at low speed.
    f.heading += Math.tan(clamp(f.roll, -1.2, 1.2)) * G / Math.max(f.speed, 18) * dt * (ac.turn / 0.7);
    f.heading = wrapAngle(f.heading);
  }

  // --- speed: thrust, drag, gravity along the flight path -----------------
  const thrust = f.throttle * (ac.maxSpeed * 0.16 + 6) * (f.fuel > 0 ? 1 : 0);
  const dragK = 0.16 / ac.maxSpeed + (f.flaps ? 0.0016 : 0) + (f.gear && !f.onGround ? 0.0009 : 0);
  let accel = thrust - dragK * f.speed * f.speed - Math.sin(f.pitch) * G * (f.onGround ? 0 : 1);
  if (f.onGround) {
    accel -= 0.55;                                   // rolling resistance
    if (f.brakes) accel -= 5.5;
    if (f.throttle < 0.05 && f.speed < 2) accel = Math.min(accel, 0);
  }
  f.speed = clamp(f.speed + accel * dt, 0, ac.maxSpeed * 1.45);
  f.maxSpeedSeen = Math.max(f.maxSpeedSeen, f.speed);
  if (f.fuel > 0) f.fuel = Math.max(0, f.fuel - ac.burn * (0.25 + f.throttle) * dt);

  // --- vertical motion ------------------------------------------------------
  const ground = Math.max(terrainHeight(f.x, f.z), 0);
  if (f.onGround) {
    f.y = ground + 2;
    f.vy = 0;
    if (f.pitch > 0.09 && f.speed > stallSpeed * 1.08) {
      f.onGround = false;
      f.airborneOnce = true;
      f.y += 2.5;
      f.vy = Math.sin(f.pitch) * f.speed * 0.7;
      f.message = 'Airborne! Gear up (G), follow the glowing rings';
    }
  } else {
    const climb = Math.sin(f.pitch) * f.speed;
    const sink = f.stalled ? (stallSpeed - f.speed) * 0.55 + 4.5 : Math.max(0, (1 - liftRatio) * 6);
    const targetVy = clamp(climb - sink, -42, ac.climb * 2.6);
    f.vy += (targetVy - f.vy) * Math.min(1, dt * 2.4);
    f.y += f.vy * dt;
  }

  // --- horizontal motion + wind ---------------------------------------------
  const gust = f.storm ? Math.sin(f.time * 2.1 + f.gustPhase) * f.storm.gust * 2.2 : 0;
  const vx = Math.sin(f.heading) * f.speed * Math.cos(f.pitch) + (f.onGround ? 0 : f.windX + gust);
  const vz = Math.cos(f.heading) * f.speed * Math.cos(f.pitch) + (f.onGround ? 0 : f.windZ + gust * 0.6);
  f.x += vx * dt;
  f.z += vz * dt;
  f.distanceFlown += Math.hypot(vx, vz) * dt;
  f.maxAltitude = Math.max(f.maxAltitude, f.y);
  if (f.storm && !f.onGround) {
    f.roll += Math.sin(f.time * 3.7 + f.gustPhase) * f.storm.gust * 0.05 * dt * 10;
    f.y += Math.sin(f.time * 5.3 + f.gustPhase) * f.storm.gust * dt * 2.4;
  }

  // --- ground contact ---------------------------------------------------------
  const groundNow = Math.max(terrainHeight(f.x, f.z), 0);
  const water = terrainHeight(f.x, f.z) < 0.5;
  if (!f.onGround && f.y <= groundNow + 2 && f.vy <= 0.5) {
    f.y = groundNow + 2;
    land(f, groundNow, water);
  }
  if (f.onGround && f.airborneOnce && f.speed < 3 && f.throttle < 0.1) {
    finishOnGround(f);
  }
  return f;
}

function land(f, ground, water) {
  const destRunway = runwayOf(f.to);
  const originRunway = runwayOf(f.from);
  const atDest = runwayFrame(destRunway, f.x, f.z);
  const atOrigin = runwayFrame(originRunway, f.x, f.z);
  f.touchdownSink = Math.abs(Math.min(f.vy, 0));
  const sink = f.touchdownSink;
  const bank = Math.abs(f.roll);
  const seaplane = f.aircraft.kind === 'float';

  if (water && !seaplane) return crash(f, 'Ditched in the sea — the mail is soggy, the pilot is fine.');
  if (sink > 9 || bank > 0.85 || f.speed > f.aircraft.maxSpeed * 1.05) {
    return crash(f, sink > 9 ? 'Came down far too hard. The post office winces.' : 'Touched down sideways. That is not how runways work.');
  }
  if (!f.gear && !seaplane) {
    f.hull -= 45;
    if (f.hull <= 0) return crash(f, 'Belly landing tore the hull open.');
    f.message = 'Belly landing! Gear (G) next time.';
  }
  f.onGround = true;
  f.vy = 0;
  f.pitch = Math.max(f.pitch, 0);
  f.landingQuality = sink < 1 ? 'greased' : sink < 2.6 ? 'smooth' : sink < 5 ? 'firm' : 'rough';
  f.hull -= Math.max(0, (sink - 3) * 6);
  if (f.hull <= 0) return crash(f, 'The airframe gave up on touchdown.');
  if (atDest.onStrip) f.message = 'Touchdown at destination — brake (Space) to a stop';
  else if (atOrigin.onStrip && f.time > 20) f.message = 'Back at the origin strip. The mail is undelivered.';
  else if (water && seaplane) f.message = 'Water landing — taxi to shore or take off again';
  else f.message = 'Off-strip landing. Taxi carefully, or take off and try the runway.';
  f.landedAtDest = atDest.onStrip;
  f.landedAtOrigin = atOrigin.onStrip;
}

function finishOnGround(f) {
  const destRunway = runwayOf(f.to);
  const atDest = runwayFrame(destRunway, f.x, f.z);
  if (atDest.nearStrip && f.airborneOnce) {
    f.outcome = 'delivered';
  } else if (f.landedAtOrigin) {
    f.outcome = 'returned';
  } else {
    f.outcome = 'stranded';
  }
}

function crash(f, why) {
  f.outcome = 'crashed';
  f.crashReason = why;
  f.hull = Math.max(0, f.hull - 60);
  f.speed = 0;
  f.onGround = true;
}

// Did the aircraft pass through a ring this step? (3D distance to centre)
export function ringHit(f, ring) {
  if (ring.taken) return false;
  const d = Math.hypot(f.x - ring.x, f.y - ring.y, f.z - ring.z);
  if (d <= ring.radius) { ring.taken = true; f.ringsTaken++; return true; }
  return false;
}

// Star rating + score for a delivered route.
export function scoreFlight(f, route) {
  const ringFrac = route.rings ? f.ringsTaken / route.rings : 1;
  const timeFrac = clamp(route.par / Math.max(f.time, 1), 0, 1.4);
  const fuelFrac = f.fuel / f.aircraft.fuel;
  const landingBonus = { greased: 1, smooth: 0.85, firm: 0.55, rough: 0.3 }[f.landingQuality] ?? 0.4;
  const total = ringFrac * 0.42 + Math.min(timeFrac, 1) * 0.2 + fuelFrac * 0.13 + landingBonus * 0.25;
  const stars = f.outcome !== 'delivered' ? 0 : total >= 0.72 ? 3 : total >= 0.48 ? 2 : 1;
  return {
    stars,
    points: Math.round(total * 1000) + f.ringsTaken * 120,
    ringFrac, timeFrac, fuelFrac, landingBonus,
  };
}

export function headingDeg(f) {
  return ((f.heading * 180) / Math.PI + 360) % 360;
}
export function distanceTo(f, airport) {
  return Math.hypot(f.x - airport.x, f.z - airport.z);
}
export function bearingTo(f, airport) {
  const b = (Math.atan2(airport.x - f.x, airport.z - f.z) * 180) / Math.PI;
  return ((b % 360) + 360) % 360;
}
