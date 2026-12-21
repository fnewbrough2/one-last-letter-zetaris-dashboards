/**
 * Brass Field Mirror & Observatory Crew Switcher
 * Uses the fresh North Pole Observatory portraits (./public/portraits/*.webp)
 * with Mrs. Claus as the default Observatory Desk lead and clickable check-ins
 * for Santa, Theo, Marcus, and Dana showing each persona's governed data scope.
 */

export const OBSERVATORY_CREW = [
  {
    id: 'mrs_claus',
    name: 'Mrs. Claus',
    shortName: 'Mrs. Claus',
    roleTitle: 'Observatory Desk · Operations Lead',
    persona: 'NP_MRS_CLAUS_OPS',
    personaLabel: 'MRS.CLAUS · PII MASKED',
    scope: 'Global Ops · Household PII masked (nice_score / notes)',
    eyeline: 'Monitoring Atlantic',
    portrait: './public/portraits/mrs_claus.webp',
    alt: 'Mrs. Claus at the North Pole Observatory Desk',
  },
  {
    id: 'santa',
    name: 'Santa Claus',
    shortName: 'Santa',
    roleTitle: 'Sleigh Commander · SANTA-01',
    persona: 'NP_SANTA_CLAUS',
    personaLabel: 'SANTA · GLOBAL UNMASKED',
    scope: 'Global Unmasked · Full Delivery & Reroute Authority',
    eyeline: 'ALT-B Approach',
    portrait: './public/portraits/santa.webp',
    alt: 'Santa Claus aboard SANTA-01',
  },
  {
    id: 'theo',
    name: 'Theo',
    shortName: 'Theo',
    roleTitle: 'Workshop Lead · Production ERP',
    persona: 'NP_WORKSHOP_OPS',
    personaLabel: 'THEO · WORKSHOP ERP',
    scope: 'PostgreSQL Workshop ERP ⋈ MySQL Regional Post',
    eyeline: '99.4% Built',
    portrait: './public/portraits/theo.webp',
    alt: 'Theo in the North Pole Toy Workshop',
  },
  {
    id: 'marcus',
    name: 'Marcus',
    shortName: 'Marcus',
    roleTitle: 'Governance & Privacy Lead',
    persona: 'NP_GOVERNANCE_AUDIT',
    personaLabel: 'MARCUS · PRIVACY LEDGER',
    scope: 'Unified Semantic Layer · Row/Column Masking & Audit',
    eyeline: 'PII Lock Active',
    portrait: './public/portraits/marcus.webp',
    alt: 'Marcus monitoring the Privacy Ledger',
  },
  {
    id: 'dana',
    name: 'Dana',
    shortName: 'Dana',
    roleTitle: 'Storm Meteorologist · Kafka Ops',
    persona: 'NP_STORM_OPS',
    personaLabel: 'DANA · KAFKA TELEMETRY',
    scope: 'Kafka Weather Alerts & Sleigh Telemetry Streams',
    eyeline: 'Sev-5 Tracked',
    portrait: './public/portraits/dana.webp',
    alt: 'Dana at the Storm Console',
  },
];

export function mountFieldMirror(container, { captionsEnabled = false, onCrewChange = null } = {}) {
  let activeCrewId = 'mrs_claus';
  let state = {
    speaker: null,
    mood: 'watch',
    captionText: '',
    captionSpeaker: '',
    clipId: null,
    paperVisible: false,
    paperText: '',
    holdShimmer: false,
    captionsEnabled: Boolean(captionsEnabled),
    role: 'NP_MRS_CLAUS_OPS',
    wavePhase: 0,
  };

  const pillsHtml = OBSERVATORY_CREW.map((c) => (
    `<button type="button" class="crew-pill${c.id === activeCrewId ? ' is-active' : ''}" data-crew="${c.id}">${c.shortName}</button>`
  )).join('');

  container.innerHTML = `
    <div class="mirror-stage obs-crew-stage" data-testid="field-mirror-stage">
      <div class="crew-pill-row" role="tablist" aria-label="Observatory Crew Check-In">${pillsHtml}</div>
      <article class="obs-crew-card" data-persona="mrs_claus" data-speaking="false" data-shimmer="false">
        <div class="obs-crew-portrait-wrap">
          <img src="./public/portraits/mrs_claus.webp" alt="Mrs. Claus at the North Pole Observatory Desk" class="obs-crew-img" data-role="crew-img" />
          <div class="mirror-shimmer" aria-hidden="true"></div>
          <div class="speaking-ring"></div>
          <span class="eyeline-pill" data-role="crew-eyeline" style="display:none">Monitoring Atlantic</span>
        </div>
        <div class="obs-crew-meta">
          <div class="obs-crew-head">
            <span class="obs-crew-name" data-role="crew-name">Mrs. Claus</span>
            <span class="obs-crew-persona" data-role="crew-persona">NP_MRS_CLAUS_OPS</span>
          </div>
          <div class="obs-crew-role" data-role="crew-role">Observatory Desk · Operations Lead</div>
          <div class="obs-crew-scope" data-role="crew-scope">Global Ops · Household PII masked (nice_score / notes)</div>
          <div class="waveform obs-crew-wave" data-role="crew-wave">
            <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
          </div>
        </div>
      </article>
      <div class="paper-bulletin" data-testid="paper-bulletin" data-visible="false">
        <div class="paper-header">TELETYPE WEATHER BULLETIN · KAFKA SEV-5</div>
        <div class="paper-body" data-role="paper-body">Awaiting bulletin…</div>
      </div>
      <div class="live-caption-bar" data-testid="live-caption-bar" data-enabled="${state.captionsEnabled}" data-empty="true">
        <span class="caption-speaker" data-role="caption-speaker"></span>
        <span class="caption-text" data-role="caption-text"></span>
      </div>
    </div>
  `;

  const cardEl = container.querySelector('.obs-crew-card');
  const imgEl = container.querySelector('[data-role="crew-img"]');
  const nameEl = container.querySelector('[data-role="crew-name"]');
  const personaEl = container.querySelector('[data-role="crew-persona"]');
  const roleEl = container.querySelector('[data-role="crew-role"]');
  const scopeEl = container.querySelector('[data-role="crew-scope"]');
  const eyelineEl = container.querySelector('[data-role="crew-eyeline"]');
  const waveBars = Array.from(container.querySelectorAll('[data-role="crew-wave"] span'));
  const paperEl = container.querySelector('[data-testid="paper-bulletin"]');
  const paperBodyEl = container.querySelector('[data-role="paper-body"]');
  const captionBarEl = container.querySelector('[data-testid="live-caption-bar"]');
  const captionSpeakerEl = container.querySelector('[data-role="caption-speaker"]');
  const captionTextEl = container.querySelector('[data-role="caption-text"]');
  const pillBtns = Array.from(container.querySelectorAll('.crew-pill'));

  function getCrew(id) {
    return OBSERVATORY_CREW.find((c) => c.id === id) || OBSERVATORY_CREW[0];
  }

  function selectCrew(id, { silent = false } = {}) {
    const crew = getCrew(id);
    activeCrewId = crew.id;
    state.role = crew.persona;
    if (cardEl) cardEl.dataset.persona = crew.id;
    if (imgEl) {
      imgEl.src = crew.portrait;
      imgEl.alt = crew.alt;
    }
    if (nameEl) nameEl.textContent = crew.name;
    if (personaEl) personaEl.textContent = crew.persona;
    if (roleEl) roleEl.textContent = crew.roleTitle;
    if (scopeEl) scopeEl.textContent = crew.scope;
    if (eyelineEl) eyelineEl.textContent = crew.eyeline;
    for (const btn of pillBtns) {
      btn.classList.toggle('is-active', btn.dataset.crew === crew.id);
    }
    if (!silent && typeof onCrewChange === 'function') {
      onCrewChange(crew);
    }
    return crew;
  }

  for (const btn of pillBtns) {
    btn.addEventListener('click', () => selectCrew(btn.dataset.crew));
  }

  function render() {
    if (cardEl) {
      cardEl.dataset.speaking = String(Boolean(state.speaker));
      cardEl.dataset.shimmer = String(Boolean(state.holdShimmer));
    }
    if (paperEl) paperEl.dataset.visible = String(Boolean(state.paperVisible));
    if (paperBodyEl && state.paperText) paperBodyEl.textContent = state.paperText;
    if (captionBarEl) {
      captionBarEl.dataset.enabled = String(Boolean(state.captionsEnabled));
      captionBarEl.dataset.empty = String(!state.captionText);
    }
    if (captionSpeakerEl) captionSpeakerEl.textContent = state.captionSpeaker ? state.captionSpeaker + ': ' : '';
    if (captionTextEl) captionTextEl.textContent = state.captionText || '';

    waveBars.forEach((bar, idx) => {
      const h = state.speaker
        ? 24 + Math.round(Math.abs(Math.sin(state.wavePhase + idx * 0.85)) * 72)
        : 16 + Math.round(Math.abs(Math.sin(idx * 1.15 + 0.4)) * 22);
      bar.style.height = h + '%';
    });
  }

  render();

  return {
    selectCrew,
    getActiveCrew: () => getCrew(activeCrewId),
    setSpeaker(speaker, { clipId = null } = {}) {
      state.speaker = speaker || null;
      state.clipId = clipId;
      render();
    },
    setMood(mood) {
      state.mood = mood || 'watch';
      state.holdShimmer = state.mood === 'hold';
      render();
    },
    setPaperBulletin(visible, text = '') {
      state.paperVisible = Boolean(visible);
      if (text) state.paperText = text;
      render();
    },
    setCaption(speaker, text) {
      state.captionSpeaker = speaker || '';
      state.captionText = text || '';
      render();
    },
    setCaptionsEnabled(enabled) {
      state.captionsEnabled = Boolean(enabled);
      render();
    },
    tick(dt = 0.016) {
      if (state.speaker) {
        state.wavePhase += (Number(dt) || 0.016) * 10;
        render();
      }
    },
    setWavePhase(phase) {
      state.wavePhase = Number(phase) || 0;
      render();
    },
    invalidateForRoleChange(role) {
      state.role = role || 'NP_MRS_CLAUS_OPS';
      state.speaker = null;
      state.captionText = '';
      state.captionSpeaker = '';
      state.paperVisible = false;
      state.holdShimmer = false;
      render();
    },
    getState: () => ({ ...state, activeCrew: getCrew(activeCrewId) }),
  };
}
