/**
 * Order 08 JS mirror of Order 02 pure deterministic state reducer (scenes 07-09).
 * ZERO timers, ZERO I/O, ZERO mutation of input state.
 * Every state transition is strictly driven by explicit event envelopes.
 */

export const REQUIRED_SCOPE = 'NORTH_ATLANTIC';
export const VALID_MODES = ['live', 'rehearsal', 'recorded'];

export function initialState({
  sessionId = 'session-08',
  mode = 'rehearsal',
  role = 'NP_SLEIGH_NAV_ELF',
} = {}) {
  return {
    sessionId,
    mode,
    role,
    phase: 'watch', // 'watch' | 'storm' | 'hold' | 'bypass'
    activeIncident: null,
    hazardSeverity: 0,
    hazardSectors: [],
    hazardSourceTime: null,
    hazardRetained: false,
    routeRequested: false,
    routeStatus: 'none',
    activeRouteId: null,
    routeWaypoints: [],
    waypointsLive: false,
    waypointsSource: null,
    bypassDrawn: false,
    textOnlyStatus: false,
    safetyClearance: false,
    deliveryMarked: false,
    alarmEmittedForIncident: null,
    holdCueEmittedForIncident: null,
    bypassCueEmittedForIncident: null,
    seenKeys: [],
    acceptedEventIds: [],
    rejectedEvents: [],
    lastReason: 'initialized',
    cancelledOutputs: { speech: false, routes: false, captions: false },
  };
}

function cloneState(s) {
  return JSON.parse(JSON.stringify(s));
}

export function reduce(state, event) {
  const next = cloneState(state);
  const cues = [];

  if (!event || typeof event !== 'object') {
    return { state: next, cues, decision: { accepted: false, reason: 'malformed_event' } };
  }

  // Role change / session reset invalidates all prior state & outputs immediately
  if (event.type === 'role_change' || event.type === 'session_reset') {
    const fresh = initialState({
      sessionId: event.sessionId || state.sessionId,
      mode: event.mode || state.mode,
      role: event.newRole || state.role,
    });
    fresh.lastReason = event.type === 'role_change' ? 'role_changed_invalidated' : 'session_reset';
    fresh.cancelledOutputs = { speech: true, routes: true, captions: true };
    return {
      state: fresh,
      cues: [],
      decision: { accepted: true, reason: fresh.lastReason, invalidated: true },
    };
  }

  // Mode isolation
  if (event.mode && event.mode !== state.mode) {
    next.rejectedEvents.push({ id: event.id || 'unknown', reason: 'mode_mismatch' });
    next.lastReason = 'mode_mismatch';
    return { state: next, cues, decision: { accepted: false, reason: 'mode_mismatch' } };
  }

  // Role isolation
  if (event.role && event.role !== state.role) {
    next.rejectedEvents.push({ id: event.id || 'unknown', reason: 'role_mismatch' });
    next.lastReason = 'role_mismatch';
    return { state: next, cues, decision: { accepted: false, reason: 'role_mismatch' } };
  }

  // Scope guard
  if (event.scope && event.scope !== REQUIRED_SCOPE) {
    next.rejectedEvents.push({ id: event.id || 'unknown', reason: 'out_of_scope' });
    next.lastReason = 'out_of_scope';
    return { state: next, cues, decision: { accepted: false, reason: 'out_of_scope' } };
  }

  // Duplicate suppression per (session, mode, role, incident, event_id)
  const key = [state.sessionId, state.mode, state.role, event.incident || '', event.id || ''].join('|');
  if (event.id && next.seenKeys.includes(key)) {
    next.rejectedEvents.push({ id: event.id, reason: 'duplicate_suppressed' });
    next.lastReason = 'duplicate_suppressed';
    return { state: next, cues, decision: { accepted: false, reason: 'duplicate_suppressed' } };
  }

  // Weather event (Scene 07)
  if (event.type === 'weather') {
    if (event.status !== 'ok' || event.freshness !== 'fresh') {
      next.rejectedEvents.push({ id: event.id || 'wx', reason: event.freshness || 'not_fresh' });
      next.lastReason = 'weather_not_fresh';
      return { state: next, cues, decision: { accepted: false, reason: 'weather_not_fresh' } };
    }
    const sev = Number(event.payload?.severity || 0);
    next.seenKeys.push(key);
    next.acceptedEventIds.push(event.id);
    if (sev >= 5) {
      next.phase = 'storm';
      next.activeIncident = event.incident;
      next.hazardSeverity = sev;
      next.hazardSectors = Array.isArray(event.payload?.sectors) ? [...event.payload.sectors] : [];
      next.hazardSourceTime = event.sourceTime || null;
      next.hazardRetained = true;
      next.routeRequested = true;
      next.routeStatus = 'requested';
      next.lastReason = 'storm_escalated_sev5';
      if (next.alarmEmittedForIncident !== event.incident) {
        next.alarmEmittedForIncident = event.incident;
        cues.push('alarm');
      }
      return { state: next, cues, decision: { accepted: true, reason: 'storm_escalated_sev5' } };
    }
    next.lastReason = 'weather_below_threshold';
    return { state: next, cues, decision: { accepted: true, reason: 'weather_below_threshold' } };
  }

  // Route result event (Scenes 08-09)
  if (event.type === 'route_result') {
    if (!next.activeIncident) {
      next.rejectedEvents.push({ id: event.id || 'rt', reason: 'no_active_incident' });
      next.lastReason = 'no_active_incident';
      return { state: next, cues, decision: { accepted: false, reason: 'no_active_incident' } };
    }

    const emitHold = (reason) => {
      next.phase = 'hold';
      next.hazardRetained = true;
      next.bypassDrawn = false;
      next.activeRouteId = null;
      next.routeWaypoints = [];
      next.waypointsLive = false;
      next.routeStatus = reason;
      next.lastReason = reason;
      if (next.holdCueEmittedForIncident !== next.activeIncident) {
        next.holdCueEmittedForIncident = next.activeIncident;
        cues.push('knock');
      }
      return { state: next, cues, decision: { accepted: false, reason } };
    };

    if (event.incident !== next.activeIncident) {
      next.rejectedEvents.push({ id: event.id || 'rt', reason: 'incident_mismatch' });
      return emitHold('incident_mismatch');
    }
    if (event.status !== 'ok' || event.freshness !== 'fresh') {
      next.rejectedEvents.push({ id: event.id || 'rt', reason: event.reason || 'route_pending_or_stale' });
      return emitHold(event.reason || 'route_pending_or_stale');
    }
    if (event.payload?.conflict) {
      next.rejectedEvents.push({ id: event.id || 'rt', reason: 'conflicting_route' });
      return emitHold('conflicting_route');
    }
    if (!event.payload?.hasGeometry) {
      next.seenKeys.push(key);
      next.acceptedEventIds.push(event.id);
      next.textOnlyStatus = true;
      return emitHold('missing_geometry_text_only');
    }

    // Matching, fresh, non-conflicting route with geometry -> bypass!
    next.seenKeys.push(key);
    next.acceptedEventIds.push(event.id);
    next.phase = 'bypass';
    next.hazardRetained = true; // Hazard remains honestly visible
    next.routeStatus = 'confirmed';
    next.activeRouteId = event.payload.routeId || 'ALT-B';
    const rawWps = Array.isArray(event.payload.routeWaypoints) ? event.payload.routeWaypoints : [];
    const validWps = rawWps.filter((w) => w && Number.isFinite(Number(w.lat)) && Number.isFinite(Number(w.lon)));
    next.routeWaypoints = validWps;
    next.waypointsLive = Boolean(event.payload.waypointsLive && validWps.length >= 2);
    next.waypointsSource = event.payload.waypointsSource || null;
    next.bypassDrawn = true;
    next.textOnlyStatus = false;
    next.safetyClearance = false; // Never invented
    next.deliveryMarked = false;  // Never marked on detour
    next.lastReason = 'matching_bypass_confirmed';
    if (next.bypassCueEmittedForIncident !== next.activeIncident) {
      next.bypassCueEmittedForIncident = next.activeIncident;
      cues.push('route');
    }
    return { state: next, cues, decision: { accepted: true, reason: 'matching_bypass_confirmed' } };
  }

  return { state: next, cues, decision: { accepted: false, reason: 'unknown_event_type' } };
}
