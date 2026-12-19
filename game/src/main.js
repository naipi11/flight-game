// main.js — The Last Mail Pilot: screens, input, flight loop, save game.
// Fly 288 mail routes to 48 airports in 12 aircraft through 36 named
// storms toward 8 endings. Modes: Campaign Routes, Daily Sortie,
// Free Flight, and the Hangar & Atlas. All art and sound are code.
import {
  REGIONS, AIRPORTS, AIRCRAFT, STORMS, ROUTES, ENDINGS, ACHIEVEMENTS, TOTALS,
  routeById, dailyRoute,
} from './data.js';
import { makeClouds, ringsForRoute, runwayOf, terrainHeight } from './world.js';
import { createFlight, stepFlight, ringHit, scoreFlight, headingDeg } from './physics.js';
import { drawFlightScene, drawAircraftSide } from './render.js';
import { initAudio, engineSound, silenceEngine, sfx, titleMusic, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const ui = document.getElementById('ui');
const statusEl = document.getElementById('status');
let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// --- save game ---------------------------------------------------------------
const SAVE_KEY = 'last-mail-pilot-v1';
const freshSave = () => ({
  stars: {}, done: [], visited: [], smooth: 0, crashes: 0, rings: 0,
  daily: [], achievements: [], endings: [], aircraft: 'moth', muted: false,
  smoothStreak: 0, cleanStreak: 0, points: 0,
});
let save = freshSave();
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) save = { ...freshSave(), ...JSON.parse(raw) };
} catch { /* private mode: play unsaved */ }
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ }
}
setMuted(!!save.muted);

export function stats() {
  const doneRoutes = save.done.map((id) => ROUTES[id]).filter(Boolean);
  return {
    routesDone: save.done.length,
    stars: Object.values(save.stars).reduce((a, b) => a + b, 0),
    airportsVisited: save.visited.length,
    stormDone: doneRoutes.filter((r) => r.storm >= 0).length,
    smoothLandings: save.smooth,
    aircraftUnlocked: AIRCRAFT.filter((a) => totalStars() >= a.unlockStars).length,
  };
}
function totalStars() { return Object.values(save.stars).reduce((a, b) => a + b, 0); }
function aircraftById(id) { return AIRCRAFT.find((a) => a.id === id) || AIRCRAFT[0]; }
function isUnlocked(ac) { return totalStars() >= ac.unlockStars; }

// --- app state -----------------------------------------------------------------
const clouds = makeClouds(90);
let screen = 'title';
let flight = null, rings = [], flightMode = 'campaign';
let selectedRoute = ROUTES[0];
let routeFilter = 'all';
let paused = false, outcomeTimer = 0, flash = 0, stallBeepAt = 0;
let stopMusic = null;
const keys = new Set();
const mouseSteer = { active: false, pitch: 0, roll: 0 };

// Attract-mode flight behind the menus: a slow sunset circuit.
function attractFlight() {
  const route = ROUTES.find((r) => r.from === 0 && r.to === 7) || ROUTES[0];
  const f = createFlight({
    aircraft: aircraftById('kestrel'), from: AIRPORTS[route.from],
    to: AIRPORTS[route.to], route, airborne: true,
  });
  f.y = 430; f.speed = 58; f.throttle = 0.66; f.roll = -0.22;
  f.message = '';
  return { f, rings: ringsForRoute(route, AIRPORTS[route.from], AIRPORTS[route.to]) };
}
let backdrop = attractFlight();

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const starsHtml = (n) => '★★★'.slice(0, n) + `<span class="off">${'★★★'.slice(0, 3 - n)}</span>`;
const countsHtml = () => `<div class="counts">
  <div class="count"><b>${TOTALS.routes}</b><span>Mail routes</span></div>
  <div class="count"><b>${TOTALS.airports}</b><span>Airports</span></div>
  <div class="count"><b>${TOTALS.aircraft}</b><span>Aircraft</span></div>
  <div class="count"><b>${TOTALS.storms}</b><span>Named storms</span></div>
  <div class="count"><b>${TOTALS.endings}</b><span>Endings</span></div>
  <div class="count"><b>${TOTALS.stars}</b><span>Stars to earn</span></div>
</div>`;
const controlsHtml = `<p class="controls-line">
  <b>W</b>/<b>S</b> or <b>↑</b>/<b>↓</b> pitch · <b>A</b>/<b>D</b> or <b>←</b>/<b>→</b> bank &amp; turn ·
  <b>Shift</b>/<b>Ctrl</b> throttle · <b>F</b> flaps · <b>G</b> gear · <b>Space</b> brake ·
  <b>P</b> pause · <b>R</b> restart · <b>M</b> mute · mouse drag steers, wheel is throttle</p>`;

function toast(text, ms = 3400) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  ui.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// --- screens -------------------------------------------------------------------
function showTitle() {
  screen = 'title'; flight = null; paused = false;
  silenceEngine();
  const s = stats();
  const daily = dailyRoute();
  ui.innerHTML = `<div class="screen"><div class="wrap">
    <div class="kicker">✉ The old mail routes are closing. One pilot still flies them.</div>
    <h1 class="title">The Last Mail Pilot</h1>
    <p class="subtitle">Fly ${TOTALS.routes} routes to ${TOTALS.airports} airports in ${TOTALS.aircraft} aircraft
      through ${TOTALS.storms} named storms — toward ${TOTALS.endings} endings.</p>
    ${countsHtml()}
    <div class="modes">
      <button class="mode" id="btn-campaign"><div class="icon">🗺️</div><h2>Campaign Routes</h2>
        <p>All ${TOTALS.routes} mail routes across ${TOTALS.regions} regions. Take off, thread the rings, land the post.</p>
        <span class="tag">${s.routesDone}/${TOTALS.routes} FLOWN · ★ ${s.stars}/${TOTALS.stars}</span></button>
      <button class="mode" id="btn-daily"><div class="icon">🌅</div><h2>Daily Sortie</h2>
        <p>Today: ${AIRPORTS[daily.from].name} → ${AIRPORTS[daily.to].name}, carrying ${daily.cargo}.</p>
        <span class="tag">ROUTE ${daily.id + 1} · ${daily.storm >= 0 ? '⛈ ' + STORMS[daily.storm].name : 'CLEAR SKIES'}</span></button>
      <button class="mode" id="btn-free"><div class="icon">🛩️</div><h2>Free Flight</h2>
        <p>Pick any of the ${TOTALS.airports} airports, any unlocked aircraft, calm or storm. No mail, no par.</p>
        <span class="tag">${s.airportsVisited}/${TOTALS.airports} AIRPORTS VISITED</span></button>
      <button class="mode" id="btn-hangar"><div class="icon">📖</div><h2>Hangar &amp; Atlas</h2>
        <p>${TOTALS.aircraft} aircraft, ${TOTALS.airports} airports, ${TOTALS.storms} storms, ${TOTALS.endings} endings, ${TOTALS.achievements} achievements.</p>
        <span class="tag">${s.aircraftUnlocked}/${TOTALS.aircraft} AIRCRAFT UNLOCKED</span></button>
    </div>
    <p class="story">The sorting hub is shutting down and the letters have nowhere else to go.
      You are the last pilot on the book: every route you land keeps a town connected —
      medicine, wedding invitations, honey jars and all. Earn stars to unlock faster aircraft,
      brave the named storms, and write your own ending in the logbook.</p>
    ${controlsHtml}
    <div class="row">
      <button class="btn small" id="btn-mute">${isMuted() ? '🔇 Sound off' : '🔊 Sound on'}</button>
      <span style="color:#8fa5c4;font-size:13px">Progress saves in this browser · drawn &amp; sounded entirely in code · no downloads</span>
    </div>
  </div></div>`;
  statusEl.textContent = 'The Last Mail Pilot title screen';
  document.getElementById('btn-campaign').onclick = () => { initAudio(); sfx.click(); showRoutes(); };
  document.getElementById('btn-daily').onclick = () => { initAudio(); startRoute(dailyRoute(), 'daily'); };
  document.getElementById('btn-free').onclick = () => { initAudio(); sfx.click(); showFreeFlight(); };
  document.getElementById('btn-hangar').onclick = () => { initAudio(); sfx.click(); showHangar(); };
  document.getElementById('btn-mute').onclick = () => {
    initAudio();
    save.muted = setMuted(!isMuted()); persist(); showTitle();
  };
}

function filteredRoutes() {
  if (routeFilter === 'all') return ROUTES;
  if (routeFilter === 'storm') return ROUTES.filter((r) => r.storm >= 0);
  if (routeFilter === 'undone') return ROUTES.filter((r) => !save.done.includes(r.id));
  return ROUTES.filter((r) => AIRPORTS[r.from].region === Number(routeFilter));
}

function showRoutes() {
  screen = 'routes';
  const list = filteredRoutes();
  if (!list.includes(selectedRoute)) selectedRoute = list[0] || ROUTES[0];
  const ac = aircraftById(save.aircraft);
  ui.innerHTML = `<div class="screen solid"><div class="wrap">
    <div class="row">
      <div>
        <div class="kicker">Campaign · ${TOTALS.routes} routes · ${TOTALS.airports} airports · ${TOTALS.regions} regions</div>
        <h1 class="title" style="font-size:44px">The Mail Atlas</h1>
      </div>
      <div class="spacer"></div>
      <button class="btn" id="btn-back">← Title</button>
      <button class="btn" id="btn-hangar2">Hangar &amp; Atlas</button>
    </div>
    <div class="filter-row" style="margin-top:12px">
      ${[['all', `All ${TOTALS.routes} routes`], ...REGIONS.map((r, i) => [String(i), r.name]),
        ['storm', `⛈ ${TOTALS.storms} storms`], ['undone', 'Not yet flown']]
        .map(([v, label]) => `<button class="chip ${routeFilter === v ? 'on' : ''}" data-filter="${v}">${label}</button>`).join('')}
    </div>
    <div class="map-grid">
      <div class="panel" style="padding:14px">
        <canvas id="route-map" width="640" height="398"></canvas>
        <div id="route-detail" style="margin-top:12px"></div>
      </div>
      <div>
        <div class="route-list" id="route-list">
          ${list.map((r) => `<button class="route-row ${r.id === selectedRoute.id ? 'selected' : ''}" data-route="${r.id}">
            <span class="num">#${r.id + 1}</span>
            <span><span class="where">${AIRPORTS[r.from].code} ${AIRPORTS[r.from].name} → ${AIRPORTS[r.to].code} ${AIRPORTS[r.to].name}</span>
            <div class="meta">✉ ${r.cargo} · ${(r.distance / 1000).toFixed(1)} km · ${r.rings} rings ·
              ${r.storm >= 0 ? '⛈ ' + STORMS[r.storm].name : '☀ clear'} · ${'◆'.repeat(r.difficulty)}${'◇'.repeat(5 - r.difficulty)}</div></span>
            <span class="stars">${starsHtml(save.stars[r.id] || 0)}</span>
          </button>`).join('')}
        </div>
        <p style="color:#8fa5c4;font-size:13px;margin:10px 2px 0">
          Showing ${list.length} of ${TOTALS.routes} routes · ★ ${totalStars()}/${TOTALS.stars} ·
          flying the <b style="color:#fff3c9">${esc(ac.name)}</b> (change in the Hangar)</p>
      </div>
    </div>
  </div></div>`;
  drawRouteMap();
  renderRouteDetail();
  document.getElementById('btn-back').onclick = () => { sfx.click(); showTitle(); };
  document.getElementById('btn-hangar2').onclick = () => { sfx.click(); showHangar(); };
  ui.querySelectorAll('[data-filter]').forEach((el) => {
    el.onclick = () => { routeFilter = el.dataset.filter; sfx.click(); showRoutes(); };
  });
  ui.querySelectorAll('[data-route]').forEach((el) => {
    el.onclick = () => {
      selectedRoute = routeById(Number(el.dataset.route));
      sfx.click(); showRoutes();
      const row = ui.querySelector(`[data-route="${selectedRoute.id}"]`);
      if (row) row.scrollIntoView({ block: 'nearest' });
    };
  });
  document.getElementById('route-map').onclick = (ev) => {
    const rect = ev.target.getBoundingClientRect();
    const mx = ((ev.clientX - rect.left) / rect.width) * 13300;
    const mz = (1 - (ev.clientY - rect.top) / rect.height) * 10000;
    let best = null, bestD = 1e9;
    for (const a of AIRPORTS) {
      const d = Math.hypot(a.x - mx, a.z - mz);
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) {
      routeFilter = 'all';
      selectedRoute = ROUTES.find((r) => r.from === best.id) || ROUTES[0];
      sfx.click(); showRoutes();
    }
  };
}

function renderRouteDetail() {
  const r = selectedRoute;
  const from = AIRPORTS[r.from], to = AIRPORTS[r.to];
  const storm = r.storm >= 0 ? STORMS[r.storm] : null;
  const el = document.getElementById('route-detail');
  if (!el) return;
  el.innerHTML = `<div class="row" style="align-items:flex-start">
    <div style="flex:1;min-width:280px">
      <div class="big-route" style="font-size:25px">Route ${r.id + 1}: ${from.name} → ${to.name}</div>
      <div style="color:#b9cbe4;font-size:14px;line-height:1.65">
        ✉ Carrying <b style="color:#fff3c9">${r.cargo}</b> · ${(r.distance / 1000).toFixed(1)} km ·
        ${r.rings} checkpoint rings · par ${Math.floor(r.par / 60)}:${String(r.par % 60).padStart(2, '0')}<br>
        ${storm
          ? `⛈ <b style="color:#ffb36b">${storm.name}</b> — wind ${storm.wind} m/s from ${storm.windDir}°${storm.lightning ? ', lightning' : ''}`
          : '☀ Clear skies all the way'}
        · ${REGIONS[from.region].name} → ${REGIONS[to.region].name}${r.night ? ' · 🌙 night arrival' : ''}
      </div>
    </div>
    <button class="btn primary" id="btn-fly" style="font-size:18px;padding:14px 26px">🛫 Fly route ${r.id + 1}</button>
  </div>`;
  document.getElementById('btn-fly').onclick = () => { initAudio(); startRoute(r, 'campaign'); };
}

function drawRouteMap() {
  const c = document.getElementById('route-map');
  if (!c) return;
  const g = c.getContext('2d');
  const MW = c.width, MH = c.height;
  const px = (x) => (x / 13300) * MW;
  const pz = (z) => MH - (z / 10000) * MH;
  const sea = g.createLinearGradient(0, 0, 0, MH);
  sea.addColorStop(0, '#1c2a5e'); sea.addColorStop(0.5, '#155e7d'); sea.addColorStop(1, '#7a3b4d');
  g.fillStyle = sea; g.fillRect(0, 0, MW, MH);
  // Land sampled from the real terrain function
  for (let gy = 0; gy < 56; gy++) {
    for (let gx = 0; gx < 74; gx++) {
      const x = (gx / 73) * 13300, z = (gy / 55) * 10000;
      const h = terrainHeight(x, z);
      if (h < 1) continue;
      const region = REGIONS[Math.min(5, Math.floor(z / (10000 / 6)))];
      g.fillStyle = h > 180 ? '#eef3f7' : region.land;
      g.globalAlpha = 0.5 + Math.min(0.5, h / 260);
      g.beginPath(); g.arc(px(x), pz(z), 6.4, 0, Math.PI * 2); g.fill();
    }
  }
  g.globalAlpha = 1;
  // Region labels (rows, north at top)
  g.font = '800 13px system-ui, sans-serif';
  g.textAlign = 'left';
  REGIONS.forEach((region, i) => {
    const z = (i + 0.5) * (10000 / 6);
    g.fillStyle = 'rgba(6,10,24,0.55)';
    const label = region.name.toUpperCase();
    g.fillRect(10, pz(z) - 10, g.measureText(label).width + 14, 20);
    g.fillStyle = region.accent;
    g.fillText(label, 17, pz(z) + 4);
  });
  // All routes faint, selected route bright with rings
  g.strokeStyle = 'rgba(190,220,255,0.10)';
  g.lineWidth = 1;
  for (const r of ROUTES) {
    g.beginPath();
    g.moveTo(px(AIRPORTS[r.from].x), pz(AIRPORTS[r.from].z));
    g.lineTo(px(AIRPORTS[r.to].x), pz(AIRPORTS[r.to].z));
    g.stroke();
  }
  const r = selectedRoute;
  const from = AIRPORTS[r.from], to = AIRPORTS[r.to];
  g.strokeStyle = '#ffd24d'; g.lineWidth = 3; g.setLineDash([8, 6]);
  g.beginPath(); g.moveTo(px(from.x), pz(from.z)); g.lineTo(px(to.x), pz(to.z)); g.stroke();
  g.setLineDash([]);
  for (let i = 0; i < r.rings; i++) {
    const t = (i + 1) / (r.rings + 1);
    g.strokeStyle = '#8ce1ff'; g.lineWidth = 2.4;
    g.beginPath();
    g.arc(px(from.x + (to.x - from.x) * t), pz(from.z + (to.z - from.z) * t), 6, 0, Math.PI * 2);
    g.stroke();
  }
  // Airports
  for (const a of AIRPORTS) {
    const isFrom = a.id === r.from, isTo = a.id === r.to;
    g.beginPath(); g.arc(px(a.x), pz(a.z), isFrom || isTo ? 7 : 4, 0, Math.PI * 2);
    g.fillStyle = isTo ? '#51ff8a' : isFrom ? '#ffd24d' : save.visited.includes(a.id) ? '#bfeaff' : '#eaf2ff';
    g.fill();
    g.strokeStyle = 'rgba(6,10,24,0.8)'; g.lineWidth = 1.6; g.stroke();
    if (isFrom || isTo) {
      g.font = '900 14px system-ui, sans-serif';
      g.fillStyle = '#fff7e0';
      g.fillText(`${a.code} ${a.name}`, px(a.x) + 11, pz(a.z) + 5);
    }
  }
  g.font = '800 12.5px system-ui, sans-serif';
  g.fillStyle = 'rgba(234,242,255,0.9)';
  g.fillText(`${TOTALS.airports} airports · ${TOTALS.routes} routes — click an airport`, 12, MH - 12);
}

function showHangar() {
  screen = 'hangar';
  const s = stats();
  const statBar = (label, frac, text) => `<div class="statbar"><span>${label}</span>
    <span class="bar"><i style="width:${Math.round(Math.min(1, frac) * 100)}%"></i></span><span>${text}</span></div>`;
  ui.innerHTML = `<div class="screen solid"><div class="wrap">
    <div class="row">
      <div>
        <div class="kicker">Hangar &amp; Atlas · ★ ${s.stars}/${TOTALS.stars} · ${s.aircraftUnlocked}/${TOTALS.aircraft} aircraft</div>
        <h1 class="title" style="font-size:44px">Twelve Aircraft, One Logbook</h1>
      </div>
      <div class="spacer"></div>
      <button class="btn" id="btn-back">← Title</button>
      <button class="btn primary" id="btn-routes">🗺️ Fly the ${TOTALS.routes} routes</button>
    </div>
    <div class="cards" style="margin-top:16px">
      ${AIRCRAFT.map((ac) => {
        const unlocked = isUnlocked(ac);
        return `<button class="card ${save.aircraft === ac.id ? 'selected' : ''} ${unlocked ? '' : 'locked'}"
            data-aircraft="${ac.id}" ${unlocked ? '' : 'disabled'}>
          <canvas width="300" height="88" data-side="${ac.id}"></canvas>
          <h3>${esc(ac.name)}</h3>
          <p>${esc(ac.blurb)}</p>
          ${statBar('SPEED', ac.maxSpeed / 190, `${Math.round(ac.maxSpeed * 1.944)} kt`)}
          ${statBar('CLIMB', ac.climb / 40, `${ac.climb} m/s`)}
          ${statBar('TURN', ac.turn / 1.05, ac.turn.toFixed(2))}
          ${statBar('RANGE', ac.fuel / 950, `${ac.fuel} L`)}
          ${unlocked
            ? `<span class="fly-tag">${save.aircraft === ac.id ? '✓ SELECTED' : 'READY TO FLY'}</span>`
            : `<span class="lock-tag">🔒 Unlock at ★ ${ac.unlockStars}</span>`}
        </button>`;
      }).join('')}
    </div>

    <h2 style="margin:26px 0 6px;font-size:28px;font-weight:930">The Atlas — ${TOTALS.airports} airports in ${TOTALS.regions} regions</h2>
    <p style="color:#b9cbe4;margin:0 0 14px">You have landed at ${s.airportsVisited} of ${TOTALS.airports} airports.
      Every airport flies 6 mail routes: ${TOTALS.airports} × 6 = ${TOTALS.routes} routes.</p>
    <div class="atlas-grid">
      ${REGIONS.map((region, ri) => `<div class="atlas-box">
        <h3 style="color:${region.accent}">${region.name}</h3>
        <ul>${AIRPORTS.filter((a) => a.region === ri).map((a) =>
          `<li><span class="code">${a.code}</span> ${a.name} — ${a.note}
           ${save.visited.includes(a.id) ? '<span class="done">✓ landed</span>' : ''}</li>`).join('')}
        </ul></div>`).join('')}
    </div>

    <h2 style="margin:26px 0 6px;font-size:28px;font-weight:930">${TOTALS.storms} Named Storms</h2>
    <p style="color:#b9cbe4;margin:0 0 14px">A third of the ${TOTALS.routes} routes fly through one of these.
      Wind, gusts, rain and lightning are real in the flight model.</p>
    <div class="atlas-grid">
      ${REGIONS.map((region, ri) => `<div class="atlas-box">
        <h3 style="color:${region.accent}">⛈ ${region.name}</h3>
        <ul>${STORMS.filter((st) => st.region === ri).map((st) =>
          `<li>${st.name} — wind ${st.wind} m/s${st.lightning ? ', ⚡ lightning' : ''}</li>`).join('')}
        </ul></div>`).join('')}
    </div>

    <h2 style="margin:26px 0 6px;font-size:28px;font-weight:930">${TOTALS.endings} Endings · ${TOTALS.achievements} Achievements</h2>
    <div class="atlas-grid" style="grid-template-columns:1fr 1fr">
      <div class="atlas-box"><h3 style="color:#ffd24d">Endings (${save.endings.length}/${TOTALS.endings})</h3>
        <ul>${ENDINGS.map((e) => `<li class="${save.endings.includes(e.id) ? '' : 'locked-item'}">
          ${save.endings.includes(e.id) ? '★' : '☆'} <b>${e.name}</b> — ${e.cond}
          ${save.endings.includes(e.id) ? `<br><span style="color:#b9cbe4">${e.text}</span>` : ''}</li>`).join('')}
        </ul></div>
      <div class="atlas-box"><h3 style="color:#8ce1ff">Achievements (${save.achievements.length}/${TOTALS.achievements})</h3>
        <ul>${ACHIEVEMENTS.map((a) => `<li class="${save.achievements.includes(a.id) ? '' : 'locked-item'}">
          ${save.achievements.includes(a.id) ? '🏅' : '○'} <b>${a.name}</b> — ${a.cond}</li>`).join('')}
        </ul></div>
    </div>
    <div style="height:26px"></div>
  </div></div>`;
  ui.querySelectorAll('[data-side]').forEach((c) => {
    const ac = aircraftById(c.dataset.side);
    drawAircraftSide(c.getContext('2d'), 150, 46, 252, ac, 0.6);
  });
  ui.querySelectorAll('[data-aircraft]').forEach((el) => {
    el.onclick = () => {
      save.aircraft = el.dataset.aircraft; persist(); sfx.unlock(); showHangar();
    };
  });
  document.getElementById('btn-back').onclick = () => { sfx.click(); showTitle(); };
  document.getElementById('btn-routes').onclick = () => { sfx.click(); showRoutes(); };
}

function showFreeFlight() {
  screen = 'free';
  ui.innerHTML = `<div class="screen solid"><div class="wrap" style="max-width:860px">
    <div class="kicker">Free flight · ${TOTALS.airports} airports · ${TOTALS.storms} storms</div>
    <h1 class="title" style="font-size:46px">Just Fly</h1>
    <div class="panel" style="margin-top:16px">
      <div class="kv" style="grid-template-columns:170px 1fr">
        <dt>Airport</dt><dd><select id="free-airport" class="btn" style="min-width:320px">
          ${AIRPORTS.map((a) => `<option value="${a.id}">${a.code} ${a.name} — ${REGIONS[a.region].name}</option>`).join('')}
        </select></dd>
        <dt>Weather</dt><dd><select id="free-weather" class="btn" style="min-width:320px">
          <option value="-1">☀ Clear skies</option>
          ${STORMS.map((st) => `<option value="${st.id}">⛈ ${st.name} — wind ${st.wind} m/s</option>`).join('')}
        </select></dd>
        <dt>Aircraft</dt><dd><select id="free-aircraft" class="btn" style="min-width:320px">
          ${AIRCRAFT.map((ac) => `<option value="${ac.id}" ${isUnlocked(ac) ? '' : 'disabled'}
            ${save.aircraft === ac.id ? 'selected' : ''}>${ac.name}${isUnlocked(ac) ? '' : ` (🔒 ★ ${ac.unlockStars})`}</option>`).join('')}
        </select></dd>
      </div>
      <p style="color:#b9cbe4;line-height:1.6">You start airborne on a circuit of five practice rings.
        Land back on the strip whenever you like — or just watch the sunset over the archipelago.</p>
      ${controlsHtml}
      <div class="row">
        <button class="btn" id="btn-back">← Title</button>
        <div class="spacer"></div>
        <button class="btn primary" id="btn-free-fly" style="font-size:17px;padding:13px 24px">🛩️ Take off</button>
      </div>
    </div>
  </div></div>`;
  document.getElementById('btn-back').onclick = () => { sfx.click(); showTitle(); };
  document.getElementById('btn-free-fly').onclick = () => {
    initAudio();
    const airport = AIRPORTS[Number(document.getElementById('free-airport').value)];
    const stormId = Number(document.getElementById('free-weather').value);
    save.aircraft = document.getElementById('free-aircraft').value;
    persist();
    startFreeFlight(airport, stormId >= 0 ? STORMS[stormId] : null);
  };
}

// --- flying ----------------------------------------------------------------------
function startRoute(route, mode) {
  const ac = aircraftById(save.aircraft);
  const from = AIRPORTS[route.from], to = AIRPORTS[route.to];
  const storm = route.storm >= 0 ? STORMS[route.storm] : null;
  flight = createFlight({ aircraft: ac, from, to, route, storm });
  rings = ringsForRoute(route, from, to);
  flightMode = mode;
  beginFlight();
  toast(`Route ${route.id + 1}: ${from.name} → ${to.name} · ✉ ${route.cargo}`, 3600);
}

function startFreeFlight(airport, storm) {
  const route = { id: -1, from: airport.id, to: airport.id, rings: 5, par: 300, cargo: 'nothing but sky', storm: storm ? storm.id : -1, distance: 0 };
  flight = createFlight({
    aircraft: aircraftById(save.aircraft), from: airport, to: airport, route, storm, airborne: true,
  });
  rings = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    rings.push({
      x: airport.x + Math.sin(a) * 1500, z: airport.z + Math.cos(a) * 1500,
      y: airport.elevation + 300 + i * 40, radius: 46, taken: false,
    });
  }
  flightMode = 'free';
  beginFlight();
  toast(`Free flight over ${airport.name}${storm ? ' · ⛈ ' + storm.name : ''}`, 3200);
}

function beginFlight() {
  if (stopMusic) { stopMusic(); stopMusic = null; }
  screen = 'flight';
  paused = false;
  outcomeTimer = 0;
  keys.clear();
  ui.innerHTML = `
    <div class="touch-pad left">
      <button data-touch="left" aria-label="Bank left">◀</button>
      <button data-touch="right" aria-label="Bank right">▶</button>
    </div>
    <div class="touch-pad right">
      <button data-touch="up" aria-label="Climb">▲</button>
      <button data-touch="down" aria-label="Descend">▼</button>
      <button data-touch="throttle" aria-label="Throttle">⚡</button>
    </div>`;
  ui.querySelectorAll('[data-touch]').forEach((btn) => {
    const name = btn.dataset.touch;
    const on = (e) => { e.preventDefault(); keys.add('touch-' + name); initAudio(); };
    const off = (e) => { e.preventDefault(); keys.delete('touch-' + name); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
  });
  statusEl.textContent = `Flying route ${flight.route.id + 1} to ${flight.to.name}`;
}

function readInput(dt) {
  const has = (...codes) => codes.some((c) => keys.has(c));
  return {
    pitch: (has('KeyW', 'ArrowUp', 'touch-up') ? 1 : 0) - (has('KeyS', 'ArrowDown', 'touch-down') ? 1 : 0)
      + (mouseSteer.active ? mouseSteer.pitch : 0),
    roll: (has('KeyD', 'ArrowRight', 'touch-right') ? 1 : 0) - (has('KeyA', 'ArrowLeft', 'touch-left') ? 1 : 0)
      + (mouseSteer.active ? mouseSteer.roll : 0),
    throttleDelta: ((has('ShiftLeft', 'ShiftRight', 'Equal', 'touch-throttle') ? 0.85 : 0)
      - (has('ControlLeft', 'ControlRight', 'Minus') ? 0.85 : 0)),
    flaps: flight.flaps,
    gear: flight.gear,
    brakes: has('Space'),
    dt,
  };
}

function awardAchievement(name) {
  const a = ACHIEVEMENTS.find((x) => x.name === name);
  if (a && !save.achievements.includes(a.id)) {
    save.achievements.push(a.id);
    toast(`🏅 Achievement: ${a.name} — ${a.cond}`, 3800);
    sfx.unlock();
    return true;
  }
  return false;
}

function finishFlight() {
  const f = flight;
  const route = f.route;
  const score = scoreFlight(f, route);
  const delivered = f.outcome === 'delivered';
  silenceEngine();
  let newUnlocks = [];
  if (delivered && flightMode !== 'free') {
    const starsBefore = totalStars();
    if (!save.done.includes(route.id)) save.done.push(route.id);
    save.stars[route.id] = Math.max(save.stars[route.id] || 0, score.stars);
    save.points += score.points;
    if (!save.visited.includes(f.to.id)) save.visited.push(f.to.id);
    if (!save.visited.includes(f.from.id)) save.visited.push(f.from.id);
    if (f.landingQuality === 'smooth' || f.landingQuality === 'greased') {
      save.smooth++; save.smoothStreak++;
    } else save.smoothStreak = 0;
    save.cleanStreak++;
    if (flightMode === 'daily') {
      const today = new Date().toDateString();
      if (!save.daily.includes(today)) save.daily.push(today);
    }
    newUnlocks = AIRCRAFT.filter((ac) => starsBefore < ac.unlockStars && totalStars() >= ac.unlockStars);
    sfx.fanfare();
  } else if (f.outcome === 'crashed') {
    save.crashes++;
    save.cleanStreak = 0; save.smoothStreak = 0;
    sfx.crash();
  }
  save.rings += f.ringsTaken;
  // Achievements + endings
  if (f.airborneOnce) awardAchievement('First Takeoff');
  if (save.rings >= 10) awardAchievement('Ring Runner');
  if (save.rings >= 100) awardAchievement('Ring Master');
  if (delivered && f.ringsTaken === route.rings && route.rings > 0) awardAchievement('Perfect Circuit');
  if (delivered && f.touchdownSink < 1) awardAchievement('Smooth Operator');
  if (save.smoothStreak >= 5) awardAchievement('Greased It');
  if (delivered && f.storm) awardAchievement('Storm Chaser');
  if (delivered && f.storm && f.storm.lightning) awardAchievement('Lightning Dodger');
  if (delivered && route.night) awardAchievement('Night Owl');
  if (save.done.length >= 10) awardAchievement('Dawn Patrol');
  if (save.visited.length >= 24) awardAchievement('Half the Atlas');
  if (save.visited.length >= 48) awardAchievement('Full Atlas');
  if (delivered && score.fuelFrac > 0.6) awardAchievement('Fuel Miser');
  if (delivered && score.fuelFrac < 0.05) awardAchievement('On Fumes');
  if (f.maxSpeedSeen > 150) awardAchievement('Speedster');
  if (delivered && f.aircraft.id === 'condor') awardAchievement('Slow and Steady');
  if (delivered && f.aircraft.kind === 'jet') awardAchievement('Jet Age');
  if (delivered && f.aircraft.id === 'whale') awardAchievement('Heavy Hauler');
  if (totalStars() >= 100) awardAchievement('Star Collector');
  if (totalStars() >= 500) awardAchievement('Constellation');
  if (save.daily.length >= 7) awardAchievement('Daily Devotee');
  if (save.cleanStreak >= 20) awardAchievement('Untouchable');
  if (save.done.length >= 288) awardAchievement('The Whole Book');
  const s = stats();
  const newEndings = ENDINGS.filter((e) => !save.endings.includes(e.id) && e.test(s));
  for (const e of newEndings) save.endings.push(e.id);
  persist();
  showResult(score, newUnlocks, newEndings);
}

function showResult(score, newUnlocks = [], newEndings = []) {
  screen = 'result';
  const f = flight;
  const delivered = f.outcome === 'delivered';
  const s = stats();
  const headline = delivered
    ? (flightMode === 'free' ? 'Back on the strip. Lovely flying.' : '✉ Mail delivered!')
    : f.outcome === 'crashed' ? '💥 Down, but the pilot walks away'
    : f.outcome === 'returned' ? 'Back where you started'
    : 'Stranded short of the strip';
  ui.innerHTML = `<div class="screen" style="background:linear-gradient(180deg,rgba(7,10,26,0.25),rgba(7,10,26,0.55))">
    <div class="wrap" style="max-width:760px;margin-top:4vh">
      <div class="panel" style="text-align:center;padding:26px 30px">
        <div class="kicker">${flightMode === 'free' ? 'Free flight' : `Route ${f.route.id + 1} of ${TOTALS.routes}`} ·
          ${f.from.name} → ${f.to.name}</div>
        <h1 class="title" style="font-size:42px">${headline}</h1>
        ${delivered && flightMode !== 'free' ? `<div class="result-stars">${starsHtml(score.stars)}</div>` : ''}
        <p style="color:#d7e4f7;line-height:1.6;margin:8px 0 4px">
          ${delivered
            ? `The ${f.route.cargo} arrived at ${f.to.name}. Landing: <b style="color:#fff3c9">${f.landingQuality}</b>
               (sink ${f.touchdownSink.toFixed(1)} m/s) in the ${f.aircraft.name}.`
            : esc(f.crashReason || f.message || 'The mail waits for another day.')}</p>
        <div class="score-lines">
          Rings <b>${f.ringsTaken}/${f.route.rings}</b> · Time <b>${Math.floor(f.time / 60)}:${String(Math.floor(f.time % 60)).padStart(2, '0')}</b>
          (par ${Math.floor(f.route.par / 60)}:${String(f.route.par % 60).padStart(2, '0')}) ·
          Fuel left <b>${Math.round(score.fuelFrac * 100)}%</b> · Score <b>${score.points}</b><br>
          <span style="color:#aebfd8;font-size:14px">Logbook: ${s.routesDone}/${TOTALS.routes} routes ·
          ★ ${s.stars}/${TOTALS.stars} · ${s.airportsVisited}/${TOTALS.airports} airports ·
          ${save.endings.length}/${TOTALS.endings} endings</span>
        </div>
        ${newUnlocks.map((ac) => `<p style="color:#51ff8a;font-weight:880">🛩️ New aircraft unlocked: ${esc(ac.name)}!</p>`).join('')}
        ${newEndings.map((e) => `<p style="color:#ffd24d;font-weight:880">★ Ending earned: ${esc(e.name)} — ${esc(e.text)}</p>`).join('')}
        <div class="row" style="justify-content:center;margin-top:16px">
          <button class="btn" id="btn-again">↻ Fly it again</button>
          <button class="btn primary" id="btn-next">${flightMode === 'free' ? '🗺️ Campaign routes' : '🗺️ Next route'}</button>
          <button class="btn" id="btn-title">Title</button>
        </div>
      </div>
    </div></div>`;
  document.getElementById('btn-again').onclick = () => {
    initAudio();
    if (flightMode === 'free') startFreeFlight(f.to, f.storm);
    else startRoute(f.route, flightMode);
  };
  document.getElementById('btn-next').onclick = () => {
    sfx.click();
    if (flightMode !== 'free') {
      const next = ROUTES.find((r) => r.id > f.route.id && !save.done.includes(r.id))
        || ROUTES.find((r) => !save.done.includes(r.id)) || routeById(f.route.id + 1);
      selectedRoute = next;
      routeFilter = 'all';
    }
    showRoutes();
  };
  document.getElementById('btn-title').onclick = () => { sfx.click(); backdrop = attractFlight(); showTitle(); };
}

function showPause() {
  paused = true;
  silenceEngine();
  const overlay = document.createElement('div');
  overlay.id = 'pause-overlay';
  overlay.innerHTML = `<div class="panel pause-card">
    <div class="kicker">Paused</div>
    <h2 style="font-size:30px;margin:6px 0">Holding pattern</h2>
    <p style="color:#b9cbe4;line-height:1.65">Route ${flight.route.id + 1}: ${flight.from.name} → ${flight.to.name}<br>
      Heading ${Math.round(headingDeg(flight))}° · ${Math.round(flight.speed * 1.944)} kt ·
      ${Math.round(flight.y * 3.281)} ft · fuel ${Math.round((flight.fuel / flight.aircraft.fuel) * 100)}%</p>
    ${controlsHtml}
    <div class="row" style="justify-content:center;margin-top:14px">
      <button class="btn primary" id="btn-resume">▶ Resume</button>
      <button class="btn" id="btn-restart">↻ Restart</button>
      <button class="btn" id="btn-quit">Abandon route</button>
    </div></div>`;
  ui.appendChild(overlay);
  document.getElementById('btn-resume').onclick = hidePause;
  document.getElementById('btn-restart').onclick = () => {
    const mode = flightMode, route = flight.route, to = flight.to, storm = flight.storm;
    if (mode === 'free') startFreeFlight(to, storm); else startRoute(route, mode);
  };
  document.getElementById('btn-quit').onclick = () => { backdrop = attractFlight(); showRoutes(); };
}
function hidePause() {
  paused = false;
  document.getElementById('pause-overlay')?.remove();
}

// --- input -----------------------------------------------------------------------
window.addEventListener('keydown', (ev) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(ev.code)) ev.preventDefault();
  initAudio();
  if (ev.repeat) return;
  keys.add(ev.code);
  if (screen !== 'flight' || !flight) return;
  if (ev.code === 'KeyF') { flight.flaps = !flight.flaps; toast(flight.flaps ? 'Flaps down — slower stall, more drag' : 'Flaps up', 1400); }
  if (ev.code === 'KeyG') { flight.gear = !flight.gear; toast(flight.gear ? 'Gear down' : 'Gear up — cleaner, faster', 1400); }
  if (ev.code === 'KeyM') { save.muted = setMuted(!isMuted()); persist(); toast(isMuted() ? '🔇 Sound off' : '🔊 Sound on', 1400); }
  if (ev.code === 'KeyP' || ev.code === 'Escape') { paused ? hidePause() : showPause(); }
  if (ev.code === 'KeyR' && !paused) {
    const mode = flightMode, route = flight.route, to = flight.to, storm = flight.storm;
    if (mode === 'free') startFreeFlight(to, storm); else startRoute(route, mode);
  }
});
window.addEventListener('keyup', (ev) => keys.delete(ev.code));
window.addEventListener('blur', () => keys.clear());

let dragStart = null;
canvas.addEventListener('pointerdown', (ev) => {
  initAudio();
  dragStart = { x: ev.clientX, y: ev.clientY };
  mouseSteer.active = true;
});
window.addEventListener('pointermove', (ev) => {
  if (!dragStart) return;
  mouseSteer.roll = Math.max(-1, Math.min(1, (ev.clientX - dragStart.x) / 170));
  mouseSteer.pitch = Math.max(-1, Math.min(1, (dragStart.y - ev.clientY) / 150));
});
window.addEventListener('pointerup', () => {
  dragStart = null;
  mouseSteer.active = false; mouseSteer.pitch = 0; mouseSteer.roll = 0;
});
window.addEventListener('wheel', (ev) => {
  if (screen === 'flight' && flight && !paused) {
    flight.throttle = Math.max(0, Math.min(1, flight.throttle - Math.sign(ev.deltaY) * 0.06));
  }
}, { passive: true });
window.addEventListener('pointerdown', () => {
  initAudio();
  if (!stopMusic && screen !== 'flight') stopMusic = titleMusic();
}, { once: false });

// --- staged screenshots (?shot=cover|routes|hangar|victory) -----------------------
const shot = new URLSearchParams(location.search).get('shot');
let shotFrozen = false;
function stageShot(name) {
  if (name === 'cover' || name === 'victory') {
    // Final approach to Lantern Quay at golden hour, heading west into
    // the sunset: aircraft large in chase view, a gold ring ahead, the
    // lit harbour runway beyond it, instruments lit.
    const dest = AIRPORTS[1]; // Lantern Quay, Ember Coast, runway 066
    const route = ROUTES.find((r) => r.to === dest.id && r.storm < 0) || ROUTES[0];
    const rw = runwayOf(dest);
    flight = createFlight({
      aircraft: aircraftById('phoenix'), from: AIRPORTS[route.from], to: dest, route, airborne: true,
    });
    flight.x = dest.x + rw.dirX * 1280;
    flight.z = dest.z + rw.dirZ * 1280;
    flight.y = dest.elevation + 168;
    flight.heading = ((dest.runwayHeading + 180) * Math.PI) / 180;
    flight.pitch = 0.045; flight.roll = -0.16;
    flight.speed = 71; flight.throttle = 0.62; flight.vy = 1.2;
    flight.fuel = flight.aircraft.fuel * 0.68;
    flight.time = 118; flight.ringsTaken = 3; flight.gear = true; flight.flaps = true;
    flight.message = name === 'cover'
      ? `Final approach — ${dest.name} · ✉ ${route.cargo} for the harbour lights`
      : '';
    rings = [3400, 2700, 2050, 760, 380].map((d, i) => ({
      x: dest.x + rw.dirX * d, z: dest.z + rw.dirZ * d,
      y: dest.elevation + 340 - i * 46, radius: 50, taken: i < 3,
    }));
    flight.route = { ...route, rings: 5 };
    flight.ringsTaken = 3;
    screen = 'flight';
    ui.innerHTML = '';
    shotFrozen = true;
    if (name === 'victory') {
      flight.outcome = 'delivered';
      flight.landingQuality = 'greased';
      flight.touchdownSink = 0.6;
      flight.ringsTaken = 5;
      rings.forEach((r) => { r.taken = true; });
      showResult({ stars: 3, points: 1540, fuelFrac: 0.68 },
        [], [{ name: 'Coast Runner', text: 'The coast towns light their lamps when your engine passes.' }]);
      shotFrozen = true;
    }
  } else if (name === 'routes') {
    selectedRoute = ROUTES.find((r) => r.storm >= 0 && r.distance > 4200) || ROUTES[40];
    routeFilter = 'all';
    showRoutes();
    const row = ui.querySelector(`[data-route="${selectedRoute.id}"]`);
    if (row) row.scrollIntoView({ block: 'center' });
  } else if (name === 'hangar') {
    save.aircraft = 'kestrel';
    showHangar();
  }
}

// --- main loop ---------------------------------------------------------------------
let lastTime = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const t = now / 1000;
  flash = Math.max(0, flash - dt * 5);

  if (screen === 'flight' && flight) {
    if (!paused && !shotFrozen && !flight.outcome) {
      const input = readInput(dt);
      const steps = 2;
      for (let i = 0; i < steps; i++) stepFlight(flight, input, dt / steps);
      for (const ring of rings) {
        if (ringHit(flight, ring)) {
          sfx.ring(flight.ringsTaken);
          toast(`◎ Ring ${flight.ringsTaken}/${rings.length} — +120`, 1500);
          if (!save.achievements.includes(0)) awardAchievement('First Takeoff');
        }
      }
      engineSound(flight.throttle, flight.speed / flight.aircraft.maxSpeed, flight.aircraft.kind === 'jet');
      if (flight.stalled && t > stallBeepAt) { sfx.stall(); stallBeepAt = t + 0.85; }
      if (flight.storm && flight.storm.lightning && Math.random() < dt * 0.14) {
        flash = 1; setTimeout(() => sfx.thunder(), 350);
      }
      if (flight.outcome) outcomeTimer = 0.001;
    } else if (flight.outcome && !shotFrozen && screen === 'flight') {
      outcomeTimer += dt;
      engineSound(0, 0, false);
      if (outcomeTimer > (flight.outcome === 'crashed' ? 1.1 : 0.7)) {
        outcomeTimer = 0;
        finishFlight();
      }
    }
    drawFlightScene(ctx, W, H, flight, rings, clouds, t, { flash });
  } else {
    // Menu backdrop: gentle autopilot circuit, no HUD.
    if (!shotFrozen) {
      const f = backdrop.f;
      f.heading += dt * 0.045;
      f.roll = -0.24 + Math.sin(t * 0.4) * 0.06;
      f.pitch = 0.03 + Math.sin(t * 0.55) * 0.02;
      f.x += Math.sin(f.heading) * f.speed * dt;
      f.z += Math.cos(f.heading) * f.speed * dt;
      f.y = 430 + Math.sin(t * 0.35) * 36;
      if (f.x < 600 || f.x > 12700 || f.z < 600 || f.z > 9400) backdrop = attractFlight();
    }
    const sceneFlight = screen === 'result' && flight ? flight : backdrop.f;
    const sceneRings = screen === 'result' && flight ? rings : backdrop.rings;
    drawFlightScene(ctx, W, H, sceneFlight, sceneRings, clouds, t, { hud: screen === 'result', flash });
  }
}

// Debug / playtest handle (also handy for curious pilots in the console).
window.__mailPilot = {
  get screen() { return screen; },
  get flight() { return flight; },
  get rings() { return rings; },
  totals: TOTALS, stats, startRoute, showRoutes, showHangar, showTitle,
  routes: ROUTES, airports: AIRPORTS, aircraft: AIRCRAFT, storms: STORMS,
};

if (shot) stageShot(shot); else showTitle();
requestAnimationFrame(frame);
