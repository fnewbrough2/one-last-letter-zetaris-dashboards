/**
 * Order 07 — 3-Bus Web Audio Engine (speech, effects, music)
 * Wired strictly to pure reducer cue IDs: "alarm", "knock", "route".
 * - Separate gain buses: speech, effects, music -> master
 * - Automatic -8 dB music ducking whenever speech plays
 * - Mute, replay, duplicate/stale suppression
 * - Third station note (880 Hz delivery chime) strictly excluded from delivery bus
 */

export class RadioAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buses = { speech: null, effects: null, music: null };
    this.muted = false;
    this.speechActive = false;
    this.bedNodes = [];
    this.activeSpeechEl = null;
    this.emittedKeys = new Set();
    this.cueLog = [];
    this.baseMusicGain = 0.24;
    this.duckedMusicGain = 0.095; // ~ -8 dB
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.ctx.destination);

    this.buses.speech = this.ctx.createGain();
    this.buses.speech.gain.value = 1.0;
    this.buses.speech.connect(this.master);

    this.buses.effects = this.ctx.createGain();
    this.buses.effects.gain.value = 0.72;
    this.buses.effects.connect(this.master);

    this.buses.music = this.ctx.createGain();
    this.buses.music.gain.value = this.baseMusicGain;
    this.buses.music.connect(this.master);

    return this.ctx;
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
    if (this.activeSpeechEl) {
      this.activeSpeechEl.muted = this.muted;
    }
    this.cueLog.push({ type: 'mute', muted: this.muted, at: Date.now() });
  }

  setDucking(active) {
    this.speechActive = Boolean(active);
    if (this.buses.music && this.ctx) {
      const target = this.speechActive ? this.duckedMusicGain : this.baseMusicGain;
      this.buses.music.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  stopBed() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const node of this.bedNodes) {
      try {
        if (node.gain) node.gain.setTargetAtTime(0, now, 0.15);
        if (node.osc) node.osc.stop(now + 0.5);
      } catch {}
    }
    this.bedNodes = [];
  }

  stopSpeech() {
    if (this.activeSpeechEl) {
      try {
        this.activeSpeechEl.pause();
        this.activeSpeechEl.currentTime = 0;
      } catch {}
      this.activeSpeechEl = null;
    }
    this.setDucking(false);
  }

  reset(reason = 'reset') {
    this.stopSpeech();
    this.stopBed();
    this.emittedKeys.clear();
    this.cueLog.push({ type: 'reset', reason, at: Date.now() });
  }

  startUnresolvedStrings() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stopBed();
    const now = ctx.currentTime;
    // Low unresolved minor-second / tritone cello cluster (D2 + Ab2 + F3)
    const freqs = [73.42, 103.83, 174.61];
    freqs.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = hz;
      filter.type = 'lowpass';
      filter.frequency.value = 340 + idx * 90;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.11 / (idx + 1), now + 1.2);
      osc.connect(filter).connect(gain).connect(this.buses.music);
      osc.start(now);
      this.bedNodes.push({ osc, gain });
    });
  }

  triggerCue(cueId, { dedupeKey = null, stale = false } = {}) {
    if (stale) {
      this.cueLog.push({ type: 'suppressed', cueId, reason: 'stale', at: Date.now() });
      return false;
    }
    if (dedupeKey && this.emittedKeys.has(dedupeKey)) {
      this.cueLog.push({ type: 'suppressed', cueId, reason: 'duplicate', dedupeKey, at: Date.now() });
      return false;
    }
    if (dedupeKey) this.emittedKeys.add(dedupeKey);
    this.cueLog.push({ type: 'cue', cueId, dedupeKey, at: Date.now() });

    const ctx = this.ensureContext();
    if (!ctx) return true;
    const now = ctx.currentTime + 0.02;

    if (cueId === 'alarm') {
      // Two-strike resonant brass warning (220 Hz -> 311 Hz, twice)
      const strikes = [
        { t: 0.0, hz: 220 },
        { t: 0.34, hz: 311.13 },
        { t: 0.78, hz: 220 },
        { t: 1.12, hz: 311.13 },
      ];
      for (const s of strikes) {
        [1, 2.0, 3.01].forEach((mult, j) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const lp = ctx.createBiquadFilter();
          osc.type = j === 0 ? 'sawtooth' : 'triangle';
          osc.frequency.value = s.hz * mult;
          lp.type = 'lowpass';
          lp.frequency.value = 1400;
          gain.gain.setValueAtTime(0.0001, now + s.t);
          gain.gain.linearRampToValueAtTime(0.18 / (j + 1), now + s.t + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0005, now + s.t + 0.42);
          osc.connect(lp).connect(gain).connect(this.buses.effects);
          osc.start(now + s.t);
          osc.stop(now + s.t + 0.46);
        });
      }
      this.startUnresolvedStrings();
      return true;
    }

    if (cueId === 'knock') {
      // Drop score to near-silence + two subtle warm brass knocks
      this.stopBed();
      [0.0, 0.32].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(145, now + offset);
        osc.frequency.exponentialRampToValueAtTime(72, now + offset + 0.09);
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.linearRampToValueAtTime(0.28, now + offset + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.14);
        osc.connect(gain).connect(this.buses.effects);
        osc.start(now + offset);
        osc.stop(now + offset + 0.16);
      });
      return true;
    }

    if (cueId === 'route') {
      // First two station notes ONLY (587, 740 — third delivery note 880 excluded!) + rising harp
      this.stopBed();
      const notes = [293.66, 369.99, 440.0, 587.33, 739.99, 1174.66];
      notes.forEach((hz, i) => {
        const t = now + i * 0.14;
        [1, 2.0].forEach((mult, j) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = hz * mult;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.16 / (j + 1), t + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0005, t + 1.15);
          osc.connect(gain).connect(this.buses.music);
          osc.start(t);
          osc.stop(t + 1.25);
        });
      });
      return true;
    }

    return false;
  }

  playSpeech(url, onEnded = null) {
    this.stopSpeech();
    const audio = new Audio(url);
    audio.muted = this.muted;
    this.activeSpeechEl = audio;
    this.setDucking(true);
    audio.addEventListener('ended', () => {
      if (this.activeSpeechEl === audio) {
        this.activeSpeechEl = null;
        this.setDucking(false);
      }
      if (onEnded) onEnded();
    });
    void audio.play().catch(() => {
      this.setDucking(false);
    });
    this.cueLog.push({ type: 'speech', url, at: Date.now() });
    return audio;
  }
}
