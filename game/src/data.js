// data.js — the whole atlas of The Last Mail Pilot, as data.
// 6 regions x 8 airports = 48 airports. Every airport flies 6 mail routes,
// so 48 x 6 = 288 routes. 12 aircraft, 36 named storms, 8 endings and
// 24 achievements. Every number in the title is counted from these tables
// and can be browsed in the Hangar & Atlas screen.

export const REGIONS = [
  { id: 'ember', name: 'Ember Coast', sky: ['#2b1b4d', '#b84a6e', '#ffb36b'], sea: '#1d4e6e', land: '#7a5a3a', accent: '#ffb36b', biome: 'coast' },
  { id: 'jade', name: 'Jade Isles', sky: ['#0b3b5e', '#1f7a8c', '#bfe8d8'], sea: '#0f5f6e', land: '#2e7d4f', accent: '#7fe3b1', biome: 'isles' },
  { id: 'frost', name: 'Frostmere', sky: ['#1c2a52', '#5d7fb8', '#dcecf7'], sea: '#33506e', land: '#cfe0ea', accent: '#a8d8ff', biome: 'snow' },
  { id: 'dune', name: 'Dune Sea', sky: ['#3a1f4d', '#c96f3f', '#ffd98a'], sea: '#7a5a2e', land: '#d9a85c', accent: '#ffd98a', biome: 'desert' },
  { id: 'verdant', name: 'Verdant Highlands', sky: ['#123a4d', '#3f8c6e', '#e8f2b8'], sea: '#1d5e5e', land: '#3f7d3a', accent: '#b8e986', biome: 'highland' },
  { id: 'midnight', name: 'Midnight Atoll', sky: ['#070d2b', '#1c2a5e', '#5e4a8c'], sea: '#0d2a4d', land: '#2e4a5e', accent: '#c9a8ff', biome: 'night' },
];

// [name, code, terrain note] — 8 per region, in region order.
const AIRPORT_ROWS = [
  ['Cinder Bay', 'CIN', 'volcanic shore strip'], ['Lantern Quay', 'LAN', 'harbour lights runway'],
  ['Emberfall', 'EMB', 'ash-field plateau'], ['Saffron Cove', 'SAF', 'sheltered bay strip'],
  ['Gullspire', 'GUL', 'cliff-top runway'], ['Tidewater', 'TID', 'tidal flat strip'],
  ['Amber Port', 'AMB', 'old mail harbour'], ['Sunset Field', 'SUN', 'west-facing strip'],
  ['Jade Harbour', 'JAD', 'lagoon runway'], ['Bamboo Cay', 'BAM', 'palm grove strip'],
  ['Coral Steps', 'COR', 'terraced reef field'], ['Mistral Isle', 'MIS', 'windward strip'],
  ['Pandan Cove', 'PAN', 'jungle clearing'], ['Pearl Shoal', 'PEA', 'sandbar runway'],
  ['Turtle Bay', 'TUR', 'curved bay strip'], ['Monsoon Point', 'MON', 'storm-season field'],
  ['Frostmere City', 'FRO', 'frozen lake runway'], ['Aurora Field', 'AUR', 'northern lights strip'],
  ['Glacier Gate', 'GLA', 'ice-carved valley'], ['Pinewatch', 'PIN', 'taiga clearing'],
  ['Snowpetrel', 'SNO', 'cliff snow strip'], ['Icicle Bay', 'ICI', 'fjord runway'],
  ['Winter Post', 'WIN', 'the old winter mail stop'], ['Hailstone', 'HAI', 'hail-prone plateau'],
  ['Dune Sea Oasis', 'DUN', 'oasis strip'], ['Caravan Rest', 'CAR', 'camel-road field'],
  ['Mirage Flats', 'MIR', 'salt-flat runway'], ['Sandspire', 'SAN', 'dune ridge strip'],
  ['Cactus Junction', 'CAC', 'rail-crossing field'], ['Ochre Wells', 'OCH', 'red-rock strip'],
  ['Nomad Camp', 'NOM', 'seasonal camp field'], ['Sirocco Gate', 'SIR', 'hot-wind pass'],
  ['Verdant Crown', 'VER', 'high meadow runway'], ['Riverbend', 'RIV', 'river terrace strip'],
  ['Cloud Terrace', 'CLO', 'above-the-clouds field'], ['Fern Hollow', 'FER', 'fern valley strip'],
  ['Stonebridge', 'STO', 'gorge bridge field'], ['Meadowbrook', 'MEA', 'pasture runway'],
  ['Eagle Nest', 'EAG', 'summit strip'], ['Rainshadow', 'RAI', 'dry-slope field'],
  ['Midnight Atoll', 'MID', 'ring-reef runway'], ['Starfall Lagoon', 'STA', 'meteor lagoon strip'],
  ['Moonpool', 'MOO', 'tidepool field'], ['Comet Shoal', 'COM', 'shallow shoal strip'],
  ['Eclipse Cay', 'ECL', 'shadow cay runway'], ['Velvet Reef', 'VEL', 'soft coral strip'],
  ['Night Mail Hub', 'NMH', 'the last sorting hub'], ['Dawnbreak', 'DAW', 'easternmost strip'],
];

// Deterministic jitter so the atlas is the same on every machine.
function seeded(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >> 15; x = (x * 2246822519) >>> 0; x ^= x >> 13;
  return (x >>> 0) / 4294967296;
}

export const AIRPORTS = AIRPORT_ROWS.map(([name, code, note], i) => {
  const region = Math.floor(i / 8);
  const col = i % 8;
  // 8 columns x 6 rows over a 13.3 km x 10 km archipelago; regions are rows.
  const x = 900 + col * 1650 + (seeded(i * 3 + 1) - 0.5) * 620;
  const z = 900 + region * 1650 + (seeded(i * 3 + 2) - 0.5) * 620;
  return {
    id: i, name, code, note, region,
    x: Math.round(x), z: Math.round(z),
    elevation: 14 + Math.round(seeded(i * 7 + 3) * 46),
    runwayHeading: Math.round(seeded(i * 11 + 5) * 180),
    runwayLength: 620 + Math.round(seeded(i * 13 + 7) * 420),
    lights: 18 + Math.round(seeded(i * 17 + 9) * 22),
  };
});

// 12 aircraft. Speeds in m/s, fuel in litres, burn in litres per second.
export const AIRCRAFT = [
  { id: 'moth', name: 'Mothwing Postplane', kind: 'prop', color: '#e8b64c', trim: '#7a3b2e', maxSpeed: 62, stall: 21, climb: 7.5, turn: 0.62, fuel: 180, burn: 0.55, hull: 80, unlockStars: 0, blurb: 'The faithful first mail plane. Slow, forgiving, beloved.' },
  { id: 'kestrel', name: 'Kestrel Courier', kind: 'prop', color: '#4ca8e8', trim: '#eaf6ff', maxSpeed: 74, stall: 24, climb: 9.5, turn: 0.78, fuel: 210, burn: 0.7, hull: 85, unlockStars: 6, blurb: 'A nimble courier that turns on a wingtip.' },
  { id: 'albatross', name: 'Albatross Seaplane', kind: 'float', color: '#e8e4da', trim: '#2e7d8c', maxSpeed: 70, stall: 23, climb: 8.5, turn: 0.58, fuel: 300, burn: 0.8, hull: 100, unlockStars: 12, blurb: 'Floats, a big tank, and no fear of open water.' },
  { id: 'viper', name: 'Viper Sprint', kind: 'prop', color: '#c93b4a', trim: '#2b2b3a', maxSpeed: 92, stall: 30, climb: 13, turn: 0.9, fuel: 190, burn: 1.05, hull: 70, unlockStars: 24, blurb: 'A racing plane pressed into mail service. Handle with respect.' },
  { id: 'badger', name: 'Badger Freight', kind: 'twin', color: '#8c7a5e', trim: '#3a332a', maxSpeed: 78, stall: 26, climb: 8, turn: 0.5, fuel: 420, burn: 1.1, hull: 140, unlockStars: 36, blurb: 'Twin engines, a cavernous hold, lands like a wardrobe.' },
  { id: 'swift', name: 'Swiftline Jet', kind: 'jet', color: '#d8dee8', trim: '#3b6ec9', maxSpeed: 128, stall: 38, climb: 20, turn: 0.66, fuel: 520, burn: 1.9, hull: 95, unlockStars: 54, blurb: 'The first jet on the mail run. Rings come at you fast.' },
  { id: 'owl', name: 'Night Owl', kind: 'twin', color: '#2e3350', trim: '#c9a8ff', maxSpeed: 84, stall: 25, climb: 10, turn: 0.7, fuel: 340, burn: 0.95, hull: 90, unlockStars: 72, blurb: 'Built for the Midnight Atoll run, lit like a lantern.' },
  { id: 'condor', name: 'Condor Glider-Mail', kind: 'glider', color: '#f2ede0', trim: '#c96f3f', maxSpeed: 66, stall: 17, climb: 6, turn: 0.84, fuel: 120, burn: 0.32, hull: 65, unlockStars: 90, blurb: 'Sips fuel and floats on thermals. Stall? Barely knows the word.' },
  { id: 'falcon', name: 'Falcon Interceptor', kind: 'jet', color: '#5e6e7d', trim: '#ffb36b', maxSpeed: 148, stall: 44, climb: 27, turn: 0.95, fuel: 460, burn: 2.6, hull: 80, unlockStars: 120, blurb: 'Ex-military, repainted in mail colours. Still very fast.' },
  { id: 'whale', name: 'Sky Whale Freighter', kind: 'quad', color: '#6e8c7d', trim: '#e8e4da', maxSpeed: 88, stall: 29, climb: 9, turn: 0.42, fuel: 900, burn: 2.2, hull: 200, unlockStars: 160, blurb: 'Four engines and a hold that swallows whole villages of post.' },
  { id: 'comet', name: 'Comet Express', kind: 'jet', color: '#f5f0e6', trim: '#c93b4a', maxSpeed: 168, stall: 48, climb: 34, turn: 0.8, fuel: 640, burn: 3.4, hull: 85, unlockStars: 220, blurb: 'The express that outruns weather. Mostly.' },
  { id: 'phoenix', name: 'Phoenix, Last of Her Line', kind: 'jet', color: '#ffb36b', trim: '#7a1f2e', maxSpeed: 182, stall: 46, climb: 38, turn: 1.02, fuel: 720, burn: 3.6, hull: 120, unlockStars: 320, blurb: 'When the mail must get through, whatever the sky is doing.' },
];

// 36 named storms. wind = m/s, gust = extra turbulence, rain 0..1.
const STORM_NAMES = [
  'Ashfall Gale', 'Lantern Squall', 'Ember Whirl', 'Saffron Shear', 'Gullwing Front', 'Tidewater Surge',
  'Jade Monsoon', 'Bamboo Rains', 'Coral Cyclone', 'Mistral Teeth', 'Pandan Deluge', 'Pearl Tempest',
  'Frostbite Front', 'Aurora Veil', 'Glacier Katabatic', 'Pinewatch Blizzard', 'Snowpetrel Blow', 'Icicle Gale',
  'Dune Sirocco', 'Caravan Dustwall', 'Mirage Shimmer', 'Sandspire Vortex', 'Cactus Thunderhead', 'Ochre Haboob',
  'Verdant Cloudburst', 'Riverbend Floodwind', 'Cloud Terrace Shear', 'Fern Hollow Mist', 'Stonebridge Gusts', 'Eagle Nest Thermal',
  'Midnight Maelstrom', 'Starfall Squall', 'Moonpool Calm-Before', 'Comet Tailwind', 'Eclipse Shadowwind', 'Velvet Reef Storm',
];
export const STORMS = STORM_NAMES.map((name, i) => ({
  id: i, name, region: Math.floor(i / 6),
  wind: 4 + Math.round(seeded(i * 19 + 1) * 15),
  windDir: Math.round(seeded(i * 23 + 2) * 360),
  gust: Math.round((0.3 + seeded(i * 29 + 3) * 1.4) * 10) / 10,
  rain: Math.round(seeded(i * 31 + 4) * 10) / 10,
  lightning: seeded(i * 37 + 5) > 0.55,
}));

const CARGO = ['love letters', 'seed packets', 'medicine', 'wedding invitations', 'spare parts', 'birthday cakes',
  'legal deeds', 'film reels', 'honey jars', 'star charts', 'wool socks', 'brass keys', 'sheet music', 'tea bricks'];

// 288 routes: each airport flies to 6 others (near, mid and far hops).
// Deterministic offsets keep every directed pair unique.
const HOPS = [1, 7, 8, 15, 23, 31];
export const ROUTES = [];
for (const from of AIRPORTS) {
  HOPS.forEach((hop, k) => {
    const to = AIRPORTS[(from.id + hop) % 48];
    const dx = to.x - from.x, dz = to.z - from.z;
    const distance = Math.round(Math.hypot(dx, dz));
    // Every third route flies through a named storm; cycling the storm
    // index by route number puts all 36 storms on the book (96 storm routes).
    const routeIndex = from.id * 6 + k;
    const storm = routeIndex % 3 === 2 ? STORMS[Math.floor(routeIndex / 3) % 36] : null;
    ROUTES.push({
      id: ROUTES.length,
      from: from.id, to: to.id,
      distance,
      cargo: CARGO[(from.id * 6 + k) % CARGO.length],
      rings: 3 + ((from.id + k * 2) % 5),
      par: Math.round(distance / 55) + 45,
      storm: storm ? storm.id : -1,
      difficulty: 1 + Math.min(4, Math.floor(distance / 2600) + (storm ? 1 : 0)),
      night: to.region === 5 || from.region === 5,
    });
  });
}

export const ENDINGS = [
  { id: 'first-letter', name: 'The First Letter', cond: 'Complete any 1 route', test: (s) => s.routesDone >= 1, text: 'One letter, delivered. The old routes remember your name.' },
  { id: 'coast-runner', name: 'Coast Runner', cond: 'Complete 24 routes', test: (s) => s.routesDone >= 24, text: 'The coast towns light their lamps when your engine passes.' },
  { id: 'storm-rider', name: 'Storm Rider', cond: 'Complete 12 storm routes', test: (s) => s.stormDone >= 12, text: 'Thirty-six storms have names. You have flown through a third of them and come home.' },
  { id: 'atlas-complete', name: 'Keeper of the Atlas', cond: 'Land at all 48 airports', test: (s) => s.airportsVisited >= 48, text: 'Every strip in the atlas has your tyre marks on it.' },
  { id: 'golden-post', name: 'The Golden Post', cond: 'Earn 288 stars', test: (s) => s.stars >= 288, text: 'A star for every route in the book. The sorting hub hangs your portrait.' },
  { id: 'phoenix', name: 'Phoenix Rising', cond: 'Unlock all 12 aircraft', test: (s) => s.aircraftUnlocked >= 12, text: 'The whole hangar is yours, from Mothwing to Phoenix.' },
  { id: 'gentle-hands', name: 'Gentle Hands', cond: '25 smooth landings', test: (s) => s.smoothLandings >= 25, text: 'Passengers of parcels never spill a drop. Neither do you.' },
  { id: 'last-pilot', name: 'The Last Mail Pilot', cond: 'Complete all 288 routes', test: (s) => s.routesDone >= 288, text: 'Every route flown, every letter home. The sky signs your logbook and closes it gently.' },
];

export const ACHIEVEMENTS = [
  ['First Takeoff', 'Leave the ground for the first time'], ['Ring Runner', 'Fly through 10 checkpoint rings'],
  ['Ring Master', 'Fly through 100 checkpoint rings'], ['Perfect Circuit', 'Clear every ring on a route'],
  ['Smooth Operator', 'Land with under 1 m/s sink'], ['Greased It', '5 smooth landings in a row'],
  ['Storm Chaser', 'Complete a route in a named storm'], ['Lightning Dodger', 'Complete a lightning storm route'],
  ['Night Owl', 'Complete a Midnight Atoll route'], ['Dawn Patrol', 'Complete 10 routes'],
  ['Half the Atlas', 'Land at 24 different airports'], ['Full Atlas', 'Land at all 48 airports'],
  ['Fuel Miser', 'Finish a route with 60% fuel left'], ['On Fumes', 'Land with under 5% fuel'],
  ['Speedster', 'Exceed 150 m/s'], ['Slow and Steady', 'Complete a route in the Condor'],
  ['Jet Age', 'Complete a route in a jet'], ['Heavy Hauler', 'Complete a route in the Sky Whale'],
  ['Star Collector', 'Earn 100 stars'], ['Constellation', 'Earn 500 stars'],
  ['Daily Devotee', 'Complete 7 daily sorties'], ['Crash and Learn', 'Crash, then complete the same route'],
  ['Untouchable', 'Complete 20 routes without crashing'], ['The Whole Book', 'Complete all 288 routes'],
].map(([name, cond], i) => ({ id: i, name, cond }));

export const TOTALS = {
  routes: ROUTES.length, airports: AIRPORTS.length, aircraft: AIRCRAFT.length,
  storms: STORMS.length, endings: ENDINGS.length, achievements: ACHIEVEMENTS.length,
  regions: REGIONS.length, stars: ROUTES.length * 3,
};

export function routeById(id) { return ROUTES[((id % 288) + 288) % 288]; }
export function dailyRoute(date = new Date()) {
  const key = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  return routeById(key * 37 % 288);
}
