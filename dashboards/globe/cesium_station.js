// Live CesiumJS 3D North Atlantic Geospatial Globe (Apache 2.0, zero Ion token)
// Drop-in compatible with earth_station.js mountEarth(el, options) API.

const WAYPOINTS = {
  pole: { id: 'pole', label: 'North Pole', lat: 88.8, lon: -28.0 },
  nuuk: { id: 'nuuk', label: 'Nuuk', lat: 64.18, lon: -51.72 },
  newfoundland: { id: 'newfoundland', label: "St. John's", lat: 47.56, lon: -52.71 },
  iceland: { id: 'iceland', label: 'Reykjavik', lat: 64.15, lon: -21.94 },
  edinburgh: { id: 'edinburgh', label: 'Edinburgh', lat: 55.95, lon: -3.19 },
};

const STORM_CENTER = { lat: 53.5, lon: -29.0 };
const SECTOR_CENTROIDS = {
  'NA-0411': { lat: 52.2, lon: -34.0 },
  'NA-0412': { lat: 52.8, lon: -31.5 },
  'NA-0413': { lat: 53.6, lon: -28.8 },
  'NA-0414': { lat: 54.2, lon: -26.5 },
  'NA-0415': { lat: 54.8, lon: -24.0 },
};

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function resolveStormCenter(stormCenter, sectors) {
  if (
    stormCenter &&
    Number.isFinite(Number(stormCenter.lat)) &&
    Number.isFinite(Number(stormCenter.lon)) &&
    Number(stormCenter.lat) >= -90 &&
    Number(stormCenter.lat) <= 90 &&
    Number(stormCenter.lon) >= -180 &&
    Number(stormCenter.lon) <= 180
  ) {
    return {
      lat: Number(Number(stormCenter.lat).toFixed(4)),
      lon: Number(Number(stormCenter.lon).toFixed(4)),
      source: String(stormCenter.source || 'weather_stream'),
    };
  }
  const lats = [];
  const lons = [];
  if (Array.isArray(sectors)) {
    for (const s of sectors) {
      const c = SECTOR_CENTROIDS[String(s || '').trim().toUpperCase()];
      if (c) {
        lats.push(c.lat);
        lons.push(c.lon);
      }
    }
  }
  if (lats.length) {
    return {
      lat: Number((lats.reduce((a, b) => a + b, 0) / lats.length).toFixed(4)),
      lon: Number((lons.reduce((a, b) => a + b, 0) / lons.length).toFixed(4)),
      source: 'sector_centroid',
    };
  }
  return { lat: STORM_CENTER.lat, lon: STORM_CENTER.lon, source: 'default' };
}

function formatStormSectors(sectors) {
  if (!Array.isArray(sectors) || !sectors.length) return 'NA-0412 / 0413 / 0414';
  const cleaned = sectors.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean);
  if (!cleaned.length) return 'NA-0412 / 0413 / 0414';
  if (cleaned.every((s) => s.startsWith('NA-')) && cleaned.length > 1) {
    return cleaned[0] + ' / ' + cleaned.slice(1).map((s) => s.slice(3)).join(' / ');
  }
  return cleaned.join(' / ');
}

function buildElevatedArc(Cesium, wpA, wpB, peakAltM, steps = 96) {
  const start = Cesium.Cartographic.fromDegrees(wpA.lon, wpA.lat);
  const end = Cesium.Cartographic.fromDegrees(wpB.lon, wpB.lat);
  const geodesic = new Cesium.EllipsoidGeodesic(start, end);
  const positions = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = geodesic.interpolateUsingFraction(t);
    const alt = Math.sin(t * Math.PI) * peakAltM + 18000;
    positions.push(Cesium.Cartesian3.fromRadians(pt.longitude, pt.latitude, alt));
  }
  return positions;
}

const STORM_TIER_PALETTES = {
  advisory: {
    label: 'ADVISORY',
    hex: '#F7C17A',
    bandRgb: [247, 193, 122],
    cloudRgb: [240, 212, 168],
    coreRgb: [255, 244, 214],
    labelText: '#FFF3D6',
    labelBg: '#231A0D',
  },
  gale: {
    label: 'GALE',
    hex: '#E88B3A',
    bandRgb: [232, 139, 58],
    cloudRgb: [244, 178, 108],
    coreRgb: [255, 232, 184],
    labelText: '#FFE4C2',
    labelBg: '#28150A',
  },
  severe: {
    label: 'SEVERE CYCLONE',
    hex: '#D9383A',
    bandRgb: [217, 56, 58],
    cloudRgb: [232, 112, 74],
    coreRgb: [247, 193, 122],
    labelText: '#FFD8D4',
    labelBg: '#2A0A12',
  },
};

function stormTierFromSeverityNorm(norm) {
  const s = clampNum(Number(norm) || 0, 0, 1);
  if (s < 0.35) return 'advisory';
  if (s < 0.65) return 'gale';
  return 'severe';
}

function createStormCloudFieldCanvas(tierKey) {
  const pal = STORM_TIER_PALETTES[tierKey] || STORM_TIER_PALETTES.severe;
  const [cr, cg, cb] = pal.cloudRgb;
  const [br, bg, bb] = pal.bandRgb;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  // Soft wide barometric moisture canopy (feathered, zero banding)
  const canopy = ctx.createRadialGradient(cx, cy, 18, cx, cy, 250);
  canopy.addColorStop(0.0, `rgba(${br}, ${bg}, ${bb}, 0.50)`);
  canopy.addColorStop(0.32, `rgba(${cr}, ${cg}, ${cb}, 0.34)`);
  canopy.addColorStop(0.64, `rgba(${cr}, ${cg}, ${cb}, 0.16)`);
  canopy.addColorStop(0.86, `rgba(${cr}, ${cg}, ${cb}, 0.05)`);
  canopy.addColorStop(1.0, `rgba(${cr}, ${cg}, ${cb}, 0.0)`);
  ctx.fillStyle = canopy;
  ctx.fillRect(0, 0, size, size);

  // Delicate concentric isobar contour bands
  ctx.save();
  const isobarRadii = [96, 148, 200, 236];
  isobarRadii.forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.24 - idx * 0.042).toFixed(3)})`;
    ctx.lineWidth = idx === 0 ? 1.8 : 1.25;
    ctx.setLineDash(idx % 2 === 0 ? [12, 8] : [6, 10]);
    ctx.stroke();
  });
  ctx.restore();

  // Outer wispy inflow streaks
  ctx.save();
  ctx.setLineDash([]);
  for (let arm = 0; arm < 6; arm++) {
    const baseAngle = (arm / 6) * Math.PI * 2;
    for (let step = 0; step < 26; step++) {
      const f = step / 25;
      const r = 82 + f * 158;
      const theta = baseAngle + f * 1.95;
      const x = cx + Math.cos(theta) * r;
      const y = cy + Math.sin(theta) * r;
      const puffR = 16 + f * 22;
      const alpha = (1 - f) * 0.12;
      const g = ctx.createRadialGradient(x, y, 1, x, y, puffR);
      g.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`);
      g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  return c;
}

function createCycloneSpiralCanvas(tierKey, img, southernHemisphere = false) {
  const pal = STORM_TIER_PALETTES[tierKey] || STORM_TIER_PALETTES.severe;
  const [br, bg, bb] = pal.bandRgb;
  const [cr, cg, cb] = pal.cloudRgb;
  const [er, eg, eb] = pal.coreRgb;
  const size = 768;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const dir = southernHemisphere ? -1 : 1;

  // Inner convective halo
  const halo = ctx.createRadialGradient(cx, cy, 24, cx, cy, 350);
  halo.addColorStop(0.0, `rgba(${er}, ${eg}, ${eb}, 0.12)`);
  halo.addColorStop(0.14, `rgba(${br}, ${bg}, ${bb}, 0.62)`);
  halo.addColorStop(0.45, `rgba(${br}, ${bg}, ${bb}, 0.30)`);
  halo.addColorStop(0.78, `rgba(${cr}, ${cg}, ${cb}, 0.10)`);
  halo.addColorStop(1.0, `rgba(${cr}, ${cg}, ${cb}, 0.0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Subtle satellite micro-texture blend when cyclone.webp is loaded
  if (img && img.naturalWidth) {
    ctx.save();
    ctx.globalAlpha = tierKey === 'severe' ? 0.28 : 0.18;
    if (southernHemisphere) {
      ctx.translate(size, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(img, 54, 54, size - 108, size - 108);
    ctx.restore();
  }

  // 4 primary logarithmic spiral rain/cloud bands + 4 thinner secondary feeder bands
  const primaryArms = 4;
  for (let arm = 0; arm < primaryArms; arm++) {
    const startAngle = (arm / primaryArms) * Math.PI * 2;
    const steps = 62;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const theta = startAngle + dir * (f * 3.35);
      const r = 44 * Math.exp(f * 2.02); // ~44px -> ~332px
      if (r > 348) break;
      const x = cx + Math.cos(theta) * r;
      const y = cy + Math.sin(theta) * r;
      const puffR = 15 + Math.pow(f, 0.85) * 44;
      const density = Math.sin(Math.min(1, f * 1.15) * Math.PI) * (1 - f * 0.42);
      const alpha = clampNum(density * (tierKey === 'severe' ? 0.72 : tierKey === 'gale' ? 0.62 : 0.52), 0.03, 0.78);
      const mix = f < 0.35 ? 0.0 : (f - 0.35) / 0.65;
      const pr = Math.round(br * (1 - mix) + cr * mix);
      const pg = Math.round(bg * (1 - mix) + cg * mix);
      const pb = Math.round(bb * (1 - mix) + cb * mix);
      const g = ctx.createRadialGradient(x, y, 2, x, y, puffR);
      g.addColorStop(0.0, `rgba(${pr}, ${pg}, ${pb}, ${alpha.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(${pr}, ${pg}, ${pb}, ${(alpha * 0.42).toFixed(3)})`);
      g.addColorStop(1.0, `rgba(${pr}, ${pg}, ${pb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Secondary feeder band offset by 45 deg
    const secStart = startAngle + (Math.PI / primaryArms);
    for (let i = 0; i <= 36; i++) {
      const f = i / 36;
      const theta = secStart + dir * (f * 2.65);
      const r = 64 * Math.exp(f * 1.62);
      if (r > 335) break;
      const x = cx + Math.cos(theta) * r;
      const y = cy + Math.sin(theta) * r;
      const puffR = 11 + f * 26;
      const alpha = (1 - f) * (tierKey === 'severe' ? 0.36 : 0.28);
      const g = ctx.createRadialGradient(x, y, 1, x, y, puffR);
      g.addColorStop(0.0, `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`);
      g.addColorStop(1.0, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Luminous eyewall ring around calm dark eye
  const eyewall = ctx.createRadialGradient(cx, cy, 12, cx, cy, 92);
  eyewall.addColorStop(0.0, 'rgba(11, 18, 32, 0.72)');
  eyewall.addColorStop(0.26, 'rgba(11, 18, 32, 0.45)');
  eyewall.addColorStop(0.46, `rgba(${er}, ${eg}, ${eb}, 0.96)`);
  eyewall.addColorStop(0.68, `rgba(${br}, ${bg}, ${bb}, 0.72)`);
  eyewall.addColorStop(1.0, `rgba(${br}, ${bg}, ${bb}, 0.0)`);
  ctx.fillStyle = eyewall;
  ctx.beginPath();
  ctx.arc(cx, cy, 96, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

function createEyewallCoreCanvas(tierKey) {
  const pal = STORM_TIER_PALETTES[tierKey] || STORM_TIER_PALETTES.severe;
  const [br, bg, bb] = pal.bandRgb;
  const [er, eg, eb] = pal.coreRgb;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 122);
  g.addColorStop(0.0, 'rgba(11, 18, 32, 0.55)');
  g.addColorStop(0.22, `rgba(${er}, ${eg}, ${eb}, 0.92)`);
  g.addColorStop(0.45, `rgba(${br}, ${bg}, ${bb}, 0.65)`);
  g.addColorStop(0.75, `rgba(${br}, ${bg}, ${bb}, 0.18)`);
  g.addColorStop(1.0, `rgba(${br}, ${bg}, ${bb}, 0.0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}


const VALID_VEHICLE_ICONS = ['sleigh', 'airplane', 'ship', 'none'];
const VEHICLE_LOOP_SEC = 16.0;
const VEHICLE_PHASE_OFFSET = 0.36;
const VEHICLE_ALT_BOOST_M = 45000;

function normalizeVehicleIcon(name) {
  const v = String(name || 'sleigh').trim().toLowerCase();
  return VALID_VEHICLE_ICONS.includes(v) ? v : 'sleigh';
}

const VALID_THEMES = ['northpole', 'flight-ops', 'tactical', 'executive'];
const THEME_CONFIGS = {
  northpole: {
    main: '#FFBE53',
    bypass: '#40EAFF',
    storm: '#FF5647',
    dark: '#6C7CA3',
    atmoHue: 0.02,
    atmoSat: 0.22,
    atmoBright: 0.12,
    globeBase: '#07132B',
    vehicleBypass: { fill: '#74f0ff', hi: '#ecfdff', stroke: '#042536', glow: '#74f0ff' },
    vehicleWatch: { fill: '#f6d379', hi: '#fff8de', stroke: '#2e1f05', glow: '#f6d379' },
  },
  'flight-ops': {
    main: '#F5B942',
    bypass: '#38D9FF',
    storm: '#FF4D67',
    dark: '#4D617D',
    atmoHue: -0.02,
    atmoSat: 0.18,
    atmoBright: 0.10,
    globeBase: '#050E1C',
    vehicleBypass: { fill: '#38d9ff', hi: '#e0faff', stroke: '#031e2e', glow: '#38d9ff' },
    vehicleWatch: { fill: '#f5b942', hi: '#fef3c7', stroke: '#291c04', glow: '#f5b942' },
  },
  tactical: {
    main: '#E5A939',
    bypass: '#39E58C',
    storm: '#FF425E',
    dark: '#3D5248',
    atmoHue: -0.14,
    atmoSat: 0.06,
    atmoBright: 0.05,
    globeBase: '#040A08',
    vehicleBypass: { fill: '#39e58c', hi: '#d9ffea', stroke: '#052214', glow: '#39e58c' },
    vehicleWatch: { fill: '#e5a939', hi: '#fef0c7', stroke: '#241804', glow: '#e5a939' },
  },
  executive: {
    main: '#C7D2E2',
    bypass: '#60A5FA',
    storm: '#F43F5E',
    dark: '#5B677A',
    atmoHue: 0.0,
    atmoSat: -0.08,
    atmoBright: 0.07,
    globeBase: '#080C14',
    vehicleBypass: { fill: '#93c5fd', hi: '#eff6ff', stroke: '#0c1c36', glow: '#60a5fa' },
    vehicleWatch: { fill: '#dbe4f0', hi: '#ffffff', stroke: '#161f2e', glow: '#c7d2e2' },
  },
};

function normalizeThemeName(name) {
  const v = String(name || 'northpole').trim().toLowerCase();
  return VALID_THEMES.includes(v) ? v : 'northpole';
}

function getPhasePalette(phase, colorOverride = null, themeName = 'northpole') {
  if (colorOverride === 'gold') {
    return {
      key: 'gold',
      fill: '#ffd35c',
      hi: '#fff9df',
      stroke: '#331d02',
      glow: '#ffbe3b',
    };
  }
  const tKey = normalizeThemeName(themeName);
  const tCfg = THEME_CONFIGS[tKey] || THEME_CONFIGS.northpole;
  if (phase === 'storm') {
    return {
      key: `${tKey}:storm`,
      fill: tCfg.storm,
      hi: '#ffd8de',
      stroke: '#36070f',
      glow: tCfg.storm,
    };
  }
  if (phase === 'hold') {
    return {
      key: `${tKey}:hold`,
      fill: '#f6b84c',
      hi: '#fff6d6',
      stroke: '#3d2503',
      glow: '#f59e0b',
    };
  }
  if (phase === 'bypass') {
    return {
      key: `${tKey}:bypass`,
      ...tCfg.vehicleBypass,
    };
  }
  return {
    key: `${tKey}:watch`,
    ...tCfg.vehicleWatch,
  };
}

const vehicleSvgCache = new Map();

function getVehicleSvgDataUri(iconType, phase, flipDir = 'N', colorOverride = null, themeName = 'northpole') {
  const palette = getPhasePalette(phase, colorOverride, themeName);
  const dirKey = iconType === 'sleigh' ? (flipDir === 'L' ? 'L' : 'R') : 'N';
  const cacheKey = `${iconType}:${palette.key}:${dirKey}`;
  if (vehicleSvgCache.has(cacheKey)) {
    return vehicleSvgCache.get(cacheKey);
  }

  let svg = '';
  const { fill, hi, stroke, glow } = palette;

  if (iconType === 'sleigh') {
    const flipWrapOpen = dirKey === 'L' ? '<g transform="translate(116,0) scale(-1,1)">' : '<g>';
    svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="116" height="72" viewBox="0 0 116 72">',
      '<defs>',
      '<radialGradient id="vg" cx="52%" cy="52%" r="48%">',
      `<stop offset="0%" stop-color="${glow}" stop-opacity="0.62"/>`,
      `<stop offset="55%" stop-color="${glow}" stop-opacity="0.24"/>`,
      `<stop offset="100%" stop-color="${glow}" stop-opacity="0"/>`,
      '</radialGradient>',
      '</defs>',
      '<ellipse cx="58" cy="38" rx="54" ry="30" fill="url(#vg)"/>',
      flipWrapOpen,
      // Harness reins
      `<path d="M56 36 C65 38 72 34 80 30" fill="none" stroke="${hi}" stroke-width="1.8" stroke-linecap="round" opacity="0.92"/>`,
      // Sleigh runner (curved front tip)
      `<path d="M12 52 L54 52 C61 52 65 48 65 43 C65 40 62.5 39 60.5 40.5" fill="none" stroke="${stroke}" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="M12 52 L54 52 C61 52 65 48 65 43 C65 40 62.5 39 60.5 40.5" fill="none" stroke="${hi}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
      // Runner struts
      `<path d="M23 44 L21 52 M46 44 L48 52" stroke="${fill}" stroke-width="2.4" stroke-linecap="round"/>`,
      // Gift sack in back of sleigh
      `<path d="M18 35 C15 26 21 19 29 21 C34 22 36 28 34 36 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M22 22 L20 18 L26 20" fill="${hi}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`,
      // Santa silhouette seated at helm
      `<circle cx="40" cy="24" r="4.5" fill="${hi}" stroke="${stroke}" stroke-width="1.8"/>`,
      `<path d="M36 21 C38 15 44 15 46 20 L48 18" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="M34 36 C34 29 38 28 43 29 C46 30 47 33 47 37 Z" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      // Sleigh body
      `<path d="M14 29 C19 30 22 36 28 36 L47 36 C51 36 53 31 58 29 C57 38 53 45 45 45 L21 45 C15 45 13 37 14 29 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<path d="M20 39 L47 39" stroke="${hi}" stroke-width="1.6" stroke-linecap="round" opacity="0.9"/>`,
      // Prancing lead reindeer
      `<path d="M76 38 C79 34 86 33 93 34 C96 31 98 26 101 24 C103 23 106 24 107 26 C105 28 102 29 100 31 C99 35 98 39 95 41 L99 50 L95 50 L91 42 L82 42 L77 50 L73 50 L77 41 L73 39 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.1" stroke-linejoin="round"/>`,
      // Antlers
      `<path d="M99 24 L96 16 M98 19 L102 16 M101 23 L104 17" fill="none" stroke="${hi}" stroke-width="1.8" stroke-linecap="round"/>`,
      // Luminous nose beacon
      `<circle cx="107.5" cy="25.5" r="2.6" fill="#ff4d5a" stroke="${hi}" stroke-width="0.9"/>`,
      '</g>',
      '</svg>',
    ].join('');
  } else if (iconType === 'airplane') {
    svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">',
      '<defs>',
      '<radialGradient id="vg" cx="50%" cy="50%" r="48%">',
      `<stop offset="0%" stop-color="${glow}" stop-opacity="0.58"/>`,
      `<stop offset="55%" stop-color="${glow}" stop-opacity="0.22"/>`,
      `<stop offset="100%" stop-color="${glow}" stop-opacity="0"/>`,
      '</radialGradient>',
      '</defs>',
      '<circle cx="48" cy="48" r="44" fill="url(#vg)"/>',
      // Sleek top-down commercial/flight-ops jet pointing UP (North)
      `<path d="M48 11 C51.2 11 53.2 17 53.4 25 L53.4 37 L82 52 L82 58 L53.4 50 L53.2 68 L66 76 L66 81 L48 76.5 L30 81 L30 76 L42.8 68 L42.6 50 L14 58 L14 52 L42.6 37 L42.6 25 C42.8 17 44.8 11 48 11 Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>`,
      // Engine nacelles & centerline highlight
      `<ellipse cx="34" cy="46" rx="2.4" ry="5.5" fill="${hi}" stroke="${stroke}" stroke-width="1.2"/>`,
      `<ellipse cx="62" cy="46" rx="2.4" ry="5.5" fill="${hi}" stroke="${stroke}" stroke-width="1.2"/>`,
      `<path d="M48 16 L48 71" stroke="${hi}" stroke-width="2" stroke-linecap="round" opacity="0.88"/>`,
      `<path d="M45.5 21 C47 18.5 49 18.5 50.5 21" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`,
      '</svg>',
    ].join('');
  } else {
    // ship: sleek top-down maritime cargo vessel pointing UP (North)
    svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">',
      '<defs>',
      '<radialGradient id="vg" cx="50%" cy="50%" r="48%">',
      `<stop offset="0%" stop-color="${glow}" stop-opacity="0.58"/>`,
      `<stop offset="55%" stop-color="${glow}" stop-opacity="0.22"/>`,
      `<stop offset="100%" stop-color="${glow}" stop-opacity="0"/>`,
      '</radialGradient>',
      '</defs>',
      '<circle cx="48" cy="48" r="44" fill="url(#vg)"/>',
      // Subtle stern wake
      `<path d="M41 82 L36 90 M55 82 L60 90 M48 83 L48 91" stroke="${hi}" stroke-width="1.8" stroke-linecap="round" opacity="0.65"/>`,
      // Hull pointing UP
      `<path d="M48 12 C56 20 61 31 61 44 L60 76 C60 80 56 83 48 83 C40 83 36 80 36 76 L35 44 C35 31 40 20 48 12 Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>`,
      // Cargo container bays
      `<rect x="40" y="30" width="16" height="9" rx="1.5" fill="${hi}" stroke="${stroke}" stroke-width="1.4" opacity="0.92"/>`,
      `<rect x="40" y="42" width="16" height="9" rx="1.5" fill="${hi}" stroke="${stroke}" stroke-width="1.4" opacity="0.86"/>`,
      `<rect x="40" y="54" width="16" height="9" rx="1.5" fill="${hi}" stroke="${stroke}" stroke-width="1.4" opacity="0.92"/>`,
      // Aft bridge superstructure
      `<rect x="39" y="67" width="18" height="7" rx="2" fill="${stroke}" stroke="${hi}" stroke-width="1.5"/>`,
      '</svg>',
    ].join('');
  }

  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  vehicleSvgCache.set(cacheKey, uri);
  return uri;
}

function liftCartesian(Cesium, pos, boostM, out) {
  const mag = Cesium.Cartesian3.magnitude(pos);
  if (!mag || !Number.isFinite(mag)) return Cesium.Cartesian3.clone(pos, out);
  const scale = (mag + boostM) / mag;
  return Cesium.Cartesian3.multiplyByScalar(pos, scale, out);
}

function samplePathPosition(Cesium, path, u, boostM, out) {
  if (!path || path.length === 0) return Cesium.Cartesian3.clone(Cesium.Cartesian3.ZERO, out);
  if (path.length === 1) return liftCartesian(Cesium, path[0], boostM, out);
  const clamped = Math.max(0, Math.min(1, u));
  const fIdx = clamped * (path.length - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(path.length - 1, i0 + 1);
  const frac = fIdx - i0;
  Cesium.Cartesian3.lerp(path[i0], path[i1], frac, out);
  return liftCartesian(Cesium, out, boostM, out);
}

export function mountCesiumEarth(el, options = {}) {
  const Cesium = window.Cesium;
  if (!Cesium) {
    throw new Error('CesiumJS global not loaded');
  }

  // Zero Cesium Ion dependency
  Cesium.Ion.defaultAccessToken = '';

  let phase = options.initialPhase || 'watch';
  let textOnly = Boolean(options.textOnly);
  let textOnlyReason = options.textOnlyReason || '';
  let modeLabel = options.modeLabel || 'REHEARSAL';
  let incidentId = options.incidentId || 'none';
  let bypassProgress = 1.0;
  let deterministicTime = null;
  let viewLat = 55.5;
  let viewLon = -31.0;
  const globeOnly = Boolean(options.globeOnly);
  const observatoryGold = Boolean(options.observatoryGold);
  const cleanSphere = Boolean(options.cleanSphere);
  const polarV3 = Boolean(options.polarV3);
  const defaultViewRange = globeOnly ? 24000000 : (options.propMode ? 29000000 : 16800000);
  let viewRange = Number.isFinite(Number(options.viewRange)) && Number(options.viewRange) > 0
    ? Number(options.viewRange)
    : defaultViewRange;
  let activeTheme = normalizeThemeName(options.theme);
  let vehicleIcon = normalizeVehicleIcon(options.vehicleIcon);
  let vehicleColorOverride = options.vehicleColor === 'gold' ? 'gold' : null;
  let vehiclePathOverride = null;
  let vehicleProgressOverride = null;
  let vehicleScale = Number.isFinite(Number(options.vehicleScale)) && Number(options.vehicleScale) > 0
    ? Number(options.vehicleScale)
    : 1.0;
  let disposed = false;

  const transparentObservatoryBackdrop = observatoryGold && !cleanSphere;
  const root = document.createElement('div');
  root.className = 'cesium-earth-root';
  root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;border-radius:8px;background:' + (transparentObservatoryBackdrop ? 'transparent' : '#060B1A') + ';';
  const creditDiv = document.createElement('div');
  creditDiv.style.cssText = 'display:none;';
  el.append(root, creditDiv);

  const viewer = new Cesium.Viewer(root, {
    animation: false,
    baseLayerPicker: false,
    fullscreenButton: false,
    vrButton: false,
    geocoder: false,
    homeButton: false,
    infoBox: false,
    sceneModePicker: false,
    selectionIndicator: false,
    timeline: false,
    navigationHelpButton: false,
    navigationInstructionsInitiallyVisible: false,
    creditContainer: creditDiv,
    baseLayer: false,
    skyBox: false,
    skyAtmosphere: new Cesium.SkyAtmosphere(),
    contextOptions: {
      webgl: {
        alpha: transparentObservatoryBackdrop,
        antialias: true,
        preserveDrawingBuffer: true,
      },
    },
    requestRenderMode: Boolean(options.deterministic),
    maximumRenderTimeChange: Infinity,
  });

  const scene = viewer.scene;
  const globe = scene.globe;
  scene.backgroundColor = transparentObservatoryBackdrop
    ? Cesium.Color.TRANSPARENT
    : (options.propMode ? Cesium.Color.BLACK : Cesium.Color.fromCssColorString('#060B1A'));
  if (transparentObservatoryBackdrop) {
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
  }
  scene.highDynamicRange = false;
  scene.fog.enabled = true;
  scene.fog.density = 0.0001;
  scene.sun = undefined;
  scene.moon = undefined;

  if (scene.skyAtmosphere) {
    if (polarV3 && cleanSphere) {
      scene.skyAtmosphere.show = false;
    } else if (polarV3) {
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.hueShift = -0.02;
      scene.skyAtmosphere.saturationShift = -0.10;
      scene.skyAtmosphere.brightnessShift = -0.14;
    } else if (observatoryGold) {
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.hueShift = -0.05;
      scene.skyAtmosphere.saturationShift = -0.24;
      scene.skyAtmosphere.brightnessShift = cleanSphere ? -0.34 : -0.28;
    } else {
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.hueShift = 0.02;
      scene.skyAtmosphere.saturationShift = 0.22;
      scene.skyAtmosphere.brightnessShift = 0.12;
    }
  }

  globe.enableLighting = false;
  globe.showGroundAtmosphere = !observatoryGold;
  globe.baseColor = Cesium.Color.fromCssColorString(observatoryGold ? '#051234' : '#07132B');
  globe.maximumScreenSpaceError = 1.5;

  // Layer 0: Guaranteed offline-safe Earth base (Observatory cobalt-and-gold or twilight city-lights)
  let baseReady = false;
  let cycloneReady = false;
  const baseTexUrl = (observatoryGold || polarV3 || !(typeof options !== 'undefined' && options && options.useTwilightFallback)) ? './public/earth/observatory_gold_polar_v3.webp' : './public/earth/twilight.webp';
  Cesium.SingleTileImageryProvider.fromUrl(baseTexUrl, {
    rectangle: Cesium.Rectangle.MAX_VALUE,
  }).then((provider) => {
    if (disposed) return;
    const baseLayer = viewer.imageryLayers.addImageryProvider(provider, 0);
    if (observatoryGold) {
      baseLayer.brightness = 1.06;
      baseLayer.contrast = 1.08;
      baseLayer.saturation = 1.06;
      baseLayer.gamma = 0.96;
    } else {
      baseLayer.brightness = 1.08;
      baseLayer.contrast = 1.12;
    }
    baseReady = true;
    if (!disposed && !viewer.isDestroyed()) {
      viewer.scene.requestRender();
    }
  }).catch(() => {});

  // Layer 1: Live Esri World Imagery (skipped in observatoryGold mode to preserve cobalt-and-gold palette)
  if (!observatoryGold) {
    try {
      const esriProvider = new Cesium.UrlTemplateImageryProvider({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 10,
        credit: 'Esri World Imagery',
      });
      const esriLayer = viewer.imageryLayers.addImageryProvider(esriProvider);
      esriLayer.alpha = 0.62;
      esriLayer.brightness = 0.48;
      esriLayer.contrast = 1.32;
      esriLayer.saturation = 0.88;
      esriLayer.gamma = 0.92;
    } catch (_) {}
  }

  // Precompute 3D elevated flight corridors
  const mainArcs = [
    buildElevatedArc(Cesium, WAYPOINTS.pole, WAYPOINTS.nuuk, 320000, 96),
    buildElevatedArc(Cesium, WAYPOINTS.nuuk, WAYPOINTS.newfoundland, 240000, 96),
    buildElevatedArc(Cesium, WAYPOINTS.newfoundland, WAYPOINTS.edinburgh, 460000, 120),
  ];

  const bypassArcs = [
    buildElevatedArc(Cesium, WAYPOINTS.pole, WAYPOINTS.nuuk, 320000, 96),
    buildElevatedArc(Cesium, WAYPOINTS.nuuk, WAYPOINTS.iceland, 290000, 96),
    buildElevatedArc(Cesium, WAYPOINTS.iceland, WAYPOINTS.edinburgh, 240000, 96),
  ];

  let GOLD = Cesium.Color.fromCssColorString('#FFBE53');
  let CYAN = Cesium.Color.fromCssColorString('#40EAFF');
  let SCARLET = Cesium.Color.fromCssColorString('#FF5647');
  let DARK_ROUTE = Cesium.Color.fromCssColorString('#6C7CA3');
  let AMBER = Cesium.Color.fromCssColorString('#FFBE53');
  const HOLD_AMBER = Cesium.Color.fromCssColorString('#F6B84C');
  const HOLD_AMBER_DEEP = Cesium.Color.fromCssColorString('#F59E0B');

  function applyThemeToScene(themeName) {
    activeTheme = normalizeThemeName(themeName);
    const cfg = THEME_CONFIGS[activeTheme] || THEME_CONFIGS.northpole;
    GOLD = Cesium.Color.fromCssColorString(cfg.main);
    CYAN = Cesium.Color.fromCssColorString(cfg.bypass);
    SCARLET = Cesium.Color.fromCssColorString(cfg.storm);
    DARK_ROUTE = Cesium.Color.fromCssColorString(cfg.dark);
    AMBER = Cesium.Color.fromCssColorString(cfg.main);
    if (scene.skyAtmosphere && !observatoryGold) {
      scene.skyAtmosphere.hueShift = cfg.atmoHue;
      scene.skyAtmosphere.saturationShift = cfg.atmoSat;
      scene.skyAtmosphere.brightnessShift = cfg.atmoBright;
    }
    globe.baseColor = Cesium.Color.fromCssColorString(cfg.globeBase);
  }
  applyThemeToScene(activeTheme);

  function getTimeSec() {
    return deterministicTime !== null ? deterministicTime : performance.now() / 1000;
  }

  // Main planned crossing entities
  const mainEntities = mainArcs.map((positions, idx) =>
    viewer.entities.add({
      id: `main-arc-${idx}`,
      polyline: {
        positions,
        width: new Cesium.CallbackProperty(() => {
          if (textOnly) return 0;
          if (phase === 'hold') return idx === 0 ? 6.5 : 3.5;
          if (phase === 'bypass' && idx > 0) return globeOnly ? 8 : 4;
          return 9;
        }, false),
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.28,
          taperPower: 1.0,
          color: new Cesium.CallbackProperty(() => {
            if (textOnly) return Cesium.Color.TRANSPARENT;
            if (phase === 'hold') {
              return idx === 0 ? HOLD_AMBER.withAlpha(0.68) : DARK_ROUTE.withAlpha(0.26);
            }
            if (phase === 'storm' && idx === 2) {
              const pulse = 0.78 + 0.22 * Math.sin(getTimeSec() * 4.0);
              return SCARLET.withAlpha(pulse);
            }
            if (phase === 'bypass' && idx > 0) {
              if (globeOnly) return GOLD.withAlpha(0.86);
              return idx === 2 ? SCARLET.withAlpha(0.32) : GOLD.withAlpha(0.24);
            }
            return GOLD.withAlpha(0.95);
          }, false),
        }),
      },
    })
  );

  // Traveling pulse beacon along planned Atlantic crossing (active in watch / storm)
  const fullMainPath = [...mainArcs[0], ...mainArcs[1].slice(1), ...mainArcs[2].slice(1)];
  const mainPulseEnt = viewer.entities.add({
    id: 'main-pulse',
    show: true,
    position: new Cesium.CallbackProperty(() => {
      const t = (getTimeSec() * 0.14) % 1;
      const idx = Math.min(fullMainPath.length - 1, Math.floor(t * fullMainPath.length));
      return fullMainPath[idx];
    }, false),
    point: {
      pixelSize: 12,
      color: Cesium.Color.WHITE,
      outlineColor: new Cesium.CallbackProperty(() => (phase === 'storm' ? SCARLET : GOLD), false),
      outlineWidth: 5,
    },
  });

  // Cyan ALT-B Northern Bypass Corridor (North Pole -> Nuuk -> Reykjavik -> Edinburgh)
  // In ?source=live mode with >=2 live S3 Parquet waypoints, dynamically plots through live sector coordinates in place.
  const defaultBypassFull = [...bypassArcs[1], ...bypassArcs[2].slice(1)];
  let activeBypassPath = defaultBypassFull;
  let liveWaypoints = [];
  let liveWaypointsActive = false;
  let liveWaypointsSig = '';
  let liveWaypointEnts = [];
  let worldSummaryMode = false;
  let worldRegionEnts = [];
  let worldRegionSig = '';
  let worldRegionsLitCount = 0;

  const bypassNorthEnt = viewer.entities.add({
    id: 'bypass-arc-north-leg',
    show: false,
    polyline: {
      positions: bypassArcs[0],
      width: 10,
      material: new Cesium.PolylineGlowMaterialProperty({
        glowPower: 0.34,
        color: new Cesium.CallbackProperty(() => CYAN.withAlpha(0.95), false),
      }),
    },
  });

  const bypassCorridorEnt = viewer.entities.add({
    id: 'bypass-arc-corridor',
    show: false,
    polyline: {
      positions: new Cesium.CallbackProperty(() => {
        const path = activeBypassPath;
        const count = Math.max(2, Math.floor(bypassProgress * path.length));
        return path.slice(0, count);
      }, false),
      width: 11,
      material: new Cesium.PolylineGlowMaterialProperty({
        glowPower: 0.36,
        color: new Cesium.CallbackProperty(() => CYAN, false),
      }),
    },
  });

  // Traveling pulse along ALT-B corridor
  const bypassPulseEnt = viewer.entities.add({
    id: 'bypass-pulse',
    show: false,
    position: new Cesium.CallbackProperty(() => {
      const path = activeBypassPath;
      const t = (getTimeSec() * 0.22) % 1;
      const idx = Math.min(path.length - 1, Math.floor(t * path.length));
      return path[idx];
    }, false),
    point: {
      pixelSize: 13,
      color: Cesium.Color.WHITE,
      outlineColor: new Cesium.CallbackProperty(() => CYAN, false),
      outlineWidth: 6,
    },
  });


  let candidateProbeAlpha = 0.0;
  let stormAvoided = false;
  const candidateProbeEnt = viewer.entities.add({
    id: 'candidate-northern-probe',
    show: false,
    polyline: {
      positions: defaultBypassFull,
      width: 5.5,
      material: new Cesium.PolylineDashMaterialProperty({
        color: new Cesium.CallbackProperty(
          () => Cesium.Color.fromCssColorString('#67E8F9').withAlpha(candidateProbeAlpha),
          false
        ),
        gapColor: new Cesium.CallbackProperty(
          () => Cesium.Color.fromCssColorString('#F7C17A').withAlpha(candidateProbeAlpha * 0.22),
          false
        ),
        dashLength: 22.0,
      }),
    },
  });

  // Swappable animated vehicle billboard + subtle trailing glow dot along the active 3D corridor
  const toWindowCoords =
    Cesium.SceneTransforms.worldToWindowCoordinates ||
    Cesium.SceneTransforms.wgs84ToWindowCoordinates;

  const vehiclePosScratch = new Cesium.Cartesian3();
  const vehicleAheadScratch = new Cesium.Cartesian3();
  const vehicleTrailScratch = new Cesium.Cartesian3();
  const winCurScratch = new Cesium.Cartesian2();
  const winAheadScratch = new Cesium.Cartesian2();

  let vehiclePos = Cesium.Cartesian3.clone(fullMainPath[0]);
  let vehicleTrailPos = Cesium.Cartesian3.clone(fullMainPath[0]);
  let vehicleRotation = 0;
  let vehicleFlipDir = 'R';
  let vehicleImageUri = getVehicleSvgDataUri(vehicleIcon === 'none' ? 'sleigh' : vehicleIcon, phase, 'R', vehicleColorOverride, activeTheme);
  let vehicleScreenPos = null;
  let lastVehicleEvalKey = '';

  // Closed smooth holding orbit around Nuuk safe boundary (64.18N, -51.72W)
  const HOLD_ORBIT_STEPS = 96;
  const HOLD_ORBIT_LAT_R = 1.45;
  const HOLD_ORBIT_LON_R = 3.55;
  const HOLD_ORBIT_ALT_M = 115000;
  const HOLD_ORBIT_LOOP_SEC = 10.0;
  const holdOrbitPath = [];
  for (let i = 0; i <= HOLD_ORBIT_STEPS; i++) {
    const theta = (i / HOLD_ORBIT_STEPS) * Math.PI * 2;
    const hLat = WAYPOINTS.nuuk.lat + Math.sin(theta) * HOLD_ORBIT_LAT_R;
    const hLon = WAYPOINTS.nuuk.lon + Math.cos(theta) * HOLD_ORBIT_LON_R;
    holdOrbitPath.push(Cesium.Cartesian3.fromDegrees(hLon, hLat, HOLD_ORBIT_ALT_M));
  }

  function getActiveVehiclePath() {
    if (phase === 'hold') {
      return holdOrbitPath;
    }
    if (phase === 'bypass' && bypassProgress > 0.05) {
      if (vehiclePathOverride === 'bypass-nuuk-edinburgh') {
        return activeBypassPath;
      }
      const fullBypass = [...bypassArcs[0], ...activeBypassPath.slice(1)];
      if (bypassProgress < 0.98) {
        const count = Math.max(2, Math.floor(bypassProgress * fullBypass.length));
        return fullBypass.slice(0, count);
      }
      return fullBypass;
    }
    return fullMainPath;
  }

  function refreshVehicleFrame(force = false) {
    if (disposed || viewer.isDestroyed()) return;
    const tSec = getTimeSec();
    const progKey = vehicleProgressOverride === null ? 'loop' : vehicleProgressOverride.toFixed(5);
    const evalKey = `${tSec.toFixed(4)}|${phase}|${vehicleIcon}|${vehicleColorOverride || 'auto'}|${vehiclePathOverride || 'std'}|${progKey}|${bypassProgress.toFixed(3)}|${liveWaypointsSig}`;
    if (!force && evalKey === lastVehicleEvalKey) return;
    lastVehicleEvalKey = evalKey;

    const path = getActiveVehiclePath();
    let u;
    const isHoldOrbit = phase === 'hold';
    if (vehicleProgressOverride !== null) {
      u = Math.max(0, Math.min(1, vehicleProgressOverride));
    } else if (isHoldOrbit) {
      const rawU = (tSec / HOLD_ORBIT_LOOP_SEC) % 1;
      u = rawU < 0 ? rawU + 1 : rawU;
    } else {
      const rawU = ((tSec / VEHICLE_LOOP_SEC) + VEHICLE_PHASE_OFFSET) % 1;
      u = rawU < 0 ? rawU + 1 : rawU;
    }
    const du = 0.008;
    const uCur = isHoldOrbit ? u : (u >= 1.0 - du ? Math.max(0, 1.0 - du) : u);
    const uAhead = isHoldOrbit ? ((u + du) % 1) : (u >= 1.0 - du ? 1.0 : Math.min(1.0, u + du));
    const uTrail = isHoldOrbit ? ((u - 0.025 + 1) % 1) : Math.max(0, u - 0.018);

    samplePathPosition(Cesium, path, u, VEHICLE_ALT_BOOST_M, vehiclePosScratch);
    samplePathPosition(Cesium, path, uAhead, VEHICLE_ALT_BOOST_M, vehicleAheadScratch);
    samplePathPosition(Cesium, path, uTrail, VEHICLE_ALT_BOOST_M - 8000, vehicleTrailScratch);

    Cesium.Cartesian3.clone(vehiclePosScratch, vehiclePos);
    Cesium.Cartesian3.clone(vehicleTrailScratch, vehicleTrailPos);

    let dx = 1;
    let dy = 0;
    try {
      if (typeof toWindowCoords === 'function' && viewer.scene) {
        const pCur = toWindowCoords(viewer.scene, uCur === u ? vehiclePosScratch : samplePathPosition(Cesium, path, uCur, VEHICLE_ALT_BOOST_M, new Cesium.Cartesian3()), winCurScratch);
        const pAhead = toWindowCoords(viewer.scene, vehicleAheadScratch, winAheadScratch);
        if (pCur && pAhead && Number.isFinite(pCur.x) && Number.isFinite(pAhead.x)) {
          vehicleScreenPos = { x: Number(pCur.x.toFixed(1)), y: Number(pCur.y.toFixed(1)) };
          const ddx = pAhead.x - pCur.x;
          const ddy = pAhead.y - pCur.y;
          if (Math.hypot(ddx, ddy) > 0.01) {
            dx = ddx;
            dy = ddy;
          }
        }
      }
    } catch (_) {}

    if (vehicleIcon === 'sleigh') {
      if (dx < 0) {
        vehicleFlipDir = 'L';
        const rawTilt = Math.atan2(dy, -dx);
        vehicleRotation = Math.max(-0.65, Math.min(0.65, rawTilt));
      } else {
        vehicleFlipDir = 'R';
        const rawTilt = -Math.atan2(dy, dx);
        vehicleRotation = Math.max(-0.65, Math.min(0.65, rawTilt));
      }
      vehicleImageUri = getVehicleSvgDataUri('sleigh', phase, vehicleFlipDir, vehicleColorOverride, activeTheme);
    } else if (vehicleIcon === 'airplane' || vehicleIcon === 'ship') {
      vehicleFlipDir = 'N';
      vehicleRotation = -Math.atan2(dx, -dy);
      vehicleImageUri = getVehicleSvgDataUri(vehicleIcon, phase, 'N', vehicleColorOverride, activeTheme);
    }
  }

  const vehicleTrailEnt = viewer.entities.add({
    id: 'vehicle-trail-dot',
    show: false,
    position: new Cesium.CallbackProperty(() => {
      refreshVehicleFrame();
      return vehicleTrailPos;
    }, false),
    point: {
      pixelSize: 8,
      color: new Cesium.CallbackProperty(() => {
        const pal = getPhasePalette(phase, vehicleColorOverride, activeTheme);
        return Cesium.Color.fromCssColorString(pal.hi).withAlpha(0.92);
      }, false),
      outlineColor: new Cesium.CallbackProperty(() => {
        const pal = getPhasePalette(phase, vehicleColorOverride, activeTheme);
        return Cesium.Color.fromCssColorString(pal.fill).withAlpha(0.72);
      }, false),
      outlineWidth: 4,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });

  const vehicleBillboardEnt = viewer.entities.add({
    id: 'route-vehicle-icon',
    show: false,
    position: new Cesium.CallbackProperty(() => {
      refreshVehicleFrame();
      return vehiclePos;
    }, false),
    billboard: {
      image: new Cesium.CallbackProperty(() => {
        refreshVehicleFrame();
        return vehicleImageUri;
      }, false),
      rotation: new Cesium.CallbackProperty(() => {
        refreshVehicleFrame();
        return vehicleRotation;
      }, false),
      width: new Cesium.CallbackProperty(() => Math.round((vehicleIcon === 'sleigh' ? 68 : 48) * vehicleScale), false),
      height: new Cesium.CallbackProperty(() => Math.round((vehicleIcon === 'sleigh' ? 42 : 48) * vehicleScale), false),
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      alignedAxis: Cesium.Cartesian3.ZERO,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });


  function clearLiveWaypointEntities() {
    for (const ent of liveWaypointEnts) {
      viewer.entities.remove(ent);
    }
    liveWaypointEnts = [];
  }

  function applyLiveRouteWaypoints(waypoints) {
    const valid = Array.isArray(waypoints)
      ? waypoints
          .filter((w) => {
            if (!w || typeof w !== 'object') return false;
            const lat = Number(w.lat);
            const lon = Number(w.lon);
            return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
          })
          .map((w) => ({
            sectorId: String(w.sectorId || w.sector_id || 'SECTOR').trim(),
            routeId: String(w.routeId || w.route_id || 'ALT-B').trim(),
            lat: Number(w.lat),
            lon: Number(w.lon),
            waypointCount: Math.max(1, Number(w.waypointCount || w.waypoint_count || 1) || 1),
            sampleWaypointId: w.sampleWaypointId || w.sample_waypoint_id || null,
            snapshotId: w.snapshotId || w.snapshot_id || null,
          }))
      : [];

    if (valid.length < 2) {
      if (!liveWaypointsActive && liveWaypointsSig === '') return;
      liveWaypoints = [];
      liveWaypointsActive = false;
      liveWaypointsSig = '';
      activeBypassPath = defaultBypassFull;
      clearLiveWaypointEntities();
      syncVisibility();
      viewer.scene.requestRender();
      notify();
      return;
    }

    const nextSig = valid
      .map((w) => `${w.sectorId}|${w.routeId}|${w.lat.toFixed(4)}|${w.lon.toFixed(4)}|${w.waypointCount}`)
      .join(';');
    if (nextSig === liveWaypointsSig && liveWaypointsActive) {
      return;
    }

    liveWaypoints = valid;
    liveWaypointsActive = true;
    liveWaypointsSig = nextSig;

    // Build continuous elevated geodesic arc: Nuuk -> Reykjavik (Atlantic approach) -> live S3 Parquet sectors in order
    const chain = [WAYPOINTS.nuuk, WAYPOINTS.iceland, ...valid];
    const combined = [];
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const peakAlt = i === 0 ? 290000 : (i === 1 ? 260000 : 190000);
      const seg = buildElevatedArc(Cesium, a, b, peakAlt, 72);
      if (i === 0) combined.push(...seg);
      else combined.push(...seg.slice(1));
    }
    activeBypassPath = combined.length >= 2 ? combined : defaultBypassFull;

    // Update live frost-cyan sector waypoint pins & labels cleanly in place
    clearLiveWaypointEntities();
    valid.forEach((wp, idx) => {
      const ent = viewer.entities.add({
        id: `live-wp-${wp.sectorId}-${idx}`,
        show: !textOnly && phase === 'bypass' && bypassProgress > 0.02,
        position: Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 28000),
        point: {
          pixelSize: 12,
          color: Cesium.Color.fromCssColorString('#E6FDFF'),
          outlineColor: CYAN,
          outlineWidth: 5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `${wp.sectorId} · ${wp.waypointCount} stops`,
          font: '700 13px ui-monospace, SFMono-Regular, Menlo, monospace',
          fillColor: Cesium.Color.fromCssColorString('#D6FBFF'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#061A2B').withAlpha(0.92),
          backgroundPadding: new Cesium.Cartesian2(8, 4),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          pixelOffset: idx % 2 === 0 ? new Cesium.Cartesian2(14, -14) : new Cesium.Cartesian2(14, 16),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          show: !globeOnly,
        },
      });
      liveWaypointEnts.push(ent);
    });

    syncVisibility();
    viewer.scene.requestRender();
    notify();
  }

  // 3D Live Weather-Driven Growing Cyclone System
  // Layered: outer barometric cloud field + rotating multi-arm logarithmic spiral + pulsing eyewall + 3 pressure rings + telemetry callout
  let stormWindKts = 58;
  let stormVisibilityM = 250;
  let stormPressureHpa = 984;
  let stormPressureDropHpa = 29;
  let stormSeverity = 5; // legacy 1..5 preserved for backward compatibility
  let stormSeverityNorm = 0.52; // normalized 0.0..1.0 driving color ramp, radius & spin
  let stormExplicitRadiusKm = null;
  let targetStormRadiusKm = 580;
  let renderedStormRadiusKm = 580;
  let stormColorTier = 'gale';
  let stormSectors = ['NA-0412', 'NA-0413', 'NA-0414'];
  let targetStormCenter = { lat: STORM_CENTER.lat, lon: STORM_CENTER.lon, source: 'default' };
  let renderedStormCenter = { lat: STORM_CENTER.lat, lon: STORM_CENTER.lon };
  let stormRadiusScale = 1.0;
  let stormSpinRadPerSec = 0.32;
  let stormPulseFreqScale = 1.0;
  let stormAlphaBoost = 1.0;
  let stormDiscAlpha = 0.90;
  let stormRingOutlineWidth = 2;
  let stormSpinAngle = 0;
  let stormCloudSpinAngle = 0;
  let stormPulsePhase = 0;
  let lastStormAnimTime = null;

  const stormTextureCache = {};
  let cycloneImgLoaded = null;

  function getStormTextures(tierKey, southernHemisphere) {
    const hemi = southernHemisphere ? 'S' : 'N';
    const key = tierKey + ':' + hemi + ':' + (cycloneImgLoaded ? 'img' : 'proc');
    if (!stormTextureCache[key]) {
      stormTextureCache[key] = {
        cloudUrl: createStormCloudFieldCanvas(tierKey).toDataURL('image/png'),
        spiralUrl: createCycloneSpiralCanvas(tierKey, cycloneImgLoaded, southernHemisphere).toDataURL('image/png'),
        eyewallUrl: createEyewallCoreCanvas(tierKey).toDataURL('image/png'),
      };
    }
    return stormTextureCache[key];
  }

  function getStormSeverityColor(alpha = 1.0) {
    const pal = STORM_TIER_PALETTES[stormColorTier] || STORM_TIER_PALETTES.severe;
    return Cesium.Color.fromCssColorString(pal.hex).withAlpha(clampNum(alpha, 0, 1));
  }

  function recomputeStormDerived(opts = {}) {
    const wind = clampNum(Number.isFinite(stormWindKts) ? stormWindKts : 58, 0, 175);
    const vis = clampNum(Number.isFinite(stormVisibilityM) ? stormVisibilityM : 250, 20, 5000);
    const pDrop = clampNum(Number.isFinite(stormPressureDropHpa) ? stormPressureDropHpa : Math.max(0, 1013 - stormPressureHpa), 0, 95);

    if (opts.explicitNorm !== undefined && opts.explicitNorm !== null) {
      stormSeverityNorm = clampNum(Number(opts.explicitNorm), 0, 1);
    } else {
      const windNorm = clampNum((wind - 22) / 92, 0, 1);
      const dropNorm = clampNum(pDrop / 68, 0, 1);
      stormSeverityNorm = clampNum(windNorm * 0.62 + dropNorm * 0.38, 0, 1);
    }

    stormColorTier = stormTierFromSeverityNorm(stormSeverityNorm);

    // Smooth radius scaling: ~180 km at low advisory -> ~950 km at severe Cat-4/5 cyclone
    if (stormExplicitRadiusKm !== null && Number.isFinite(stormExplicitRadiusKm)) {
      targetStormRadiusKm = clampNum(stormExplicitRadiusKm, 120, 1400);
    } else {
      targetStormRadiusKm = clampNum(180 + Math.pow(stormSeverityNorm, 0.92) * 770, 180, 950);
    }
    if (deterministicTime !== null || opts.snapRadius) {
      renderedStormRadiusKm = targetStormRadiusKm;
    }

    // Legacy scale alias (650 km -> 1.0x) so existing diagnostics/tests stay consistent
    stormRadiusScale = Number((targetStormRadiusKm / 650).toFixed(3));

    // Spin speed proportional to wind_kts & severity (counter-clockwise N. Hemisphere, clockwise S. Hemisphere)
    stormSpinRadPerSec = clampNum(0.14 + stormSeverityNorm * 0.60 + Math.max(0, wind - 100) * 0.0025, 0.12, 0.84);

    // Lower visibility & higher severity intensify pulse frequency and cloud density
    const whiteoutFactor = clampNum((320 - Math.min(vis, 1500)) / 260, -0.30, 1.0);
    stormPulseFreqScale = clampNum(0.75 + stormSeverityNorm * 0.85 + Math.max(0, whiteoutFactor) * 0.25, 0.65, 1.95);
    stormAlphaBoost = clampNum(0.78 + stormSeverityNorm * 0.42 + Math.max(0, whiteoutFactor) * 0.10, 0.70, 1.30);
    stormDiscAlpha = clampNum(0.74 + stormSeverityNorm * 0.24, 0.68, 0.98);
    stormRingOutlineWidth = stormSeverityNorm >= 0.65 ? 3 : 2;
  }

  function formatStormLabel() {
    const pal = STORM_TIER_PALETTES[stormColorTier] || STORM_TIER_PALETTES.severe;
    const secStr = formatStormSectors(stormSectors);
    const parts = [pal.label];
    if (Number.isFinite(stormPressureHpa) && stormPressureHpa > 800 && stormPressureHpa < 1050) {
      parts.push(Math.round(stormPressureHpa) + ' hPa');
    }
    if (Number.isFinite(stormWindKts) && stormWindKts > 0) {
      parts.push(Math.round(stormWindKts) + ' kt');
    }
    if (secStr) {
      parts.push(secStr);
    }
    return parts.join(' · ');
  }

  function advanceStormAnim() {
    if (disposed) return;
    const t = getTimeSec();
    const hemiDir = renderedStormCenter.lat < 0 ? -1 : 1; // CCW in N. Hemisphere, CW in S. Hemisphere
    if (deterministicTime !== null) {
      stormSpinAngle = hemiDir * t * stormSpinRadPerSec;
      stormCloudSpinAngle = hemiDir * t * stormSpinRadPerSec * 0.42;
      stormPulsePhase = t * stormPulseFreqScale;
      renderedStormCenter.lat = targetStormCenter.lat;
      renderedStormCenter.lon = targetStormCenter.lon;
      renderedStormRadiusKm = targetStormRadiusKm;
      lastStormAnimTime = t;
      return;
    }
    if (lastStormAnimTime === null) {
      lastStormAnimTime = t;
      return;
    }
    const dt = Math.max(0, Math.min(0.25, t - lastStormAnimTime));
    lastStormAnimTime = t;
    stormSpinAngle += hemiDir * dt * stormSpinRadPerSec;
    stormCloudSpinAngle += hemiDir * dt * stormSpinRadPerSec * 0.42;
    stormPulsePhase += dt * stormPulseFreqScale;
    const centerLerp = 1 - Math.exp(-dt * 12);
    const radiusLerp = 1 - Math.exp(-dt * 4.5);
    renderedStormCenter.lat += (targetStormCenter.lat - renderedStormCenter.lat) * centerLerp;
    renderedStormCenter.lon += (targetStormCenter.lon - renderedStormCenter.lon) * centerLerp;
    renderedStormRadiusKm += (targetStormRadiusKm - renderedStormRadiusKm) * radiusLerp;
  }

  recomputeStormDerived({ snapRadius: true });
  viewer.scene.preRender.addEventListener(advanceStormAnim);

  const initialStormTex = getStormTextures(stormColorTier, renderedStormCenter.lat < 0);
  let activeStormTextureSig = stormColorTier + ':' + (renderedStormCenter.lat < 0 ? 'S' : 'N') + ':proc';

  // Layer 1: Expanding Outer Barometric Cloud Field
  const stormCloudField = viewer.entities.add({
    id: 'storm-barometric-cloud-field',
    show: false,
    position: new Cesium.CallbackProperty(
      () => Cesium.Cartesian3.fromDegrees(renderedStormCenter.lon, renderedStormCenter.lat, 22000),
      false
    ),
    ellipse: {
      semiMajorAxis: new Cesium.CallbackProperty(() => renderedStormRadiusKm * 1000 * 1.12, false),
      semiMinorAxis: new Cesium.CallbackProperty(() => renderedStormRadiusKm * 1000 * 1.12, false),
      height: 22000,
      stRotation: new Cesium.CallbackProperty(() => stormCloudSpinAngle, false),
      material: new Cesium.ImageMaterialProperty({
        image: initialStormTex.cloudUrl,
        transparent: true,
        color: new Cesium.CallbackProperty(() => Cesium.Color.WHITE.withAlpha(clampNum(stormDiscAlpha * 0.88, 0.50, 0.94)), false),
      }),
    },
  });

  // Layer 2: Rotating Multi-Arm Logarithmic Cyclone Spiral
  const stormDisc = viewer.entities.add({
    id: 'storm-cyclone-disc',
    show: false,
    position: new Cesium.CallbackProperty(
      () => Cesium.Cartesian3.fromDegrees(renderedStormCenter.lon, renderedStormCenter.lat, 34000),
      false
    ),
    ellipse: {
      semiMajorAxis: new Cesium.CallbackProperty(() => renderedStormRadiusKm * 1000 * 0.96, false),
      semiMinorAxis: new Cesium.CallbackProperty(() => renderedStormRadiusKm * 1000 * 0.96, false),
      height: 34000,
      stRotation: new Cesium.CallbackProperty(() => stormSpinAngle, false),
      material: new Cesium.ImageMaterialProperty({
        image: initialStormTex.spiralUrl,
        transparent: true,
        color: new Cesium.CallbackProperty(() => Cesium.Color.WHITE.withAlpha(stormDiscAlpha), false),
      }),
    },
  });

  // Layer 3: Pulsing Luminous Eyewall Core
  const stormEyewallCore = viewer.entities.add({
    id: 'storm-eyewall-core',
    show: false,
    position: new Cesium.CallbackProperty(
      () => Cesium.Cartesian3.fromDegrees(renderedStormCenter.lon, renderedStormCenter.lat, 52000),
      false
    ),
    ellipse: {
      semiMajorAxis: new Cesium.CallbackProperty(
        () => renderedStormRadiusKm * 1000 * (0.22 + 0.03 * Math.sin(stormPulsePhase * 3.2)),
        false
      ),
      semiMinorAxis: new Cesium.CallbackProperty(
        () => renderedStormRadiusKm * 1000 * (0.22 + 0.03 * Math.sin(stormPulsePhase * 3.2)),
        false
      ),
      height: 52000,
      stRotation: new Cesium.CallbackProperty(() => stormSpinAngle * 1.35, false),
      material: new Cesium.ImageMaterialProperty({
        image: initialStormTex.eyewallUrl,
        transparent: true,
        color: new Cesium.CallbackProperty(
          () => Cesium.Color.WHITE.withAlpha(clampNum(0.76 + 0.20 * Math.sin(stormPulsePhase * 3.2), 0.55, 0.98)),
          false
        ),
      }),
    },
  });

  function refreshStormMaterials(force = false) {
    const hemi = renderedStormCenter.lat < 0 ? 'S' : 'N';
    const nextSig = stormColorTier + ':' + hemi + ':' + (cycloneImgLoaded ? 'img' : 'proc');
    if (!force && nextSig === activeStormTextureSig) return;
    activeStormTextureSig = nextSig;
    const tex = getStormTextures(stormColorTier, hemi === 'S');
    stormCloudField.ellipse.material = new Cesium.ImageMaterialProperty({
      image: tex.cloudUrl,
      transparent: true,
      color: new Cesium.CallbackProperty(() => Cesium.Color.WHITE.withAlpha(clampNum(stormDiscAlpha * 0.88, 0.50, 0.94)), false),
    });
    stormDisc.ellipse.material = new Cesium.ImageMaterialProperty({
      image: tex.spiralUrl,
      transparent: true,
      color: new Cesium.CallbackProperty(() => Cesium.Color.WHITE.withAlpha(stormDiscAlpha), false),
    });
    stormEyewallCore.ellipse.material = new Cesium.ImageMaterialProperty({
      image: tex.eyewallUrl,
      transparent: true,
      color: new Cesium.CallbackProperty(
        () => Cesium.Color.WHITE.withAlpha(clampNum(0.76 + 0.20 * Math.sin(stormPulsePhase * 3.2), 0.55, 0.98)),
        false
      ),
    });
  }

  const cycloneImg = new Image();
  cycloneImg.onload = () => {
    if (disposed) return;
    cycloneImgLoaded = cycloneImg;
    cycloneReady = true;
    refreshStormMaterials(true);
    if (!viewer.isDestroyed()) viewer.scene.requestRender();
  };
  cycloneImg.onerror = () => {
    cycloneReady = true;
  };
  cycloneImg.src = './public/earth/cyclone.webp';
  cycloneReady = true;

  // Layer 4: 3 Concentric Barometric Contour Rings scaled to renderedStormRadiusKm
  const ringConfigs = [
    { id: 'storm-ring-outer', frac: 1.04, alt: 18000, ampFrac: 0.030, freq: 2.1, alpha: 0.72 },
    { id: 'storm-ring-mid', frac: 0.68, alt: 48000, ampFrac: 0.026, freq: 2.7, alpha: 0.84 },
    { id: 'storm-ring-eye', frac: 0.28, alt: 82000, ampFrac: 0.032, freq: 3.4, alpha: 0.94 },
  ];
  const stormRingEnts = [];
  for (const rc of ringConfigs) {
    stormRingEnts.push(viewer.entities.add({
      id: rc.id,
      show: false,
      position: new Cesium.CallbackProperty(
        () => Cesium.Cartesian3.fromDegrees(renderedStormCenter.lon, renderedStormCenter.lat, rc.alt),
        false
      ),
      ellipse: {
        semiMajorAxis: new Cesium.CallbackProperty(
          () => renderedStormRadiusKm * 1000 * (rc.frac + Math.sin(stormPulsePhase * rc.freq) * rc.ampFrac),
          false
        ),
        semiMinorAxis: new Cesium.CallbackProperty(
          () => renderedStormRadiusKm * 1000 * (rc.frac + Math.sin(stormPulsePhase * rc.freq) * rc.ampFrac),
          false
        ),
        height: rc.alt,
        fill: false,
        outline: true,
        outlineWidth: new Cesium.CallbackProperty(() => stormRingOutlineWidth, false),
        outlineColor: new Cesium.CallbackProperty(
          () => {
            const scale = globeOnly ? 0.62 : 1.0;
            const a = clampNum(rc.alpha * stormAlphaBoost * scale, 0.25, 1.0);
            return phase === 'hold' ? AMBER.withAlpha(clampNum(a * 0.9, 0.25, 1.0)) : getStormSeverityColor(a);
          },
          false
        ),
      },
    }));
  }

  // Layer 5: Dynamic Wind & Pressure Callout anchored cleanly below storm perimeter
  const stormLabelEnt = viewer.entities.add({
    id: 'storm-sector-label',
    show: false,
    position: new Cesium.CallbackProperty(
      () => {
        const latOffset = Math.max(8.4, (renderedStormRadiusKm / 111.0) * 1.22);
        return Cesium.Cartesian3.fromDegrees(
          renderedStormCenter.lon,
          clampNum(renderedStormCenter.lat - latOffset, -84, 84),
          130000
        );
      },
      false
    ),
    label: {
      text: formatStormLabel(),
      font: '800 14px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      fillColor: Cesium.Color.fromCssColorString(STORM_TIER_PALETTES[stormColorTier].labelText),
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString(STORM_TIER_PALETTES[stormColorTier].labelBg).withAlpha(0.94),
      backgroundPadding: new Cesium.Cartesian2(11, 6),
      style: Cesium.LabelStyle.FILL,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });

  function applyStormMetrics(metrics = {}) {
    if (!metrics || typeof metrics !== 'object') return;
    const rawWind = metrics.wind_kts !== undefined ? metrics.wind_kts : metrics.windKts;
    if (rawWind !== undefined && rawWind !== null && Number.isFinite(Number(rawWind))) {
      stormWindKts = Number(rawWind);
    }
    const rawVis = metrics.visibility_m !== undefined ? metrics.visibility_m : metrics.visibilityM;
    if (rawVis !== undefined && rawVis !== null && Number.isFinite(Number(rawVis))) {
      stormVisibilityM = Number(rawVis);
    }
    const rawPressure = metrics.pressure_hpa !== undefined ? metrics.pressure_hpa : metrics.pressureHpa;
    const rawDrop = metrics.pressure_drop_hpa !== undefined ? metrics.pressure_drop_hpa : metrics.pressureDropHpa;
    if (rawPressure !== undefined && rawPressure !== null && Number.isFinite(Number(rawPressure))) {
      stormPressureHpa = clampNum(Number(rawPressure), 870, 1040);
      stormPressureDropHpa = Math.max(0, Number((1013 - stormPressureHpa).toFixed(1)));
    } else if (rawDrop !== undefined && rawDrop !== null && Number.isFinite(Number(rawDrop))) {
      stormPressureDropHpa = clampNum(Number(rawDrop), 0, 95);
      stormPressureHpa = Number((1013 - stormPressureDropHpa).toFixed(1));
    } else if (rawWind !== undefined && rawWind !== null && Number.isFinite(Number(rawWind))) {
      // Derive realistic barometric pressure from wind speed when pressure is omitted
      stormPressureDropHpa = Number(clampNum((stormWindKts - 18) * 0.68, 0, 82).toFixed(1));
      stormPressureHpa = Number((1013 - stormPressureDropHpa).toFixed(1));
    }

    const rawRadius = metrics.storm_radius_km !== undefined ? metrics.storm_radius_km : metrics.stormRadiusKm;
    if (rawRadius !== undefined) {
      stormExplicitRadiusKm = (rawRadius !== null && Number.isFinite(Number(rawRadius))) ? Number(rawRadius) : null;
    }

    let explicitNorm = null;
    const rawSevNorm = metrics.severity_norm !== undefined ? metrics.severity_norm : metrics.severityNorm;
    if (rawSevNorm !== undefined && rawSevNorm !== null && Number.isFinite(Number(rawSevNorm))) {
      explicitNorm = clampNum(Number(rawSevNorm), 0, 1);
      stormSeverity = Math.max(1, Math.min(5, Math.round(1 + explicitNorm * 4)));
    } else if (metrics.severity !== undefined && metrics.severity !== null && Number.isFinite(Number(metrics.severity))) {
      const sVal = Number(metrics.severity);
      if (sVal >= 0 && sVal <= 1) {
        explicitNorm = sVal;
        stormSeverity = Math.max(1, Math.min(5, Math.round(1 + sVal * 4)));
      } else {
        stormSeverity = clampNum(Math.round(sVal), 1, 5);
      }
    }

    if (Array.isArray(metrics.sectors) && metrics.sectors.length) {
      stormSectors = metrics.sectors.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean);
    }
    if (metrics.stormCenter !== undefined || (Array.isArray(metrics.sectors) && metrics.sectors.length)) {
      targetStormCenter = resolveStormCenter(metrics.stormCenter, stormSectors);
      if (deterministicTime !== null) {
        renderedStormCenter.lat = targetStormCenter.lat;
        renderedStormCenter.lon = targetStormCenter.lon;
      }
    }
    recomputeStormDerived({ explicitNorm, snapRadius: Boolean(metrics.snapRadius) });
    refreshStormMaterials(false);
    const pal = STORM_TIER_PALETTES[stormColorTier] || STORM_TIER_PALETTES.severe;
    stormLabelEnt.label.text = formatStormLabel();
    stormLabelEnt.label.fillColor = Cesium.Color.fromCssColorString(pal.labelText);
    stormLabelEnt.label.backgroundColor = Cesium.Color.fromCssColorString(pal.labelBg).withAlpha(0.94);
    if (!disposed && !viewer.isDestroyed()) {
      viewer.scene.requestRender();
    }
    notify();
  }

  // Waypoint Beacons & Labels
  const waypointEnts = {};
  const waypointOrder = ['pole', 'nuuk', 'newfoundland', 'iceland', 'edinburgh'];
  for (const key of waypointOrder) {
    const wp = WAYPOINTS[key];
    const isIceland = key === 'iceland';
    const isEdinburgh = key === 'edinburgh';
    const isNuuk = key === 'nuuk';
    waypointEnts[key] = viewer.entities.add({
      id: `wp-${wp.id}`,
      show: true,
      position: Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 24000),
      point: {
        pixelSize: key === 'pole' && globeOnly
          ? new Cesium.CallbackProperty(() => 13 + 5.5 * (0.5 + 0.5 * Math.sin(getTimeSec() * 3.8)), false)
          : (key === 'pole' ? 13 : 11),
        color: Cesium.Color.fromCssColorString('#FFFCEA'),
        outlineWidth: 4,
        outlineColor: new Cesium.CallbackProperty(() => {
          if (phase === 'bypass' && (isIceland || isEdinburgh || isNuuk)) return CYAN;
          if (isIceland && phase === 'watch') return GOLD.withAlpha(0.65);
          return GOLD;
        }, false),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: wp.label,
        font: '700 15px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        fillColor: new Cesium.CallbackProperty(() => {
          if (phase === 'bypass' && (isIceland || isEdinburgh)) return Cesium.Color.fromCssColorString('#D6FBFF');
          return Cesium.Color.fromCssColorString('#F3F6FF');
        }, false),
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('#060C1E').withAlpha(0.86),
        backgroundPadding: new Cesium.Cartesian2(8, 5),
        horizontalOrigin:
          key === 'nuuk' || key === 'newfoundland'
            ? Cesium.HorizontalOrigin.RIGHT
            : Cesium.HorizontalOrigin.LEFT,
        pixelOffset:
          key === 'nuuk' || key === 'newfoundland'
            ? new Cesium.Cartesian2(-14, 0)
            : new Cesium.Cartesian2(14, 0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
  }


  // Amber pulsing HOLD perimeter ring & fail-closed badge around Nuuk safe boundary (Branch B)
  const holdPerimeterEnt = viewer.entities.add({
    id: 'nuuk-hold-perimeter',
    show: false,
    position: Cesium.Cartesian3.fromDegrees(WAYPOINTS.nuuk.lon, WAYPOINTS.nuuk.lat, 52000),
    ellipse: {
      semiMajorAxis: 295000,
      semiMinorAxis: 295000,
      height: 52000,
      material: new Cesium.ColorMaterialProperty(
        new Cesium.CallbackProperty(() => {
          const pulse = 0.06 + 0.06 * (0.5 + 0.5 * Math.sin(getTimeSec() * 3.2));
          return HOLD_AMBER.withAlpha(pulse);
        }, false)
      ),
      outline: true,
      outlineWidth: 2.4,
      outlineColor: new Cesium.CallbackProperty(() => {
        const pulse = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(getTimeSec() * 3.2));
        return HOLD_AMBER.withAlpha(pulse);
      }, false),
    },
  });

  const holdBeaconRings = [
    { id: 'nuuk-hold-ring-inner', phaseOff: 0.0, minR: 260000, maxR: 620000 },
    { id: 'nuuk-hold-ring-outer', phaseOff: 0.5, minR: 260000, maxR: 620000 },
  ].map((cfg) =>
    viewer.entities.add({
      id: cfg.id,
      show: false,
      position: Cesium.Cartesian3.fromDegrees(WAYPOINTS.nuuk.lon, WAYPOINTS.nuuk.lat, 56000),
      ellipse: {
        semiMajorAxis: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.44 + cfg.phaseOff) % 1;
          return cfg.minR + p * (cfg.maxR - cfg.minR);
        }, false),
        semiMinorAxis: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.44 + cfg.phaseOff) % 1;
          return cfg.minR + p * (cfg.maxR - cfg.minR);
        }, false),
        height: 56000,
        fill: false,
        outline: true,
        outlineWidth: 2.5,
        outlineColor: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.44 + cfg.phaseOff) % 1;
          const alpha = Math.sin(p * Math.PI) * 0.92;
          return HOLD_AMBER_DEEP.withAlpha(Math.max(0.05, alpha));
        }, false),
      },
    })
  );

  const holdLabelEnt = viewer.entities.add({
    id: 'nuuk-hold-badge',
    show: false,
    position: Cesium.Cartesian3.fromDegrees(WAYPOINTS.nuuk.lon, WAYPOINTS.nuuk.lat, 130000),
    label: {
      text: 'HOLD · FAIL-CLOSED',
      font: '700 11px system-ui, -apple-system, sans-serif',
      fillColor: Cesium.Color.fromCssColorString('#FDE68A'),
      outlineColor: Cesium.Color.fromCssColorString('#241404'),
      outlineWidth: 3,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString('#241404').withAlpha(0.92),
      backgroundPadding: new Cesium.Cartesian2(8, 4),
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      pixelOffset: new Cesium.Cartesian2(0, -34),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });

  // North Pole pulsing golden beacon rings (globeOnly mode)
  const poleBeaconRings = [
    { id: 'pole-beacon-ring-inner', phaseOff: 0.0, maxR: 540000, minR: 130000 },
    { id: 'pole-beacon-ring-outer', phaseOff: 0.5, maxR: 780000, minR: 180000 },
  ].map((cfg) =>
    viewer.entities.add({
      id: cfg.id,
      show: false,
      position: Cesium.Cartesian3.fromDegrees(WAYPOINTS.pole.lon, WAYPOINTS.pole.lat, 45000),
      ellipse: {
        semiMajorAxis: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.48 + cfg.phaseOff) % 1;
          return cfg.minR + p * (cfg.maxR - cfg.minR);
        }, false),
        semiMinorAxis: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.48 + cfg.phaseOff) % 1;
          return cfg.minR + p * (cfg.maxR - cfg.minR);
        }, false),
        height: 45000,
        fill: false,
        outline: true,
        outlineWidth: 2,
        outlineColor: new Cesium.CallbackProperty(() => {
          const p = (getTimeSec() * 0.48 + cfg.phaseOff) % 1;
          const alpha = Math.sin(p * Math.PI) * 0.9;
          return GOLD.withAlpha(Math.max(0.05, alpha));
        }, false),
      },
    })
  );

  // Luminous antique-gold latitude/longitude graticule for Observatory Gold style
  const observatoryGraticuleEnts = [];
  if (observatoryGold) {
    const parallels = [-60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
    for (const lat of parallels) {
      const isMajor = lat % 30 === 0;
      const isEquator = lat === 0;
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 5) {
        pts.push(Cesium.Cartesian3.fromDegrees(lon, lat, 16000));
      }
      observatoryGraticuleEnts.push(
        viewer.entities.add({
          id: 'obs-grat-lat-' + lat,
          show: worldSummaryMode,
          polyline: {
            positions: pts,
            width: isEquator ? 1.35 : (isMajor ? 1.05 : 0.75),
            material: Cesium.Color.fromCssColorString(isEquator ? '#F5D589' : '#E3B963').withAlpha(
              isEquator ? 0.34 : (isMajor ? 0.23 : 0.12)
            ),
          },
        })
      );
    }
    for (let lon = -180; lon < 180; lon += 30) {
      const isPrime = lon === 0 || lon === -180;
      const pts = [];
      for (let lat = -80; lat <= 80; lat += 4) {
        pts.push(Cesium.Cartesian3.fromDegrees(lon, lat, 16000));
      }
      observatoryGraticuleEnts.push(
        viewer.entities.add({
          id: 'obs-grat-lon-' + lon,
          show: worldSummaryMode,
          polyline: {
            positions: pts,
            width: isPrime ? 1.15 : 0.9,
            material: Cesium.Color.fromCssColorString('#E3B963').withAlpha(isPrime ? 0.28 : 0.19),
          },
        })
      );
    }
  }

  function clearWorldRegionEntities() {
    for (const ent of worldRegionEnts) {
      viewer.entities.remove(ent);
    }
    worldRegionEnts = [];
    worldRegionSig = '';
    worldRegionsLitCount = 0;
  }

  function formatCompactRecip(n) {
    const val = Number(n) || 0;
    if (val >= 1e9) return (val / 1e9).toFixed(2) + 'B';
    if (val >= 1e6) return Math.round(val / 1e6) + 'M';
    if (val >= 1e3) return Math.round(val / 1e3) + 'K';
    return String(val);
  }

  let deliveryCompleteEnts = [];
  let deliveryCompleteActive = false;
  let deliveryCompleteTimeSec = 0;
  let deliveryCompleteBuilt = false;

  function makeCheckmarkIconDataUrl(isActiveFinal) {
    const ring = isActiveFinal ? '#F7C17A' : '#D7AD74';
    const fill = isActiveFinal ? '#2A1F10' : '#0B1220';
    const glyph = isActiveFinal ? '#FFF6DF' : '#F7C17A';
    const svg = isActiveFinal
      ? '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38">'
        + '<circle cx="19" cy="19" r="16" fill="' + fill + '" stroke="' + ring + '" stroke-width="3"/>'
        + '<circle cx="19" cy="19" r="7" fill="#F7C17A"/>'
        + '</svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">'
        + '<circle cx="16" cy="16" r="13.5" fill="' + fill + '" stroke="' + ring + '" stroke-width="2.5"/>'
        + '<path d="M9.5 16.5 L14.0 21.0 L22.8 11.5" fill="none" stroke="' + glyph + '" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>'
        + '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const CHECKMARK_ICON_URL = makeCheckmarkIconDataUrl(false);
  const FINAL_APPROACH_ICON_URL = makeCheckmarkIconDataUrl(true);

  function makeObservatorySleighDataUri(flipDir) {
    const dirKey = flipDir === 'L' ? 'L' : 'R';
    const flipWrapOpen = dirKey === 'L' ? '<g transform="translate(116,0) scale(-1,1)">' : '<g>';
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="116" height="72" viewBox="0 0 116 72">',
      '<defs>',
      '<radialGradient id="osg" cx="52%" cy="52%" r="48%">',
      '<stop offset="0%" stop-color="#F7C17A" stop-opacity="0.78"/>',
      '<stop offset="52%" stop-color="#D7AD74" stop-opacity="0.34"/>',
      '<stop offset="100%" stop-color="#D7AD74" stop-opacity="0"/>',
      '</radialGradient>',
      '</defs>',
      // Warm Observatory golden halo for unmistakable legibility over both dark ocean and bright ice/gold land
      '<ellipse cx="58" cy="38" rx="56" ry="33" fill="url(#osg)"/>',
      flipWrapOpen,
      // Harness reins (champagne gold)
      '<path d="M56 36 C65 38 72 34 80 30" fill="none" stroke="#FFF6DF" stroke-width="2.2" stroke-linecap="round" opacity="0.96"/>',
      // Sleigh runner (dark obsidian contrast rim + luminous gold runner)
      '<path d="M12 52 L54 52 C61 52 65 48 65 43 C65 40 62.5 39 60.5 40.5" fill="none" stroke="#0B1220" stroke-width="6.4" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M12 52 L54 52 C61 52 65 48 65 43 C65 40 62.5 39 60.5 40.5" fill="none" stroke="#F7C17A" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
      // Runner struts
      '<path d="M23 44 L21 52 M46 44 L48 52" stroke="#F7C17A" stroke-width="2.8" stroke-linecap="round"/>',
      // Gift sack in back of sleigh (antique gold)
      '<path d="M18 35 C15 26 21 19 29 21 C34 22 36 28 34 36 Z" fill="#D7AD74" stroke="#0B1220" stroke-width="2.6" stroke-linejoin="round"/>',
      '<path d="M22 22 L20 18 L26 20" fill="#FFF6DF" stroke="#0B1220" stroke-width="1.6" stroke-linejoin="round"/>',
      // Santa seated at helm (crimson hat/coat + ivory trim)
      '<circle cx="40" cy="24" r="4.6" fill="#FFF6DF" stroke="#0B1220" stroke-width="2.0"/>',
      '<path d="M35.5 21 C38 14.5 44.5 14.5 46.5 20 L49 18" fill="#D93843" stroke="#0B1220" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M34 36 C34 29 38 28 43 29 C46 30 47 33 47 37 Z" fill="#D93843" stroke="#0B1220" stroke-width="2.2"/>',
      // Sleigh body (rich holiday crimson with gold trim + obsidian contrast rim)
      '<path d="M14 29 C19 30 22 36 28 36 L47 36 C51 36 53 31 58 29 C57 38 53 45 45 45 L21 45 C15 45 13 37 14 29 Z" fill="#D93843" stroke="#0B1220" stroke-width="2.8" stroke-linejoin="round"/>',
      '<path d="M19 39 L48 39" stroke="#F7C17A" stroke-width="2.2" stroke-linecap="round"/>',
      // Prancing lead reindeer (luminous warm champagne gold with dark rim)
      '<path d="M76 38 C79 34 86 33 93 34 C96 31 98 26 101 24 C103 23 106 24 107 26 C105 28 102 29 100 31 C99 35 98 39 95 41 L99 50 L95 50 L91 42 L82 42 L77 50 L73 50 L77 41 L73 39 Z" fill="#F7C17A" stroke="#0B1220" stroke-width="2.4" stroke-linejoin="round"/>',
      // Antlers
      '<path d="M99 24 L96 15 M98 19 L102 15 M101 23 L105 16" fill="none" stroke="#FFF6DF" stroke-width="2.1" stroke-linecap="round"/>',
      // Rudolph luminous crimson nose beacon
      '<circle cx="107.8" cy="25.5" r="3.4" fill="#FF4757" stroke="#FFF6DF" stroke-width="1.2"/>',
      '</g>',
      '</svg>',
    ].join('');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const OBS_SLEIGH_R_URL = makeObservatorySleighDataUri('R');
  const OBS_SLEIGH_L_URL = makeObservatorySleighDataUri('L');

  const DC_EDIN = { lat: 55.9533, lon: -3.1883 };
  const DC_APPROACH_START = { lat: 47.5, lon: -24.5 };
  const DC_POLE = { lat: 89.6, lon: -3.1883 };
  const DC_FULL_APPROACH_PTS = buildElevatedArc(Cesium, DC_APPROACH_START, DC_EDIN, 420000, 48);
  const DC_FULL_RETURN_PTS = buildElevatedArc(Cesium, DC_EDIN, DC_POLE, 620000, 64);

  function getDcReturnFrac(tSec) {
    const startT = polarV3 ? 2.4 : 2.8;
    const durT = polarV3 ? 6.0 : 5.8;
    if (tSec < startT) return 0;
    const raw = Math.max(0, Math.min(1, (tSec - startT) / durT));
    // Smooth ease-in-out so departure from Edinburgh & arrival at North Pole feel natural
    return raw * raw * (3 - 2 * raw);
  }

  function evalDcSleighPose(tSec) {
    let pts, frac;
    if (tSec < 2.5) {
      pts = DC_FULL_APPROACH_PTS;
      frac = Math.max(0.05, Math.min(1, tSec / 2.5));
    } else if (tSec < (polarV3 ? 2.4 : 2.8)) {
      pts = DC_FULL_RETURN_PTS;
      frac = 0.0;
    } else {
      pts = DC_FULL_RETURN_PTS;
      frac = getDcReturnFrac(tSec);
    }
    const fIdx = frac * (pts.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(pts.length - 1, i0 + 1);
    const sub = fIdx - i0;
    const pos = Cesium.Cartesian3.lerp(pts[i0], pts[i1], sub, new Cesium.Cartesian3());

    // Compute screen-space flight heading for smooth sleigh orientation
    const pPrev = pts[Math.max(0, i0 - 1)];
    const pNext = pts[Math.min(pts.length - 1, i0 + 2)];
    let flipDir = 'R';
    let rotation = 0;
    try {
      const wPrev = Cesium.SceneTransforms.worldToWindowCoordinates(scene, pPrev);
      const wNext = Cesium.SceneTransforms.worldToWindowCoordinates(scene, pNext);
      if (wPrev && wNext) {
        const dx = wNext.x - wPrev.x;
        const dy = wNext.y - wPrev.y;
        if (Math.hypot(dx, dy) > 0.2) {
          if (dx < -1.5) {
            flipDir = 'L';
            const rawTilt = Math.atan2(dy, -dx);
            rotation = Math.max(-0.82, Math.min(0.82, rawTilt));
          } else {
            flipDir = 'R';
            const rawTilt = -Math.atan2(dy, Math.max(1.0, dx));
            rotation = Math.max(-0.82, Math.min(0.82, rawTilt));
          }
        }
      }
    } catch (_) {}
    return { pos, flipDir, rotation };
  }

  function ensureDeliveryCompleteEntities() {
    if (deliveryCompleteBuilt) return;
    deliveryCompleteBuilt = true;

    // 1. Approach golden arc (0.0-2.5s sweep into Edinburgh, stays warm gold after)
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-edinburgh-approach-arc',
        show: false,
        polyline: {
          positions: new Cesium.CallbackProperty(() => {
            const frac = Math.max(0.05, Math.min(1, deliveryCompleteTimeSec / 2.5));
            const count = Math.max(2, Math.round(DC_FULL_APPROACH_PTS.length * frac));
            return DC_FULL_APPROACH_PTS.slice(0, count);
          }, false),
          width: 3.6,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.40,
            color: Cesium.Color.fromCssColorString('#D7AD74').withAlpha(0.86),
          }),
        },
      })
    );

    // 2. Edinburgh concentric golden shockwaves (2.5-9.0s)
    const getWave1R = () => {
      const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
      const phase = dt < 2.0 ? (dt / 2.0) : ((dt - 2.0) % 2.2) / 2.2;
      return 240000 + phase * 1120000;
    };
    const getWave2R = () => {
      const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
      const phase = ((dt + 0.75) % 2.2) / 2.2;
      return 200000 + phase * 860000;
    };

    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-edinburgh-wave-1',
        show: false,
        position: Cesium.Cartesian3.fromDegrees(DC_EDIN.lon, DC_EDIN.lat, 32000),
        ellipse: {
          semiMajorAxis: new Cesium.CallbackProperty(getWave1R, false),
          semiMinorAxis: new Cesium.CallbackProperty(getWave1R, false),
          height: 32000,
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
              const phase = dt < 2.0 ? (dt / 2.0) : ((dt - 2.0) % 2.2) / 2.2;
              const a = Math.max(0.05, (1 - phase) * (dt < 2.0 ? 0.34 : 0.18));
              return Cesium.Color.fromCssColorString('#F7C17A').withAlpha(a);
            }, false)
          ),
          outline: true,
          outlineWidth: 3.0,
          outlineColor: new Cesium.CallbackProperty(() => {
            const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
            const phase = dt < 2.0 ? (dt / 2.0) : ((dt - 2.0) % 2.2) / 2.2;
            const a = Math.max(0.10, (1 - phase) * (dt < 2.0 ? 0.95 : 0.58));
            return Cesium.Color.fromCssColorString('#F7C17A').withAlpha(a);
          }, false),
        },
      })
    );

    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-edinburgh-wave-2',
        show: false,
        position: Cesium.Cartesian3.fromDegrees(DC_EDIN.lon, DC_EDIN.lat, 30000),
        ellipse: {
          semiMajorAxis: new Cesium.CallbackProperty(getWave2R, false),
          semiMinorAxis: new Cesium.CallbackProperty(getWave2R, false),
          height: 30000,
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
              const phase = ((dt + 0.75) % 2.2) / 2.2;
              const a = Math.max(0.04, (1 - phase) * 0.14);
              return Cesium.Color.fromCssColorString('#D7AD74').withAlpha(a);
            }, false)
          ),
          outline: true,
          outlineWidth: 2.2,
          outlineColor: new Cesium.CallbackProperty(() => {
            const dt = Math.max(0, deliveryCompleteTimeSec - 2.5);
            const phase = ((dt + 0.75) % 2.2) / 2.2;
            const a = Math.max(0.08, (1 - phase) * 0.52);
            return Cesium.Color.fromCssColorString('#FFF6DF').withAlpha(a);
          }, false),
        },
      })
    );

    // 3. Edinburgh hero pin + crisp callout badge (placed lower-left so it NEVER overlaps the ascending sleigh or NA-E)
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-edinburgh-pin',
        show: false,
        position: Cesium.Cartesian3.fromDegrees(DC_EDIN.lon, DC_EDIN.lat, 45000),
        billboard: {
          image: new Cesium.CallbackProperty(() => (deliveryCompleteTimeSec >= 2.5 ? CHECKMARK_ICON_URL : FINAL_APPROACH_ICON_URL), false),
          width: 34,
          height: 34,
          disableDepthTestDistance: 0,
        },
        label: {
          text: new Cesium.CallbackProperty(
            () => (deliveryCompleteTimeSec >= 2.5 ? 'FINAL STOP · EDINBURGH · DELIVERED ✓' : 'FINAL STOP · EDINBURGH · APPROACHING...'),
            false
          ),
          font: '800 13.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
          fillColor: new Cesium.CallbackProperty(
            () => Cesium.Color.fromCssColorString(deliveryCompleteTimeSec >= 2.5 ? '#FFF6DF' : '#F7C17A'),
            false
          ),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#0B1220').withAlpha(0.95),
          backgroundPadding: new Cesium.Cartesian2(10, 6),
          horizontalOrigin: Cesium.HorizontalOrigin.RIGHT,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          pixelOffset: new Cesium.Cartesian2(-24, 6),
          disableDepthTestDistance: 0,
        },
      })
    );

    // 4a. Subtle faint planned return route ahead (Edinburgh -> North Pole, shown 2.8-9.0s)
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-return-pole-preview',
        show: false,
        polyline: {
          positions: DC_FULL_RETURN_PTS,
          width: 2.0,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString('#D7AD74').withAlpha(0.42),
            dashLength: 14,
          }),
        },
      })
    );

    // 4b. Luminous golden progress trail behind the sleigh (Edinburgh -> current sleigh position, 2.8-9.0s)
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-return-pole-arc',
        show: false,
        polyline: {
          positions: new Cesium.CallbackProperty(() => {
            const frac = getDcReturnFrac(deliveryCompleteTimeSec);
            const fIdx = frac * (DC_FULL_RETURN_PTS.length - 1);
            const whole = Math.floor(fIdx);
            const sub = fIdx - whole;
            const trail = DC_FULL_RETURN_PTS.slice(0, Math.max(1, whole + 1));
            if (whole < DC_FULL_RETURN_PTS.length - 1 && sub > 0.001) {
              trail.push(Cesium.Cartesian3.lerp(DC_FULL_RETURN_PTS[whole], DC_FULL_RETURN_PTS[whole + 1], sub, new Cesium.Cartesian3()));
            }
            if (trail.length < 2) trail.push(DC_FULL_RETURN_PTS[1]);
            return trail;
          }, false),
          width: 5.2,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.52,
            color: Cesium.Color.fromCssColorString('#F7C17A').withAlpha(0.98),
          }),
        },
      })
    );

    // 4c. North Pole arrival celebration ring (blooms at t >= 8.2s as Santa reaches home!)
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-pole-arrival-ring',
        show: false,
        position: Cesium.Cartesian3.fromDegrees(DC_POLE.lon, DC_POLE.lat, 52000),
        ellipse: {
          semiMajorAxis: new Cesium.CallbackProperty(() => {
            const dt = Math.max(0, deliveryCompleteTimeSec - 8.2);
            return 260000 + Math.min(1, dt / 0.8) * 760000;
          }, false),
          semiMinorAxis: new Cesium.CallbackProperty(() => {
            const dt = Math.max(0, deliveryCompleteTimeSec - 8.2);
            return 260000 + Math.min(1, dt / 0.8) * 760000;
          }, false),
          height: 52000,
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const dt = Math.max(0, deliveryCompleteTimeSec - 8.2);
              const a = 0.28 * (1 - Math.min(0.6, dt / 1.2));
              return Cesium.Color.fromCssColorString('#F7C17A').withAlpha(a);
            }, false)
          ),
          outline: true,
          outlineWidth: 3.0,
          outlineColor: Cesium.Color.fromCssColorString('#FFF6DF').withAlpha(0.92),
        },
      })
    );

    // 5. HERO SANTA SLEIGH (SANTA-01) — Generous 104x64 Observatory gold/crimson sleigh + golden beacon + micro-tag
    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-sleigh-beacon',
        show: false,
        position: new Cesium.CallbackProperty(() => evalDcSleighPose(deliveryCompleteTimeSec).pos, false),
        point: {
          pixelSize: new Cesium.CallbackProperty(() => 24 + 6 * (0.5 + 0.5 * Math.sin(deliveryCompleteTimeSec * 5.2)), false),
          color: Cesium.Color.fromCssColorString('#F7C17A').withAlpha(0.28),
          outlineWidth: 2,
          outlineColor: Cesium.Color.fromCssColorString('#FFF6DF').withAlpha(0.68),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      })
    );

    deliveryCompleteEnts.push(
      viewer.entities.add({
        id: 'dc-sleigh-hero',
        show: false,
        position: new Cesium.CallbackProperty(() => evalDcSleighPose(deliveryCompleteTimeSec).pos, false),
        billboard: {
          image: new Cesium.CallbackProperty(() => {
            const pose = evalDcSleighPose(deliveryCompleteTimeSec);
            return pose.flipDir === 'L' ? OBS_SLEIGH_L_URL : OBS_SLEIGH_R_URL;
          }, false),
          rotation: new Cesium.CallbackProperty(() => evalDcSleighPose(deliveryCompleteTimeSec).rotation, false),
          width: 104,
          height: 64,
          horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          alignedAxis: Cesium.Cartesian3.ZERO,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: new Cesium.CallbackProperty(() => {
            if (deliveryCompleteTimeSec < 2.5) return 'SANTA-01 · FINAL APPROACH';
            if (deliveryCompleteTimeSec < 2.8) return 'SANTA-01 · DELIVERED ✓';
            if (deliveryCompleteTimeSec < 8.45) return 'SANTA-01 · RETURNING HOME';
            return 'SANTA-01 · HOME AT NORTH POLE ✓';
          }, false),
          font: '800 13px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#FFF6DF'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#0B1220').withAlpha(0.94),
          backgroundPadding: new Cesium.Cartesian2(9, 5),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          pixelOffset: new Cesium.Cartesian2(56, -8),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      })
    );

    if (polarV3) {
      const POLE_COMPASS_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"96\" height=\"96\" viewBox=\"0 0 96 96\"><defs><radialGradient id=\"pg\" cx=\"50%\" cy=\"50%\" r=\"50%\"><stop offset=\"0%\" stop-color=\"#FFFDF2\" stop-opacity=\"1\"/><stop offset=\"28%\" stop-color=\"#F7C17A\" stop-opacity=\"0.92\"/><stop offset=\"62%\" stop-color=\"#D7AD74\" stop-opacity=\"0.34\"/><stop offset=\"100%\" stop-color=\"#D7AD74\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"bg\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#FFF0C4\"/><stop offset=\"50%\" stop-color=\"#D7AD74\"/><stop offset=\"100%\" stop-color=\"#97663C\"/></linearGradient></defs><circle cx=\"48\" cy=\"48\" r=\"44\" fill=\"url(#pg)\"/><circle cx=\"48\" cy=\"48\" r=\"30\" fill=\"none\" stroke=\"url(#bg)\" stroke-width=\"1.8\" stroke-dasharray=\"4 3\" opacity=\"0.92\"/><circle cx=\"48\" cy=\"48\" r=\"22\" fill=\"none\" stroke=\"#FFF6DF\" stroke-width=\"1.2\" opacity=\"0.88\"/><polygon points=\"48,10 53,43 86,48 53,53 48,86 43,53 10,48 43,43\" fill=\"url(#bg)\" stroke=\"#3b220c\" stroke-width=\"0.9\"/><polygon points=\"48,22 51,45 74,48 51,51 48,74 45,51 22,48 45,45\" fill=\"#FFF8E2\" opacity=\"0.95\"/><circle cx=\"48\" cy=\"48\" r=\"5.5\" fill=\"#FFFDF5\" stroke=\"#97663C\" stroke-width=\"1.4\"/></svg>");
      deliveryCompleteEnts.push(
        viewer.entities.add({
          id: 'dc-pole-compass-rose',
          show: false,
          position: Cesium.Cartesian3.fromDegrees(DC_POLE.lon, DC_POLE.lat, 85000),
          billboard: {
            image: POLE_COMPASS_SVG,
            width: new Cesium.CallbackProperty(() => 64 + 6 * Math.sin(deliveryCompleteTimeSec * 2.6), false),
            height: new Cesium.CallbackProperty(() => 64 + 6 * Math.sin(deliveryCompleteTimeSec * 2.6), false),
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: "NORTH POLE OBSERVATORY · 90°00'N",
            font: '800 11.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
            fillColor: Cesium.Color.fromCssColorString('#FFF6DF'),
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('#081224').withAlpha(0.92),
            backgroundPadding: new Cesium.Cartesian2(8, 4),
            horizontalOrigin: Cesium.HorizontalOrigin.RIGHT,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            pixelOffset: new Cesium.Cartesian2(-36, -6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        })
      );

      const buildAuroraArc = (latBase, altM, lonStart, lonEnd, phaseOffset) => {
        const pts = [];
        const steps = 42;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const lo = lonStart + (lonEnd - lonStart) * f;
          const la = latBase + 2.4 * Math.sin(f * Math.PI * 2.2 + phaseOffset);
          const al = altM + 65000 * Math.sin(f * Math.PI * 3.0 + phaseOffset);
          pts.push(Cesium.Cartesian3.fromDegrees(lo, la, al));
        }
        return pts;
      };
      const aurora1 = buildAuroraArc(77.5, 290000, -78, 72, 0.4);
      const aurora2 = buildAuroraArc(80.8, 360000, -64, 62, 1.9);

      deliveryCompleteEnts.push(
        viewer.entities.add({
          id: 'dc-aurora-band-1',
          show: false,
          polyline: {
            positions: aurora1,
            width: 7.5,
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: 0.55,
              color: new Cesium.CallbackProperty(() => {
                const a = 0.42 + 0.16 * Math.sin(deliveryCompleteTimeSec * 1.8);
                return Cesium.Color.fromCssColorString('#24C8A8').withAlpha(a);
              }, false),
            }),
          },
        })
      );
      deliveryCompleteEnts.push(
        viewer.entities.add({
          id: 'dc-aurora-band-2',
          show: false,
          polyline: {
            positions: aurora2,
            width: 5.5,
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: 0.50,
              color: new Cesium.CallbackProperty(() => {
                const a = 0.34 + 0.14 * Math.cos(deliveryCompleteTimeSec * 1.5 + 0.8);
                return Cesium.Color.fromCssColorString('#F7C17A').withAlpha(a);
              }, false),
            }),
          },
        })
      );
    }
  }

  function applyDeliveryCompleteOverlay(cfg) {
    deliveryCompleteActive = Boolean(cfg && cfg.active);
    if (!deliveryCompleteActive) {
      for (const ent of deliveryCompleteEnts) ent.show = false;
      return;
    }
    ensureDeliveryCompleteEntities();
    deliveryCompleteTimeSec = Math.max(0, Number(cfg.tSec) || 0);
    const isDelivered = deliveryCompleteTimeSec >= 2.5;
    const isReturning = deliveryCompleteTimeSec >= (polarV3 ? 2.4 : 2.8);
    const isHome = deliveryCompleteTimeSec >= 8.2;
    for (const ent of deliveryCompleteEnts) {
      if (ent.id === 'dc-edinburgh-wave-1' || ent.id === 'dc-edinburgh-wave-2') ent.show = worldSummaryMode && isDelivered;
      else if (ent.id === 'dc-return-pole-arc' || ent.id === 'dc-return-pole-preview') ent.show = worldSummaryMode && isReturning;
      else if (ent.id === 'dc-pole-arrival-ring') ent.show = worldSummaryMode && isHome;
      else ent.show = worldSummaryMode;
    }
  }

  function applyWorldRegions(regions, litCount, opts = null) {
    const valid = Array.isArray(regions)
      ? regions.filter((r) => r && r.returned === true && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
      : [];
    const lit = Math.max(0, Math.min(valid.length, Number(litCount) || 0));
    const completedMode = Boolean(opts && opts.completedCheckmarks);
    const pendingCode = (opts && opts.pendingRegionCode) || '';
    const sig = (completedMode ? 'DC|' : '') + valid.slice(0, lit).map((r) => r.regionCode + ':' + r.recipients + ':' + r.lat + ':' + r.lon).join('|');
    if (sig === worldRegionSig && lit === worldRegionsLitCount) {
      if (completedMode) {
        // Update pending vs delivered checkmark & label in-place without rebuilding any polylines!
        for (const reg of valid.slice(0, lit)) {
          const pin = viewer.entities.getById('world-pin-' + reg.regionCode);
          if (!pin) continue;
          const isPending = reg.regionCode === pendingCode;
          if (pin.billboard) {
            pin.billboard.image = isPending ? FINAL_APPROACH_ICON_URL : CHECKMARK_ICON_URL;
            pin.billboard.width = isPending ? 28 : 26;
            pin.billboard.height = isPending ? 28 : 26;
          }
          if (pin.label) {
            pin.label.text = isPending
              ? (reg.regionCode + ' · FINAL')
              : (reg.regionCode + ' ✓ · ' + formatCompactRecip(reg.recipients));
            pin.label.fillColor = Cesium.Color.fromCssColorString(isPending ? '#F7C17A' : '#FFF5D6');
          }
        }
      }
      return;
    }

    clearWorldRegionEntities();
    worldRegionSig = sig;
    worldRegionsLitCount = lit;

    const litList = valid.slice(0, lit);
    litList.forEach((reg, idx) => {
      const lat = Number(reg.lat);
      const lon = Number(reg.lon);
      const isNewest = idx === litList.length - 1;

      const arcPositions = buildElevatedArc(
        Cesium,
        { lat: 89.2, lon },
        { lat, lon },
        (polarV3 && cleanSphere) ? 75000 : (observatoryGold ? 460000 : 520000),
        44
      );
      worldRegionEnts.push(
        viewer.entities.add({
          id: 'world-arc-' + reg.regionCode,
          show: worldSummaryMode,
          polyline: {
            positions: arcPositions,
            width: observatoryGold ? (isNewest ? 3.2 : 2.3) : (isNewest ? 2.6 : 1.7),
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: observatoryGold ? (isNewest ? 0.38 : 0.28) : (isNewest ? 0.32 : 0.2),
              color: Cesium.Color.fromCssColorString(isNewest ? '#F7C17A' : (observatoryGold ? '#D7AD74' : '#D9A94B')).withAlpha(
                observatoryGold ? (isNewest ? 0.94 : 0.72) : (isNewest ? 0.78 : 0.42)
              ),
            }),
          },
        })
      );

      // In observatoryGold mode, weave luminous inter-regional golden great-circle filaments between returned lit regions
      if (observatoryGold && idx >= 1) {
        const peerIndices = idx >= 3 ? [idx - 1, idx - 3] : [idx - 1];
        for (const pIdx of peerIndices) {
          const peer = litList[pIdx];
          const pLat = Number(peer.lat);
          const pLon = Number(peer.lon);
          const interArc = buildElevatedArc(
            Cesium,
            { lat: pLat, lon: pLon },
            { lat, lon },
            (polarV3 && cleanSphere) ? 55000 : 340000,
            40
          );
          worldRegionEnts.push(
            viewer.entities.add({
              id: 'world-inter-' + peer.regionCode + '-' + reg.regionCode,
              show: worldSummaryMode,
              polyline: {
                positions: interArc,
                width: 2.1,
                material: new Cesium.PolylineGlowMaterialProperty({
                  glowPower: 0.30,
                  color: Cesium.Color.fromCssColorString('#D7AD74').withAlpha(0.72),
                }),
              },
            })
          );
        }
      }

      worldRegionEnts.push(
        viewer.entities.add({
          id: 'world-halo-' + reg.regionCode,
          show: worldSummaryMode,
          position: Cesium.Cartesian3.fromDegrees(lon, lat, 42000),
          ellipse: {
            semiMajorAxis: new Cesium.CallbackProperty(() => {
              const pulse = 0.5 + 0.5 * Math.sin(getTimeSec() * 3.1 + idx * 0.7);
              const baseR = observatoryGold ? (isNewest ? 560000 : 390000) : (isNewest ? 680000 : 480000);
              return baseR + pulse * (observatoryGold ? 160000 : 210000);
            }, false),
            semiMinorAxis: new Cesium.CallbackProperty(() => {
              const pulse = 0.5 + 0.5 * Math.sin(getTimeSec() * 3.1 + idx * 0.7);
              const baseR = observatoryGold ? (isNewest ? 560000 : 390000) : (isNewest ? 680000 : 480000);
              return baseR + pulse * (observatoryGold ? 160000 : 210000);
            }, false),
            height: 42000,
            material: new Cesium.ColorMaterialProperty(
              new Cesium.CallbackProperty(() => {
                const a = (isNewest ? 0.26 : 0.14) + 0.08 * (0.5 + 0.5 * Math.sin(getTimeSec() * 3.1 + idx * 0.7));
                return Cesium.Color.fromCssColorString(observatoryGold ? '#F7C17A' : '#F6C967').withAlpha(a);
              }, false)
            ),
            outline: true,
            outlineWidth: isNewest ? 2.2 : 1.5,
            outlineColor: Cesium.Color.fromCssColorString(isNewest ? '#F7C17A' : '#D7AD74').withAlpha(isNewest ? 0.92 : 0.68),
          },
        })
      );

      const isPendingFinal = completedMode && reg.regionCode === pendingCode;
      const pinDef = {
        id: 'world-pin-' + reg.regionCode,
        show: worldSummaryMode,
        position: Cesium.Cartesian3.fromDegrees(lon, lat, (completedMode || (polarV3 && cleanSphere)) ? 15000 : 58000),
      };
      if (completedMode) {
        pinDef.billboard = {
          image: isPendingFinal ? FINAL_APPROACH_ICON_URL : CHECKMARK_ICON_URL,
          width: isPendingFinal ? 28 : 26,
          height: isPendingFinal ? 28 : 26,
          disableDepthTestDistance: 0,
        };
      } else {
        pinDef.point = {
          pixelSize: isNewest ? 13 : 10,
          color: Cesium.Color.fromCssColorString('#FFFDF0'),
          outlineWidth: isNewest ? 4 : 3,
          outlineColor: Cesium.Color.fromCssColorString(isNewest ? '#FFD773' : '#E2AD46'),
          disableDepthTestDistance: 0,
        };
      }
      if (!cleanSphere) {
        const labelOffset = (completedMode && reg.regionCode === 'NA-E')
          ? new Cesium.Cartesian2(16, 14)
          : new Cesium.Cartesian2(completedMode ? 16 : 12, -2);
        pinDef.label = {
          text: completedMode
            ? (isPendingFinal ? (reg.regionCode + ' · FINAL') : (reg.regionCode + ' ✓ · ' + formatCompactRecip(reg.recipients)))
            : (reg.regionCode + ' · ' + formatCompactRecip(reg.recipients)),
          font: '700 13px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
          fillColor: Cesium.Color.fromCssColorString(isPendingFinal ? '#F7C17A' : '#FFF5D6'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#0B1220').withAlpha(0.92),
          backgroundPadding: new Cesium.Cartesian2(7, 4),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          pixelOffset: labelOffset,
          disableDepthTestDistance: 0,
        };
      }
      worldRegionEnts.push(viewer.entities.add(pinDef));
    });
  }
  function syncVisibility() {
    if (worldSummaryMode) {
      candidateProbeEnt.show = false;
      mainPulseEnt.show = false;
      bypassNorthEnt.show = false;
      bypassCorridorEnt.show = false;
      bypassPulseEnt.show = false;
      vehicleBillboardEnt.show = false;
      vehicleTrailEnt.show = false;
      stormCloudField.show = false;
      stormDisc.show = false;
      stormEyewallCore.show = false;
      for (const r of stormRingEnts) r.show = false;
      stormLabelEnt.show = false;
      holdPerimeterEnt.show = false;
      for (const hr of holdBeaconRings) hr.show = false;
      holdLabelEnt.show = false;
      for (const pr of poleBeaconRings) pr.show = !textOnly;
      for (const key of waypointOrder) {
        waypointEnts[key].show = !textOnly && key === 'pole';
        if (waypointEnts[key].label) waypointEnts[key].label.show = false;
      }
      for (const ent of liveWaypointEnts) ent.show = false;
      for (const ent of worldRegionEnts) ent.show = !textOnly;
      for (const ent of observatoryGraticuleEnts) ent.show = !textOnly;
      if (deliveryCompleteActive && !textOnly) {
        const isDelivered = deliveryCompleteTimeSec >= 2.5;
        const isReturning = deliveryCompleteTimeSec >= (polarV3 ? 2.4 : 2.8);
        const isHome = deliveryCompleteTimeSec >= 8.2;
        for (const ent of deliveryCompleteEnts) {
          if (ent.id === 'dc-edinburgh-wave-1' || ent.id === 'dc-edinburgh-wave-2') ent.show = isDelivered;
          else if (ent.id === 'dc-return-pole-arc' || ent.id === 'dc-return-pole-preview') ent.show = isReturning;
          else if (ent.id === 'dc-pole-arrival-ring') ent.show = isHome;
          else ent.show = true;
        }
      } else {
        for (const ent of deliveryCompleteEnts) ent.show = false;
      }
      return;
    }
    for (const ent of worldRegionEnts) ent.show = false;
    for (const ent of observatoryGraticuleEnts) ent.show = Boolean(polarV3 && !textOnly);
    candidateProbeEnt.show = !textOnly && candidateProbeAlpha > 0.01 && phase !== 'bypass';
    for (const ent of deliveryCompleteEnts) ent.show = false;
    const showStorm = !textOnly && phase !== 'watch';
    const showBypass = !textOnly && phase === 'bypass' && bypassProgress > 0.02;
    const showHold = !textOnly && phase === 'hold';
    const showVehicle = !textOnly && vehicleIcon !== 'none' && (phase !== 'bypass' || bypassProgress > 0.05);
    mainPulseEnt.show = !textOnly && !showVehicle && (phase === 'watch' || phase === 'storm' || globeOnly);
    bypassNorthEnt.show = showBypass;
    bypassCorridorEnt.show = showBypass;
    bypassPulseEnt.show = !textOnly && !showVehicle && phase === 'bypass' && bypassProgress >= 0.95;
    vehicleBillboardEnt.show = showVehicle;
    vehicleTrailEnt.show = showVehicle;
    if (showVehicle) refreshVehicleFrame(true);
    stormCloudField.show = showStorm;
    stormDisc.show = showStorm;
    stormEyewallCore.show = showStorm;
    for (const r of stormRingEnts) r.show = showStorm;
    stormLabelEnt.show = showStorm && !globeOnly;
    holdPerimeterEnt.show = showHold;
    for (const hr of holdBeaconRings) hr.show = showHold;
    holdLabelEnt.show = showHold && !globeOnly;
    for (const pr of poleBeaconRings) pr.show = !textOnly && globeOnly;
    for (const key of waypointOrder) {
      if (textOnly) {
        waypointEnts[key].show = false;
      } else if (key === 'iceland') {
        waypointEnts[key].show = phase === 'bypass' ? bypassProgress > 0.35 : (phase === 'watch' || candidateProbeAlpha > 0.05);
      } else {
        waypointEnts[key].show = true;
      }
      if (waypointEnts[key].label) {
        waypointEnts[key].label.show = !globeOnly;
      }
    }
    for (const ent of liveWaypointEnts) {
      ent.show = showBypass && liveWaypointsActive;
      if (ent.label) {
        ent.label.show = !globeOnly;
      }
    }
  }
  syncVisibility();

  function computeNadirCameraPose(lat, lon, rangeM) {
    const safeLat = Math.max(-85.0, Math.min(85.0, Number(lat) || 0));
    const safeLon = Number(lon) || 0;
    const surfacePt = Cesium.Cartesian3.fromDegrees(safeLon, safeLat, 0);
    const radialDir = Cesium.Cartesian3.normalize(surfacePt, new Cesium.Cartesian3());
    const distFromCenter = Cesium.Cartesian3.magnitude(surfacePt) + Math.max(2200000, Number(rangeM) || defaultViewRange);
    const destination = Cesium.Cartesian3.multiplyByScalar(radialDir, distFromCenter, new Cesium.Cartesian3());
    const direction = Cesium.Cartesian3.negate(radialDir, new Cesium.Cartesian3());
    const right = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.cross(direction, Cesium.Cartesian3.UNIT_Z, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    const up = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.cross(right, direction, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    return { destination, direction, up };
  }

  function applyCamera() {
    // True geocentric nadir frames the entire 3D Earth dead-center with balanced space around it
    if (!globeOnly) {
      const pose = computeNadirCameraPose(viewLat, viewLon, viewRange);
      viewer.camera.setView({
        destination: pose.destination,
        orientation: { direction: pose.direction, up: pose.up },
      });
      return;
    }
    const target = Cesium.Cartesian3.fromDegrees(viewLon, viewLat, 0);
    const heading = Cesium.Math.toRadians(0.0);
    const pitch = Cesium.Math.toRadians(-89.8);
    viewer.camera.lookAt(target, new Cesium.HeadingPitchRange(heading, pitch, viewRange));
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  }

  function flyToTarget(lat, lon, rangeM = defaultViewRange, duration = 1.05) {
    if (disposed) return;
    viewLat = Number(lat);
    viewLon = Number(lon);
    if (Number.isFinite(Number(rangeM)) && Number(rangeM) > 0) {
      viewRange = Number(rangeM);
    }
    const pose = computeNadirCameraPose(viewLat, viewLon, viewRange);
    viewer.camera.flyTo({
      destination: pose.destination,
      orientation: { direction: pose.direction, up: pose.up },
      duration: Math.max(0.25, Number(duration) || 1.05),
    });
  }

  // Interactive Observatory Sector Beacons (clickable directly on the 3D Earth!)
  const obsBeacons = [];
  let clickHandler = null;
  if (!options.propMode && !globeOnly) {
    if (waypointEnts.pole) waypointEnts.pole._observatorySectorId = 'north_pole';
    if (waypointEnts.iceland) waypointEnts.iceland._observatorySectorId = 'reykjavik';
    if (waypointEnts.edinburgh) waypointEnts.edinburgh._observatorySectorId = 'edinburgh';
    if (waypointEnts.nuuk) waypointEnts.nuuk._observatorySectorId = 'reykjavik';
    if (waypointEnts.stjohns) waypointEnts.stjohns._observatorySectorId = 'boston';
    const sectorDefs = [
      { id: 'frankfurt', label: 'Frankfurt', lat: 50.11, lon: 11.5, color: '#6EE7B7' },
      { id: 'boston', label: 'Boston', lat: 42.36, lon: -71.06, color: '#6EE7B7' },
      { id: 'tokyo', label: 'Tokyo', lat: 35.68, lon: 139.65, color: '#6EE7B7' },
    ];
    for (const s of sectorDefs) {
      const ent = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(s.lon, s.lat, 90000),
        point: {
          pixelSize: s.id === 'edinburgh' ? 12 : 10,
          color: Cesium.Color.fromCssColorString(s.color),
          outlineColor: Cesium.Color.fromCssColorString('#060D22'),
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: s.label,
          font: '600 11.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#F7FAFF'),
          outlineColor: Cesium.Color.fromCssColorString('#050B1A'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('rgba(7, 14, 34, 0.78)'),
          backgroundPadding: new Cesium.Cartesian2(6, 3),
          pixelOffset: new Cesium.Cartesian2(0, -16),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      ent._observatorySectorId = s.id;
      obsBeacons.push(ent);
    }

    clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    clickHandler.setInputAction((movement) => {
      const picked = viewer.scene.pick(movement.position);
      const ent = picked && picked.id ? picked.id : null;
      if (ent && ent._observatorySectorId && typeof options.onSectorSelect === 'function') {
        options.onSectorSelect(ent._observatorySectorId);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    clickHandler.setInputAction((movement) => {
      const picked = viewer.scene.pick(movement.endPosition);
      const ent = picked && picked.id ? picked.id : null;
      viewer.scene.canvas.style.cursor = (ent && ent._observatorySectorId) ? 'pointer' : 'grab';
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  }

  syncVisibility();
  applyCamera();

  function notify() {
    if (typeof options.onStateChange === 'function') {
      options.onStateChange(getDiagnostics());
    }
  }

  function getDiagnostics() {
    return {
      renderer: 'cesium-webgl',
      engine: 'cesiumjs',
      theme: activeTheme,
      phase,
      textOnly,
      textOnlyReason,
      modeLabel,
      incidentId,
      latitudeDeg: Number(viewLat.toFixed(1)),
      longitudeDeg: Number(viewLon.toFixed(1)),
      tilesLoaded: Boolean(globe.tilesLoaded && baseReady && cycloneReady),
      worldSummaryMode,
      worldRegionsLit: worldRegionsLitCount,
      stormVisible: !textOnly && phase !== 'watch',
      holdPerimeterVisible: !textOnly && phase === 'hold',
      waypointsLive: liveWaypointsActive,
      liveWaypointCount: liveWaypoints.length,
      liveWaypointSectors: liveWaypoints.map((w) => w.sectorId),
      vehicleIcon,
      vehicleVisible: Boolean(vehicleBillboardEnt && vehicleBillboardEnt.show),
      vehicleScreenPos,
      vehicleRotationDeg: Number(((vehicleRotation * 180) / Math.PI).toFixed(1)),
      vehicleFlipDir,
      stormMetrics: {
        windKts: stormWindKts,
        wind_kts: stormWindKts,
        pressure_hpa: Number(stormPressureHpa.toFixed(1)),
        pressure_drop_hpa: Number(stormPressureDropHpa.toFixed(1)),
        visibilityM: stormVisibilityM,
        severity: stormSeverity,
        severity_norm: Number(stormSeverityNorm.toFixed(3)),
        storm_radius_km: Number(targetStormRadiusKm.toFixed(1)),
        rendered_radius_km: Number(renderedStormRadiusKm.toFixed(1)),
        tier: stormColorTier,
        sectors: [...stormSectors],
        radiusScale: Number(stormRadiusScale.toFixed(3)),
        spinRadPerSec: Number(stormSpinRadPerSec.toFixed(3)),
        pulseFreqScale: Number(stormPulseFreqScale.toFixed(3)),
        alphaBoost: Number(stormAlphaBoost.toFixed(3)),
        stormCenter: {
          lat: Number(targetStormCenter.lat.toFixed(4)),
          lon: Number(targetStormCenter.lon.toFixed(4)),
          source: targetStormCenter.source,
        },
        renderedCenter: {
          lat: Number(renderedStormCenter.lat.toFixed(4)),
          lon: Number(renderedStormCenter.lon.toFixed(4)),
        },
      },
    };
  }

  notify();

  return {
    setPhase(nextPhase) {
      if (!['watch', 'storm', 'hold', 'bypass'].includes(nextPhase)) return;
      phase = nextPhase;
      syncVisibility();
      viewer.scene.requestRender();
      notify();
    },
    setBypassProgress(p) {
      bypassProgress = Math.max(0, Math.min(1, Number(p)));
      syncVisibility();
      viewer.scene.requestRender();
    },
    setRouteWaypoints(waypoints) {
      applyLiveRouteWaypoints(waypoints);
    },
    setStormMetrics(metrics) {
      applyStormMetrics(metrics);
    },
    setTextOnly(flag, reason = '') {
      textOnly = Boolean(flag);
      textOnlyReason = reason || '';
      syncVisibility();
      viewer.scene.requestRender();
      notify();
    },
    setWorldSummaryMode(enabled) {
      worldSummaryMode = Boolean(enabled);
      const ents = viewer.entities.values;
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        if (e && typeof e.id === 'string' && (e.id.startsWith('planned-') || e.id.startsWith('main-'))) {
          e.show = !worldSummaryMode;
        }
      }
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
      notify();
    },
    setWorldRegions(regions, litCount, opts) {
      applyWorldRegions(regions, litCount, opts);
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
      notify();
    },
    setDeliveryCompleteState(cfg) {
      applyDeliveryCompleteOverlay(cfg);
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
      notify();
    },
    setWorldView(latDeg, lonDeg, rangeMeters) {
      viewLat = Math.max(-75, Math.min(75, Number(latDeg) || 0));
      viewLon = Number(lonDeg) || 0;
      if (Number.isFinite(Number(rangeMeters)) && Number(rangeMeters) > 0) {
        viewRange = Number(rangeMeters);
      }
      applyCamera();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
    },
    setView(latDeg, lonDeg) {
      // Map order08's lat/lon offsets into our cinematic North Atlantic camera window
      viewLat = Math.max(46, Math.min(68, latDeg + 17.5));
      viewLon = lonDeg;
      applyCamera();
      viewer.scene.requestRender();
    },
    setFallback2D() {
      // Handled via ?engine=three fallback; keep no-op in Cesium mode
    },
    setViewRange(rangeMeters) {
      viewRange = Number.isFinite(Number(rangeMeters)) && Number(rangeMeters) > 0
        ? Number(rangeMeters)
        : defaultViewRange;
      applyCamera();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
    },
    setTheme(name) {
      applyThemeToScene(name);
      lastVehicleEvalKey = '';
      if (!disposed && !viewer.isDestroyed()) {
        refreshVehicleFrame(true);
        viewer.scene.requestRender();
      }
      notify();
    },
    setVehicleIcon(name) {
      vehicleIcon = normalizeVehicleIcon(name);
      lastVehicleEvalKey = '';
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
      notify();
    },
    setVehicleColor(colorName) {
      vehicleColorOverride = colorName === 'gold' ? 'gold' : null;
      lastVehicleEvalKey = '';
      if (!disposed && !viewer.isDestroyed()) {
        refreshVehicleFrame(true);
        viewer.scene.requestRender();
      }
    },
    setVehicleMotion(cfg = {}) {
      vehiclePathOverride = cfg.pathMode || null;
      vehicleProgressOverride = cfg.progress === null || cfg.progress === undefined
        ? null
        : Math.max(0, Math.min(1, Number(cfg.progress)));
      if (cfg.scale !== undefined) {
        vehicleScale = Number.isFinite(Number(cfg.scale)) && Number(cfg.scale) > 0 ? Number(cfg.scale) : 1.0;
      }
      lastVehicleEvalKey = '';
      if (!disposed && !viewer.isDestroyed()) {
        refreshVehicleFrame(true);
        viewer.scene.requestRender();
      }
    },
    setDeterministicTime(tSec) {
      if (tSec === null || tSec === undefined) {
        deterministicTime = null;
        lastVehicleEvalKey = '';
        syncVisibility();
        if (!disposed && !viewer.isDestroyed()) {
          viewer.useDefaultRenderLoop = true;
          viewer.scene.requestRender();
        }
        return;
      }
      deterministicTime = tSec;
      lastVehicleEvalKey = '';
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.useDefaultRenderLoop = false;
        advanceStormAnim();
        refreshVehicleFrame(true);
        const jd = Cesium.JulianDate.fromDate(new Date(Date.UTC(2026, 11, 24, 22, 13, 50) + Math.round(tSec * 1000)));
        viewer.dataSourceDisplay.update(jd);
        viewer.scene.render(jd);
      }
    },
    setCandidateProbeAlpha(alpha) {
      candidateProbeAlpha = clampNum(Number(alpha) || 0, 0, 1);
      syncVisibility();
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
    },
    setStormAvoided(avoided) {
      stormAvoided = Boolean(avoided);
      if (stormLabelEnt && stormLabelEnt.label) {
        stormLabelEnt.label.text = formatStormLabel();
      }
      stormDiscAlpha = stormAvoided ? 0.36 : 0.88;
      if (!disposed && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
      }
    },
    projectLatLon(latDeg, lonDeg) {
      if (disposed || viewer.isDestroyed() || typeof toWindowCoords !== 'function') return null;
      const cart = Cesium.Cartesian3.fromDegrees(Number(lonDeg), Number(latDeg), 0);
      const pt = toWindowCoords(viewer.scene, cart);
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
      const rect = viewer.canvas.getBoundingClientRect();
      return { x: rect.left + pt.x, y: rect.top + pt.y };
    },
    flyToTarget,
    getDiagnostics,
    destroy() {
      disposed = true;
      if (clickHandler) { clickHandler.destroy(); clickHandler = null; }
      if (!viewer.isDestroyed()) viewer.destroy();
      root.remove();
      creditDiv.remove();
    },
  };
}
