/**
 * Order 06 — Brass Field Mirror & Observatory Desk Component
 * Stages Helena (Mrs. Claus) at the observatory desk and Megan (Navigation)
 * in the circular brass field mirror beside the 3D Earth (never overlapping the globe).
 * Features:
 * - Speaker task badge, eyeline/listening state, animated speaking ring & waveform
 * - Motivated paper storm bulletin fluttering onto the brass rail on Event 01
 * - Delayed-response ("hold") static/shimmer indicator on the brass mirror
 * - Toggleable live captions bar (cleanly hidden during soft-subtitle MP4 capture)
 * - Synchronous role-change invalidation clearing old lines & subtitles before next frame
 */

export function mountFieldMirror(container, { captionsEnabled = true } = {}) {
  let state = {
    speaker: null,       // 'helena' | 'megan' | null
    mood: 'watch',       // 'watch' | 'storm' | 'hold' | 'bypass'
    captionText: '',
    captionSpeaker: '',
    clipId: null,
    paperVisible: false,
    paperText: '',
    holdShimmer: false,
    captionsEnabled: Boolean(captionsEnabled),
    role: 'NP_SLEIGH_NAV_ELF',
    wavePhase: 0,
  };

  container.innerHTML = `
    <div class="mirror-stage" data-testid="field-mirror-stage">
      <div class="mirror-grid">
        <!-- Helena · Mrs. Claus (Observatory Desk) -->
        <article class="persona-card helena-card" data-persona="helena" data-speaking="false">
          <div class="brass-frame square-frame">
            <img src="./public/art/helena_desk.jpg" alt="Helena as Mrs. Claus at the observatory desk" class="persona-img" />
            <div class="speaking-ring"></div>
            <span class="eyeline-pill" data-role="helena-eyeline">Monitoring Atlantic</span>
          </div>
          <div class="persona-meta">
            <div class="persona-name">Helena · Mrs. Claus</div>
            <div class="persona-task" data-role="helena-task">Observatory Desk · Studio Close-Mic</div>
            <div class="waveform" data-role="helena-wave">
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
        </article>

        <!-- Megan Donovan · Navigation (Brass Field Mirror) -->
        <article class="persona-card megan-card" data-persona="megan" data-speaking="false" data-shimmer="false">
          <div class="brass-frame circle-frame">
            <img src="./public/art/megan_mirror.jpg" alt="Megan Donovan in the brass field mirror" class="persona-img" />
            <div class="mirror-shimmer" aria-hidden="true"></div>
            <div class="speaking-ring"></div>
            <span class="eyeline-pill" data-role="megan-eyeline">Standing By</span>
          </div>
          <div class="persona-meta">
            <div class="persona-name">Megan · Navigation</div>
            <div class="persona-task" data-role="megan-task">Field Mirror · Remote Radio EQ</div>
            <div class="waveform" data-role="megan-wave">
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
        </article>
      </div>

      <!-- Motivated Paper Storm Bulletin on the Brass Rail (never covers the globe!) -->
      <div class="paper-bulletin" data-testid="paper-bulletin" data-visible="false">
        <div class="paper-pin"></div>
        <div class="paper-header">TELETYPE WEATHER BULLETIN · KAFKA SEV-5</div>
        <div class="paper-body" data-role="paper-body">Awaiting bulletin…</div>
      </div>

      <!-- Toggleable Live Captions Bar (disabled during ?capture=1 so MP4 uses soft subtitles) -->
      <div class="live-caption-bar" data-testid="live-caption-bar" data-enabled="${state.captionsEnabled}" data-empty="true">
        <span class="caption-speaker" data-role="caption-speaker"></span>
        <span class="caption-text" data-role="caption-text"></span>
      </div>
    </div>
  `;

  const helenaCard = container.querySelector('.helena-card');
  const meganCard = container.querySelector('.megan-card');
  const helenaEyeline = container.querySelector('[data-role="helena-eyeline"]');
  const meganEyeline = container.querySelector('[data-role="megan-eyeline"]');
  const helenaTask = container.querySelector('[data-role="helena-task"]');
  const meganTask = container.querySelector('[data-role="megan-task"]');
  const helenaBars = Array.from(container.querySelectorAll('[data-role="helena-wave"] span'));
  const meganBars = Array.from(container.querySelectorAll('[data-role="megan-wave"] span'));
  const paperEl = container.querySelector('[data-testid="paper-bulletin"]');
  const paperBody = container.querySelector('[data-role="paper-body"]');
  const captionBar = container.querySelector('[data-testid="live-caption-bar"]');
  const captionSpeaker = container.querySelector('[data-role="caption-speaker"]');
  const captionText = container.querySelector('[data-role="caption-text"]');

  function render() {
    helenaCard.dataset.speaking = String(state.speaker === 'helena');
    meganCard.dataset.speaking = String(state.speaker === 'megan');
    meganCard.dataset.shimmer = String(state.holdShimmer);

    if (state.speaker === 'megan') {
      helenaEyeline.textContent = 'Listening → Mirror';
      meganEyeline.textContent = 'Transmitting · Radio';
    } else if (state.speaker === 'helena') {
      helenaEyeline.textContent = state.mood === 'bypass' ? 'Directing → Globe' : 'On Air · Close Mic';
      meganEyeline.textContent = state.mood === 'hold' ? 'Re-checking Feed…' : 'Listening ← Desk';
    } else if (state.mood === 'hold') {
      helenaEyeline.textContent = 'Holding · Key Poised';
      meganEyeline.textContent = 'Delayed · Pending Feed';
    } else if (state.mood === 'bypass') {
      helenaEyeline.textContent = 'Tracing Northern Line';
      meganEyeline.textContent = 'ALT-B Authorized';
    } else if (state.mood === 'storm') {
      helenaEyeline.textContent = 'Alert · North Atlantic';
      meganEyeline.textContent = 'Catching Bulletin';
    } else {
      helenaEyeline.textContent = 'Monitoring Atlantic';
      meganEyeline.textContent = 'Standing By';
    }

    helenaTask.textContent =
      state.mood === 'bypass'
        ? 'Observatory Desk · Northern Line Active'
        : state.mood === 'hold'
          ? 'Observatory Desk · Holding on Hazard'
          : 'Observatory Desk · Studio Close-Mic';

    meganTask.textContent =
      state.mood === 'hold'
        ? 'Field Mirror · Awaiting Verified Route'
        : `Field Mirror · ${state.role}`;

    paperEl.dataset.visible = String(state.paperVisible);
    paperBody.textContent = state.paperText || 'No active bulletin.';

    captionBar.dataset.enabled = String(state.captionsEnabled);
    const hasCaption = Boolean(state.captionText);
    captionBar.dataset.empty = String(!hasCaption);
    captionSpeaker.textContent = hasCaption ? `${state.captionSpeaker}: ` : '';
    captionText.textContent = state.captionText;
  }

  function updateWaveform(tSec) {
    state.wavePhase = tSec;
    const hActive = state.speaker === 'helena';
    const mActive = state.speaker === 'megan';
    helenaBars.forEach((bar, i) => {
      const h = hActive ? 22 + Math.abs(Math.sin(tSec * 7.5 + i * 0.9)) * 74 : 12;
      bar.style.height = `${Math.round(h)}%`;
    });
    meganBars.forEach((bar, i) => {
      const h = mActive ? 22 + Math.abs(Math.sin(tSec * 8.2 + i * 1.1)) * 74 : state.holdShimmer ? 18 + Math.abs(Math.sin(tSec * 3.0 + i)) * 18 : 12;
      bar.style.height = `${Math.round(h)}%`;
    });
  }

  render();
  updateWaveform(0);

  return {
    setMood(mood) {
      state.mood = mood;
      state.holdShimmer = mood === 'hold';
      render();
    },
    setPaperBulletin(visible, text = '') {
      state.paperVisible = Boolean(visible);
      state.paperText = text;
      render();
    },
    setSpeech({ speaker, captionSpeaker: cs, text, clipId = null }) {
      state.speaker = speaker;
      state.captionSpeaker = cs || '';
      state.captionText = text || '';
      state.clipId = clipId;
      render();
    },
    clearSpeech() {
      state.speaker = null;
      state.captionSpeaker = '';
      state.captionText = '';
      state.clipId = null;
      render();
    },
    setCaptionsEnabled(flag) {
      state.captionsEnabled = Boolean(flag);
      render();
    },
    /** Synchronous invalidation before next animation frame on role change */
    invalidateOnRoleChange(newRole) {
      state.role = newRole;
      state.speaker = null;
      state.captionSpeaker = '';
      state.captionText = '';
      state.clipId = null;
      state.paperVisible = false;
      state.paperText = '';
      state.holdShimmer = false;
      state.mood = 'watch';
      render();
      updateWaveform(0);
    },
    tick(tSec) {
      updateWaveform(tSec);
    },
    getState() {
      return { ...state };
    },
  };
}
