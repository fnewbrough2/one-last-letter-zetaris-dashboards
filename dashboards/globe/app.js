import { initialState, reduce } from './reducer.js';
import { mountEarth } from './earth_station.js';
import { mountCesiumEarth } from './cesium_station.js';
import { mountFieldMirror } from './field_mirror.js';
import { RadioAudioEngine } from './audio_engine.js';

const params = new URLSearchParams(window.location.search);
const captureMode = params.get('capture') === '1';
const globeOnlyMode = params.get('chrome') === 'globe-only' || params.get('mode') === 'globe-only';
const worldSummaryMode = params.get('scene') === '02' || params.get('view') === 'world-summary';
const deliveryCompleteMode = params.get('scene') === '12' || params.get('view') === 'delivery-complete';
const editionParam = (params.get('edition') || '').trim().toLowerCase();
const scene12V3Mode = deliveryCompleteMode && editionParam === 'v3';
const sceneParam = (params.get('scene') || '').trim().toLowerCase();
const g1Scene02V4Mode = worldSummaryMode && (editionParam === 'v4' || editionParam === 'v3');
const g2Scene07V3Mode = sceneParam === '07' && editionParam === 'v3';
const g3Scene08V3Mode = sceneParam === '08' && editionParam === 'v3';
const g4Scene09V3Mode = sceneParam === '09' && editionParam === 'v3';
const obsV3Act2Mode = g2Scene07V3Mode || g3Scene08V3Mode || g4Scene09V3Mode;
const obsV3SuiteMode = scene12V3Mode || g1Scene02V4Mode || obsV3Act2Mode;
const rawStyleParam = (params.get('style') || params.get('palette') || '').trim().toLowerCase();
const observatoryGoldStyle = rawStyleParam === 'observatory-gold';
const cleanSphereMode = params.get('cleanSphere') === '1' || params.get('cleanSphere') === 'true';
const polarV3Param = params.get('polarV3') === '1' || params.get('polarV3') === 'true';
const propMode = params.get('mode') === 'prop' || globeOnlyMode || worldSummaryMode || deliveryCompleteMode || obsV3Act2Mode;
const propInitialState = params.get('state') || 'watch';
const forceFallback2D = params.get('fallback') === '2d';
const engineParam = (params.get('engine') || 'cesium').toLowerCase();
const useCesium = engineParam !== 'three' && !forceFallback2D && Boolean(window.Cesium);
const sourceParam = (params.get('source') || 'rehearsal').toLowerCase();
const liveSourceMode = sourceParam === 'live';
const liveIntervalSec = Math.max(0.5, Math.min(30, Number(params.get('interval') || 2.0) || 2.0));
const VALID_SIMULATE_HOLDS = ['stale', 'conflict', 'denied'];
const rawSimulateHold = (params.get('simulateHold') || '').trim().toLowerCase();
const urlSimulateHold = VALID_SIMULATE_HOLDS.includes(rawSimulateHold) ? rawSimulateHold : null;
let localHoldOverride = urlSimulateHold;
let rawLiveSnapshot = null;
const VALID_VEHICLE_ICONS = ['sleigh', 'airplane', 'ship', 'none'];
const VALID_THEMES = ['northpole', 'flight-ops', 'tactical', 'executive'];
const THEME_DEFAULT_ICONS = {
  northpole: 'sleigh',
  'flight-ops': 'airplane',
  tactical: 'airplane',
  executive: 'ship',
};
const VALID_SCENARIOS = ['northpole', 'atlantic-cargo', 'defense-corridor'];
const SCENARIO_DEFAULT_THEMES = {
  northpole: 'northpole',
  'atlantic-cargo': 'flight-ops',
  'defense-corridor': 'tactical',
};

const rawThemeParam = (params.get('theme') || '').trim().toLowerCase();
const explicitThemeParam = VALID_THEMES.includes(rawThemeParam) ? rawThemeParam : null;
const rawScenarioParam = (params.get('scenario') || '').trim().toLowerCase();
const explicitScenarioParam = VALID_SCENARIOS.includes(rawScenarioParam) ? rawScenarioParam : null;
const rawIconParam = (params.get('icon') || '').trim().toLowerCase();
const explicitIconParam = VALID_VEHICLE_ICONS.includes(rawIconParam) ? rawIconParam : null;

let activeTheme = explicitThemeParam || (explicitScenarioParam ? SCENARIO_DEFAULT_THEMES[explicitScenarioParam] : 'northpole');
const initialVehicleIcon = explicitIconParam || THEME_DEFAULT_ICONS[activeTheme] || 'sleigh';

const DEFAULT_NORTHPOLE_SCENARIO = {
  id: 'northpole',
  label: 'North Pole',
  defaultTheme: 'northpole',
  defaultIcon: 'sleigh',
  pageTitle: 'North Pole Broadcasting Co. · Scenes 07–09 Playable Proof (Order 08)',
  emblem: 'NP',
  brandTitle: 'NORTH POLE BROADCASTING CO. · OBSERVATORY DESK',
  brandSub: 'Scenes 07–09 Governed Radio Data Show · Powered by Zetaris Unified Semantic Layer, Query Director & Kafka',
  earthHeader: '3D North Atlantic Telemetry Globe',
  calloutId: 'SANTA-01 · SLEIGH TELEMETRY',
  role: 'NP_SLEIGH_NAV_ELF',
  personaDetail: 'Corridors & waypoints only · Household PII masked',
  virtualizedJoinSources: ['Kafka Weather Stream', 'S3 Parquet Routes'],
  execution: 'Unified Semantic Layer · Query Director (Query in Place · Pushdown)',
  receiptHeading: 'Governed Virtualization Receipt',
  logHeading: 'Governed Event & Provenance Log',
  beacons: {
    virtualizationLive: 'ZETARIS VIRTUALIZATION · LIVE',
    virtualizationEngaged: 'ZETARIS ENGAGED',
    privacyActive: 'PRIVACY LOCK · ACTIVE',
    bypassCleared: 'NORTHERN LINE · CLEARED',
  },
  phases: {
    watch: {
      sectorTitle: 'North Atlantic Observatory Watch',
      sectorBadge: 'NOMINAL · CLEAR',
      corridorLine: "Planned Crossing: North Pole → Nuuk → St. John's → Edinburgh (Gold)",
      calloutRoute: "Planned: Nuuk → St. John's → Edinburgh",
      conditions: 'Clear · Feeds Online',
    },
    storm: {
      sectorTitle: 'Severity-5 North Atlantic Blizzard',
      sectorBadge: 'SEV-5 · CRIMSON',
      corridorLine: 'Hazard Active over Atlantic Crossing · Duplicate Sev-5 Alarm Guard Armed',
      calloutRoute: "Blocked: Nuuk → St. John's → Edinburgh (Sev-5)",
    },
    bypass: {
      sectorTitle: 'Authorized Northern Bypass · ALT-B',
      sectorBadge: 'BYPASS · ALT-B',
      corridorLine: 'Authorized Corridor ALT-B: Nuuk → Reykjavik → Edinburgh (Unified Semantic Layer + S3 Parquet)',
      calloutRoute: 'ALT-B Corridor: Nuuk → Reykjavik → Edinburgh',
    },
    hold: {
      sectorTitle: 'HOLD AUTHORIZED · NO DETOUR',
      sectorBadge: 'HOLD · FAIL-CLOSED',
      corridorLine: 'ROUTE CACHE STALE / CONFLICTING DETOUR — FAIL-CLOSED · Unified Semantic Layer + Query Director blocked unverified reroute · Household PII masked',
      calloutRoute: 'HOLD AT NUUK · FAIL-CLOSED (No Verified Detour)',
    },
  },
};

const scenarioCache = new Map([['northpole', DEFAULT_NORTHPOLE_SCENARIO]]);
let activeScenario = DEFAULT_NORTHPOLE_SCENARIO;
const rawIconColor = (params.get('iconColor') || '').trim().toLowerCase();
const initialVehicleColor = rawIconColor === 'gold' ? 'gold' : null;
const rawCamRange = Number(params.get('camRange') || params.get('range') || 0);
const initialCamRange = Number.isFinite(rawCamRange) && rawCamRange > 0 ? rawCamRange : null;

if (captureMode) {
  document.body.classList.add('capture-mode');
}
if (propMode) {
  document.body.classList.add('prop-mode');
}
if (globeOnlyMode) {
  document.body.classList.add('globe-only-mode');
}
if (worldSummaryMode) {
  document.body.classList.add('world-summary-mode');
}
if (deliveryCompleteMode) {
  document.body.classList.add('world-summary-mode', 'delivery-complete-mode');
  if (scene12V3Mode) document.body.classList.add('scene12-v3-mode');
}
if (g1Scene02V4Mode) {
  document.body.classList.add('scene12-v3-mode', 'g1-scene02-v4');
}
if (obsV3Act2Mode) {
  document.body.classList.add('scene12-v3-mode', 'obs-v3-act2-mode');
  if (g2Scene07V3Mode) document.body.classList.add('g2-scene07-v3');
  if (g3Scene08V3Mode) document.body.classList.add('g3-scene08-v3');
  if (g4Scene09V3Mode) document.body.classList.add('g4-scene09-v3');
}
if (observatoryGoldStyle) {
  document.body.classList.add('observatory-gold-style');
}
if (cleanSphereMode) {
  document.body.classList.add('clean-sphere-mode');
}
document.body.dataset.theme = activeTheme;

// Replay fixtures (harmless rehearsal envelopes — never writes to production Kafka/Zetaris)
const FIXTURES = {
  wx7: {
    id: 'wx-7',
    type: 'weather',
    mode: 'rehearsal',
    role: 'NP_SLEIGH_NAV_ELF',
    scope: 'NORTH_ATLANTIC',
    incident: 'blz-e47035',
    status: 'ok',
    freshness: 'fresh',
    sourceTime: '2026-12-24T22:13:50Z',
    payload: {
      severity: 5,
      sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
      windKts: 58,
      visibilityM: 250,
    },
  },
  rtPending: {
    id: 'rt-pending-9',
    type: 'route_result',
    mode: 'rehearsal',
    role: 'NP_SLEIGH_NAV_ELF',
    scope: 'NORTH_ATLANTIC',
    incident: 'blz-e47035',
    status: 'unknown',
    freshness: 'pending',
    reason: 'route_pending_unverified',
    payload: { conflict: false, hasGeometry: false },
  },
  rtMatch: {
    id: 'rt-8',
    type: 'route_result',
    mode: 'rehearsal',
    role: 'NP_SLEIGH_NAV_ELF',
    scope: 'NORTH_ATLANTIC',
    incident: 'blz-e47035',
    status: 'ok',
    freshness: 'fresh',
    payload: {
      routeId: 'ALT-B',
      sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
      hasGeometry: true,
      conflict: false,
      corridor: 'Nuuk -> Reykjavik -> Edinburgh',
    },
  },
};

const LINES = {
  megan_07: {
    speaker: 'megan',
    captionSpeaker: 'Megan (Navigation)',
    clipId: 'megan_07_storm_alert',
    url: './public/audio/megan_07_storm_alert.mp3',
    text: "It's crossed the line—severity 5 across 3 North Atlantic sectors (NA-0412, NA-0413, NA-0414), winds 58 knots, visibility 250 meters. Mrs. Claus, standing by for confirmation.",
  },
  helena_02: {
    speaker: 'helena',
    captionSpeaker: 'Helena (Mrs. Claus)',
    clipId: 'helena_02_concern',
    url: './public/audio/helena_02_concern.mp3',
    text: "I'm still here, Nicholas. ... Tap the brass twice if you can hear me.",
  },
  megan_09: {
    speaker: 'megan',
    captionSpeaker: 'Megan (Navigation)',
    clipId: 'megan_09_route_ready',
    url: './public/audio/megan_09_route_ready.mp3',
    text: "Authorized northern line ALT-B is in from the Unified Semantic Layer, Mrs. Claus—clear of the North Atlantic storm cell, awaiting your call.",
  },
  helena_03: {
    speaker: 'helena',
    captionSpeaker: 'Helena (Mrs. Claus)',
    clipId: 'helena_03_relief',
    url: './public/audio/helena_03_relief.mp3',
    text: "There you are. ... Megan, send the northern line. Nicholas ... tell me when you see it.",
  },
  megan_08: {
    speaker: 'megan',
    captionSpeaker: 'Megan (Navigation)',
    clipId: 'megan_08_hold_fallback',
    url: './public/audio/megan_08_hold_fallback.mp3',
    text: "Hold on, Helena—I can't verify the alternate route from the authorized feed yet; please confirm before we change course.",
  },
  helena_04: {
    speaker: 'helena',
    captionSpeaker: 'Helena (Mrs. Claus)',
    clipId: 'helena_04_hold_pending',
    url: './public/audio/helena_04_hold_pending.mp3',
    text: "Stay with me, love. Megan's still checking.",
  },
};

let state = initialState({
  sessionId: liveSourceMode ? 'order08-live' : 'order08-rehearsal',
  mode: liveSourceMode ? 'live' : 'rehearsal',
  role: 'NP_SLEIGH_NAV_ELF',
});
let liveSnapshot = null;
let liveLastSig = null;
let liveEventSource = null;
let livePollTimer = null;
let liveAnimRaf = null;
let emittedCues = [];
let eventHistory = [];
let replayHandle = null;
let fallback2D = forceFallback2D;
let captionsOn = !captureMode && !propMode; // OFF in capture mode so MP4 has NO burned-in hard captions!

const earthEl = document.getElementById('earth-mount');
const mirrorEl = document.getElementById('field-mirror-mount');
const logEl = document.getElementById('event-log');
const modeBadge = document.querySelector('[data-testid="mode-badge"]');
const phaseBadge = document.querySelector('[data-testid="phase-badge"]');
const roleBadge = document.querySelector('[data-testid="role-badge"]');
const clockBadge = document.querySelector('[data-testid="clock-badge"]');
const rendererLabel = document.querySelector('[data-testid="renderer-label"]');
const truthIncident = document.querySelector('[data-testid="truth-incident"]');
const truthRoute = document.querySelector('[data-testid="truth-route"]');
const truthDelivery = document.querySelector('[data-testid="truth-delivery"]');
const truthClearance = document.querySelector('[data-testid="truth-clearance"]');
const cueCountBadge = document.querySelector('[data-testid="cue-count-badge"]');

const audio = new RadioAudioEngine();

const earth = useCesium
  ? mountCesiumEarth(earthEl, {
      initialPhase: 'watch',
      modeLabel: liveSourceMode ? 'LIVE' : 'REHEARSAL',
      incidentId: 'none',
      deterministic: captureMode && !liveSourceMode,
      propMode,
      globeOnly: globeOnlyMode,
      observatoryGold: observatoryGoldStyle,
      cleanSphere: cleanSphereMode,
      polarV3: obsV3SuiteMode || polarV3Param,
      theme: activeTheme,
      vehicleIcon: initialVehicleIcon,
      vehicleColor: initialVehicleColor,
      viewRange: initialCamRange,
      onSectorSelect(sectorId) {
        if (typeof window.__obsSelectSector === 'function') {
          window.__obsSelectSector(sectorId, { fromGlobe: true });
        }
      },
      onStateChange() {
        rendererLabel.textContent = propMode
          ? 'CesiumJS 3D · North Atlantic'
          : 'CesiumJS 3D · Drag, Zoom & Tilt';
      },
    })
  : mountEarth(earthEl, {
      initialPhase: 'watch',
      modeLabel: liveSourceMode ? 'LIVE' : 'REHEARSAL',
      incidentId: 'none',
      forceFallback2D,
      onStateChange(diag) {
        rendererLabel.textContent =
          diag.renderer === 'canvas2d-fallback'
            ? 'Canvas 2D Fallback · Low-GPU Safe'
            : (propMode ? 'Live WebGL 3D · North Atlantic' : 'WebGL 3D · Drag or Arrow Keys');
      },
    });

const mirror = mountFieldMirror(mirrorEl, {
  captionsEnabled: false,
  onCrewChange(crew) {
    if (typeof window.__obsOnCrewChange === 'function') {
      window.__obsOnCrewChange(crew);
    }
  },
});

function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function appendLog(kind, text) {
  eventHistory.push({ kind, text, phase: state.phase });
  const div = document.createElement('div');
  div.className = `log-entry ${kind}`;
  div.textContent = text;
  logEl.prepend(div);
}

function applyScenarioCopy(sc) {
  if (!sc) return;
  if (sc.pageTitle) document.title = sc.pageTitle;
  const setText = (id, val) => {
    if (val === undefined || val === null) return;
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setText('brand-emblem', sc.emblem);
  setText('brand-title', sc.brandTitle);
  setText('brand-sub', sc.brandSub);
  setText('earth-header-title', sc.earthHeader);
  setText('prop-sleigh-id', sc.calloutId);
  setText('prop-receipt-heading', sc.receiptHeading);
  setText('prop-persona-role', sc.role);
  setText('prop-persona-detail', sc.personaDetail);
  if (Array.isArray(sc.virtualizedJoinSources)) {
    setText('prop-join-src1', sc.virtualizedJoinSources[0]);
    setText('prop-join-src2', sc.virtualizedJoinSources[1]);
  }
  setText('prop-execution-val', sc.execution);
  setText('prop-log-heading', sc.logHeading);
  const bPriv = document.getElementById('prop-beacon-priv');
  if (bPriv && sc.beacons && sc.beacons.privacyActive) {
    bPriv.innerHTML = '<span class="prop-beacon-dot is-emerald"></span>' + sc.beacons.privacyActive;
  }
}

function setTheme(name, { updateIcon = true } = {}) {
  const normalized = VALID_THEMES.includes(String(name || '').trim().toLowerCase())
    ? String(name).trim().toLowerCase()
    : 'northpole';
  activeTheme = normalized;
  document.body.dataset.theme = activeTheme;
  const themeSel = document.getElementById('select-theme');
  if (themeSel) themeSel.value = activeTheme;
  if (typeof earth.setTheme === 'function') {
    earth.setTheme(activeTheme);
  }
  if (updateIcon) {
    const defIcon = THEME_DEFAULT_ICONS[activeTheme] || 'sleigh';
    const iconSel = document.getElementById('select-vehicle-icon');
    if (iconSel) iconSel.value = defIcon;
    if (typeof earth.setVehicleIcon === 'function') {
      earth.setVehicleIcon(defIcon);
    }
  }
  return activeTheme;
}

async function setScenario(name, { applyDefaults = true, respectUrlOverrides = false } = {}) {
  const normalized = VALID_SCENARIOS.includes(String(name || '').trim().toLowerCase())
    ? String(name).trim().toLowerCase()
    : 'northpole';
  let loaded = scenarioCache.get(normalized);
  if (!loaded || normalized !== 'northpole') {
    try {
      const res = await fetch(`./scenarios/${normalized}.json`, { cache: 'no-store' });
      if (res.ok) {
        loaded = await res.json();
        scenarioCache.set(normalized, loaded);
      }
    } catch (_err) {
      // Safe offline fallback
    }
  }
  activeScenario = loaded || DEFAULT_NORTHPOLE_SCENARIO;
  const scenSel = document.getElementById('select-scenario');
  if (scenSel) scenSel.value = activeScenario.id;
  applyScenarioCopy(activeScenario);

  if (applyDefaults) {
    const nextTheme = (respectUrlOverrides && explicitThemeParam)
      ? explicitThemeParam
      : (activeScenario.defaultTheme || 'northpole');
    setTheme(nextTheme, { updateIcon: false });
    const nextIcon = (respectUrlOverrides && explicitIconParam)
      ? explicitIconParam
      : (respectUrlOverrides && explicitThemeParam && !explicitScenarioParam
          ? (THEME_DEFAULT_ICONS[explicitThemeParam] || 'sleigh')
          : (activeScenario.defaultIcon || THEME_DEFAULT_ICONS[nextTheme] || 'sleigh'));
    const iconSel = document.getElementById('select-vehicle-icon');
    if (iconSel) iconSel.value = nextIcon;
    if (typeof earth.setVehicleIcon === 'function') {
      earth.setVehicleIcon(nextIcon);
    }
  }
  syncUI();
  return activeScenario;
}

function syncUI() {
  phaseBadge.dataset.phase = state.phase;
  const labels = {
    watch: 'PHASE: WATCH',
    storm: 'PHASE: STORM · SEV-5',
    hold: 'PHASE: HOLD · FAIL-CLOSED',
    bypass: `PHASE: BYPASS · ${state.activeRouteId || 'ALT-B'}`,
  };
  phaseBadge.textContent = labels[state.phase] || `PHASE: ${state.phase.toUpperCase()}`;
  const displayRole = (activeScenario && activeScenario.id !== 'northpole' && state.role === 'NP_SLEIGH_NAV_ELF')
    ? activeScenario.role
    : state.role;
  roleBadge.textContent = `ROLE: ${displayRole}`;
  truthIncident.textContent = `incident: ${state.activeIncident || 'none'}`;
  const liveWpsActive = Boolean(
    liveSourceMode &&
    liveSnapshot &&
    liveSnapshot.live === true &&
    liveSnapshot.waypointsLive === true &&
    Array.isArray(liveSnapshot.routeWaypoints) &&
    liveSnapshot.routeWaypoints.length >= 2 &&
    state.phase === 'bypass'
  );
  truthRoute.textContent = liveWpsActive
    ? `route: ${state.activeRouteId || 'ALT-B'} (${liveSnapshot.routeWaypoints.length} sectors · S3 PARQUET · LIVE)`
    : `route: ${state.activeRouteId || (propMode && state.phase === 'hold' ? 'NONE (HOLD)' : state.routeStatus)}`;
  truthDelivery.textContent = `deliveryMarked: ${state.deliveryMarked}`;
  truthClearance.textContent = `safetyClearance: ${state.safetyClearance}`;
  cueCountBadge.textContent = `CUES: ${emittedCues.length}`;

  if (liveSourceMode) {
    const isLiveOk = Boolean(liveSnapshot && liveSnapshot.live === true);
    if (modeBadge) {
      modeBadge.textContent = isLiveOk ? 'LIVE ZETARIS DATA VIRTUALIZATION' : 'LIVE FEED STANDBY · CONNECTING';
      modeBadge.className = isLiveOk ? 'pill pill-live' : 'pill pill-live-standby';
    }
    const sessionChip = document.getElementById('prop-session-chip');
    if (sessionChip) {
      sessionChip.textContent = isLiveOk ? 'LIVE ZETARIS DATA VIRTUALIZATION' : 'LIVE FEED STANDBY · CONNECTING';
      sessionChip.className = isLiveOk ? 'prop-rehearsal-chip is-live' : 'prop-rehearsal-chip is-standby';
    }
    const srcTimeEl = document.getElementById('prop-source-time');
    const freshEl = document.getElementById('prop-fresh-badge');
    const latEl = document.getElementById('prop-latency');
    if (isLiveOk) {
      if (srcTimeEl) srcTimeEl.textContent = liveSnapshot.sourceTime || liveSnapshot.observedAt || 'unknown';
      if (freshEl) {
        const fLabel = String(liveSnapshot.freshness || 'fresh').toUpperCase();
        freshEl.textContent = fLabel;
        freshEl.className = fLabel === 'FRESH' ? 'prop-fresh-badge' : 'prop-fresh-badge is-stale';
      }
      if (latEl) latEl.textContent = `${liveSnapshot.latencyMs ?? 0} ms`;
    } else {
      if (srcTimeEl) srcTimeEl.textContent = 'STANDBY';
      if (freshEl) {
        freshEl.textContent = 'STANDBY';
        freshEl.className = 'prop-fresh-badge is-standby';
      }
      if (latEl) latEl.textContent = '-- ms';
    }
  }

  if (propMode) {
    const card = document.getElementById('prop-sector-card');
    const title = document.getElementById('prop-sector-title');
    const badge = document.getElementById('prop-sector-badge');
    const sectors = document.getElementById('prop-sectors');
    const cond = document.getElementById('prop-conditions');
    const corridor = document.getElementById('prop-corridor-line');
    const latency = document.getElementById('prop-latency');
    if (card) {
      card.dataset.phase = state.phase;
      const sleighCard = document.getElementById('prop-sleigh-callout');
      const sleighPhase = document.getElementById('prop-sleigh-phase');
      const sleighRoute = document.getElementById('prop-sleigh-route');
      const sleighTruth = document.getElementById('prop-sleigh-truth');
      if (sleighCard) {
        sleighCard.dataset.phase = state.phase;
        sleighPhase.textContent = labels[state.phase] || `PHASE: ${state.phase.toUpperCase()}`;
        const scPhases = (activeScenario && activeScenario.phases) || DEFAULT_NORTHPOLE_SCENARIO.phases;
        const activePhaseCopy = scPhases[state.phase] || scPhases.watch;
        sleighRoute.textContent = activePhaseCopy.calloutRoute;
        sleighTruth.textContent = `deliveryMarked: ${state.deliveryMarked} · safetyClearance: ${state.safetyClearance}`;
      }
      const bFed = document.getElementById('prop-beacon-fed');
      const b1 = document.getElementById('prop-sector-b1');
      const b2 = document.getElementById('prop-sector-b2');
      const sigTxt = document.getElementById('prop-signal-text');
      const setBeacon = (el, tone, text) => {
        if (!el) return;
        el.className = 'prop-beacon is-' + tone;
        el.innerHTML = '<span class="prop-beacon-dot is-' + tone + '"></span>' + text;
      };
      const scBeacons = (activeScenario && activeScenario.beacons) || DEFAULT_NORTHPOLE_SCENARIO.beacons;
      const scPhaseMap = (activeScenario && activeScenario.phases) || DEFAULT_NORTHPOLE_SCENARIO.phases;
      if (state.phase === 'watch') {
        const pc = scPhaseMap.watch || DEFAULT_NORTHPOLE_SCENARIO.phases.watch;
        title.textContent = pc.sectorTitle;
        badge.textContent = pc.sectorBadge;
        sectors.textContent = 'NA-0412 · NA-0413 · NA-0414';
        cond.textContent = pc.conditions || 'Clear · Feeds Online';
        corridor.textContent = pc.corridorLine;
        latency.textContent = '142 ms';
        setBeacon(bFed, 'emerald', scBeacons.virtualizationLive);
        setBeacon(b1, 'emerald', scBeacons.virtualizationLive);
        setBeacon(b2, 'emerald', scBeacons.privacyActive);
        if (sigTxt) sigTxt.textContent = 'LIVE TELEMETRY FEED';
      } else if (state.phase === 'storm') {
        const pc = scPhaseMap.storm || DEFAULT_NORTHPOLE_SCENARIO.phases.storm;
        title.textContent = pc.sectorTitle;
        badge.textContent = pc.sectorBadge;
        sectors.textContent = 'NA-0412 · NA-0413 · NA-0414';
        cond.textContent = '58 kt · vis 250m';
        corridor.textContent = pc.corridorLine;
        latency.textContent = '186 ms';
        setBeacon(bFed, 'emerald', scBeacons.virtualizationLive);
        setBeacon(b1, 'crimson', 'ALERT · DATA INCOMING');
        setBeacon(b2, 'crimson', 'SEVERITY 5 DETECTED');
        if (sigTxt) sigTxt.textContent = 'ALERT · DATA INCOMING';
      } else if (state.phase === 'bypass') {
        const pc = scPhaseMap.bypass || DEFAULT_NORTHPOLE_SCENARIO.phases.bypass;
        title.textContent = pc.sectorTitle;
        badge.textContent = pc.sectorBadge;
        sectors.textContent = 'NA-0412 · NA-0413 · NA-0414 (Retained)';
        cond.textContent = '58 kt · vis 250m (Avoided)';
        corridor.textContent = pc.corridorLine;
        latency.textContent = '214 ms';
        setBeacon(bFed, 'emerald', scBeacons.virtualizationEngaged);
        setBeacon(b1, 'emerald', scBeacons.virtualizationEngaged);
        setBeacon(b2, 'emerald', scBeacons.bypassCleared);
        if (sigTxt) sigTxt.textContent = 'LIVE TELEMETRY FEED';
      } else if (state.phase === 'hold') {
        const pc = scPhaseMap.hold || DEFAULT_NORTHPOLE_SCENARIO.phases.hold;
        setBeacon(bFed, 'emerald', scBeacons.virtualizationLive);
        setBeacon(b1, 'amber', 'FAIL-CLOSED · HOLD');
        setBeacon(b2, 'crimson', 'SEVERITY 5 DETECTED');
        if (sigTxt) sigTxt.textContent = 'HOLD · FAIL-CLOSED GOVERNANCE';
        title.textContent = pc.sectorTitle;
        badge.textContent = pc.sectorBadge;
        sectors.textContent = 'NA-0412 · NA-0413 · NA-0414 (Active)';
        cond.textContent = '58 kt · vis 250m';
        corridor.textContent = pc.corridorLine;
        latency.textContent = '168 ms';
      }

      if (liveSourceMode) {
        const isLiveOk = Boolean(liveSnapshot && liveSnapshot.live === true);
        if (!isLiveOk) {
          badge.textContent = 'STANDBY';
          sectors.textContent = 'Awaiting Live Zetaris Feed';
          cond.textContent = 'Connecting · Zero Fabricated Data';
          corridor.textContent = liveSnapshot && liveSnapshot.error
            ? `Read-Only Bridge Standby (${liveSnapshot.error})`
            : 'Connecting to Zetaris Unified Semantic Layer + Query Director...';
          latency.textContent = '-- ms';
          setBeacon(bFed, 'amber', 'LIVE FEED STANDBY · CONNECTING');
          setBeacon(b1, 'amber', 'LIVE FEED STANDBY · CONNECTING');
          setBeacon(b2, 'emerald', 'PRIVACY LOCK · ACTIVE');
          if (sigTxt) sigTxt.textContent = 'CONNECTING · READ-ONLY';
        } else {
          const wx = liveSnapshot.weather || {};
          const rt = liveSnapshot.route || {};
          const secList = Array.isArray(wx.sectors) && wx.sectors.length
            ? wx.sectors.join(' · ')
            : 'NORTH_ATLANTIC';
          const windStr = wx.windKts !== undefined ? `${wx.windKts} kt` : '-- kt';
          const visStr = wx.visibilityM !== undefined ? `vis ${wx.visibilityM}m` : 'vis --';
          latency.textContent = `${liveSnapshot.latencyMs ?? 0} ms`;

          if (state.phase === 'watch') {
            sectors.textContent = secList;
            cond.textContent = wx.severity ? `Sev-${wx.severity} · ${windStr} · ${visStr}` : 'Clear · Live Feeds Online';
          } else if (state.phase === 'storm') {
            sectors.textContent = secList;
            cond.textContent = `${windStr} · ${visStr}`;
            corridor.textContent = `Live Kafka Alert ${wx.alertId || ''} · Unified Semantic Layer Evaluating S3 Parquet Routes`;
          } else if (state.phase === 'bypass') {
            const rid = rt.routeId || state.activeRouteId || 'ALT-B';
            const corr = rt.corridor || 'Nuuk → Reykjavik → Edinburgh';
            const liveWps = Array.isArray(liveSnapshot.routeWaypoints) ? liveSnapshot.routeWaypoints : [];
            const hasLiveWps = Boolean(liveSnapshot.waypointsLive && liveWps.length >= 2);
            const liveChain = hasLiveWps ? liveWps.map((w) => w.sectorId).join(' → ') : corr;
            const totalStops = hasLiveWps
              ? liveWps.reduce((acc, w) => acc + (Number(w.waypointCount) || 0), 0)
              : (rt.waypointCount || 0);
            title.textContent = `Authorized Northern Bypass · ${rid}`;
            badge.textContent = hasLiveWps ? `BYPASS · ${rid} · S3 PARQUET · LIVE` : `BYPASS · ${rid}`;
            sectors.textContent = `${secList} (Retained)`;
            cond.textContent = `${windStr} · ${visStr} (Avoided)`;
            corridor.textContent = hasLiveWps
              ? `Authorized Corridor ${rid}: ${liveChain} (Unified Semantic Layer + S3 Parquet · LIVE · ${totalStops} wpts)`
              : `Authorized Corridor ${rid}: ${corr} (Unified Semantic Layer + S3 Parquet · ${rt.waypointCount || 0} wpts)`;
            if (sleighRoute) {
              sleighRoute.textContent = hasLiveWps
                ? `${rid} Corridor (S3 PARQUET · LIVE): ${liveChain}`
                : `${rid} Corridor: ${corr}`;
            }
            if (hasLiveWps) {
              setBeacon(b2, 'emerald', `NORTHERN LINE · S3 PARQUET · LIVE (${liveWps.length} SECTORS)`);
            }
          } else if (state.phase === 'hold') {
            const reasonMap = {
              route_cache_stale: 'ROUTE CACHE STALE — FAIL-CLOSED',
              conflicting_route: 'CONFLICTING DETOUR — FAIL-CLOSED',
              route_sector_mismatch: 'SECTOR COVERAGE MISMATCH — FAIL-CLOSED',
              missing_geometry_text_only: 'MISSING ROUTE GEOMETRY — FAIL-CLOSED',
              governance_denied: 'GOVERNANCE POLICY DENIED — FAIL-CLOSED',
            };
            const rLabel = reasonMap[liveSnapshot.reason] || `ROUTE UNVERIFIED (${liveSnapshot.reason || 'fail_closed'}) — FAIL-CLOSED`;
            sectors.textContent = `${secList} (Active)`;
            cond.textContent = `${windStr} · ${visStr}`;
            corridor.textContent = `${rLabel} · Unified Semantic Layer + Query Director blocked unverified reroute · PII masked`;
          }
        }
      }
    }
  }
}

function dispatchEvent(event, { playAudio = !captureMode } = {}) {
  const res = reduce(state, event);
  state = res.state;

  // Synchronous invalidation on role change / reset BEFORE next frame!
  if (res.decision.invalidated) {
    audio.reset(res.decision.reason);
    mirror.invalidateOnRoleChange(state.role);
    earth.setPhase('watch');
    emittedCues = [];
    appendLog('suppressed', `[INVALIDATE] ${res.decision.reason} -> role=${state.role}; lines & captions cleared`);
    syncUI();
    return res;
  }

  earth.setPhase(state.phase);
  mirror.setMood(state.phase);

  if (event.type === 'weather' && res.decision.accepted && typeof earth.setStormMetrics === 'function') {
    earth.setStormMetrics({
      wind_kts: event.payload?.wind_kts ?? event.payload?.windKts,
      pressure_hpa: event.payload?.pressure_hpa ?? event.payload?.pressureHpa,
      pressure_drop_hpa: event.payload?.pressure_drop_hpa ?? event.payload?.pressureDropHpa,
      storm_radius_km: event.payload?.storm_radius_km ?? event.payload?.stormRadiusKm,
      visibilityM: event.payload?.visibilityM ?? event.payload?.visibility_m,
      severity: event.payload?.severity,
      severity_norm: event.payload?.severity_norm ?? event.payload?.severityNorm,
      sectors: event.payload?.sectors,
      stormCenter: event.payload?.stormCenter,
    });
  }

  if (state.phase === 'storm' && res.decision.accepted) {
    const wKts = event.payload?.windKts ?? 58;
    const vM = event.payload?.visibilityM ?? 250;
    mirror.setPaperBulletin(
      true,
      `SEV-${state.hazardSeverity || 5} BLIZZARD · ${state.hazardSectors.join(', ')} · ${wKts} kt · vis ${vM}m`
    );
  }

  for (const cueId of res.cues) {
    emittedCues.push(cueId);
    if (playAudio) {
      audio.triggerCue(cueId, { dedupeKey: `${state.activeIncident}:${cueId}` });
    }
  }

  const tag = res.decision.accepted ? state.phase : 'suppressed';
  const cueNote = res.cues.length ? ` | cue=${res.cues.join(',')}` : ' | cue=none';
  appendLog(tag, `[${event.id || event.type}] ${res.decision.reason} -> phase=${state.phase}${cueNote}`);
  syncUI();
  return res;
}

function activateSpeech(lineKey, { playAudio = !captureMode } = {}) {
  if (!lineKey) {
    mirror.clearSpeech();
    if (playAudio) audio.stopSpeech();
    return;
  }
  const line = LINES[lineKey];
  if (!line) return;
  mirror.setSpeech(line);
  if (playAudio) {
    audio.playSpeech(line.url, () => {
      if (mirror.getState().clipId === line.clipId) {
        mirror.clearSpeech();
      }
    });
  }
}

function cancelReplay() {
  if (replayHandle) {
    clearInterval(replayHandle);
    replayHandle = null;
  }
}

// Deterministic replay schedules (driven strictly by explicit events -> reducer, NEVER a timer creating success)
function getBranchSchedule(branch) {
  if (branch === 'A') {
    return [
      { t: 4.0, kind: 'event', event: FIXTURES.wx7 },
      { t: 6.0, kind: 'speech', lineKey: 'megan_07' },
      { t: 18.9, kind: 'speech', lineKey: null },
      { t: 19.6, kind: 'speech', lineKey: 'helena_02' },
      { t: 25.5, kind: 'speech', lineKey: null },
      { t: 26.5, kind: 'event', event: FIXTURES.rtMatch },
      { t: 29.2, kind: 'speech', lineKey: 'megan_09' },
      { t: 39.5, kind: 'speech', lineKey: null },
      { t: 40.2, kind: 'speech', lineKey: 'helena_03' },
      { t: 46.8, kind: 'speech', lineKey: null },
    ];
  }
  return [
    { t: 4.0, kind: 'event', event: FIXTURES.wx7 },
    { t: 6.0, kind: 'speech', lineKey: 'megan_07' },
    { t: 18.9, kind: 'speech', lineKey: null },
    { t: 19.6, kind: 'speech', lineKey: 'helena_02' },
    { t: 25.5, kind: 'speech', lineKey: null },
    { t: 26.2, kind: 'event', event: FIXTURES.wx7 }, // Duplicate sev-5 suppressed
    { t: 28.0, kind: 'event', event: FIXTURES.rtPending }, // Pending route -> hold
    { t: 29.6, kind: 'speech', lineKey: 'megan_08' },
    { t: 38.2, kind: 'speech', lineKey: null },
    { t: 39.2, kind: 'speech', lineKey: 'helena_04' },
    { t: 42.1, kind: 'speech', lineKey: null },
  ];
}

function resetShow(role = 'NP_SLEIGH_NAV_ELF') {
  cancelReplay();
  logEl.innerHTML = '';
  eventHistory = [];
  clockBadge.textContent = '00:00.0';
  if (typeof earth.setStormMetrics === 'function') {
    earth.setStormMetrics({
      windKts: 58,
      visibilityM: 250,
      severity: 5,
      sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
      stormCenter: { lat: 53.5, lon: -29.0, source: 'default' },
    });
  }
  dispatchEvent({ type: 'session_reset', newRole: role }, { playAudio: false });
}

function playInteractiveBranch(branch) {
  resetShow('NP_SLEIGH_NAV_ELF');
  const schedule = getBranchSchedule(branch);
  let cursor = 0;
  const startMs = performance.now();
  appendLog('watch', `[REPLAY] Branch ${branch} started (harmless rehearsal fixture)`);
  replayHandle = setInterval(() => {
    const tSec = (performance.now() - startMs) / 1000;
    clockBadge.textContent = fmtClock(tSec);
    const sClk = document.getElementById('prop-sleigh-clock');
    if (sClk) sClk.textContent = fmtClock(tSec);
    mirror.tick(tSec);
    while (cursor < schedule.length && tSec >= schedule[cursor].t) {
      const item = schedule[cursor++];
      if (item.kind === 'event') dispatchEvent(item.event, { playAudio: true });
      else activateSpeech(item.lineKey, { playAudio: true });
    }
    if (tSec >= 50.0) {
      cancelReplay();
      appendLog('watch', `[REPLAY] Branch ${branch} complete (deliveryMarked=false)`);
    }
  }, 50);
}

// Button bindings
const holdBranchBBtn = document.getElementById('btn-hold-branch-b');
function syncHoldButtonState() {
  if (!holdBranchBBtn) return;
  const active = Boolean(localHoldOverride) || state.phase === 'hold';
  holdBranchBBtn.classList.toggle('is-active', active);
}

document.getElementById('btn-branch-a').onclick = () => {
  localHoldOverride = null;
  syncHoldButtonState();
  playInteractiveBranch('A');
};
document.getElementById('btn-branch-b').onclick = () => {
  localHoldOverride = null;
  syncHoldButtonState();
  playInteractiveBranch('B');
};
if (holdBranchBBtn) {
  holdBranchBBtn.onclick = () => {
    if (liveSourceMode) {
      localHoldOverride = localHoldOverride ? null : 'conflict';
      syncHoldButtonState();
      if (rawLiveSnapshot) {
        applyLiveSnapshot(rawLiveSnapshot);
      }
      return;
    }
    cancelReplay();
    resetShow(state.role || 'NP_SLEIGH_NAV_ELF');
    appendLog('watch', '[UNIFIED SEMANTIC LAYER] Cross-source virtualization join active · strict route verification ON');
    dispatchEvent(FIXTURES.wx7, { playAudio: false });
    dispatchEvent(FIXTURES.wx7, { playAudio: false });
    dispatchEvent(FIXTURES.rtPending, { playAudio: false });
    appendLog('hold', '[QUERY DIRECTOR] Route validation failed (route_conflict / stale_cache) -> phase=hold (fail-closed)');
    earth.setView(44.0, -37.0);
    syncHoldButtonState();
  };
}
document.getElementById('btn-reset').onclick = () => {
  localHoldOverride = null;
  syncHoldButtonState();
  if (liveSourceMode && rawLiveSnapshot) {
    applyLiveSnapshot(rawLiveSnapshot);
  } else {
    resetShow('NP_SLEIGH_NAV_ELF');
  }
};
document.getElementById('btn-ev-storm').onclick = () => {
  dispatchEvent(FIXTURES.wx7);
  activateSpeech('megan_07');
};
document.getElementById('btn-ev-dup').onclick = () => dispatchEvent(FIXTURES.wx7);
document.getElementById('btn-ev-pending').onclick = () => {
  dispatchEvent(FIXTURES.rtPending);
  activateSpeech('megan_08');
};
document.getElementById('btn-ev-bypass').onclick = () => {
  localHoldOverride = null;
  syncHoldButtonState();
  dispatchEvent(FIXTURES.rtMatch);
  activateSpeech('helena_03');
};
document.getElementById('btn-role-switch').onclick = () => {
  const nextRole = state.role === 'NP_SLEIGH_NAV_ELF' ? 'NP_MRS_CLAUS_OPS' : 'NP_SLEIGH_NAV_ELF';
  dispatchEvent({ type: 'role_change', newRole: nextRole });
};
document.getElementById('btn-mute').onclick = (e) => {
  audio.setMuted(!audio.muted);
  e.target.textContent = `Mute: ${audio.muted ? 'On' : 'Off'}`;
};
document.getElementById('btn-captions').onclick = (e) => {
  captionsOn = !captionsOn;
  mirror.setCaptionsEnabled(captionsOn);
  e.target.textContent = `Captions: ${captionsOn ? 'On' : 'Off'}`;
};
document.getElementById('btn-fallback2d').onclick = (e) => {
  fallback2D = !fallback2D;
  earth.setFallback2D(fallback2D);
  e.target.textContent = `2D Fallback: ${fallback2D ? 'On' : 'Off'}`;
};
const vehicleIconSelect = document.getElementById('select-vehicle-icon');
if (vehicleIconSelect) {
  vehicleIconSelect.value = initialVehicleIcon;
  vehicleIconSelect.onchange = (e) => {
    const nextIcon = VALID_VEHICLE_ICONS.includes(e.target.value) ? e.target.value : 'sleigh';
    if (typeof earth.setVehicleIcon === 'function') {
      earth.setVehicleIcon(nextIcon);
    }
  };
}
const themeSelect = document.getElementById('select-theme');
if (themeSelect) {
  themeSelect.value = activeTheme;
  themeSelect.onchange = (e) => {
    setTheme(e.target.value, { updateIcon: true });
  };
}
const scenarioSelect = document.getElementById('select-scenario');
if (scenarioSelect) {
  scenarioSelect.value = explicitScenarioParam || 'northpole';
  scenarioSelect.onchange = (e) => {
    setScenario(e.target.value, { applyDefaults: true, respectUrlOverrides: false });
  };
}

// Waveform ambient tick in interactive mode
if (!captureMode) {
  setInterval(() => mirror.tick(performance.now() / 1000), 75);
}

// Deterministic frame-stepping controller for Order 06 tests & Order 08 MP4 capture
let captureCursor = 0;
let captureSchedule = [];
window.__radioShow = {

  initPropClip(clipId) {
    resetShow('NP_SLEIGH_NAV_ELF');
    earth.setBypassProgress(1);
    if (clipId === 'watch') {
      appendLog('watch', '[UNIFIED SEMANTIC LAYER] Kafka Weather + S3 Parquet Routes online · 142 ms');
      appendLog('watch', '[GOVERNANCE] Persona NP_SLEIGH_NAV_ELF · corridors & waypoints only (PII masked)');
      earth.setView(39, -36);
    } else if (clipId === 'storm') {
      appendLog('watch', '[UNIFIED SEMANTIC LAYER] Live Kafka weather stream bound · North Atlantic');
      earth.setView(38, -32);
    } else if (clipId === 'bypass') {
      appendLog('watch', '[UNIFIED SEMANTIC LAYER] Cross-source virtualization join ready: Kafka Weather + S3 Parquet Routes');
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      earth.setBypassProgress(0);
      earth.setView(40, -31);
    } else if (clipId === 'branch_b_hold') {
      if (typeof earth.setViewRange === 'function') earth.setViewRange(null);
      if (typeof earth.setVehicleColor === 'function') earth.setVehicleColor(null);
      if (typeof earth.setVehicleMotion === 'function') earth.setVehicleMotion({ pathMode: null, progress: null, scale: 1.0 });
      appendLog('watch', '[UNIFIED SEMANTIC LAYER] Cross-source virtualization join active · strict route verification ON');
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      dispatchEvent(FIXTURES.rtPending, { playAudio: false });
      appendLog('hold', '[QUERY DIRECTOR] Route validation failed (route_conflict / stale_cache) -> phase=hold (fail-closed)');
      earth.setBypassProgress(0);
      earth.setView(44.0, -37.0);
    } else if (clipId === 'hold') {
      appendLog('watch', '[UNIFIED SEMANTIC LAYER] Cross-source virtualization join active · strict route verification ON');
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      earth.setView(38, -32);
    } else if (clipId === 'bg_globe_mrs_claus') {
      if (typeof earth.setViewRange === 'function') earth.setViewRange(null);
      if (typeof earth.setVehicleColor === 'function') earth.setVehicleColor(null);
      if (typeof earth.setVehicleMotion === 'function') earth.setVehicleMotion({ pathMode: null, progress: null, scale: 1.0 });
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      dispatchEvent(FIXTURES.rtMatch, { playAudio: false });
      earth.setBypassProgress(1);
      earth.setView(40.5, -46);
    } else if (clipId === 'finale_mrs_claus') {
      if (typeof earth.setViewRange === 'function') earth.setViewRange(15800000);
      if (typeof earth.setVehicleIcon === 'function') earth.setVehicleIcon('sleigh');
      if (typeof earth.setVehicleColor === 'function') earth.setVehicleColor('gold');
      if (typeof earth.setVehicleMotion === 'function') {
        earth.setVehicleMotion({ pathMode: 'bypass-nuuk-edinburgh', progress: 0.02, scale: 1.2 });
      }
      dispatchEvent(FIXTURES.wx7, { playAudio: false });
      dispatchEvent(FIXTURES.rtMatch, { playAudio: false });
      earth.setBypassProgress(1);
      earth.setView(42.5, -34);
    }
    syncUI();
  },
  animatePropTelemetry(tSec) {
    const isStorm = state.phase === 'storm';
    const pulseFreq = isStorm ? 4.4 : 2.3;
    const wave = 0.5 + 0.5 * Math.sin(tSec * pulseFreq * Math.PI);
    const dotOpacity = (0.48 + 0.52 * wave).toFixed(3);
    const glowPx = (6 + 9 * wave).toFixed(1);
    const ringAlpha = (0.28 + 0.45 * wave).toFixed(3);
    document.documentElement.style.setProperty('--beacon-opacity', dotOpacity);
    document.documentElement.style.setProperty('--beacon-glow-px', glowPx + 'px');
    document.documentElement.style.setProperty('--beacon-ring-alpha', ringAlpha);

    const bars = document.querySelectorAll('#prop-sparkline span');
    bars.forEach((bar, i) => {
      let h;
      if (isStorm) {
        const spike = Math.abs(Math.sin(tSec * 5.8 + i * 0.92)) * 0.68 + Math.abs(Math.cos(tSec * 9.1 + i * 1.4)) * 0.32;
        h = Math.round(5 + spike * 13);
      } else if (state.phase === 'bypass') {
        const waveB = 0.5 + 0.5 * Math.sin(tSec * 3.4 - i * 0.55);
        h = Math.round(6 + waveB * 11);
      } else {
        const waveW = 0.5 + 0.5 * Math.sin(tSec * 2.4 - i * 0.6);
        h = Math.round(5 + waveW * 10);
      }
      bar.style.height = h + 'px';
    });
  },
  stepPropFrame(clipId, tSec) {
    clockBadge.textContent = fmtClock(tSec);
    if (clipId === 'watch') {
      // Smooth slow rotation showing full gold Atlantic crossing
      const lon = -36 + (tSec / 10.0) * 12.0;
      const lat = 39 - (tSec / 10.0) * 2.0;
      earth.setView(lat, lon);
    } else if (clipId === 'storm') {
      if (tSec >= 0.8 && state.phase === 'watch') {
        dispatchEvent(FIXTURES.wx7, { playAudio: false });
      }
      if (tSec >= 4.5 && !eventHistory.some((e) => e.text.includes('duplicate_suppressed'))) {
        dispatchEvent(FIXTURES.wx7, { playAudio: false });
      }
      const lon = -32 + (tSec / 10.0) * 5.0;
      earth.setView(38, lon);
    } else if (clipId === 'bypass') {
      if (tSec >= 1.6 && state.phase !== 'bypass') {
        dispatchEvent(FIXTURES.rtMatch, { playAudio: false });
        appendLog('bypass', '[QUERY DIRECTOR] Unified Semantic Layer + S3 Parquet join confirmed ALT-B (214 ms)');
      }
      if (tSec >= 1.6) {
        const prog = Math.min(1, (tSec - 1.6) / 2.6);
        earth.setBypassProgress(prog);
      }
      const lon = -31 + (tSec / 14.0) * 7.0;
      const lat = 40 + (tSec / 14.0) * 2.0;
      earth.setView(lat, lon);
    } else if (clipId === 'bg_globe_mrs_claus') {
      // Smooth continuous 12s rotation keeping North Pole, corridors & storm richly framed
      const lon = -46 + (tSec / 12.0) * 34.0;
      const lat = 40.5 + Math.sin((tSec / 12.0) * Math.PI * 2) * 1.4;
      earth.setBypassProgress(1);
      earth.setView(lat, lon);
    } else if (clipId === 'finale_mrs_claus') {
      // 14.0s tighter North Atlantic finale: golden sleigh departs Nuuk (t=0s),
      // glides smoothly along Nuuk -> Reykjavik -> Edinburgh, arrives at Edinburgh (t=12.6s),
      // and rests cleanly at Edinburgh through t=14.0s.
      const travelDur = 12.6;
      const rawFrac = Math.max(0, Math.min(1, tSec / travelDur));
      // Smooth ease-in-out / gentle landing deceleration
      const eased = rawFrac < 1
        ? 0.02 + 0.98 * (rawFrac * rawFrac * (3 - 2 * rawFrac) * 0.45 + (1 - Math.pow(1 - rawFrac, 1.35)) * 0.55)
        : 1.0;
      const lon = -34 + (Math.min(tSec, 14.0) / 14.0) * 14.0;
      const lat = 42.5 - (Math.min(tSec, 14.0) / 14.0) * 1.5;
      earth.setBypassProgress(1);
      if (typeof earth.setVehicleMotion === 'function') {
        earth.setVehicleMotion({ pathMode: 'bypass-nuuk-edinburgh', progress: eased, scale: 1.2 });
      }
      earth.setView(lat, lon);
    } else if (clipId === 'branch_b_hold') {
      const lon = -37.0 + (Math.min(tSec, 10.0) / 10.0) * 5.0;
      const lat = 44.0 - (Math.min(tSec, 10.0) / 10.0) * 1.5;
      earth.setBypassProgress(0);
      earth.setView(lat, lon);
    } else if (clipId === 'hold') {
      if (tSec >= 1.8 && !eventHistory.some((e) => e.text.includes('duplicate_suppressed'))) {
        dispatchEvent(FIXTURES.wx7, { playAudio: false });
      }
      if (tSec >= 3.8 && state.phase !== 'hold') {
        dispatchEvent(FIXTURES.rtPending, { playAudio: false });
        appendLog('hold', '[QUERY DIRECTOR] Route validation failed (route_conflict / stale_cache) -> phase=hold (fail-closed)');
      }
      const lon = -32 + (tSec / 14.0) * 6.0;
      earth.setView(38, lon);
    }
    // Animate live holographic telemetry sparkline & latency readout
    const spark = document.getElementById('prop-sparkline');
    if (spark) {
      const bars = spark.children;
      for (let b = 0; b < bars.length; b++) {
        const wave = 0.28 + 0.68 * Math.abs(Math.sin(tSec * 3.1 + b * 0.58 + (state.phase === 'storm' ? 1.4 : 0)));
        bars[b].style.height = `${Math.round(wave * 100)}%`;
      }
    }
    const latEl = document.getElementById('prop-latency');
    if (latEl) {
      const baseMs = state.phase === 'watch' ? 142 : state.phase === 'storm' ? 186 : state.phase === 'bypass' ? 214 : 168;
      const jitter = Math.round(Math.sin(tSec * 2.4) * 3);
      latEl.textContent = `${baseMs + jitter} ms`;
    }
    this.animatePropTelemetry(tSec);
    earth.setDeterministicTime(tSec);
  },
  initCaptureBranch(branch) {
    resetShow('NP_SLEIGH_NAV_ELF');
    captureSchedule = getBranchSchedule(branch);
    captureCursor = 0;
    appendLog('watch', `[CAPTURE] Branch ${branch} initialized (REHEARSAL)`);
  },
  stepToTime(tSec) {
    clockBadge.textContent = fmtClock(tSec);
    while (captureCursor < captureSchedule.length && tSec >= captureSchedule[captureCursor].t) {
      const item = captureSchedule[captureCursor++];
      if (item.kind === 'event') dispatchEvent(item.event, { playAudio: false });
      else activateSpeech(item.lineKey, { playAudio: false });
    }
    mirror.tick(tSec);
    earth.setDeterministicTime(tSec);
  },
  setStormMetrics: (metrics) => {
    if (typeof earth.setStormMetrics === 'function') earth.setStormMetrics(metrics);
    syncUI();
    return earth.getState().stormMetrics;
  },
  dispatchEvent: (ev) => dispatchEvent(ev, { playAudio: false }),
  activateSpeech: (key) => activateSpeech(key, { playAudio: false }),
  triggerRoleSwitch: (newRole) => dispatchEvent({ type: 'role_change', newRole }, { playAudio: false }),
  setStormMetrics: (metrics) => {
    if (typeof earth.setStormMetrics === 'function') earth.setStormMetrics(metrics);
    return earth.getDiagnostics().stormMetrics;
  },
    setTheme: (name, opts) => setTheme(name, opts),
  setScenario: (name, opts) => setScenario(name, opts),
  setVehicleIcon: (name) => {
    const nextIcon = VALID_VEHICLE_ICONS.includes(String(name || '').trim().toLowerCase())
      ? String(name).trim().toLowerCase()
      : 'sleigh';
    if (vehicleIconSelect) vehicleIconSelect.value = nextIcon;
    if (typeof earth.setVehicleIcon === 'function') earth.setVehicleIcon(nextIcon);
  },
  getState: () => ({
    theme: activeTheme,
    scenario: activeScenario.id,
    reducer: state,
    mirror: mirror.getState(),
    earth: earth.getDiagnostics(),
    emittedCues: [...emittedCues],
    eventHistory: [...eventHistory],
  }),
};

function fmtUtcClock(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return '--:--:--Z';
  const m = isoStr.match(/T(\d{2}:\d{2}:\d{2})/);
  return m ? `${m[1]}Z` : isoStr.slice(-9);
}

function applySimulatedHoldOverride(snap, holdMode) {
  if (!snap || snap.live !== true || !holdMode) return snap;
  const reasonByMode = {
    stale: 'route_cache_stale',
    conflict: 'conflicting_route',
    denied: 'governance_denied',
  };
  const reason = reasonByMode[holdMode] || 'conflicting_route';
  const wx = snap.weather || {
    alertId: 'WX-SIM-HOLD',
    incident: 'INC-LIVE-HOLD',
    severity: 5,
    windKts: 58,
    visibilityM: 250,
    sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
  };
  const inc = wx.incident || 'INC-LIVE-HOLD';
  const wxEv = (Array.isArray(snap.events) && snap.events.find((e) => e.type === 'weather')) || {
    id: `sim-wx-${inc}`,
    type: 'weather',
    mode: 'live',
    role: 'NP_SLEIGH_NAV_ELF',
    scope: 'reindeer-route',
    incident: inc,
    freshness: 'fresh',
    payload: {
      severity: Math.max(5, Number(wx.severity || 5)),
      sectors: Array.isArray(wx.sectors) && wx.sectors.length ? wx.sectors : ['NA-0412', 'NA-0413', 'NA-0414'],
      windKts: wx.windKts ?? 58,
      visibilityM: wx.visibilityM ?? 250,
    },
  };
  const rtHoldEv = {
    id: `sim-hold-${holdMode}-${inc}`,
    type: 'route',
    mode: 'live',
    role: 'NP_SLEIGH_NAV_ELF',
    scope: 'reindeer-route',
    incident: inc,
    status: holdMode === 'conflict' ? 'conflict' : 'unknown',
    freshness: holdMode === 'stale' ? 'stale' : 'fresh',
    reason,
    payload: { routeId: null, sectors: wx.sectors || ['NA-0412', 'NA-0413', 'NA-0414'], conflict: holdMode === 'conflict', hasGeometry: false },
  };
  const prov = Array.isArray(snap.provenance) ? [...snap.provenance] : [];
  prov.push(`[QUERY DIRECTOR] Route validation failed (${reason}) -> phase=hold (fail-closed · read-only demo override)`);
  return {
    ...snap,
    phase: 'hold',
    reason,
    freshness: holdMode === 'stale' ? 'stale' : (snap.freshness || 'fresh'),
    routeWaypoints: [],
    waypointsLive: false,
    events: [wxEv, rtHoldEv],
    provenance: prov,
  };
}

function applyLiveSnapshot(rawSnap) {
  rawLiveSnapshot = rawSnap || null;
  const snap = localHoldOverride ? applySimulatedHoldOverride(rawSnap, localHoldOverride) : rawSnap;
  liveSnapshot = snap || null;
  if (!snap || snap.live !== true) {
    const errSig = `offline|${snap?.error || 'unreachable'}`;
    if (errSig !== liveLastSig) {
      liveLastSig = errSig;
      appendLog('suppressed', `[LIVE STANDBY] ${snap?.error || 'Backend unreachable'} · zero fabricated data`);
    }
    if (typeof earth.setRouteWaypoints === 'function') {
      earth.setRouteWaypoints([]);
    }
    if (state.phase !== 'watch') {
      state = initialState({ sessionId: 'order08-live', mode: 'live', role: 'NP_SLEIGH_NAV_ELF' });
      earth.setPhase('watch');
      mirror.setMood('watch');
    }
    syncUI();
    return;
  }

  const wx = snap.weather || {};
  const rt = snap.route || {};
  const liveWps = Array.isArray(snap.routeWaypoints) ? snap.routeWaypoints : [];
  const wpSig = liveWps.map((w) => `${w.sectorId}:${w.lat}:${w.lon}:${w.waypointCount}`).join(',');
  const sig = [
    snap.phase,
    snap.reason,
    wx.alertId || '',
    wx.severity || 0,
    wx.windKts ?? '',
    wx.visibilityM ?? '',
    wx.stormCenter ? (wx.stormCenter.lat + ',' + wx.stormCenter.lon) : '',
    (wx.sectors || []).join(','),
    rt.routeId || '',
    rt.snapshotId || '',
    snap.waypointsLive ? 'wp1' : 'wp0',
    wpSig,
  ].join('|');

  if (snap.weather && typeof earth.setStormMetrics === 'function') {
    earth.setStormMetrics({
      wind_kts: wx.wind_kts ?? wx.windKts,
      pressure_hpa: wx.pressure_hpa ?? wx.pressureHpa,
      pressure_drop_hpa: wx.pressure_drop_hpa ?? wx.pressureDropHpa,
      storm_radius_km: wx.storm_radius_km ?? wx.stormRadiusKm,
      visibilityM: wx.visibilityM ?? wx.visibility_m,
      severity: wx.severity,
      severity_norm: wx.severity_norm ?? wx.severityNorm,
      sectors: wx.sectors,
      stormCenter: wx.stormCenter,
    });
  }

    if (snap.phase === 'watch') {
    if (state.phase !== 'watch' || state.activeIncident !== null) {
      state = initialState({ sessionId: 'order08-live', mode: 'live', role: 'NP_SLEIGH_NAV_ELF' });
      emittedCues = [];
      if (typeof earth.setRouteWaypoints === 'function') {
        earth.setRouteWaypoints([]);
      }
      earth.setPhase('watch');
      earth.setBypassProgress(0);
      mirror.setMood('watch');
      mirror.setPaperBulletin(false, '');
    }
  } else {
    const incomingIncident = wx.incident || null;
    const needReset =
      (state.activeIncident && incomingIncident && state.activeIncident !== incomingIncident) ||
      (state.phase === 'bypass' && snap.phase !== 'bypass') ||
      (state.phase === 'hold' && snap.phase === 'storm');
    if (needReset) {
      state = initialState({ sessionId: 'order08-live', mode: 'live', role: 'NP_SLEIGH_NAV_ELF' });
      emittedCues = [];
    }
    const evs = Array.isArray(snap.events) ? snap.events : [];
    for (const ev of evs) {
      const key = [state.sessionId, state.mode, state.role, ev.incident || '', ev.id || ''].join('|');
      if (!state.seenKeys.includes(key)) {
        dispatchEvent(ev, { playAudio: false });
      }
    }
    if (typeof earth.setRouteWaypoints === 'function') {
      if (state.phase === 'bypass' && snap.waypointsLive && liveWps.length >= 2) {
        earth.setRouteWaypoints(liveWps);
      } else {
        earth.setRouteWaypoints([]);
      }
    }
    earth.setPhase(state.phase);
    earth.setBypassProgress(state.phase === 'bypass' ? 1 : 0);
    mirror.setMood(state.phase);
  }

  if (sig !== liveLastSig) {
    liveLastSig = sig;
    const prov = Array.isArray(snap.provenance) ? snap.provenance : [];
    for (const line of prov) {
      appendLog(state.phase, line);
    }
  }

  const clk = fmtUtcClock(snap.sourceTime || snap.observedAt);
  if (clockBadge) clockBadge.textContent = clk;
  const sleighClk = document.getElementById('prop-sleigh-clock');
  if (sleighClk) sleighClk.textContent = clk;

  syncUI();
  syncHoldButtonState();
}

function startLivePollingFallback() {
  if (livePollTimer) return;
  const pollOnce = async () => {
    try {
      const res = await fetch('/api/live-snapshot', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      applyLiveSnapshot(data);
    } catch (err) {
      applyLiveSnapshot({ live: false, error: String(err) });
    }
  };
  pollOnce();
  livePollTimer = setInterval(pollOnce, Math.round(liveIntervalSec * 1000));
}

function startLiveFeed() {
  // Smooth continuous beacon & sparkline animation when running live prop HUD
  if (propMode && !liveAnimRaf) {
    const t0 = performance.now();
    const tickAnim = (now) => {
      window.__radioShow.animatePropTelemetry((now - t0) / 1000);
      liveAnimRaf = requestAnimationFrame(tickAnim);
    };
    liveAnimRaf = requestAnimationFrame(tickAnim);
  }

  // Immediate snapshot fetch so UI populates right away
  fetch('/api/live-snapshot', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((data) => applyLiveSnapshot(data))
    .catch((err) => applyLiveSnapshot({ live: false, error: String(err) }));

  if (typeof window.EventSource === 'function') {
    try {
      const url = `/api/live-stream?interval=${encodeURIComponent(liveIntervalSec)}`;
      liveEventSource = new EventSource(url);
      liveEventSource.addEventListener('snapshot', (evt) => {
        try {
          applyLiveSnapshot(JSON.parse(evt.data));
        } catch (err) {
          applyLiveSnapshot({ live: false, error: `Malformed SSE payload: ${err}` });
        }
      });
      liveEventSource.onerror = () => {
        if (liveEventSource && liveEventSource.readyState === EventSource.CLOSED) {
          liveEventSource = null;
          startLivePollingFallback();
        }
      };
    } catch (_err) {
      startLivePollingFallback();
    }
  } else {
    startLivePollingFallback();
  }
}

window.__radioShow.applyLiveSnapshot = applyLiveSnapshot;
window.__radioShow.getLiveStatus = () => ({
  liveSourceMode,
  live: Boolean(liveSnapshot && liveSnapshot.live === true),
  snapshot: liveSnapshot,
  phase: state.phase,
});

// ---------------------------------------------------------------------------
// Scene 02 · The World in Her Hands — Global 12-Region Command Summary Mode
// ---------------------------------------------------------------------------
const WORLD_EXPECTED_CODES = [
  'ASIA-S', 'ASIA-E', 'AFR-S', 'NA-E', 'MENA', 'EU-C',
  'NA-C', 'LATAM-N', 'LATAM-S', 'EU-E', 'NA-W', 'APAC',
];

const REHEARSAL_WORLD_SUMMARY = {
  live: false,
  rehearsalFallback: true,
  error: null,
  latencyMs: 0,
  recipientsAreCompletedDeliveries: false,
  deliveryMarked: false,
  regionsExpected: 12,
  regionsReturned: 12,
  missingRegionCodes: [],
  countriesTotal: 195,
  sectorsTotal: 5000,
  recipientsTotal: 2100000000,
  regions: [
    { regionCode: 'ASIA-S', regionName: 'South Asia', returned: true, recipients: 345000000, countries: 9, sectors: 560, lat: 21.98, lon: 80.78 },
    { regionCode: 'ASIA-E', regionName: 'East Asia', returned: true, recipients: 285000000, countries: 15, sectors: 510, lat: 18.13, lon: 113.45 },
    { regionCode: 'AFR-S', regionName: 'Sub-Saharan Africa', returned: true, recipients: 240000000, countries: 49, sectors: 540, lat: 0.19, lon: 18.14 },
    { regionCode: 'NA-E', regionName: 'North Atlantic & Europe West', returned: true, recipients: 220000000, countries: 15, sectors: 500, lat: 51.91, lon: 3.3 },
    { regionCode: 'MENA', regionName: 'Middle East & North Africa', returned: true, recipients: 165000000, countries: 20, sectors: 380, lat: 28.96, lon: 35.9 },
    { regionCode: 'EU-C', regionName: 'Central Europe', returned: true, recipients: 155000000, countries: 20, sectors: 450, lat: 43.84, lon: 16.53 },
    { regionCode: 'NA-C', regionName: 'North America Central', returned: true, recipients: 145000000, countries: 10, sectors: 420, lat: 21.38, lon: -91.13 },
    { regionCode: 'LATAM-N', regionName: 'Northern Latin America', returned: true, recipients: 130000000, countries: 7, sectors: 340, lat: -0.75, lon: -67.56 },
    { regionCode: 'LATAM-S', regionName: 'Southern Latin America', returned: true, recipients: 125000000, countries: 5, sectors: 330, lat: -28.93, lon: -60.32 },
    { regionCode: 'EU-E', regionName: 'Eastern Europe', returned: true, recipients: 115000000, countries: 18, sectors: 350, lat: 47.47, lon: 44.7 },
    { regionCode: 'NA-W', regionName: 'North America West', returned: true, recipients: 110000000, countries: 13, sectors: 320, lat: 16.64, lon: -66.43 },
    { regionCode: 'APAC', regionName: 'Asia-Pacific & Oceania', returned: true, recipients: 65000000, countries: 14, sectors: 300, lat: -10.17, lon: 90.16 },
  ],
};

let worldSummaryData = null;
let worldSummaryLitCount = 0;
let worldSummaryAnimRaf = null;

function formatRegionShort(n) {
  const val = Number(n) || 0;
  if (val >= 1e6) return Math.round(val / 1e6) + 'M';
  if (val >= 1e3) return Math.round(val / 1e3) + 'K';
  return String(val);
}

function renderWorldSummaryUI(data, litCount) {
  const returnedRegions = Array.isArray(data && data.regions)
    ? data.regions.filter((r) => r && r.returned === true)
    : [];
  const lit = Math.max(0, Math.min(returnedRegions.length, Number(litCount) || 0));
  worldSummaryLitCount = lit;
  const activeSlice = returnedRegions.slice(0, lit);
  const litCodes = new Set(activeSlice.map((r) => r.regionCode));
  const returnedByCode = new Map(returnedRegions.map((r) => [r.regionCode, r]));

  const sumRecipients = activeSlice.reduce((acc, r) => acc + (Number(r.recipients) || 0), 0);
  const sumCountries = activeSlice.reduce((acc, r) => acc + (Number(r.countries) || 0), 0);
  const sumSectors = activeSlice.reduce((acc, r) => acc + (Number(r.sectors) || 0), 0);
  const expectedCount = (data && Number(data.regionsExpected)) || WORLD_EXPECTED_CODES.length;

  const elRecip = document.getElementById('ws-recipients-val');
  const elReg = document.getElementById('ws-regions-val');
  const elCtry = document.getElementById('ws-countries-val');
  const elSect = document.getElementById('ws-sectors-val');
  const elChip = document.getElementById('ws-status-chip');
  const elLat = document.getElementById('ws-latency-val');
  const elSub = document.getElementById('ws-ledger-sub');
  const elList = document.getElementById('ws-region-list');

  if (elRecip) elRecip.textContent = sumRecipients.toLocaleString('en-US');
  if (elReg) elReg.textContent = lit + ' / ' + expectedCount;
  if (elCtry) elCtry.textContent = sumCountries.toLocaleString('en-US');
  if (elSect) elSect.textContent = sumSectors.toLocaleString('en-US');

  if (elChip) {
    if (data && data.live === true) {
      elChip.textContent = 'LIVE · ZETARIS 2.4.3.1';
      elChip.className = 'ws-status-chip is-live';
    } else if (data && data.rehearsalFallback) {
      elChip.textContent = 'REHEARSAL FALLBACK';
      elChip.className = 'ws-status-chip is-rehearsal';
    } else {
      elChip.textContent = 'LIVE STANDBY · CONNECTING';
      elChip.className = 'ws-status-chip';
    }
  }
  if (elLat) {
    elLat.textContent = data && data.live === true && Number.isFinite(Number(data.latencyMs))
      ? Number(data.latencyMs) + ' ms'
      : '-- ms';
  }
  if (elSub) {
    elSub.textContent = lit === 0
      ? 'AWAITING LIVE SUMMARIES'
      : lit + ' OF ' + returnedRegions.length + ' RETURNED REGIONS LIT';
  }

  if (elList) {
    const orderedCodes = Array.from(new Set([...WORLD_EXPECTED_CODES, ...returnedRegions.map((r) => r.regionCode)]));
    elList.innerHTML = orderedCodes.map((code) => {
      const reg = returnedByCode.get(code);
      const isLit = litCodes.has(code);
      const valText = isLit && reg ? formatRegionShort(reg.recipients) : (reg ? 'PENDING' : 'DARK');
      return '<div class="ws-region-row' + (isLit ? ' is-lit' : '') + '">'
        + '<span class="ws-region-code"><span class="ws-region-dot"></span>' + code + '</span>'
        + '<span class="ws-region-val">' + valText + '</span>'
        + '</div>';
    }).join('');
  }

  if (typeof earth.setWorldRegions === 'function') {
    earth.setWorldRegions(returnedRegions, lit);
  }
}

function stepWorldSummaryFrame(tSec) {
  const t = Math.max(0, Number(tSec) || 0);
  const data = worldSummaryData || REHEARSAL_WORLD_SUMMARY;
  const returnedRegions = Array.isArray(data.regions)
    ? data.regions.filter((r) => r && r.returned === true)
    : [];
  const total = returnedRegions.length;

  // Ellis's exact 14.5s timing:
  // 0.0-1.5s: settled dark-navy initial frame (0 regions lit)
  // 1.5-12.5s: sequential 12-region light-up as summaries return
  // 12.5-14.5s: clean 2s settled tail hold
  let litCount = 0;
  if (total > 0 && t >= 1.5) {
    if (t >= 12.5) {
      litCount = total;
    } else {
      const frac = Math.max(0, Math.min(1, (t - 1.5) / 10.6));
      litCount = Math.min(total, Math.floor(frac * total) + 1);
    }
  }

  // Smooth eastward observatory sweep across the globe
  const sweepLon = -32 + Math.min(1, t / 14.5) * 96;
  const sweepLat = 24 - Math.sin(Math.min(1, t / 14.5) * Math.PI) * 8;
  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(sweepLat, sweepLon, 18500000);
  }
  renderWorldSummaryUI(data, litCount);
  if (typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(t);
  }
}

async function loadWorldSummaryLive() {
  try {
    const resp = await fetch('/api/regional-summary', { cache: 'no-store' });
    if (resp.ok) {
      const payload = await resp.json();
      if (payload && payload.live === true) {
        worldSummaryData = payload;
        return payload;
      }
      if (liveSourceMode) {
        // Strict truth: in explicit ?source=live mode, keep regions dark if Zetaris is unreachable
        worldSummaryData = payload;
        return payload;
      }
    }
  } catch (_err) {
    // fall through
  }
  if (!liveSourceMode) {
    worldSummaryData = REHEARSAL_WORLD_SUMMARY;
  }
  return worldSummaryData;
}

function startWorldSummaryPlayback() {
  if (worldSummaryAnimRaf) cancelAnimationFrame(worldSummaryAnimRaf);
  const tStart = performance.now();
  const tick = (now) => {
    const dur = cleanSphereMode ? 16.0 : 14.5;
    const elapsed = cleanSphereMode ? ((now - tStart) / 1000) % 16.0 : Math.min(dur, (now - tStart) / 1000);
    if (cleanSphereMode) {
      stepWorldSummaryCleanFrame(elapsed);
    } else {
      stepWorldSummaryFrame(elapsed);
    }
    if (cleanSphereMode || elapsed < dur) {
      worldSummaryAnimRaf = requestAnimationFrame(tick);
    } else if (typeof earth.setDeterministicTime === 'function') {
      earth.setDeterministicTime(null);
    }
  };
  worldSummaryAnimRaf = requestAnimationFrame(tick);
}

window.__radioShow.setWorldSummaryData = (payload) => {
  worldSummaryData = payload;
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(true);
  }
  renderWorldSummaryUI(payload, 0);
};
window.__radioShow.getWorldSummaryState = () => ({
  worldSummaryMode,
  deliveryCompleteMode,
  live: Boolean(worldSummaryData && worldSummaryData.live === true),
  litCount: worldSummaryLitCount,
  regionsReturned: worldSummaryData ? Number(worldSummaryData.regionsReturned || 0) : 0,
  recipientsTotal: worldSummaryData ? Number(worldSummaryData.recipientsTotal || 0) : 0,
  countriesTotal: worldSummaryData ? Number(worldSummaryData.countriesTotal || 0) : 0,
  recipientsAreCompletedDeliveries: false,
  observatoryGold: observatoryGoldStyle,
  cleanSphere: cleanSphereMode,
  data: worldSummaryData,
});

function stepWorldSummaryCleanFrame(tSec) {
  const t = Math.max(0, Number(tSec) || 0);
  const data = worldSummaryData || REHEARSAL_WORLD_SUMMARY;
  const returnedRegions = Array.isArray(data.regions)
    ? data.regions.filter((r) => r && r.returned === true)
    : [];
  const total = returnedRegions.length;

  // Continuous smooth 16.0s Observatory rotation with all live returned regions lit
  // Range 14,900,000 m frames the sphere cleanly at ~84% of 1080p frame height for brass-ring compositing
  const cleanRange = Number(params.get('cleanRange')) || (polarV3Param ? 18200000 : 18400000);
  const sweepLon = polarV3Param ? (-56 + (t / 16.0) * 112) : (-48 + (t / 16.0) * 128);
  const sweepLat = polarV3Param ? (29 + Math.sin((t / 16.0) * Math.PI * 2) * 2.5) : (20 + Math.sin((t / 16.0) * Math.PI * 2) * 4);
  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(sweepLat, sweepLon, cleanRange);
  }
  renderWorldSummaryUI(data, total);
  if (typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(t);
  }
}

function renderDeliveryCompleteUI(data, tSec) {
  const t = Math.max(0, Number(tSec) || 0);
  const returnedRegions = Array.isArray(data && data.regions)
    ? data.regions.filter((r) => r && r.returned === true)
    : [];
  const totalRecipients = Number(data && data.recipientsTotal) || 2100000000;
  const totalCountries = Number(data && data.countriesTotal) || 195;
  const totalSectors = Number(data && data.sectorsTotal) || 5000;
  const expectedCount = (data && Number(data.regionsExpected)) || WORLD_EXPECTED_CODES.length;

  const isDelivered = t >= 2.5;
  const isReturning = t >= (scene12V3Mode ? 2.4 : 2.8);

  // Counter smoothly rolls 2,099,999,412 -> 2,099,999,999 over 0.0-2.5s, locks cleanly at 2,100,000,000 at 2.5s
  let displayRecipients = totalRecipients;
  if (!isDelivered) {
    const startVal = Math.max(0, totalRecipients - 588);
    const frac = Math.max(0, Math.min(1, t / 2.5));
    const eased = 1 - Math.pow(1 - frac, 2.2);
    displayRecipients = Math.min(totalRecipients - 1, Math.round(startVal + eased * 587));
  }
  const litRegions = isDelivered ? returnedRegions.length : Math.max(0, returnedRegions.length - 1);
  worldSummaryLitCount = litRegions;

  // Static Scene 12 header & governance wording
  const elKicker = document.getElementById('ws-hero-kicker');
  const elTitle = document.getElementById('ws-hero-title');
  const elHeroLabel = document.getElementById('ws-hero-label');
  const elHeroPct = document.getElementById('ws-hero-pct');
  const elRecip = document.getElementById('ws-recipients-val');
  const elBadge = document.getElementById('ws-truth-badge');
  const elMissed = document.getElementById('ws-missed-val');
  const elRegLabel = document.getElementById('ws-regions-label');
  const elReg = document.getElementById('ws-regions-val');
  const elCtry = document.getElementById('ws-countries-val');
  const elSect = document.getElementById('ws-sectors-val');
  const elChip = document.getElementById('ws-status-chip');
  const elLat = document.getElementById('ws-latency-val');
  const elGovR2K = document.getElementById('ws-gov-row2-k');
  const elGovR2V = document.getElementById('ws-gov-row2-v');
  const elInv = document.getElementById('ws-invariant-line');
  const elSub = document.getElementById('ws-ledger-sub');
  const elList = document.getElementById('ws-region-list');

  const elSleighChip = document.getElementById('ws-sleigh-chip');
  const elSleighStatus = document.getElementById('ws-sleigh-status');
  const elSleighSub = document.getElementById('ws-sleigh-sub');
  const elProgFill = document.getElementById('ws-progress-fill');

  if (elKicker) elKicker.textContent = 'SCENE 12 · MISSION CONTROL OBSERVATORY';
  if (elTitle) elTitle.textContent = isDelivered ? 'GLOBAL DELIVERY COMPLETE' : 'FINAL DELIVERY APPROACH';
  if (elHeroLabel) elHeroLabel.textContent = 'PRESENTS DELIVERED';
  if (elHeroPct) {
    elHeroPct.textContent = isDelivered ? '100.0% COMPLETE' : '99.99%';
    elHeroPct.className = 'ws-hero-pct' + (isDelivered ? ' is-complete' : '');
  }
  if (elRecip) elRecip.textContent = displayRecipients.toLocaleString('en-US');
  if (elBadge) {
    elBadge.textContent = isDelivered
      ? 'ALL NICE BOYS & GIRLS DELIVERED · 100.0% COMPLETE'
      : 'FINAL STOP · EDINBURGH · APPROACHING...';
    elBadge.className = 'ws-truth-badge' + (isDelivered ? ' is-complete' : '');
  }
  if (elMissed) elMissed.textContent = '0';
  if (elRegLabel) elRegLabel.textContent = 'REGIONS';
  if (elReg) elReg.textContent = litRegions + ' / ' + expectedCount;
  if (elCtry) elCtry.textContent = totalCountries.toLocaleString('en-US');
  if (elSect) elSect.textContent = totalSectors.toLocaleString('en-US');

  if (elChip) {
    if (data && data.live === true) {
      elChip.textContent = 'LIVE · ZETARIS 2.4.3.1';
      elChip.className = 'ws-status-chip is-live';
    } else {
      elChip.textContent = 'REHEARSAL FALLBACK';
      elChip.className = 'ws-status-chip is-rehearsal';
    }
  }
  if (elLat) {
    elLat.textContent = data && data.live === true && Number.isFinite(Number(data.latencyMs))
      ? Number(data.latencyMs) + ' ms'
      : '-- ms';
  }
  if (elGovR2K) elGovR2K.textContent = 'PLATFORM';
  if (elGovR2V) elGovR2V.textContent = scene12V3Mode ? '4 LIVE SOURCES · QUERY IN PLACE' : '4 LIVE SOURCES · QUERY IN PLACE';
  if (elInv) elInv.textContent = scene12V3Mode
    ? 'Queried in place · 12/12 live regional rollups verified'
    : 'Queried in place · 12/12 live regional rollups verified';

  if (elSub) {
    elSub.textContent = isDelivered
      ? returnedRegions.length + ' OF ' + returnedRegions.length + ' DELIVERED ✓'
      : litRegions + ' OF ' + returnedRegions.length + ' DELIVERED';
  }

  if (elList) {
    const returnedByCode = new Map(returnedRegions.map((r) => [r.regionCode, r]));
    const orderedCodes = Array.from(new Set([...WORLD_EXPECTED_CODES, ...returnedRegions.map((r) => r.regionCode)]));
    elList.innerHTML = orderedCodes.map((code) => {
      const reg = returnedByCode.get(code);
      const isFinalPending = !isDelivered && code === 'NA-E';
      const isLit = Boolean(reg) && !isFinalPending;
      const valText = isFinalPending ? 'FINAL STOP' : (isLit ? 'DELIVERED ✓' : 'DARK');
      const cls = 'ws-region-row' + (isLit ? ' is-lit' : '') + (isFinalPending ? ' is-final-stop' : '');
      return '<div class="' + cls + '">'
        + '<span class="ws-region-code"><span class="ws-region-dot"></span>' + code + '</span>'
        + '<span class="ws-region-val">' + valText + '</span>'
        + '</div>';
    }).join('');
  }

  if (elSleighChip) {
    elSleighChip.textContent = isReturning ? 'RETURNING HOME' : (isDelivered ? 'DELIVERED ✓' : 'FINAL APPROACH');
  }
  if (elSleighStatus) {
    elSleighStatus.textContent = isReturning
      ? 'STATUS: SLEIGH RETURNING TO NORTH POLE'
      : (isDelivered ? 'FINAL STOP · EDINBURGH · DELIVERED ✓' : 'FINAL STOP · EDINBURGH · APPROACHING...');
  }
  if (elSleighSub) {
    elSleighSub.textContent = isReturning
      ? 'EDINBURGH (55.95° N, 3.19° W) → NORTH POLE · 0 MISSED'
      : 'EDINBURGH, SCOTLAND · 55.95° N, 3.19° W · 0 MISSED';
  }
  if (elProgFill) {
    let pct;
    if (scene12V3Mode) {
      if (!isReturning) {
        pct = Math.min(12, (t / 2.4) * 12);
      } else {
        const rf = Math.max(0, Math.min(1, (t - 2.4) / 6.0));
        const easedRf = rf * rf * (3 - 2 * rf);
        pct = 12 + easedRf * 88;
      }
    } else {
      pct = isDelivered ? 100 : (94 + Math.min(1, t / 2.5) * 5.9);
    }
    elProgFill.style.width = pct.toFixed(2) + '%';
  }
  if (scene12V3Mode) {
    const elLamp = document.getElementById('s12v3-lamp-sleigh');
    if (elLamp) {
      const txt = t >= 8.4 ? 'SANTA-01 HOME ✓' : (isReturning ? 'SANTA-01 HOMEBOUND' : 'FINAL APPROACH');
      elLamp.innerHTML = '<i class="s12v3-dot"></i>' + txt;
    }
    const elDeliv = document.getElementById('s12v3-conduit-deliv');
    if (elDeliv) elDeliv.textContent = displayRecipients.toLocaleString('en-US') + ' DELIVERED · 0 MISSED';
    const elPct = document.getElementById('s12v3-conduit-pct');
    if (elPct) elPct.textContent = isDelivered ? '100.0%' : '99.99%';
    drawScene12V3DynamicStage(t);
  }

  if (typeof earth.setWorldRegions === 'function') {
    earth.setWorldRegions(returnedRegions, returnedRegions.length, {
      completedCheckmarks: true,
      pendingRegionCode: isDelivered ? '' : 'NA-E',
    });
  }
  if (typeof earth.setDeliveryCompleteState === 'function') {
    earth.setDeliveryCompleteState({ active: true, tSec: t });
  }
}

function stepDeliveryCompleteFrame(tSec) {
  const t = Math.max(0, Math.min(9.0, Number(tSec) || 0));
  const data = worldSummaryData || REHEARSAL_WORLD_SUMMARY;

  // Smooth global rotation revealing completed checkmark regions across Americas -> Europe/Edinburgh -> Africa/Middle East/South Asia
  // 0.0-2.5s: lon -42 -> -10, lat 28 -> 38, range 17.0M -> 16.5M (approaching Edinburgh)
  // 2.5-4.5s: lon -10 -> +6,  lat 38 -> 37, range 16.5M -> 16.3M (Edinburgh golden shockwave lock)
  // 4.5-9.0s: lon +6  -> +22, lat 37 -> 35, range 16.3M -> 16.2M (Edinburgh + North Pole return arc + Eurasia/Africa checkmarks)
  let camLon, camLat, camRange;
  if (scene12V3Mode) {
    // Polar-tilted hero framing centered inside the antique-brass armillary well
    const f = t / 9.0;
    const ease = f * f * (3 - 2 * f);
    camLon = -12 + ease * 14;
    camLat = 48 + ease * 11;
    camRange = 21600000 - ease * 1000000;
  } else if (t <= 2.5) {
    const f = t / 2.5;
    camLon = -34 + f * 24;
    camLat = 30 + f * 10;
    camRange = 16800000 - f * 600000;
  } else if (t <= 6.0) {
    const f = (t - 2.5) / 3.5;
    camLon = -10 + f * 12;
    camLat = 40 + f * 7;
    camRange = 16200000 - f * 400000;
  } else {
    const f = (t - 6.0) / 3.0;
    camLon = 2 + f * 6;
    camLat = 47 + f * 5;
    camRange = 15800000 - f * 200000;
  }

  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(camLat, camLon, camRange);
  }
  renderDeliveryCompleteUI(data, t);
  if (typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(t);
  }
}

function startDeliveryCompletePlayback() {
  if (worldSummaryAnimRaf) cancelAnimationFrame(worldSummaryAnimRaf);
  const tStart = performance.now();
  const tick = (now) => {
    const elapsed = Math.min(9.0, (now - tStart) / 1000);
    stepDeliveryCompleteFrame(elapsed);
    if (elapsed < 9.0) {
      worldSummaryAnimRaf = requestAnimationFrame(tick);
    } else if (typeof earth.setDeterministicTime === 'function') {
      earth.setDeterministicTime(null);
    }
  };
  worldSummaryAnimRaf = requestAnimationFrame(tick);
}

const _origInitPropClip = window.__radioShow.initPropClip;
window.__radioShow.initPropClip = function (clipId) {
  if (clipId === 'scene02_v4') {
    initG1Scene02V4();
    stepG1Scene02V4Frame(0.0);
    return;
  }
  if (clipId === 'scene07_v3' || clipId === 'scene08_v3' || clipId === 'scene09_v3') {
    initAct2V3Clip(clipId);
    stepAct2V3Frame(clipId, 0.0);
    return;
  }
    if (clipId === 'delivery_complete' || clipId === 'scene12') {
    document.body.classList.add('prop-mode', 'world-summary-mode', 'delivery-complete-mode');
    if (typeof earth.setWorldSummaryMode === 'function') {
      earth.setWorldSummaryMode(true);
    }
    if (!worldSummaryData) {
      worldSummaryData = REHEARSAL_WORLD_SUMMARY;
    }
    stepDeliveryCompleteFrame(0.0);
    return;
  }
  document.body.classList.remove('delivery-complete-mode');
  if (typeof earth.setDeliveryCompleteState === 'function') {
    earth.setDeliveryCompleteState(null);
  }
  if (clipId === 'world_summary' || clipId === 'world_summary_clean') {
    document.body.classList.add('prop-mode', 'world-summary-mode');
    if (clipId === 'world_summary_clean') {
      document.body.classList.add('clean-sphere-mode');
    }
    if (typeof earth.setWorldSummaryMode === 'function') {
      earth.setWorldSummaryMode(true);
    }
    if (!worldSummaryData) {
      worldSummaryData = REHEARSAL_WORLD_SUMMARY;
    }
    if (clipId === 'world_summary_clean') {
      stepWorldSummaryCleanFrame(0.0);
    } else {
      stepWorldSummaryFrame(0.0);
    }
    return;
  }
  document.body.classList.remove('world-summary-mode');
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(false);
  }
  return _origInitPropClip.call(this, clipId);
};

const _origStepPropFrame = window.__radioShow.stepPropFrame;
window.__radioShow.stepPropFrame = function (clipId, tSec) {
  if (clipId === 'scene02_v4') {
    stepG1Scene02V4Frame(tSec);
    return;
  }
  if (clipId === 'scene07_v3' || clipId === 'scene08_v3' || clipId === 'scene09_v3') {
    stepAct2V3Frame(clipId, tSec);
    return;
  }
    if (clipId === 'delivery_complete' || clipId === 'scene12') {
    stepDeliveryCompleteFrame(tSec);
    return;
  }
  if (clipId === 'world_summary') {
    stepWorldSummaryFrame(tSec);
    return;
  }
  if (clipId === 'world_summary_clean') {
    stepWorldSummaryCleanFrame(tSec);
    return;
  }
  return _origStepPropFrame.call(this, clipId, tSec);
};

if (deliveryCompleteMode) {
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(true);
  }
  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(28, -42, 17000000);
  }
  renderDeliveryCompleteUI({ live: false, regions: [], regionsExpected: 12 }, 0);
  loadWorldSummaryLive().then((payload) => {
    if (!captureMode && payload) {
      startDeliveryCompletePlayback();
    }
  });
} else if (worldSummaryMode) {
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(true);
  }
  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(cleanSphereMode ? 20 : 24, cleanSphereMode ? -48 : -32, cleanSphereMode ? 18400000 : 18500000);
  }
  renderWorldSummaryUI({ live: false, regions: [], regionsExpected: 12 }, 0);
  loadWorldSummaryLive().then((payload) => {
    if (!captureMode && payload) {
      startWorldSummaryPlayback();
    }
  });
} else if (liveSourceMode) {
  if (propMode) {
    earth.setView(39, -36);
  }
  appendLog('watch', '[INIT] Connecting read-only live Zetaris Unified Semantic Layer + Query Director feed...');
  syncUI();
  startLiveFeed();
} else if (globeOnlyMode) {
  window.__radioShow.initPropClip('bg_globe_mrs_claus');
  window.__radioShow.stepPropFrame('bg_globe_mrs_claus', 6.0);
  if (!captureMode && typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(null);
  }
} else if (propMode && ['watch', 'storm', 'bypass', 'hold'].includes(propInitialState)) {
  window.__radioShow.initPropClip(propInitialState);
  if (propInitialState === 'storm') window.__radioShow.stepPropFrame('storm', 5.0);
  else if (propInitialState === 'bypass') window.__radioShow.stepPropFrame('bypass', 7.0);
  else if (propInitialState === 'hold') {
    window.__radioShow.initPropClip('branch_b_hold');
    window.__radioShow.stepPropFrame('branch_b_hold', 0.0);
  }
  if (!captureMode && typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(null);
  }
} else {
  appendLog('watch', '[INIT] Observatory watch ready · REHEARSAL mode · zero timers');
  syncUI();
}

// Responsive viewport scaling for 1920x1080 prop/globe-only stage on any monitor size (laptop -> 4K/ultrawide)
function fitPropStage() {
  if (!document.body.classList.contains('prop-mode') && !document.body.classList.contains('globe-only-mode')) return;
  const shell = document.querySelector('.broadcast-shell');
  if (!shell) return;
  const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  shell.style.transform = Math.abs(scale - 1) < 0.0005 ? '' : `scale(${scale.toFixed(4)})`;
}
window.addEventListener('resize', fitPropStage);
window.addEventListener('DOMContentLoaded', fitPropStage);
fitPropStage();
if (explicitScenarioParam) {
  setScenario(explicitScenarioParam, { applyDefaults: true, respectUrlOverrides: true });
}


// =========================================================================
// SCENE 12 V3 · DETERMINISTIC ANIMATED CHRISTMAS OBSERVATORY SKY & CONDUITS
// =========================================================================
var _s12v3StarsCache = null;
function getS12V3Stars() {
  if (_s12v3StarsCache) return _s12v3StarsCache;
  const arr = [];
  let s = 20261224;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 240; i++) {
    arr.push({
      x: rnd() * 1920,
      y: rnd() * 1080,
      r: 0.65 + rnd() * 1.65,
      baseA: 0.25 + rnd() * 0.62,
      speed: 1.2 + rnd() * 3.0,
      phase: rnd() * Math.PI * 2,
      tint: rnd() < 0.35 ? '#FFE5B4' : (rnd() < 0.65 ? '#D6E8FF' : '#FFFDF5'),
    });
  }
  _s12v3StarsCache = arr;
  return arr;
}

var _s12v3SnowCache = null;
function getS12V3SnowMotes() {
  if (_s12v3SnowCache) return _s12v3SnowCache;
  const arr = [];
  let s = 90012425;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 95; i++) {
    const isGold = rnd() < 0.38;
    arr.push({
      x0: rnd() * 1920,
      y0: rnd() * 1080,
      vx: (rnd() - 0.5) * 14,
      vy: 12 + rnd() * 24,
      r: isGold ? (1.8 + rnd() * 3.4) : (1.1 + rnd() * 2.2),
      a: isGold ? (0.14 + rnd() * 0.22) : (0.16 + rnd() * 0.28),
      phase: rnd() * Math.PI * 2,
      isGold,
    });
  }
  _s12v3SnowCache = arr;
  return arr;
}

var s12v3GrainCanvas = null;
function getS12V3GrainCanvas() {
  if (s12v3GrainCanvas) return s12v3GrainCanvas;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  let s = 13372026;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const v = (s >>> 24) & 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 9;
  }
  g.putImageData(img, 0, 0);
  s12v3GrainCanvas = c;
  return c;
}

function drawScene12V3DynamicStage(t) {
  const cv = document.getElementById('scene12-v3-ambient-canvas');
  if (cv) {
    const ctx = cv.getContext('2d');
    const W = 1920, H = 1080;

    // 1. Deep midnight-cobalt Observatory night sky
    const bg = ctx.createRadialGradient(960, 560, 80, 960, 540, 1280);
    bg.addColorStop(0.0, '#0E265B');
    bg.addColorStop(0.36, '#08183D');
    bg.addColorStop(0.72, '#06112C');
    bg.addColorStop(1.0, '#0C0B1C');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 2. Warm festive Observatory candlelight glow radiating from corners & bezel
    const cornerGlows = [
      [120, 120, 540, 'rgba(235, 168, 86, 0.14)'],
      [1800, 120, 540, 'rgba(235, 168, 86, 0.14)'],
      [140, 980, 620, 'rgba(215, 146, 72, 0.16)'],
      [1780, 980, 620, 'rgba(215, 146, 72, 0.16)'],
      [960, 1080, 780, 'rgba(247, 193, 122, 0.12)'],
    ];
    for (const [cx, cy, cr, col] of cornerGlows) {
      const cg = ctx.createRadialGradient(cx, cy, 10, cx, cy, cr);
      cg.addColorStop(0, col);
      cg.addColorStop(1, 'rgba(12, 11, 28, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, W, H);
    }

    // 3. SILKY ANIMATED AURORA BOREALIS CURTAINS (smooth undulating ribbons of emerald-teal, polar violet & Christmas gold)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.filter = 'blur(26px)';
    const ribbons = [
      { y0: 255, amp1: 58, amp2: 32, f1: 0.0021, f2: 0.0043, sp: 0.48, thick: 155, stops: [[0, 'rgba(20,184,166,0.02)'], [0.22, 'rgba(28,208,176,0.34)'], [0.50, 'rgba(247,193,122,0.24)'], [0.78, 'rgba(116,88,224,0.26)'], [1, 'rgba(20,184,166,0.02)']] },
      { y0: 325, amp1: 48, amp2: 26, f1: 0.0027, f2: 0.0051, sp: -0.38, thick: 135, stops: [[0, 'rgba(247,193,122,0.02)'], [0.25, 'rgba(250,210,130,0.22)'], [0.52, 'rgba(34,211,178,0.30)'], [0.80, 'rgba(130,96,232,0.20)'], [1, 'rgba(34,211,178,0.02)']] },
      { y0: 210, amp1: 38, amp2: 22, f1: 0.0017, f2: 0.0037, sp: 0.32, thick: 120, stops: [[0, 'rgba(110,82,218,0.02)'], [0.30, 'rgba(124,94,228,0.24)'], [0.60, 'rgba(36,204,174,0.26)'], [0.85, 'rgba(255,224,148,0.18)'], [1, 'rgba(110,82,218,0.02)']] },
    ];
    for (const rb of ribbons) {
      const grad = ctx.createLinearGradient(0, rb.y0 - 90, W, rb.y0 + rb.thick);
      for (const [pos, col] of rb.stops) grad.addColorStop(pos, col);
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let x = -60; x <= W + 60; x += 32) {
        const y = rb.y0 + Math.sin(x * rb.f1 + t * rb.sp) * rb.amp1 + Math.cos(x * rb.f2 - t * rb.sp * 0.7) * rb.amp2;
        if (x === -60) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = W + 60; x >= -60; x -= 32) {
        const y = rb.y0 + rb.thick + Math.sin(x * rb.f1 + t * rb.sp + 0.7) * (rb.amp1 * 0.8) + Math.cos(x * rb.f2 - t * rb.sp * 0.5) * (rb.amp2 * 0.9);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.filter = 'none';
    ctx.restore();

    // 4. Twinkling Starfield
    for (const st of getS12V3Stars()) {
      const a = st.baseA * (0.62 + 0.38 * Math.sin(t * st.speed + st.phase));
      ctx.globalAlpha = a;
      ctx.fillStyle = st.tint;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 5. Radiant Golden Christmas Star near upper polar horizon
    const sx = 568 + Math.sin(t * 0.45) * 3;
    const sy = 248;
    const pulse = 0.88 + 0.14 * Math.sin(t * 2.4);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, 52 * pulse);
    sg.addColorStop(0.0, 'rgba(255, 252, 234, 0.98)');
    sg.addColorStop(0.22, 'rgba(250, 214, 134, 0.62)');
    sg.addColorStop(0.55, 'rgba(215, 173, 116, 0.18)');
    sg.addColorStop(1.0, 'rgba(215, 173, 116, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, 52 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 246, 218, 0.82)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx - 36 * pulse, sy); ctx.lineTo(sx + 36 * pulse, sy);
    ctx.moveTo(sx, sy - 30 * pulse); ctx.lineTo(sx, sy + 30 * pulse);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(247, 193, 122, 0.48)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(sx - 18 * pulse, sy - 18 * pulse); ctx.lineTo(sx + 18 * pulse, sy + 18 * pulse);
    ctx.moveTo(sx + 18 * pulse, sy - 18 * pulse); ctx.lineTo(sx - 18 * pulse, sy + 18 * pulse);
    ctx.stroke();
    ctx.restore();

    // 6. Gentle Drifting Winter Snow-Stardust & Warm Gold Bokeh Motes
    for (const m of getS12V3SnowMotes()) {
      const mx = ((m.x0 + m.vx * t + Math.sin(t * 0.9 + m.phase) * 12) % W + W) % W;
      const my = ((m.y0 + m.vy * t) % H + H) % H;
      const ma = m.a * (0.72 + 0.28 * Math.sin(t * 1.8 + m.phase));
      if (m.isGold) {
        const mg = ctx.createRadialGradient(mx, my, 0, mx, my, m.r * 2.2);
        mg.addColorStop(0, 'rgba(255, 232, 168,' + ma.toFixed(3) + ')');
        mg.addColorStop(1, 'rgba(255, 210, 120, 0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, m.r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(226, 240, 255,' + ma.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Subtle Anti-Banding Micro-Grain
    const pat = ctx.createPattern(getS12V3GrainCanvas(), 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 8. Animate Zetaris Live Data-Flow Optical Conduit Packets
  const drawConduit = (id, colors, speed) => {
    const c = document.getElementById(id);
    if (!c) return;
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(247, 193, 122, 0.25)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    g.stroke();
    for (let i = 0; i < 5; i++) {
      const px = (((t * speed + i * 0.2) % 1.0) * (w + 20)) - 10;
      const col = colors[i % colors.length];
      const pg = g.createRadialGradient(px, h / 2, 1, px, h / 2, 9);
      pg.addColorStop(0, '#FFFFFF');
      pg.addColorStop(0.38, col);
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = pg;
      g.beginPath();
      g.arc(px, h / 2, 9, 0, Math.PI * 2);
      g.fill();
    }
  };
  drawConduit('s12-conduit-left', ['#38BDF8', '#34D399', '#F7C17A'], 0.62);
  drawConduit('s12-conduit-right', ['#F7C17A', '#34D399', '#FDE68A'], 0.62);
}


// =========================================================================
// ORDER 08 OBSERVATORY V3 SUITE (G1–G4) · COHESIVE POLAR EARTH & BINNACLE
// =========================================================================
function setBinnacleChrome(cfg) {
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('s12v3-title', cfg.title);
  setTxt('s12v3-subtitle', cfg.subtitle);
  const lampsEl = document.getElementById('s12v3-lamps');
  if (lampsEl && Array.isArray(cfg.lamps)) {
    lampsEl.innerHTML = cfg.lamps.map((l) =>
      '<span class="s12v3-lamp ' + l.cls + '"><i class="s12v3-dot"></i>' + l.text + '</span>'
    ).join('') + '<span class="s12v3-harness-pill">' + cfg.harnessPill + '</span>';
  }
  const cdotL = document.getElementById('s12v3-cdot-left');
  if (cdotL && cfg.leftDot) cdotL.className = 's12v3-cdot ' + cfg.leftDot;
  setTxt('s12v3-cleft-kicker', cfg.leftKicker);
  const cleftPill = document.getElementById('s12v3-cleft-pill');
  if (cleftPill) {
    cleftPill.textContent = cfg.leftPill;
    cleftPill.className = 's12v3-cpill ' + (cfg.leftPillCls || '');
  }
  setTxt('s12v3-cleft-sub', cfg.leftSub);

  const ccenterPill = document.getElementById('s12v3-ccenter-pill');
  if (ccenterPill) {
    ccenterPill.textContent = cfg.centerPill;
    ccenterPill.className = 's12v3-cpill ' + (cfg.centerPillCls || 'is-emerald');
  }
  setTxt('s12v3-conduit-lat', cfg.centerLat || '4 LIVE SOURCES');
  setTxt('s12v3-conduit-payload', cfg.centerSub);

  const cdotR = document.getElementById('s12v3-cdot-right');
  if (cdotR && cfg.rightDot) cdotR.className = 's12v3-cdot ' + cfg.rightDot;
  setTxt('s12v3-cright-kicker', cfg.rightKicker);
  const crightPill = document.getElementById('s12v3-conduit-pct');
  if (crightPill) {
    crightPill.textContent = cfg.rightPill;
    crightPill.className = 's12v3-cpill ' + (cfg.rightPillCls || 'is-emerald');
  }
  setTxt('s12v3-conduit-deliv', cfg.rightSub);
  setTxt('s12v3-footer-mid', cfg.footerMid);
}

function drawObsConduitCanvas(canvasId, t, colorA, colorB, speedMult, pulseBoost) {
  const tc = document.getElementById(canvasId);
  if (!tc) return;
  const g = tc.getContext('2d');
  const w = tc.width, h = tc.height;
  g.clearRect(0, 0, w, h);
  const bgT = g.createLinearGradient(0, 0, 0, h);
  bgT.addColorStop(0, '#071124');
  bgT.addColorStop(0.5, '#0F1F3F');
  bgT.addColorStop(1, '#071124');
  g.fillStyle = bgT;
  g.fillRect(0, 0, w, h);

  // Subtle glowing stream line
  g.strokeStyle = colorA;
  g.globalAlpha = 0.34;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.lineTo(w, h / 2);
  g.stroke();
  g.globalAlpha = 1;

  const count = pulseBoost ? 6 : 5;
  const speed = 78 * (speedMult || 1.0);
  for (let i = 0; i < count; i++) {
    const px = ((t * speed + i * (w / count)) % (w + 26)) - 13;
    const rad = pulseBoost ? 7.5 : 6.2;
    const pg = g.createRadialGradient(px, h / 2, 1, px, h / 2, rad * 1.9);
    pg.addColorStop(0, '#FFFFFF');
    pg.addColorStop(0.38, i % 2 === 0 ? colorA : colorB);
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = pg;
    g.beginPath();
    g.arc(px, h / 2, rad * 1.9, 0, Math.PI * 2);
    g.fill();
  }
}

function drawObsSuiteSky(mode, t, extra = {}) {
  const cv = document.getElementById('scene12-v3-ambient-canvas');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = 1920, H = 1080;

  // 1. Sky radial gradient tailored to each scene's narrative mood
  const bg = ctx.createRadialGradient(960, 560, 80, 960, 540, 1280);
  if (mode === 'g2') {
    bg.addColorStop(0.0, '#161B44');
    bg.addColorStop(0.36, '#0C1232');
    bg.addColorStop(0.72, '#080C22');
    bg.addColorStop(1.0, '#0D0814');
  } else if (mode === 'g3') {
    bg.addColorStop(0.0, '#10204A');
    bg.addColorStop(0.38, '#091536');
    bg.addColorStop(0.74, '#060E26');
    bg.addColorStop(1.0, '#0B0A18');
  } else if (mode === 'g4') {
    const clearF = Math.min(1, t / 3.2);
    bg.addColorStop(0.0, clearF > 0.5 ? '#0D2958' : '#10224D');
    bg.addColorStop(0.36, '#081A3D');
    bg.addColorStop(0.72, '#06122B');
    bg.addColorStop(1.0, '#0A0D1C');
  } else {
    // G1: warm candlelit Christmas Eve Observatory sky
    bg.addColorStop(0.0, '#10295E');
    bg.addColorStop(0.36, '#091A40');
    bg.addColorStop(0.72, '#06112C');
    bg.addColorStop(1.0, '#0E0B1A');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 2. Corner glows (candlelit gold for G1/G4, storm-charged crimson-amber for G2/G3)
  let cornerGlows;
  if (mode === 'g2') {
    const shimmer = 0.14 + 0.05 * Math.sin(t * 9.5);
    cornerGlows = [
      [140, 140, 560, `rgba(225, 68, 92, ${shimmer.toFixed(3)})`],
      [1780, 140, 560, `rgba(235, 132, 72, ${(shimmer * 0.95).toFixed(3)})`],
      [160, 960, 620, 'rgba(200, 56, 82, 0.14)'],
      [1760, 960, 620, 'rgba(218, 136, 70, 0.15)'],
      [960, 580, 680, `rgba(244, 63, 94, ${(0.08 + 0.05 * Math.sin(t * 7.2)).toFixed(3)})`],
    ];
  } else if (mode === 'g3') {
    cornerGlows = [
      [130, 130, 540, 'rgba(220, 98, 78, 0.12)'],
      [1790, 130, 540, 'rgba(230, 162, 82, 0.13)'],
      [150, 980, 620, 'rgba(188, 92, 74, 0.12)'],
      [1770, 980, 620, 'rgba(84, 178, 198, 0.12)'],
      [960, 1060, 740, 'rgba(235, 172, 98, 0.10)'],
    ];
  } else if (mode === 'g4') {
    const clearF = Math.min(1, t / 3.0);
    cornerGlows = [
      [120, 120, 560, `rgba(52, 211, 153, ${(0.09 + 0.07 * clearF).toFixed(3)})`],
      [1800, 120, 560, `rgba(245, 196, 108, ${(0.11 + 0.06 * clearF).toFixed(3)})`],
      [140, 980, 620, 'rgba(222, 160, 82, 0.15)'],
      [1780, 980, 620, 'rgba(42, 196, 156, 0.14)'],
      [960, 1080, 780, 'rgba(247, 193, 122, 0.13)'],
    ];
  } else {
    // G1: extra-warm candlelit Christmas Eve anticipation
    cornerGlows = [
      [120, 120, 600, 'rgba(245, 180, 92, 0.18)'],
      [1800, 120, 600, 'rgba(245, 180, 92, 0.18)'],
      [140, 980, 660, 'rgba(228, 158, 78, 0.19)'],
      [1780, 980, 660, 'rgba(228, 158, 78, 0.19)'],
      [960, 1080, 820, 'rgba(250, 204, 130, 0.15)'],
    ];
  }
  for (const [cx, cy, cr, col] of cornerGlows) {
    const cg = ctx.createRadialGradient(cx, cy, 10, cx, cy, cr);
    cg.addColorStop(0, col);
    cg.addColorStop(1, 'rgba(12, 11, 28, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(0, 0, W, H);
  }

  // 3. Silky Animated Aurora Borealis Curtains (tailored per scene)
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.filter = 'blur(26px)';
  let ribbons;
  if (mode === 'g2') {
    // Storm-charged polar-indigo & crimson-amber shimmer
    const electric = 0.85 + 0.25 * Math.sin(t * 11.0);
    ribbons = [
      { y0: 250, amp1: 62, amp2: 34, f1: 0.0023, f2: 0.0049, sp: 1.25, thick: 155, stops: [[0, 'rgba(130,50,180,0.02)'], [0.22, `rgba(235,68,96,${(0.28 * electric).toFixed(3)})`], [0.52, 'rgba(245,158,76,0.22)'], [0.78, 'rgba(104,76,220,0.28)'], [1, 'rgba(130,50,180,0.02)']] },
      { y0: 330, amp1: 48, amp2: 26, f1: 0.0029, f2: 0.0055, sp: -0.95, thick: 130, stops: [[0, 'rgba(244,63,94,0.02)'], [0.28, 'rgba(110,80,224,0.24)'], [0.55, 'rgba(238,94,88,0.24)'], [0.82, 'rgba(248,186,104,0.18)'], [1, 'rgba(244,63,94,0.02)']] },
    ];
  } else if (mode === 'g3') {
    // Storm-charged polar-indigo, emerald-amber & analytical cyan
    ribbons = [
      { y0: 255, amp1: 56, amp2: 30, f1: 0.0021, f2: 0.0044, sp: 0.52, thick: 150, stops: [[0, 'rgba(40,140,180,0.02)'], [0.22, 'rgba(108,82,224,0.30)'], [0.50, 'rgba(238,148,84,0.24)'], [0.78, 'rgba(34,196,178,0.26)'], [1, 'rgba(40,140,180,0.02)']] },
      { y0: 330, amp1: 46, amp2: 24, f1: 0.0027, f2: 0.0051, sp: -0.40, thick: 130, stops: [[0, 'rgba(240,164,90,0.02)'], [0.25, 'rgba(226,88,104,0.18)'], [0.55, 'rgba(56,189,248,0.24)'], [0.80, 'rgba(247,193,122,0.22)'], [1, 'rgba(56,189,248,0.02)']] },
    ];
  } else if (mode === 'g4') {
    // Clearing into luminous emerald-and-gold Aurora Borealis above Greenland & Iceland
    const glowBoost = 0.85 + 0.30 * Math.min(1, t / 3.5);
    ribbons = [
      { y0: 245, amp1: 60, amp2: 32, f1: 0.0021, f2: 0.0043, sp: 0.50, thick: 168, stops: [[0, 'rgba(20,184,166,0.02)'], [0.20, `rgba(42,228,176,${(0.36 * glowBoost).toFixed(3)})`], [0.50, `rgba(250,208,128,${(0.28 * glowBoost).toFixed(3)})`], [0.78, 'rgba(56,214,204,0.30)'], [1, 'rgba(20,184,166,0.02)']] },
      { y0: 320, amp1: 48, amp2: 26, f1: 0.0027, f2: 0.0051, sp: -0.38, thick: 140, stops: [[0, 'rgba(247,193,122,0.02)'], [0.25, 'rgba(255,222,140,0.26)'], [0.55, 'rgba(40,224,180,0.34)'], [0.82, 'rgba(116,102,232,0.20)'], [1, 'rgba(40,224,180,0.02)']] },
    ];
  } else {
    // G1: soft golden-emerald Christmas Eve aurora
    ribbons = [
      { y0: 250, amp1: 58, amp2: 32, f1: 0.0020, f2: 0.0042, sp: 0.44, thick: 160, stops: [[0, 'rgba(247,193,122,0.02)'], [0.22, 'rgba(250,206,126,0.30)'], [0.50, 'rgba(34,211,178,0.32)'], [0.78, 'rgba(245,190,112,0.24)'], [1, 'rgba(34,211,178,0.02)']] },
      { y0: 325, amp1: 48, amp2: 26, f1: 0.0026, f2: 0.0050, sp: -0.36, thick: 138, stops: [[0, 'rgba(34,211,178,0.02)'], [0.26, 'rgba(38,214,178,0.28)'], [0.54, 'rgba(255,224,152,0.28)'], [0.82, 'rgba(124,96,228,0.20)'], [1, 'rgba(255,224,152,0.02)']] },
    ];
  }
  for (const rb of ribbons) {
    const grad = ctx.createLinearGradient(0, rb.y0 - 90, W, rb.y0 + rb.thick);
    for (const [pos, col] of rb.stops) grad.addColorStop(pos, col);
    ctx.fillStyle = grad;
    ctx.beginPath();
    for (let x = -60; x <= W + 60; x += 32) {
      const y = rb.y0 + Math.sin(x * rb.f1 + t * rb.sp) * rb.amp1 + Math.cos(x * rb.f2 - t * rb.sp * 0.7) * rb.amp2;
      if (x === -60) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let x = W + 60; x >= -60; x -= 32) {
      const y = rb.y0 + rb.thick + Math.sin(x * rb.f1 + t * rb.sp + 0.7) * (rb.amp1 * 0.8) + Math.cos(x * rb.f2 - t * rb.sp * 0.5) * (rb.amp2 * 0.9);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.filter = 'none';
  ctx.restore();

  // 4. Twinkling Starfield
  for (const st of getS12V3Stars()) {
    const a = st.baseA * (0.62 + 0.38 * Math.sin(t * st.speed + st.phase));
    ctx.globalAlpha = a;
    ctx.fillStyle = st.tint;
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 5. Radiant Golden Christmas Star near upper polar horizon (dimmer during storm G2/G3, bright in G1/G4)
  const starBrightness = mode === 'g2' ? 0.55 : mode === 'g3' ? 0.72 : 1.0;
  const sx = 568 + Math.sin(t * 0.45) * 3;
  const sy = 248;
  const pulse = (0.88 + 0.14 * Math.sin(t * 2.4)) * starBrightness;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, 52 * pulse);
  sg.addColorStop(0.0, `rgba(255, 252, 234, ${(0.96 * starBrightness).toFixed(2)})`);
  sg.addColorStop(0.22, `rgba(250, 214, 134, ${(0.60 * starBrightness).toFixed(2)})`);
  sg.addColorStop(0.55, `rgba(215, 173, 116, ${(0.18 * starBrightness).toFixed(2)})`);
  sg.addColorStop(1.0, 'rgba(215, 173, 116, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sx, sy, 52 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(255, 246, 218, ${(0.80 * starBrightness).toFixed(2)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sx - 36 * pulse, sy); ctx.lineTo(sx + 36 * pulse, sy);
  ctx.moveTo(sx, sy - 36 * pulse); ctx.lineTo(sx, sy + 36 * pulse);
  ctx.stroke();
  ctx.restore();

  // 6. G1 UNIQUE TOUCH: Warm shimmering constellation ripple pulses radiating outward from behind the globe as regions awaken
  if (mode === 'g1' && extra.litCount > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const ripplePhase = (extra.regionPulseFrac ?? 0.5);
    const rOuter = 385 + ripplePhase * 155;
    const alpha = (1 - ripplePhase) * 0.28;
    ctx.strokeStyle = `rgba(250, 212, 134, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(960, 578, rOuter, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(52, 211, 153, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(960, 578, rOuter + 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 7. Gentle drifting winter snowfall & golden stardust motes
  for (const m of getS12V3SnowMotes()) {
    const driftSpeed = mode === 'g2' ? 1.85 : 1.0;
    const x = ((m.x0 + m.vx * t * driftSpeed + Math.sin(t * 1.1 + m.phase) * 10) % W + W) % W;
    const y = ((m.y0 + m.vy * t * driftSpeed) % H + H) % H;
    ctx.globalAlpha = m.a * (mode === 'g1' ? 1.15 : 0.95);
    ctx.fillStyle = m.isGold ? '#FAD996' : '#E6F0FF';
    ctx.beginPath();
    ctx.arc(x, y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 8. Engraved brass armillary meridian rings framing the central globe well
  ctx.save();
  const cx = 960, cy = 578;
  const ringAccent = mode === 'g2'
    ? 'rgba(244, 114, 130, 0.36)'
    : mode === 'g4'
      ? 'rgba(72, 218, 174, 0.34)'
      : 'rgba(222, 174, 108, 0.38)';
  ctx.strokeStyle = 'rgba(222, 174, 108, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 430, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = ringAccent;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, 450, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Cardinal brass ticks around outer ring
  ctx.strokeStyle = 'rgba(232, 186, 116, 0.56)';
  ctx.lineWidth = 1.5;
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const len = deg % 45 === 0 ? 14 : 7;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * 430, cy + Math.sin(rad) * 430);
    ctx.lineTo(cx + Math.cos(rad) * (430 + len), cy + Math.sin(rad) * (430 + len));
    ctx.stroke();
  }
  ctx.restore();

  // 9. Anti-banding subtle film grain
  ctx.save();
  const gp = ctx.createPattern(getS12V3GrainCanvas(), 'repeat');
  if (gp) {
    ctx.fillStyle = gp;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function drawObsTacticalOverlay(mode, t) {
  const cv = document.getElementById('observatory-v3-tactical-canvas');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);

  if (mode !== 'g2' && mode !== 'g3' && mode !== 'g4') return;
  if (typeof earth.projectLatLon !== 'function') return;

  const stormPt = earth.projectLatLon(53.6, -28.8);
  if (!stormPt) return;

  if (mode === 'g2') {
    // G2 UNIQUE TOUCH: Crisp intensifying crimson-amber brass radar lock ring snapping onto SEV-5
    const lockF = Math.min(1, t / 0.85);
    const ease = 1 - Math.pow(1 - lockF, 3);
    const baseR = 138 - ease * 34;
    const pulse = 1 + 0.035 * Math.sin(t * 14.0);
    const r = baseR * pulse;
    ctx.save();
    ctx.translate(stormPt.x, stormPt.y);

    // Outer dashed crimson-amber lock ring
    ctx.save();
    ctx.rotate(t * 1.4);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.82)';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([16, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Inner counter-rotating brass targeting ring
    ctx.save();
    ctx.rotate(-t * 2.1);
    ctx.strokeStyle = 'rgba(250, 204, 130, 0.78)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 4 crisp corner target brackets snapping inward
    ctx.strokeStyle = 'rgba(254, 205, 211, 0.92)';
    ctx.lineWidth = 2.4;
    const bR = r + 8;
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(0, 0, bR, a - 0.16, a + 0.16);
      ctx.stroke();
    }
    // Crosshair ticks
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.75)';
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
      ctx.lineTo(Math.cos(a) * (r + 16), Math.sin(a) * (r + 16));
      ctx.stroke();
    }
    ctx.restore();
  } else if (mode === 'g3') {
    // G3 UNIQUE TOUCH: Revolving antique-brass tactical compass & range rings sweeping across the cyclone
    ctx.save();
    ctx.translate(stormPt.x, stormPt.y);

    // Subtle radar sweep wedge
    const sweepAng = (t * 0.85) % (Math.PI * 2);
    const sweepGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, 148);
    sweepGrad.addColorStop(0, 'rgba(250, 204, 130, 0.02)');
    sweepGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.14)');
    sweepGrad.addColorStop(1, 'rgba(250, 204, 130, 0.24)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 148, sweepAng - 0.42, sweepAng);
    ctx.closePath();
    ctx.fill();

    // Sweeping brass leading edge
    ctx.strokeStyle = 'rgba(250, 224, 168, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sweepAng) * 148, Math.sin(sweepAng) * 148);
    ctx.stroke();

    // Concentric brass range rings
    ctx.strokeStyle = 'rgba(222, 174, 108, 0.56)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.rotate(t * 0.22);
    ctx.strokeStyle = 'rgba(250, 214, 142, 0.50)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 102, 0, Math.PI * 2);
    ctx.stroke();
    // Revolving brass compass ticks on outer ring
    ctx.setLineDash([]);
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const len = deg % 45 === 0 ? 11 : 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 148, Math.sin(a) * 148);
      ctx.lineTo(Math.cos(a) * (148 + len), Math.sin(a) * (148 + len));
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  } else if (mode === 'g4') {
    // G4 UNIQUE TOUCH: Subtle emerald-gold clearance halo over Reykjavik northern corridor apex
    const rkPt = earth.projectLatLon(64.15, -21.94);
    if (rkPt) {
      ctx.save();
      ctx.translate(rkPt.x, rkPt.y);
      const pulse = 0.85 + 0.15 * Math.sin(t * 2.6);
      const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 74 * pulse);
      g.addColorStop(0, 'rgba(110, 231, 183, 0.26)');
      g.addColorStop(0.55, 'rgba(250, 214, 134, 0.12)');
      g.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 74 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

// ---------- G1: Act 1 Scene 02 ("The World in Her Hands") v4 ----------
function initG1Scene02V4() {
  document.body.classList.add('prop-mode', 'world-summary-mode', 'scene12-v3-mode', 'g1-scene02-v4');
  document.body.classList.remove('delivery-complete-mode', 'obs-v3-act2-mode');
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(true);
  }
  if (typeof earth.setDeliveryCompleteState === 'function') {
    earth.setDeliveryCompleteState(null);
  }
  if (!worldSummaryData) {
    worldSummaryData = REHEARSAL_WORLD_SUMMARY;
  }
}

function stepG1Scene02V4Frame(tSec) {
  const dur = 347 / 24; // 14.4583 s
  const t = Math.max(0, Math.min(dur, Number(tSec) || 0));
  const data = worldSummaryData || REHEARSAL_WORLD_SUMMARY;
  const returnedRegions = Array.isArray(data.regions)
    ? data.regions.filter((r) => r && r.returned === true)
    : [];
  const total = returnedRegions.length || 12;

  // Match Scene 02 v3's beloved progression:
  // 0.0-1.1s: quiet anticipatory polar Earth (0/12 lit)
  // 1.1-12.1s: smooth sequential 12-region light-up
  // 12.1-14.458s: settled luminous 12/12 tail hold
  let litCount = 0;
  let regionPulseFrac = 0.99;
  if (total > 0 && t >= 1.1) {
    if (t >= 12.1) {
      litCount = total;
      regionPulseFrac = Math.min(1, (t - 12.1) / 1.5);
    } else {
      const frac = Math.max(0, Math.min(1, (t - 1.1) / 11.0));
      const exactIdx = frac * total;
      litCount = Math.min(total, Math.floor(exactIdx) + 1);
      regionPulseFrac = exactIdx - Math.floor(exactIdx);
    }
  }

  // Smooth eastward sweep with the snowy December-24 North Pole framed regally at the top of the armillary well
  const f = t / dur;
  const ease = f * f * (3 - 2 * f);
  const camLon = -34 + ease * 62;
  const camLat = 36 + Math.sin(ease * Math.PI) * 7;
  const camRange = 21400000 - ease * 600000;
  if (typeof earth.setWorldView === 'function') {
    earth.setWorldView(camLat, camLon, camRange);
  }
  renderWorldSummaryUI(data, litCount);

  // Enforce Dec 20 terminology & Scene 02 v4 plaque text
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('ws-hero-kicker', 'SCENE 02 · MISSION CONTROL OBSERVATORY');
  setTxt('ws-hero-title', 'THE WORLD IN HER HANDS');
  setTxt('ws-hero-label', 'REGISTERED RECIPIENTS');
  setTxt('ws-truth-badge', 'REGISTERED RECIPIENTS · NOT COMPLETED DELIVERIES');
  setTxt('ws-gov-row2-k', 'PLATFORM');
  setTxt('ws-gov-row2-v', '4 LIVE SOURCES · QUERY IN PLACE');
  setTxt('ws-invariant-line', 'Queried in place · regions light only as live rollups return');

  // Bottom-left plaque repurposed cleanly as live SQL rollup progress
  const activeSlice = returnedRegions.slice(0, litCount);
  const sumRecip = activeSlice.reduce((a, r) => a + (Number(r.recipients) || 0), 0);
  const pct = Math.round((litCount / total) * 100);
  setTxt('ws-sleigh-kicker', 'ZETARIS LIVE QUERY STREAM');
  setTxt('ws-sleigh-chip', litCount >= total ? '12/12 VERIFIED' : 'STREAMING ROLLUPS');
  setTxt('ws-sleigh-status', litCount >= total ? 'ALL 12 REGIONAL ROLLUPS VERIFIED' : `LIVE SQL ROLLUP · ${litCount} OF ${total} REGIONS LIT`);
  setTxt('ws-sleigh-sub', 'VIEW: north_pole_command_summary · READ-ONLY · ZERO PII');
  const progBar = document.getElementById('ws-progress-fill');
  if (progBar) progBar.style.width = pct + '%';

  setBinnacleChrome({
    title: 'NORTH POLE OBSERVATORY · GLOBAL COMMAND',
    subtitle: 'CHIEF NAVIGATOR FLIGHT-DECK BINNACLE · SCENE 02 LIVE REGIONAL SUMMARY',
    lamps: [
      { cls: litCount >= total ? 'is-emerald' : 'is-gold', text: `${litCount}/${total} REGIONS` },
      { cls: 'is-gold', text: 'SANTA-01 PRE-FLIGHT' },
      { cls: 'is-emerald', text: 'ZERO HOUSEHOLD PII' },
    ],
    harnessPill: 'QUERY DIRECTOR · QUERY IN PLACE · UNIFIED SEMANTIC LAYER',
    leftDot: 'is-cyan',
    leftKicker: '12 REGIONAL LEDGERS',
    leftPill: '195 COUNTRIES',
    leftPillCls: '',
    leftSub: '5,000 SECTORS · LIVE REGIONAL SUMMARIES',
    centerPill: `QUERY IN PLACE · ${litCount}/${total} ROLLUPS`,
    centerPillCls: 'is-emerald',
    centerLat: '4 LIVE SOURCES',
    centerSub: 'VIEW: north_pole_command_summary · PUSH DOWN TO SOURCES · READ-ONLY · ZERO HOUSEHOLD PII',
    rightDot: litCount >= total ? 'is-emerald' : 'is-gold',
    rightKicker: 'REGISTERED RECIPIENTS VERIFIED',
    rightPill: pct + '%',
    rightPillCls: litCount >= total ? 'is-emerald' : 'is-amber',
    rightSub: `${sumRecip.toLocaleString('en-US')} REGISTERED · PRE-DEPARTURE`,
    footerMid: "NORTH POLE OBSERVATORY (90°00'N) · 12-REGION LIVE COMMAND LEDGER · 195 COUNTRIES",
  });

  drawObsSuiteSky('g1', t, { litCount, regionPulseFrac });
  drawObsTacticalOverlay('g1', t);
  drawObsConduitCanvas('s12-conduit-left', t, '#38BDF8', '#F7C17A', 1.0, false);
  drawObsConduitCanvas('s12-conduit-right', t, '#F7C17A', '#34D399', 1.0, false);

  if (typeof earth.setDeterministicTime === 'function') {
    earth.setDeterministicTime(t);
  }
}

// ---------- G2, G3, G4: Act 2 Observatory v3 Suite ----------
function buildSparkHtml(t, count, isEmerald) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const h = Math.round((0.28 + 0.68 * Math.abs(Math.sin(t * 3.4 + i * 0.62))) * 22);
    out += `<span style="height:${h}px"></span>`;
  }
  return `<div class="obs-v3-spark${isEmerald ? ' is-emerald' : ''}">${out}</div>`;
}

function initAct2V3Clip(clipId) {
  document.body.classList.add('prop-mode', 'scene12-v3-mode', 'obs-v3-act2-mode');
  document.body.classList.remove('world-summary-mode', 'delivery-complete-mode', 'g1-scene02-v4');
  if (typeof earth.setWorldSummaryMode === 'function') {
    earth.setWorldSummaryMode(false);
  }
  if (typeof earth.setDeliveryCompleteState === 'function') {
    earth.setDeliveryCompleteState(null);
  }
  if (typeof earth.setVehicleColor === 'function') {
    earth.setVehicleColor('gold');
  }
  if (clipId === 'scene07_v3' || clipId === 'scene08_v3') {
    earth.setPhase('storm');
    earth.setBypassProgress(0);
    if (typeof earth.setStormAvoided === 'function') earth.setStormAvoided(false);
    if (typeof earth.setCandidateProbeAlpha === 'function') earth.setCandidateProbeAlpha(0);
    if (typeof earth.setStormMetrics === 'function') {
      earth.setStormMetrics({
        severity: 5,
        severity_norm: 0.96,
        pressure_hpa: 942,
        pressure_drop_hpa: 48,
        wind_kts: 58,
        visibilityM: 250,
        storm_radius_km: clipId === 'scene07_v3' ? 920 : 880,
        sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
        stormCenter: { lat: 53.6, lon: -28.8 },
      });
    }
  } else if (clipId === 'scene09_v3') {
    earth.setPhase('bypass');
    earth.setBypassProgress(0.2);
    if (typeof earth.setStormAvoided === 'function') earth.setStormAvoided(true);
    if (typeof earth.setCandidateProbeAlpha === 'function') earth.setCandidateProbeAlpha(0);
    if (typeof earth.setStormMetrics === 'function') {
      earth.setStormMetrics({
        severity: 5,
        severity_norm: 0.96,
        pressure_hpa: 942,
        pressure_drop_hpa: 48,
        wind_kts: 58,
        visibilityM: 250,
        storm_radius_km: 820,
        sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
        stormCenter: { lat: 53.6, lon: -28.8 },
      });
    }
  }
}

function stepAct2V3Frame(clipId, tSec) {
  const t = Math.max(0, Number(tSec) || 0);
  const tl = document.getElementById('obs-v3-tl');
  const bl = document.getElementById('obs-v3-bl');
  const tr = document.getElementById('obs-v3-tr');
  const br = document.getElementById('obs-v3-br');

  if (clipId === 'scene07_v3') {
    // G2 — Act 2 Scene 07 (41 frames / 1.708 s): Tight dramatic North Atlantic storm escalation
    const dur = 41 / 24;
    const f = Math.min(1, t / dur);
    const ease = f * f * (3 - 2 * f);
    const camLat = 56.8 - ease * 2.2;
    const camLon = -33.2 + ease * 2.2;
    const camRange = 16600000 - ease * 950000;
    if (typeof earth.setWorldView === 'function') {
      earth.setWorldView(camLat, camLon, camRange);
    }
    if (typeof earth.setStormMetrics === 'function') {
      earth.setStormMetrics({
        severity: 5,
        severity_norm: 0.96,
        pressure_hpa: 942,
        pressure_drop_hpa: 48,
        wind_kts: 58,
        visibilityM: 250,
        storm_radius_km: 840 + ease * 140,
        sectors: ['NA-0412', 'NA-0413', 'NA-0414'],
        stormCenter: { lat: 53.6, lon: -28.8 },
      });
    }
    if (typeof earth.setVehicleMotion === 'function') {
      earth.setVehicleMotion({ pathMode: null, progress: 0.48 + ease * 0.04, scale: 1.12 });
    }
    if (typeof earth.setDeterministicTime === 'function') {
      earth.setDeterministicTime(t);
    }

    setBinnacleChrome({
      title: 'NORTH POLE OBSERVATORY · NORTH ATLANTIC STORM WATCH',
      subtitle: 'CHIEF NAVIGATOR FLIGHT-DECK BINNACLE · SCENE 07 STORM ESCALATION',
      lamps: [
        { cls: 'is-crimson', text: 'SEV-5 BLIZZARD' },
        { cls: 'is-gold', text: 'CORRIDOR BLOCKED' },
        { cls: 'is-emerald', text: 'ZERO HOUSEHOLD PII' },
      ],
      harnessPill: 'QUERY DIRECTOR · QUERY IN PLACE · UNIFIED SEMANTIC LAYER',
      leftDot: 'is-crimson',
      leftKicker: 'KAFKA + S3 PARQUET',
      leftPill: 'SEV-5 STREAM',
      leftPillCls: 'is-crimson',
      leftSub: 'NORTH ATLANTIC · NA-0412 / 0413 / 0414',
      centerPill: 'QUERY IN PLACE · LIVE STREAM',
      centerPillCls: 'is-amber',
      centerLat: '4 LIVE SOURCES',
      centerSub: 'DATA VIRTUALIZATION · PUSH DOWN TO SOURCES · READ-ONLY · ZERO HOUSEHOLD PII',
      rightDot: 'is-crimson',
      rightKicker: 'SEV-5 STORM ALERT',
      rightPill: 'FAIL-CLOSED',
      rightPillCls: 'is-crimson',
      rightSub: "BLOCKED: NUUK → ST. JOHN'S → EDINBURGH",
      footerMid: "NORTH ATLANTIC BLIZZARD · SEV-5 · NA-0412 / 0413 / 0414 · 58 kt · vis 250m",
    });

    if (tl) tl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">SCENE 07 · STORM ESCALATION</span>
        <span class="obs-v3-pill is-crimson">SEV-5 · CRIMSON</span>
      </div>
      <h2 class="obs-v3-title is-crimson">SEVERITY 5 · NORTH ATLANTIC BLIZZARD</h2>
      <div class="obs-v3-stat-grid">
        <div class="obs-v3-stat-box is-crimson">
          <div class="obs-v3-stat-label">SECTORS AFFECTED</div>
          <div class="obs-v3-stat-val is-crimson">NA-0412 · 0413 · 0414</div>
        </div>
        <div class="obs-v3-stat-box is-crimson">
          <div class="obs-v3-stat-label">CONDITIONS</div>
          <div class="obs-v3-stat-val is-crimson">58 kt · vis 250m</div>
        </div>
      </div>
      <div class="obs-v3-note is-crimson">CORRIDOR BLOCKED: Nuuk → St. John's → Edinburgh · Fail-closed safety guard armed</div>
      <div class="obs-v3-spark-row">
        <span class="obs-v3-pill is-crimson">ALERT · DATA INCOMING</span>
        ${buildSparkHtml(t * 1.8, 12, false)}
      </div>`;

    if (bl) bl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED DATA VIRTUALIZATION</span>
        <span class="obs-v3-pill is-emerald">PRIVACY LOCK · ACTIVE</span>
      </div>
      <div class="obs-v3-kv">
        <div class="obs-v3-kv-row"><span class="obs-v3-k">LIVE JOIN</span><span class="obs-v3-v is-gold">Kafka Weather Stream + S3 Parquet Routes</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">EXECUTION</span><span class="obs-v3-v">Query Director · Query in Place</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">PLATFORM</span><span class="obs-v3-v is-emerald">4 Live Sources · Read-Only</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">GOVERNANCE</span><span class="obs-v3-v">Zero Household PII · Push Down to Sources</span></div>
      </div>`;

    if (tr) tr.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">SANTA-01 · SLEIGH TELEMETRY</span>
        <span class="obs-v3-pill is-crimson">PHASE: STORM · SEV-5</span>
      </div>
      <div class="obs-v3-sleigh-banner is-crimson">Blocked: Nuuk → St. John's → Edinburgh (Sev-5)</div>
      <div class="obs-v3-truth-line">
        <span>deliveryMarked: false · safetyClearance: false</span>
        <span>00:0${t.toFixed(1)}</span>
      </div>`;

    if (br) br.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED EVENT &amp; PROVENANCE LOG</span>
        <span class="obs-v3-pill is-crimson">LIVE · 184 ms</span>
      </div>
      <div class="obs-v3-log-list">
        <div class="obs-v3-log-item is-crimson">[wx-7] storm_escalated_sev5 → phase=storm | 58 kt · vis 250m</div>
        <div class="obs-v3-log-item">[UNIFIED SEMANTIC LAYER] Live Kafka weather stream bound · North Atlantic</div>
        <div class="obs-v3-log-item">[QUERY DIRECTOR] Corridor blocked · Fail-closed hold active</div>
      </div>`;

    drawObsSuiteSky('g2', t);
    drawObsTacticalOverlay('g2', t);
    drawObsConduitCanvas('s12-conduit-left', t, '#FB7185', '#FBBF24', 1.9, true);
    drawObsConduitCanvas('s12-conduit-right', t, '#FBBF24', '#F43F5E', 1.9, true);

  } else if (clipId === 'scene08_v3') {
    // G3 — Act 2 Scene 08 (338 frames / 14.083 s): Full Observatory storm & reroute analysis
    const dur = 338 / 24;
    const f = Math.min(1, t / dur);
    const ease = f * f * (3 - 2 * f);
    const camLat = 55.8 + ease * 3.4;
    const camLon = -34.2 + ease * 8.0;
    const camRange = 19200000 - ease * 1000000;
    if (typeof earth.setWorldView === 'function') {
      earth.setWorldView(camLat, camLon, camRange);
    }
    // G3 UNIQUE TOUCH: Faint dashed golden-cyan candidate northern-route probes shimmer over Greenland & Iceland from t=4.2s
    const probeAlpha = t < 4.2 ? 0 : Math.min(0.68, ((t - 4.2) / 3.0) * 0.56) * (0.76 + 0.24 * Math.sin(t * 2.8));
    if (typeof earth.setCandidateProbeAlpha === 'function') {
      earth.setCandidateProbeAlpha(probeAlpha);
    }
    if (typeof earth.setVehicleMotion === 'function') {
      earth.setVehicleMotion({ pathMode: null, progress: 0.46 + ease * 0.06, scale: 1.1 });
    }
    if (typeof earth.setDeterministicTime === 'function') {
      earth.setDeterministicTime(t);
    }

    const latMs = 186 + Math.round(Math.sin(t * 2.1) * 3);
    setBinnacleChrome({
      title: 'NORTH POLE OBSERVATORY · STORM & REROUTE COMMAND',
      subtitle: 'CHIEF NAVIGATOR FLIGHT-DECK BINNACLE · SCENE 08 REROUTE ANALYSIS',
      lamps: [
        { cls: 'is-crimson', text: 'PHASE: STORM · SEV-5' },
        { cls: 'is-gold', text: t >= 4.2 ? 'PROBING ALT-0' : 'ALARM GUARD ARMED' },
        { cls: 'is-emerald', text: 'PRIVACY LOCK' },
      ],
      harnessPill: 'QUERY DIRECTOR · QUERY IN PLACE · UNIFIED SEMANTIC LAYER',
      leftDot: 'is-crimson',
      leftKicker: 'KAFKA + S3 PARQUET',
      leftPill: 'LIVE JOIN',
      leftPillCls: 'is-amber',
      leftSub: 'NA-0412/0413/0414 · 58 kt · vis 250m',
      centerPill: 'QUERY IN PLACE · DATA VIRTUALIZATION',
      centerPillCls: 'is-emerald',
      centerLat: '4 LIVE SOURCES',
      centerSub: 'DATA VIRTUALIZATION · PUSH DOWN TO SOURCES · READ-ONLY · ZERO HOUSEHOLD PII',
      rightDot: 'is-gold',
      rightKicker: 'REROUTE ANALYSIS',
      rightPill: 'FAIL-CLOSED',
      rightPillCls: 'is-amber',
      rightSub: t >= 4.2 ? 'CANDIDATE NORTHERN CORRIDOR · ALT-0' : 'CORRIDOR BLOCKED · HOLDING FOR CLEARANCE',
      footerMid: "BLOCKED: NUUK → ST. JOHN'S → EDINBURGH (SEV-5) · EVALUATING NORTHERN BYPASS",
    });

    if (tl) tl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED DATA VIRTUALIZATION</span>
        <span class="obs-v3-pill is-emerald">UNIFIED SEMANTIC LAYER</span>
      </div>
      <div class="obs-v3-pill-row">
        <span class="obs-v3-pill is-cyan">QUERY DIRECTOR · QUERY IN PLACE</span>
        <span class="obs-v3-pill is-emerald">PRIVACY LOCK · ACTIVE</span>
      </div>
      <div class="obs-v3-kv">
        <div class="obs-v3-kv-row"><span class="obs-v3-k">PERSONA</span><span class="obs-v3-v">NP_SLEIGH_NAV_ELF · Corridors only · PII masked</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">LIVE JOIN</span><span class="obs-v3-v is-gold">Kafka Weather Stream + S3 Parquet Routes</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">EXECUTION</span><span class="obs-v3-v">Data Virtualization · Push Down to Sources</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">PLATFORM</span><span class="obs-v3-v is-emerald">4 Live Sources · Read-Only</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">FRESHNESS</span><span class="obs-v3-v">2026-12-24T22:13:50Z · FRESH · ${latMs} ms</span></div>
      </div>`;

    if (bl) bl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">SEVERITY 5 · NORTH ATLANTIC BLIZZARD</span>
        <span class="obs-v3-pill is-crimson">SEV-5 · CRIMSON</span>
      </div>
      <div class="obs-v3-stat-grid">
        <div class="obs-v3-stat-box is-crimson">
          <div class="obs-v3-stat-label">SECTORS</div>
          <div class="obs-v3-stat-val is-crimson">NA-0412 · 0413 · 0414</div>
        </div>
        <div class="obs-v3-stat-box is-crimson">
          <div class="obs-v3-stat-label">CONDITIONS</div>
          <div class="obs-v3-stat-val is-crimson">58 kt · vis 250m</div>
        </div>
      </div>
      <div class="obs-v3-note is-crimson">Hazard active over Atlantic crossing · Duplicate Sev-5 alarm guard armed</div>
      <div class="obs-v3-spark-row">
        <span class="obs-v3-pill is-crimson">ALERT · DATA INCOMING</span>
        ${buildSparkHtml(t, 14, false)}
      </div>`;

    const secStr = t < 10 ? '0' + t.toFixed(1) : t.toFixed(1);
    if (tr) tr.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">SANTA-01 · SLEIGH TELEMETRY</span>
        <span class="obs-v3-pill is-crimson">PHASE: STORM · SEV-5</span>
      </div>
      <div class="obs-v3-sleigh-banner is-crimson">Blocked: Nuuk → St. John's → Edinburgh (Sev-5)</div>
      <div class="obs-v3-truth-line">
        <span>deliveryMarked: false · safetyClearance: false</span>
        <span>00:${secStr}</span>
      </div>`;

    const logItems = [
      { cls: '', txt: '[UNIFIED SEMANTIC LAYER] Live Kafka weather stream bound · North Atlantic' },
      { cls: 'is-crimson', txt: '[wx-7] storm_escalated_sev5 → phase=storm | 58 kt · vis 250m' },
    ];
    if (t >= 3.2) logItems.unshift({ cls: 'is-crimson', txt: '[wx-7] duplicate_suppressed → phase=storm | alarm guard active' });
    if (t >= 6.5) logItems.unshift({ cls: 'is-cyan', txt: '[QUERY DIRECTOR] Probing S3 Parquet northern corridor: Nuuk → Reykjavik → Edinburgh' });
    if (t >= 10.5) logItems.unshift({ cls: 'is-cyan', txt: '[DATA VIRTUALIZATION] Candidate ALT-0 corridor under clearance review · fail-closed' });

    if (br) br.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED EVENT &amp; PROVENANCE LOG</span>
        <span class="obs-v3-pill">${logItems.length} EVENTS</span>
      </div>
      <div class="obs-v3-log-list">
        ${logItems.slice(0, 4).map((it) => `<div class="obs-v3-log-item ${it.cls}">${it.txt}</div>`).join('')}
      </div>`;

    drawObsSuiteSky('g3', t);
    drawObsTacticalOverlay('g3', t);
    drawObsConduitCanvas('s12-conduit-left', t, '#FB7185', '#38BDF8', 1.25, false);
    drawObsConduitCanvas('s12-conduit-right', t, '#FBBF24', '#38BDF8', 1.25, false);

  } else if (clipId === 'scene09_v3') {
    // G4 — Act 2 Scene 09 (254 frames / 10.583 s): Northern Line / Branch A Bypass (ALT-0)
    const dur = 254 / 24;
    const f = Math.min(1, t / dur);
    const ease = f * f * (3 - 2 * f);
    const camLat = 58.2 - ease * 1.4;
    const camLon = -31.5 + ease * 11.5;
    const camRange = 18800000 - ease * 600000;
    if (typeof earth.setWorldView === 'function') {
      earth.setWorldView(camLat, camLon, camRange);
    }
    // Smooth starlight sweep illuminating the ALT-0 northern corridor (0.18 -> 1.0 over first 2.6s)
    const bypassProg = Math.min(1.0, 0.18 + (t / 2.6) * 0.82);
    earth.setBypassProgress(bypassProg);
    if (typeof earth.setStormAvoided === 'function') earth.setStormAvoided(true);
    if (typeof earth.setVehicleMotion === 'function') {
      const sleighProg = 0.08 + ease * 0.84;
      earth.setVehicleMotion({ pathMode: 'bypass-nuuk-edinburgh', progress: sleighProg, scale: 1.18 });
    }
    if (typeof earth.setDeterministicTime === 'function') {
      earth.setDeterministicTime(t);
    }

    const latMs = 211 + Math.round(Math.sin(t * 2.0) * 2);
    setBinnacleChrome({
      title: 'NORTH POLE OBSERVATORY · NORTHERN LINE BYPASS COMMAND',
      subtitle: 'CHIEF NAVIGATOR FLIGHT-DECK BINNACLE · SCENE 09 ALT-0 BYPASS',
      lamps: [
        { cls: 'is-emerald', text: 'PHASE: BYPASS · ALT-0' },
        { cls: 'is-gold', text: 'SANTA-01 CLEARED' },
        { cls: 'is-emerald', text: 'STORM AVOIDED' },
      ],
      harnessPill: 'QUERY DIRECTOR · QUERY IN PLACE · UNIFIED SEMANTIC LAYER',
      leftDot: 'is-cyan',
      leftKicker: 'KAFKA + S3 PARQUET',
      leftPill: 'LIVE JOIN',
      leftPillCls: 'is-emerald',
      leftSub: 'ALT-0 · NUUK → REYKJAVIK → EDINBURGH',
      centerPill: 'QUERY IN PLACE · DATA VIRTUALIZATION',
      centerPillCls: 'is-emerald',
      centerLat: '4 LIVE SOURCES',
      centerSub: 'DATA VIRTUALIZATION · PUSH DOWN TO SOURCES · READ-ONLY · ZERO HOUSEHOLD PII',
      rightDot: 'is-emerald',
      rightKicker: 'ALT-0 CORRIDOR AUTHORIZED',
      rightPill: 'CLEARED',
      rightPillCls: 'is-emerald',
      rightSub: 'NORTHERN BYPASS ACTIVE · STORM AVOIDED',
      footerMid: "ALT-0 CORRIDOR: NUUK → REYKJAVIK → EDINBURGH · NA-0412/0413/0414 DETOURED",
    });

    if (tl) tl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED DATA VIRTUALIZATION</span>
        <span class="obs-v3-pill is-emerald">UNIFIED SEMANTIC LAYER</span>
      </div>
      <div class="obs-v3-pill-row">
        <span class="obs-v3-pill is-emerald">QUERY DIRECTOR · QUERY IN PLACE</span>
        <span class="obs-v3-pill is-emerald">PRIVACY LOCK · ACTIVE</span>
      </div>
      <div class="obs-v3-kv">
        <div class="obs-v3-kv-row"><span class="obs-v3-k">PERSONA</span><span class="obs-v3-v">NP_SLEIGH_NAV_ELF · Corridors only · PII masked</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">LIVE JOIN</span><span class="obs-v3-v is-gold">Kafka Weather Stream + S3 Parquet Routes</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">EXECUTION</span><span class="obs-v3-v">Data Virtualization · Push Down to Sources</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">PLATFORM</span><span class="obs-v3-v is-emerald">4 Live Sources · Read-Only</span></div>
        <div class="obs-v3-kv-row"><span class="obs-v3-k">FRESHNESS</span><span class="obs-v3-v">2026-12-24T22:13:50Z · FRESH · ${latMs} ms</span></div>
      </div>`;

    if (bl) bl.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">AUTHORIZED NORTHERN CORRIDOR · ALT-0</span>
        <span class="obs-v3-pill is-emerald">BYPASS · ALT-0</span>
      </div>
      <div class="obs-v3-stat-grid">
        <div class="obs-v3-stat-box is-emerald">
          <div class="obs-v3-stat-label">SECTORS</div>
          <div class="obs-v3-stat-val is-emerald">NA-0412/0413/0414 (Detoured)</div>
        </div>
        <div class="obs-v3-stat-box is-emerald">
          <div class="obs-v3-stat-label">CONDITIONS</div>
          <div class="obs-v3-stat-val is-emerald">58 kt · vis 250m (Avoided)</div>
        </div>
      </div>
      <div class="obs-v3-note is-emerald">ALT-0 Corridor: Nuuk → Reykjavik → Edinburgh · Unified Semantic Layer + S3 Parquet</div>
      <div class="obs-v3-spark-row">
        <span class="obs-v3-pill is-emerald">NORTHERN LINE · CLEARED</span>
        ${buildSparkHtml(t, 14, true)}
      </div>`;

    const secStr = t < 10 ? '0' + t.toFixed(1) : t.toFixed(1);
    if (tr) tr.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">SANTA-01 · SLEIGH TELEMETRY</span>
        <span class="obs-v3-pill is-emerald">PHASE: BYPASS · ALT-0</span>
      </div>
      <div class="obs-v3-sleigh-banner is-emerald">ALT-0 Corridor: Nuuk → Reykjavik → Edinburgh</div>
      <div class="obs-v3-truth-line">
        <span>deliveryMarked: false · safetyClearance: true</span>
        <span>00:${secStr}</span>
      </div>`;

    if (br) br.innerHTML = `
      <div class="obs-v3-kicker-row">
        <span class="obs-v3-kicker">GOVERNED EVENT &amp; PROVENANCE LOG</span>
        <span class="obs-v3-pill is-emerald">CLEARED · ${latMs} ms</span>
      </div>
      <div class="obs-v3-log-list">
        <div class="obs-v3-log-item is-emerald">[QUERY DIRECTOR] Unified Semantic Layer + S3 Parquet confirmed ALT-0 (${latMs} ms)</div>
        <div class="obs-v3-log-item is-emerald">[rt-8] matching_bypass_confirmed → phase=bypass | NORTHERN LINE CLEARED</div>
        <div class="obs-v3-log-item">[wx-7] storm_escalated_sev5 → NA-0412 / 0413 / 0414 detoured south</div>
        <div class="obs-v3-log-item">[UNIFIED SEMANTIC LAYER] Live join ready: Kafka Weather + S3 Parquet Routes</div>
      </div>`;

    drawObsSuiteSky('g4', t);
    drawObsTacticalOverlay('g4', t);
    drawObsConduitCanvas('s12-conduit-left', t, '#38BDF8', '#34D399', 1.15, false);
    drawObsConduitCanvas('s12-conduit-right', t, '#34D399', '#F7C17A', 1.15, false);
  }
}


// =========================================================================
// v1.1.2 Interactive Mrs. Claus Observatory Desk Controller
// =========================================================================
(function initInteractiveObservatoryDesk() {
  if (propMode || globeOnlyMode || captureMode || worldSummaryMode || deliveryCompleteMode) return;

  let obsData = null;
  let activeSectorId = 'global';
  let activeSourceMode = 'auto';
  let activeCrew = mirror.getActiveCrew ? mirror.getActiveCrew() : {
    name: 'Mrs. Claus',
    persona: 'NP_MRS_CLAUS_OPS',
    personaLabel: 'MRS.CLAUS · PII MASKED',
  };

  const modeBadgeEl = document.querySelector('[data-testid="mode-badge"]');
  const roleBadgeEl = document.querySelector('[data-testid="role-badge"]');
  const cueCountEl = document.querySelector('[data-testid="cue-count-badge"]');
  const mirrorScopeEl = document.getElementById('mirror-scope-badge');
  const btnRehearsal = document.getElementById('btn-src-rehearsal');
  const btnLive = document.getElementById('btn-src-live');
  const noticeEl = document.getElementById('live-notice-banner');
  const noticeTextEl = document.getElementById('live-notice-text');
  const noticeZetarisEl = document.getElementById('btn-notice-zetaris');
  const modalEl = document.getElementById('sql-trace-modal');

  function updateLogCount() {
    if (cueCountEl && logEl) {
      cueCountEl.textContent = 'EVENTS: ' + logEl.children.length;
    }
  }

  function pushObservatoryEvent(tag, tone, msg) {
    if (!logEl) return;
    const ts = new Date().toISOString().slice(11, 19);
    const div = document.createElement('div');
    div.className = 'log-entry ' + (tone || 'info');
    div.textContent = '[' + ts + ' · ' + tag + '] ' + msg;
    logEl.prepend(div);
    while (logEl.children.length > 40) {
      logEl.removeChild(logEl.lastChild);
    }
    updateLogCount();
  }

  function getActiveSector() {
    const list = (obsData && Array.isArray(obsData.sectors)) ? obsData.sectors : [];
    return list.find((s) => s.id === activeSectorId) || list[0] || null;
  }

  function renderSectorCard(sec) {
    if (!sec) return;
    const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setT('sector-card-title', sec.label);
    setT('sec-recipients', sec.recipients);
    setT('sec-coverage', Number(sec.build_coverage_pct).toFixed(1) + '%');
    setT('sec-airspeed', Number(sec.airspeed_kts).toFixed(1) + ' kts');
    setT('sec-weather', sec.weather_summary);
    setT('sec-lineage', 'USL · Query in Place · ' + (sec.sources || []).join(' + ') + ' · ' + (sec.latency_ms || 38) + ' ms');

    const stEl = document.getElementById('sector-status-badge');
    if (stEl) {
      stEl.textContent = sec.status;
      stEl.classList.remove('is-storm', 'is-nominal');
      if (String(sec.status).includes('STORM')) stEl.classList.add('is-storm');
      else if (String(sec.status).includes('NOMINAL') || String(sec.status).includes('HUB')) stEl.classList.add('is-nominal');
    }

    document.querySelectorAll('#sector-chip-bar .sector-chip:not(.is-reset)').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.sector === sec.id);
    });
  }

  function syncSqlModal() {
    const sec = getActiveSector();
    if (!sec) return;
    const modeLabel = (obsData && obsData.mode === 'live') ? 'LIVE ZETARIS' : 'REHEARSAL PREVIEW';
    const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setT('sql-meta-sector', sec.label + ' (' + sec.region_code + ')');
    setT('sql-meta-mode', modeLabel);
    setT('sql-meta-persona', activeCrew.personaLabel || activeCrew.persona);
    setT('sql-meta-perf', (sec.latency_ms || 38) + ' ms · ' + (sec.row_count || 1) + ' rows');
    setT('sql-code-summary', sec.sql_summary || '');
    setT('sql-code-weather', sec.sql_weather || '');
    const zUrl = (obsData && obsData.zetaris_url) || 'http://localhost:3000';
    const openLink = document.getElementById('link-open-zetaris');
    if (openLink) openLink.href = zUrl;
    if (noticeZetarisEl) noticeZetarisEl.href = zUrl;
  }

  function selectSector(sectorId, { fromGlobe = false, silent = false } = {}) {
    activeSectorId = sectorId || 'global';
    const sec = getActiveSector();
    if (!sec) return;
    renderSectorCard(sec);
    syncSqlModal();
    if (typeof earth.flyToTarget === 'function') {
      earth.flyToTarget(sec.lat, sec.lon, sec.camera_range_m || 16800000, 1.0);
    }
    if (!silent) {
      const via = fromGlobe ? '3D Beacon' : 'Sector Focus';
      pushObservatoryEvent(
        'SECTOR',
        String(sec.status).includes('STORM') ? 'alarm' : 'bypass',
        via + ' -> ' + sec.label + ' (' + sec.region_code + ') · ' + sec.recipients + ' recipients · ' + Number(sec.build_coverage_pct).toFixed(1) + '% ready'
      );
    }
  }

  window.__obsSelectSector = selectSector;

  window.__obsOnCrewChange = function onCrewChange(crew) {
    activeCrew = crew;
    if (roleBadgeEl) roleBadgeEl.textContent = crew.personaLabel || crew.persona;
    if (mirrorScopeEl) mirrorScopeEl.textContent = crew.personaLabel || crew.persona;
    syncSqlModal();
    pushObservatoryEvent('GOV', 'info', 'Crew check-in: ' + crew.name + ' (' + crew.persona + ') · ' + crew.scope);
  };

  async function loadObservatory(source = 'auto', { initial = false } = {}) {
    activeSourceMode = source;
    try {
      const res = await fetch('/api/observatory?source=' + encodeURIComponent(source), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      obsData = data;

      const isLive = data.mode === 'live';
      if (btnRehearsal) btnRehearsal.classList.toggle('is-active', !isLive);
      if (btnLive) btnLive.classList.toggle('is-active', isLive);
      if (modeBadgeEl) {
        modeBadgeEl.textContent = isLive ? 'LIVE ZETARIS' : 'REHEARSAL';
        modeBadgeEl.classList.toggle('is-live-mode', isLive);
      }

      if (data.kpis) {
        const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
        setT('kpi-corridor', data.kpis.active_corridor);
        setT('kpi-airspeed', Number(data.kpis.sleigh_airspeed_kts).toFixed(1) + ' kts');
        setT('kpi-readiness', Number(data.kpis.global_readiness_pct).toFixed(1) + '%');
        setT('kpi-sources', data.kpis.sources_queried);
      }

      if (noticeEl && noticeTextEl) {
        if (source === 'live' && data.live_notice) {
          noticeTextEl.textContent = data.live_notice;
          noticeEl.hidden = false;
        } else {
          noticeEl.hidden = true;
        }
      }

      if (initial && Array.isArray(data.events) && logEl) {
        logEl.innerHTML = '';
        for (const ev of data.events) {
          const div = document.createElement('div');
          div.className = 'log-entry ' + (ev.tone || 'info');
          div.textContent = '[' + ev.ts + ' · ' + ev.tag + '] ' + ev.message;
          logEl.appendChild(div);
        }
        updateLogCount();
      } else if (!initial) {
        pushObservatoryEvent(
          isLive ? 'LIVE' : 'MODE',
          isLive ? 'bypass' : 'info',
          isLive
            ? 'Live Zetaris Unified Semantic Layer connected · ' + data.row_count + ' regions · ' + data.latency_ms + ' ms'
            : (data.live_notice || 'Switched to Rehearsal Preview · 4-source schema active')
        );
      }

      renderSectorCard(getActiveSector());
      syncSqlModal();
    } catch (err) {
      pushObservatoryEvent('WARN', 'hold', 'Observatory refresh notice: ' + String(err));
    }
  }

  // Bind sector chips
  document.querySelectorAll('#sector-chip-bar .sector-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSector(btn.dataset.sector || 'global');
    });
  });

  // Bind Rehearsal / Live Zetaris toggle & notice actions
  if (btnRehearsal) btnRehearsal.addEventListener('click', () => loadObservatory('rehearsal'));
  if (btnLive) btnLive.addEventListener('click', () => loadObservatory('live'));
  const btnNoticeRetry = document.getElementById('btn-notice-retry');
  const btnNoticeReh = document.getElementById('btn-notice-rehearsal');
  const btnNoticeClose = document.getElementById('btn-notice-close');
  if (btnNoticeRetry) btnNoticeRetry.addEventListener('click', () => loadObservatory('live'));
  if (btnNoticeReh) btnNoticeReh.addEventListener('click', () => loadObservatory('rehearsal'));
  if (btnNoticeClose && noticeEl) btnNoticeClose.addEventListener('click', () => { noticeEl.hidden = true; });

  // Bind Trace SQL modal
  function openSqlModal() {
    syncSqlModal();
    if (modalEl) modalEl.hidden = false;
  }
  function closeSqlModal() {
    if (modalEl) modalEl.hidden = true;
  }
  const btnTraceTop = document.getElementById('btn-trace-sql');
  const btnTraceSec = document.getElementById('btn-sector-trace-sql');
  const btnSqlClose = document.getElementById('btn-sql-close');
  const btnCopySql = document.getElementById('btn-copy-sql');
  if (btnTraceTop) btnTraceTop.addEventListener('click', openSqlModal);
  if (btnTraceSec) btnTraceSec.addEventListener('click', openSqlModal);
  if (btnSqlClose) btnSqlClose.addEventListener('click', closeSqlModal);
  if (modalEl) {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) closeSqlModal();
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalEl && !modalEl.hidden) closeSqlModal();
  });
  if (btnCopySql) {
    btnCopySql.addEventListener('click', () => {
      const s1 = (document.getElementById('sql-code-summary') || {}).textContent || '';
      const s2 = (document.getElementById('sql-code-weather') || {}).textContent || '';
      const full = '-- 1. Unified Semantic Layer Regional Summary\n' + s1 + '\n\n-- 2. Live Kafka Weather Stream\n' + s2;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full).catch(() => {});
      }
      btnCopySql.textContent = 'Copied ✓';
      setTimeout(() => { btnCopySql.textContent = 'Copy SQL'; }, 1600);
    });
  }

  // Initial load + gentle periodic telemetry pulse
  if (roleBadgeEl) roleBadgeEl.textContent = activeCrew.personaLabel;
  loadObservatory('auto', { initial: true });
  const periodicFeed = [
    ['USL', 'info', 'Query Director heartbeat · north_pole_command_summary cache warm · 36 ms'],
    ['KAFKA', 'bypass', 'SANTA-01 telemetry frame received · 214.8 kts · ALT-B corridor green'],
    ['GOV', 'info', 'Unified Semantic Layer PII mask audit passed · 0 unmasked household rows'],
    ['ROUTE', 'info', 'S3/RustFS Parquet route_waypoints snapshot verified for North Atlantic'],
  ];
  let feedIdx = 0;
  setInterval(() => {
    if (document.hidden) return;
    const item = periodicFeed[feedIdx % periodicFeed.length];
    feedIdx += 1;
    pushObservatoryEvent(item[0], item[1], item[2]);
  }, 15000);
})();
