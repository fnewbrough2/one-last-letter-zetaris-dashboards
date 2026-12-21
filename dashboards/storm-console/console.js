/* North Pole Observatory · Antique-Brass Flight-Deck Binnacle Renderer
 * Live Kafka Weather Telemetry + Deterministic 24fps Cinema Capture Hook
 */
(function () {
  "use strict";

  const BASE_OFFSET = 482910;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Deterministic pseudo-random generator for stars, snow motes, and anti-banding micro-grain
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Evaluate deterministic 6.0-second North Atlantic storm telemetry curve
  function evaluateTelemetry(tSec) {
    const t = clamp(Number(tSec) || 0, 0, 6.0);
    const wake = smoothstep(0.0, 0.85, t);
    const surge = smoothstep(1.0, 3.85, t);
    const peakOvershoot = Math.exp(-Math.pow(t - 3.62, 2) / 0.13) * 6.4;
    const gustTremble =
      (Math.sin(t * 17.3) * 1.15 + Math.sin(t * 29.1) * 0.65 + Math.cos(t * 11.7) * 0.55) *
      smoothstep(1.2, 2.5, t);

    const windKts = clamp(27.8 + surge * 30.8 + peakOvershoot + gustTremble, 18.0, 74.0);
    const pressureHpa = 1004.2 - surge * 56.0 + Math.sin(t * 4.5) * 0.35 * surge;
    const pressureRate = -1.8 - surge * 16.6;

    let visM = clamp(4200.0 - Math.pow(surge, 0.82) * 3950.0, 250.0, 4200.0);
    if (t >= 3.9) visM = 250.0;

    const icingTempC = -4.0 - surge * 20.0;
    const icingIndex = 0.14 + surge * 0.81;

    let liftMarginPct = clamp(92.0 - surge * 74.0 + Math.sin(t * 9.0) * 1.2 * surge, 16.0, 95.0);
    if (t >= 4.2) liftMarginPct = 18.0 + Math.sin(t * 8.2) * 0.8;

    const bankDeg =
      Math.sin(t * 2.7) * 1.8 * (1 - surge) +
      (Math.sin(t * 3.4) * 12.6 + Math.sin(t * 7.8) * 4.0) * surge;
    const pitchDeg =
      Math.cos(t * 2.1) * 0.9 * (1 - surge) +
      (Math.sin(t * 4.1 + 0.6) * 5.2 + Math.cos(t * 8.9) * 1.5) * surge;

    let sev = 2;
    let sevLabel = "MODERATE";
    if (windKts >= 54) {
      sev = 5;
      sevLabel = "CRITICAL";
    } else if (windKts >= 45) {
      sev = 4;
      sevLabel = "SEVERE";
    } else if (windKts >= 34) {
      sev = 3;
      sevLabel = "ELEVATED";
    }

    const offset = BASE_OFFSET + Math.floor(t * 56.3 + Math.pow(surge, 1.5) * 38);
    const evtRate = Math.floor(420 + surge * 1420 + Math.abs(Math.sin(t * 6.5)) * 110);
    const latencyMs = Math.floor(128 + surge * 16 + Math.sin(t * 5.0) * 4);

    function sectorState(idx, delay) {
      const sProg = smoothstep(1.1 + delay, 3.6 + delay * 0.5, t);
      const sWind =
        26.5 + idx * 1.4 + sProg * (31.5 + idx * 0.7) + Math.sin(t * (9 + idx * 3)) * 0.8 * sProg;
      const sHpa = 1004.0 - sProg * (54.8 + idx * 1.1);
      const sSev = sProg > 0.72 ? 5 : sProg > 0.45 ? 4 : sProg > 0.2 ? 3 : 2;
      return {
        sector_id: "NA-041" + (2 + idx),
        wind_kts: sWind,
        pressure_hpa: sHpa,
        severity: sSev,
        status: sSev === 5 ? "SEV 5" : sSev >= 4 ? "ALERT" : "WATCH",
      };
    }

    return {
      t,
      wake,
      surge,
      offset,
      evtRate,
      latencyMs,
      windKts,
      sev,
      sevLabel,
      pressureHpa,
      pressureRate,
      visM,
      icingTempC,
      icingIndex,
      icingLabel: icingIndex > 0.72 ? "SEVERE" : icingIndex > 0.42 ? "MODERATE" : "TRACE",
      liftMarginPct,
      bankDeg,
      pitchDeg,
      sectors: [sectorState(0, 0.0), sectorState(1, 0.25), sectorState(2, 0.48)],
    };
  }

  // ==================== SHARED BRASS & GLASS DRAWING HELPERS ====================
  function drawBrassBezel(ctx, cx, cy, outerR, innerR, screwsCount) {
    // Deep drop shadow behind brass rim
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR + 3, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.fill();

    // Outer antique brass metallic ring (multi-stop)
    const rimGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
    rimGrad.addColorStop(0.0, "#f9dfab");
    rimGrad.addColorStop(0.18, "#c7944e");
    rimGrad.addColorStop(0.45, "#6b431d");
    rimGrad.addColorStop(0.72, "#dfb874");
    rimGrad.addColorStop(0.88, "#8c5c2a");
    rimGrad.addColorStop(1.0, "#f5d494");

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Chamfered dark groove
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 4, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(38, 22, 8, 0.72)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner bevel highlight
    const bevelGrad = ctx.createLinearGradient(cx + innerR, cy + innerR, cx - innerR, cy - innerR);
    bevelGrad.addColorStop(0, "#fae2af");
    bevelGrad.addColorStop(0.5, "#6a431d");
    bevelGrad.addColorStop(1, "#cfa05b");

    ctx.beginPath();
    ctx.arc(cx, cy, innerR + 4, 0, Math.PI * 2);
    ctx.fillStyle = bevelGrad;
    ctx.fill();

    // Dark recessed dial face
    const faceGrad = ctx.createRadialGradient(cx, cy - innerR * 0.25, innerR * 0.08, cx, cy, innerR);
    faceGrad.addColorStop(0, "#122140");
    faceGrad.addColorStop(0.58, "#081226");
    faceGrad.addColorStop(1, "#030711");

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad;
    ctx.fill();

    // Optional recessed brass screws around outer bezel
    if (screwsCount > 0) {
      const screwR = (outerR + innerR + 4) * 0.5;
      for (let i = 0; i < screwsCount; i++) {
        const a = (i / screwsCount) * Math.PI * 2 + Math.PI / screwsCount;
        const sx = cx + Math.cos(a) * screwR;
        const sy = cy + Math.sin(a) * screwR;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = "#523214";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx, sy, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = "#e6bf7c";
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx - 2, sy - 1.2);
        ctx.lineTo(sx + 2, sy + 1.2);
        ctx.strokeStyle = "#4d2e12";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawGlassSpecular(ctx, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Curved upper crystal glass sheen
    const sheen = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.42, r * 0.05, cx, cy - r * 0.15, r * 0.95);
    sheen.addColorStop(0.0, "rgba(255, 245, 224, 0.18)");
    sheen.addColorStop(0.38, "rgba(210, 232, 255, 0.06)");
    sheen.addColorStop(0.65, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Subtle rim inner shadow
    const rimShade = ctx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
    rimShade.addColorStop(0, "rgba(0,0,0,0)");
    rimShade.addColorStop(1, "rgba(0,0,0,0.52)");
    ctx.fillStyle = rimShade;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  function drawBrassNeedle(ctx, cx, cy, angle, length, tailLen, colorTop, colorBot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Drop shadow
    ctx.save();
    ctx.translate(3, 5);
    ctx.beginPath();
    ctx.moveTo(-tailLen, 0);
    ctx.lineTo(0, -5.5);
    ctx.lineTo(length, 0);
    ctx.lineTo(0, 5.5);
    ctx.closePath();
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fill();
    ctx.restore();

    // Counterweight ring on tail
    ctx.beginPath();
    ctx.arc(-tailLen * 0.65, 0, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = "#c9954c";
    ctx.fill();
    ctx.strokeStyle = "#fae0a8";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Needle blade (two-facet 3D look)
    ctx.beginPath();
    ctx.moveTo(-tailLen * 0.5, 0);
    ctx.lineTo(0, -5.2);
    ctx.lineTo(length, 0);
    ctx.closePath();
    ctx.fillStyle = colorTop;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-tailLen * 0.5, 0);
    ctx.lineTo(0, 5.2);
    ctx.lineTo(length, 0);
    ctx.closePath();
    ctx.fillStyle = colorBot;
    ctx.fill();

    // Brass center jewel cap
    const capGrad = ctx.createRadialGradient(-3, -3, 1, 0, 0, 11);
    capGrad.addColorStop(0, "#fff2cf");
    capGrad.addColorStop(0.45, "#cf9a4f");
    capGrad.addColorStop(1, "#5c3917");
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = capGrad;
    ctx.fill();
    ctx.strokeStyle = "#3c220b";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  // ==================== 1. AMBIENT OBSERVATORY SKY + ANTI-BANDING GRAIN ====================
  const ambientCanvas = document.getElementById("ambient-canvas");
  const ambientCtx = ambientCanvas.getContext("2d");
  const rng = mulberry32(20261224);

  const stars = Array.from({ length: 130 }, () => ({
    x: rng() * 1920,
    y: rng() * 1080,
    r: 0.6 + rng() * 1.6,
    phase: rng() * Math.PI * 2,
    speed: 1.5 + rng() * 2.5,
  }));

  const motes = Array.from({ length: 58 }, () => ({
    x: rng() * 1920,
    y: rng() * 1080,
    r: 1.0 + rng() * 2.2,
    vx: 8 + rng() * 18,
    vy: 12 + rng() * 24,
    gold: rng() > 0.42,
  }));

  // Pre-bake subtle 256x256 micro-grain tile to eliminate any H.264 gradient banding
  const grainTile = document.createElement("canvas");
  grainTile.width = 256;
  grainTile.height = 256;
  const gCtx = grainTile.getContext("2d");
  const gImg = gCtx.createImageData(256, 256);
  for (let i = 0; i < gImg.data.length; i += 4) {
    const v = Math.floor(rng() * 255);
    gImg.data[i] = v;
    gImg.data[i + 1] = v;
    gImg.data[i + 2] = v;
    gImg.data[i + 3] = 7; // subtle ~2.7% perceptual dither
  }
  gCtx.putImageData(gImg, 0, 0);
  const grainPattern = ambientCtx.createPattern(grainTile, "repeat");

  function renderAmbient(t) {
    const ctx = ambientCtx;
    ctx.clearRect(0, 0, 1920, 1080);

    // Subtle shifting Aurora Borealis curtains in upper Observatory sky
    ctx.save();
    for (let i = 0; i < 2; i++) {
      const gx = i === 0 ? 280 + Math.sin(t * 0.5) * 40 : 1640 + Math.cos(t * 0.45) * 40;
      const ag = ctx.createRadialGradient(gx, 40, 20, gx, 140, 440);
      ag.addColorStop(0, "rgba(38, 196, 178, 0.16)");
      ag.addColorStop(0.5, "rgba(22, 118, 152, 0.08)");
      ag.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = ag;
      ctx.fillRect(0, 0, 1920, 480);
    }
    ctx.restore();

    // Twinkling stars
    for (const s of stars) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = "rgba(245, 238, 220, " + alpha.toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting golden candle/frost motes
    for (const m of motes) {
      const x = (m.x + t * m.vx) % 1920;
      const y = (m.y + t * m.vy) % 1080;
      ctx.fillStyle = m.gold ? "rgba(249, 212, 142, 0.32)" : "rgba(180, 232, 255, 0.28)";
      ctx.beginPath();
      ctx.arc(x, y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Anti-banding micro-grain overlay
    if (grainPattern) {
      ctx.fillStyle = grainPattern;
      ctx.fillRect(0, 0, 1920, 1080);
    }
  }

  // ==================== 2. ZETARIS OPTICAL CONDUIT TUBES ====================
  const tubeLeftCtx = document.getElementById("tube-left").getContext("2d");
  const tubeRightCtx = document.getElementById("tube-right").getContext("2d");

  function renderOpticalTube(ctx, t, surge, mode) {
    const w = 118;
    const h = 44;
    ctx.clearRect(0, 0, w, h);

    const cy = h / 2;
    const tubeH = 18;
    const speed = 1.2 + surge * 2.2;

    // Brass end collars
    const collarGrad = ctx.createLinearGradient(0, cy - 15, 0, cy + 15);
    collarGrad.addColorStop(0, "#fae0a8");
    collarGrad.addColorStop(0.5, "#8b5a28");
    collarGrad.addColorStop(1, "#e5bc78");
    ctx.fillStyle = collarGrad;
    ctx.fillRect(0, cy - 14, 12, 28);
    ctx.fillRect(w - 12, cy - 14, 12, 28);

    // Dark recessed glass channel
    ctx.fillStyle = "#040a18";
    ctx.fillRect(12, cy - tubeH / 2, w - 24, tubeH);

    // Outer glass tube brass rails
    ctx.strokeStyle = "rgba(223, 186, 122, 0.72)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(12, cy - tubeH / 2);
    ctx.lineTo(w - 12, cy - tubeH / 2);
    ctx.moveTo(12, cy + tubeH / 2);
    ctx.lineTo(w - 12, cy + tubeH / 2);
    ctx.stroke();

    // Subtle directional chevrons inside glass
    ctx.strokeStyle = mode === "left" ? "rgba(72, 229, 255, 0.24)" : "rgba(247, 193, 122, 0.26)";
    ctx.lineWidth = 1.4;
    for (let x = 26; x < w - 22; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x - 4, cy - 4);
      ctx.lineTo(x + 2, cy);
      ctx.lineTo(x - 4, cy + 4);
      ctx.stroke();
    }

    // Animated luminous data packets streaming left -> right
    const packetCount = 5;
    for (let i = 0; i < packetCount; i++) {
      const phase = ((t * speed * 0.65 + i / packetCount) % 1.0);
      const px = 16 + phase * (w - 32);
      const isCrit = mode === "right" && surge > 0.62 && i % 2 === 0;
      const coreColor =
        mode === "left"
          ? i % 2 === 0
            ? "#5ceeff"
            : "#fae0a8"
          : isCrit
          ? "#ff5468"
          : "#fae0a8";
      const glowColor =
        mode === "left"
          ? i % 2 === 0
            ? "rgba(72, 229, 255, 0.85)"
            : "rgba(247, 193, 122, 0.85)"
          : isCrit
          ? "rgba(255, 59, 78, 0.92)"
          : "rgba(247, 193, 122, 0.88)";

      // Comet trail
      const trail = ctx.createLinearGradient(px - 24, cy, px + 6, cy);
      trail.addColorStop(0, "rgba(0,0,0,0)");
      trail.addColorStop(1, glowColor);
      ctx.fillStyle = trail;
      ctx.fillRect(Math.max(12, px - 24), cy - 4, Math.min(26, px - 12), 8);

      // Glowing core capsule
      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 10;
      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.roundRect(px - 5, cy - 4.2, 11, 8.4, 4);
      ctx.fill();
      ctx.restore();
    }

    // Glass specular highlight line
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.fillRect(14, cy - tubeH / 2 + 2, w - 28, 2.5);
  }

  // ==================== 3. HERO DUAL-RING STORM SEVERITY & WIND-VECTOR RADAR COMPASS ====================
  const heroCanvas = document.getElementById("hero-compass-canvas");
  const heroCtx = heroCanvas.getContext("2d");

  function renderHeroCompass(s) {
    const ctx = heroCtx;
    const W = 636;
    const H = 636;
    const cx = W / 2;
    const cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    // 1. Sculpted Antique-Brass Outer Binnacle Housing
    drawBrassBezel(ctx, cx, cy, 310, 274, 12);

    // Subtle crimson aura glow behind outer bezel when SEV 5 hits
    if (s.sev >= 4) {
      const alertAlpha = s.sev === 5 ? 0.32 + 0.14 * Math.sin(s.t * 8.5) : 0.14;
      const aura = ctx.createRadialGradient(cx, cy, 240, cx, cy, 316);
      aura.addColorStop(0, "rgba(255, 45, 70, 0)");
      aura.addColorStop(0.75, "rgba(255, 45, 70, " + alertAlpha.toFixed(3) + ")");
      aura.addColorStop(1, "rgba(255, 45, 70, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, 316, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scale angle geometry: 270-degree sweep from 135 deg (0 kts) to 405 deg (80 kts)
    const startA = (135 * Math.PI) / 180;
    const endA = (405 * Math.PI) / 180;
    const spanA = endA - startA;

    // 2. Outer Ring: STORM SEVERITY Arc (SEV 1 -> SEV 5)
    const outerArcR = 258;
    const sevZones = [
      { from: 0.0, to: 0.2, color: "#2ee6a6", label: "SEV 1" },
      { from: 0.2, to: 0.4, color: "#48d8d0", label: "SEV 2" },
      { from: 0.4, to: 0.6, color: "#f5c451", label: "SEV 3" },
      { from: 0.6, to: 0.78, color: "#ff8838", label: "SEV 4" },
      { from: 0.78, to: 1.0, color: "#ff334b", label: "SEV 5" },
    ];

    for (let i = 0; i < sevZones.length; i++) {
      const z = sevZones[i];
      const a0 = startA + z.from * spanA;
      const a1 = startA + z.to * spanA;
      const active = s.sev >= i + 1;
      ctx.beginPath();
      ctx.arc(cx, cy, outerArcR, a0 + 0.015, a1 - 0.015);
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = active ? 0.92 : 0.28;
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.globalAlpha = 1.0;

      // Label along outer severity ring
      const midA = (a0 + a1) * 0.5;
      const lx = cx + Math.cos(midA) * (outerArcR - 18);
      const ly = cy + Math.sin(midA) * (outerArcR - 18);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(midA + Math.PI / 2);
      ctx.font = "800 10.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = active ? "#fae0a8" : "rgba(198, 171, 129, 0.55)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(z.label, 0, 0);
      ctx.restore();
    }

    // 3. Inner Brass Separator Ring & Crosswind Gusts Scale (0 -> 80 KTS)
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(223, 186, 122, 0.58)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (let kts = 0; kts <= 80; kts += 2) {
      const frac = kts / 80;
      const a = startA + frac * spanA;
      const isMajor = kts % 10 === 0;
      const isMid = kts % 5 === 0;
      const rOut = 222;
      const rIn = isMajor ? 204 : isMid ? 211 : 215;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.strokeStyle = kts >= 55 ? "#ff6b7a" : isMajor ? "#fae0a8" : "rgba(223, 186, 122, 0.52)";
      ctx.lineWidth = isMajor ? 2.4 : 1.1;
      ctx.stroke();

      if (isMajor) {
        const tx = cx + Math.cos(a) * 185;
        const ty = cy + Math.sin(a) * 185;
        ctx.font = "700 17px Georgia, serif";
        ctx.fillStyle = kts >= 60 ? "#ff8592" : "#f7dfb0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(kts), tx, ty);
      }
    }

    // 4. Inner Glass North Atlantic Wind-Vector Radar & Cyclone Isobars (r = 160)
    const radarR = 160;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.clip();

    // Deep cobalt radar glass backdrop
    const rBg = ctx.createRadialGradient(cx, cy, 8, cx, cy, radarR);
    rBg.addColorStop(0, s.sev >= 5 ? "#260d1f" : "#0e2246");
    rBg.addColorStop(0.62, "#07142b");
    rBg.addColorStop(1, "#030916");
    ctx.fillStyle = rBg;
    ctx.fillRect(cx - radarR, cy - radarR, radarR * 2, radarR * 2);

    // Concentric range rings & crosshairs
    ctx.strokeStyle = "rgba(110, 195, 255, 0.16)";
    ctx.lineWidth = 1;
    for (const rr of [42, 84, 126]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - radarR, cy);
    ctx.lineTo(cx + radarR, cy);
    ctx.moveTo(cx, cy - radarR);
    ctx.lineTo(cx, cy + radarR);
    ctx.stroke();

    // Swirling North Atlantic Cyclone Isobar Spirals (intensifying with surge)
    const stormCenterX = cx + 10;
    const stormCenterY = cy + 6;
    const spiralArms = 4;
    const spin = s.t * (1.2 + s.surge * 1.4);
    for (let arm = 0; arm < spiralArms; arm++) {
      ctx.beginPath();
      const baseAngle = (arm * Math.PI * 2) / spiralArms - spin;
      for (let step = 0; step <= 42; step++) {
        const u = step / 42;
        const rad = 12 + u * (54 + s.surge * 76);
        const theta = baseAngle + u * 3.1;
        const px = stormCenterX + Math.cos(theta) * rad;
        const py = stormCenterY + Math.sin(theta) * rad;
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle =
        s.surge > 0.55
          ? "rgba(255, 76, 98, " + (0.18 + s.surge * 0.34).toFixed(3) + ")"
          : "rgba(247, 193, 122, " + (0.16 + s.surge * 0.22).toFixed(3) + ")";
      ctx.lineWidth = 2.0 + s.surge * 1.6;
      ctx.stroke();
    }

    // Pulsing Cyclone Eyewall Glow
    const eyeR = 14 + s.surge * 20 + Math.sin(s.t * 7.5) * 3;
    const eyeGrad = ctx.createRadialGradient(stormCenterX, stormCenterY, 2, stormCenterX, stormCenterY, eyeR * 2.2);
    eyeGrad.addColorStop(0, "rgba(255, 220, 170, 0.25)");
    eyeGrad.addColorStop(0.4, s.sev >= 5 ? "rgba(255, 52, 74, 0.52)" : "rgba(245, 182, 66, 0.35)");
    eyeGrad.addColorStop(1, "rgba(255, 52, 74, 0)");
    ctx.fillStyle = eyeGrad;
    ctx.beginPath();
    ctx.arc(stormCenterX, stormCenterY, eyeR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Rotating Radar Sweep Beam
    const sweepAngle = (s.t * 1.55 - Math.PI / 2) % (Math.PI * 2);
    for (let k = 0; k < 22; k++) {
      const a0 = sweepAngle - k * 0.032;
      const a1 = sweepAngle - (k + 1) * 0.032;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radarR, a1, a0);
      ctx.closePath();
      const alpha = (1 - k / 22) * 0.20;
      ctx.fillStyle = s.sev >= 5 ? "rgba(255, 80, 100, " + alpha.toFixed(3) + ")" : "rgba(72, 229, 255, " + alpha.toFixed(3) + ")";
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * radarR, cy + Math.sin(sweepAngle) * radarR);
    ctx.strokeStyle = s.sev >= 5 ? "rgba(255, 130, 145, 0.85)" : "rgba(130, 240, 255, 0.85)";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // North Atlantic Sector Nodes (NA-0412, NA-0413, NA-0414) + Wind-Barb Vectors
    const sectorCoords = [
      { id: "NA-0412", x: cx - 64, y: cy - 36, sec: s.sectors[0] },
      { id: "NA-0413", x: cx + 8, y: cy + 54, sec: s.sectors[1] },
      { id: "NA-0414", x: cx + 72, y: cy - 22, sec: s.sectors[2] },
    ];
    for (const sc of sectorCoords) {
      const isCrit = sc.sec.severity >= 5;
      const pulse = 5 + Math.sin(s.t * 8 + sc.x) * 2.2;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, pulse + 4, 0, Math.PI * 2);
      ctx.fillStyle = isCrit ? "rgba(255, 59, 78, 0.28)" : "rgba(245, 182, 66, 0.22)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(sc.x, sc.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = isCrit ? "#ff4d61" : "#f5c451";
      ctx.fill();

      // Wind barb arrow
      const barbA = -0.55 + Math.sin(s.t * 4 + sc.x) * 0.12;
      const bx = sc.x + Math.cos(barbA) * 20;
      const by = sc.y + Math.sin(barbA) * 20;
      ctx.beginPath();
      ctx.moveTo(sc.x, sc.y);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = "#fae0a8";
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Label
      ctx.font = "800 10.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = isCrit ? "#ffd1d7" : "#fae0a8";
      ctx.textAlign = "center";
      ctx.fillText(sc.id, sc.x, sc.y + 18);
    }

    ctx.restore();

    // Inner brass ring around radar face
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.strokeStyle = "#d9b06c";
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Bottom Engraved Plaque inside lower open arc ("KNOTS · NORTH ATLANTIC")
    ctx.font = "700 11.5px Georgia, serif";
    ctx.fillStyle = "#e6c589";
    ctx.textAlign = "center";
    ctx.fillText("CROSSWIND KTS", cx, cy + 186);
    ctx.font = "700 9.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#9fb3d4";
    ctx.fillText("NORTH ATLANTIC", cx, cy + 201);

    // 5. Hero Counterweighted Crimson-and-Gold Brass Needle
    const windFrac = clamp(s.windKts / 80, 0, 1);
    const needleAngle = startA + windFrac * spanA;
    drawBrassNeedle(ctx, cx, cy, needleAngle, 214, 46, "#ff5c6c", "#b81428");

    // 6. Curved Crystal-Glass Specular Highlight
    drawGlassSpecular(ctx, cx, cy, 273);
  }

  // ==================== 4. VERTICAL ANTIQUE LIQUID-MERCURY BAROMETER ====================
  const baroCanvas = document.getElementById("barometer-canvas");
  const baroCtx = baroCanvas.getContext("2d");

  function renderBarometer(s) {
    const ctx = baroCtx;
    const W = 148;
    const H = 596;
    ctx.clearRect(0, 0, W, H);

    const cx = W / 2;
    const topY = 26;
    const botY = 516;
    const bulbY = 550;

    // Engraved dark brass backplate
    const plateGrad = ctx.createLinearGradient(16, 0, W - 16, 0);
    plateGrad.addColorStop(0, "#1c140e");
    plateGrad.addColorStop(0.5, "#10182a");
    plateGrad.addColorStop(1, "#1c140e");
    ctx.fillStyle = plateGrad;
    ctx.beginPath();
    ctx.roundRect(14, 10, W - 28, H - 18, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(214, 170, 104, 0.56)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Scale: 1020 hPa (top) -> 935 hPa (bottom)
    const minHpa = 935;
    const maxHpa = 1020;
    const hpaToY = (hpa) => {
      const f = clamp((maxHpa - hpa) / (maxHpa - minHpa), 0, 1);
      return lerp(topY + 12, botY - 12, f);
    };

    // Crimson storm zone band below 970 hPa
    const y970 = hpaToY(970);
    ctx.fillStyle = "rgba(255, 52, 74, 0.16)";
    ctx.fillRect(20, y970, W - 40, botY - y970 - 4);

    // Graduation ticks & numerals on left & right of mercury tube
    for (let hpa = 940; hpa <= 1020; hpa += 5) {
      const y = hpaToY(hpa);
      const isMajor = hpa % 10 === 0;
      const isStorm = hpa <= 970;
      ctx.strokeStyle = isStorm ? "#ff6b7a" : isMajor ? "#fae0a8" : "rgba(214, 170, 104, 0.45)";
      ctx.lineWidth = isMajor ? 1.8 : 1;

      // Left tick
      ctx.beginPath();
      ctx.moveTo(cx - 18, y);
      ctx.lineTo(cx - (isMajor ? 32 : 25), y);
      ctx.stroke();

      // Right tick
      ctx.beginPath();
      ctx.moveTo(cx + 18, y);
      ctx.lineTo(cx + (isMajor ? 32 : 25), y);
      ctx.stroke();

      if (hpa % 20 === 0 || hpa === 950) {
        ctx.font = "700 11px 'JetBrains Mono', monospace";
        ctx.fillStyle = isStorm ? "#ff8c98" : "#f3d59c";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(String(hpa), cx - 35, y);
      }
    }

    // Recessed Glass Tube Channel
    ctx.fillStyle = "#040812";
    ctx.beginPath();
    ctx.roundRect(cx - 11, topY, 22, bulbY - topY, 11);
    ctx.fill();
    ctx.strokeStyle = "rgba(223, 186, 122, 0.65)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Luminous Liquid Mercury Column
    const curY = hpaToY(s.pressureHpa);
    const isDrop = s.pressureHpa < 975;
    const mercGrad = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
    if (isDrop) {
      mercGrad.addColorStop(0, "#8f1022");
      mercGrad.addColorStop(0.35, "#ff5c6e");
      mercGrad.addColorStop(0.65, "#ffc2c9");
      mercGrad.addColorStop(1, "#a81428");
    } else {
      mercGrad.addColorStop(0, "#5e4622");
      mercGrad.addColorStop(0.35, "#f7c17a");
      mercGrad.addColorStop(0.65, "#fff2cf");
      mercGrad.addColorStop(1, "#8c612a");
    }

    ctx.save();
    ctx.shadowColor = isDrop ? "rgba(255, 59, 78, 0.72)" : "rgba(247, 193, 122, 0.62)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = mercGrad;
    ctx.beginPath();
    ctx.roundRect(cx - 7.5, curY, 15, bulbY - curY, 6);
    ctx.fill();

    // Meniscus bright cap
    ctx.beginPath();
    ctx.ellipse(cx, curY + 2, 7.2, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.restore();

    // Glass specular vertical highlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.fillRect(cx - 6, topY + 6, 3, botY - topY - 10);

    // Brass Reservoir Bulb at Base
    const bulbGrad = ctx.createRadialGradient(cx - 6, bulbY - 6, 2, cx, bulbY, 22);
    bulbGrad.addColorStop(0, "#fff0c4");
    bulbGrad.addColorStop(0.45, "#cf9a4f");
    bulbGrad.addColorStop(1, "#4e2e11");
    ctx.beginPath();
    ctx.arc(cx, bulbY, 21, 0, Math.PI * 2);
    ctx.fillStyle = bulbGrad;
    ctx.fill();
    ctx.strokeStyle = "#fae0a8";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Current pressure pointer triangle on right of tube
    ctx.beginPath();
    ctx.moveTo(cx + 15, curY);
    ctx.lineTo(cx + 26, curY - 5);
    ctx.lineTo(cx + 26, curY + 5);
    ctx.closePath();
    ctx.fillStyle = isDrop ? "#ff5c6e" : "#fae0a8";
    ctx.fill();
  }

  // ==================== 5. SLEIGH-RUNNER ICING & FREEZING LEVEL DIAL ====================
  const icingCanvas = document.getElementById("icing-canvas");
  const icingCtx = icingCanvas.getContext("2d");

  function renderIcingDial(s) {
    const ctx = icingCtx;
    const W = 264;
    const H = 264;
    const cx = W / 2;
    const cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    drawBrassBezel(ctx, cx, cy, 126, 108, 6);

    const startA = (135 * Math.PI) / 180;
    const endA = (405 * Math.PI) / 180;
    const spanA = endA - startA;

    // Color arcs: TRACE (emerald) -> MODERATE (frost blue) -> SEVERE (icy crimson-white)
    const zones = [
      { f0: 0, f1: 0.35, c: "#2ee6a6" },
      { f0: 0.35, f1: 0.70, c: "#58d5ff" },
      { f0: 0.70, f1: 1.0, c: "#ff4f64" },
    ];
    for (const z of zones) {
      ctx.beginPath();
      ctx.arc(cx, cy, 92, startA + z.f0 * spanA, startA + z.f1 * spanA);
      ctx.strokeStyle = z.c;
      ctx.lineWidth = 8;
      ctx.stroke();
    }

    // Ticks & labels (-0C to -30C)
    for (let i = 0; i <= 30; i += 2) {
      const a = startA + (i / 30) * spanA;
      const maj = i % 10 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (maj ? 76 : 82), cy + Math.sin(a) * (maj ? 76 : 82));
      ctx.lineTo(cx + Math.cos(a) * 87, cy + Math.sin(a) * 87);
      ctx.strokeStyle = maj ? "#fae0a8" : "rgba(214, 170, 104, 0.5)";
      ctx.lineWidth = maj ? 2 : 1;
      ctx.stroke();
      if (maj) {
        ctx.font = "700 12px 'JetBrains Mono', monospace";
        ctx.fillStyle = i >= 20 ? "#9fe9ff" : "#f3d59c";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("-" + i + "°", cx + Math.cos(a) * 61, cy + Math.sin(a) * 61);
      }
    }

    // Crystalline Frost-Blue Ice Rim creeping inward as icing escalates!
    const frostDepth = 14 + s.icingIndex * 34;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 107, 0, Math.PI * 2);
    ctx.clip();
    const frostGrad = ctx.createRadialGradient(cx, cy, 107 - frostDepth, cx, cy, 108);
    frostGrad.addColorStop(0, "rgba(140, 228, 255, 0)");
    frostGrad.addColorStop(0.65, "rgba(140, 228, 255, " + (0.12 + s.icingIndex * 0.28).toFixed(3) + ")");
    frostGrad.addColorStop(1, "rgba(215, 246, 255, " + (0.25 + s.icingIndex * 0.48).toFixed(3) + ")");
    ctx.fillStyle = frostGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle crystalline snowflake barbs around rim when icing > 0.4
    if (s.icingIndex > 0.35) {
      ctx.strokeStyle = "rgba(210, 246, 255, " + ((s.icingIndex - 0.3) * 0.7).toFixed(3) + ")";
      ctx.lineWidth = 1.2;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const r0 = 106;
        const r1 = 106 - (8 + s.icingIndex * 18);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.font = "700 10px Georgia, serif";
    ctx.fillStyle = "#9fe9ff";
    ctx.textAlign = "center";
    ctx.fillText("SLEIGH RUNNER", cx, cy + 54);
    ctx.fillText("ICING INDEX", cx, cy + 67);

    const needleA = startA + clamp(-s.icingTempC / 30, 0, 1) * spanA;
    drawBrassNeedle(ctx, cx, cy, needleA, 82, 20, "#9be8ff", "#2c89b8");
    drawGlassSpecular(ctx, cx, cy, 108);
  }

  // ==================== 6. NORTH ATLANTIC VISIBILITY CEILING GAUGE ====================
  const visCanvas = document.getElementById("vis-canvas");
  const visCtx = visCanvas.getContext("2d");

  function renderVisDial(s) {
    const ctx = visCtx;
    const W = 264;
    const H = 264;
    const cx = W / 2;
    const cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    drawBrassBezel(ctx, cx, cy, 126, 108, 6);

    const startA = (135 * Math.PI) / 180;
    const endA = (405 * Math.PI) / 180;
    const spanA = endA - startA;

    // 5000m (right, emerald) -> 250m (left, crimson)
    const zones = [
      { f0: 0.0, f1: 0.22, c: "#ff3b4e" }, // 0..1100m crimson
      { f0: 0.22, f1: 0.55, c: "#f5b642" }, // 1100..2750m amber
      { f0: 0.55, f1: 1.0, c: "#2ee6a6" }, // 2750..5000m emerald
    ];
    for (const z of zones) {
      ctx.beginPath();
      ctx.arc(cx, cy, 92, startA + z.f0 * spanA, startA + z.f1 * spanA);
      ctx.strokeStyle = z.c;
      ctx.lineWidth = 8;
      ctx.stroke();
    }

    const labels = [
      { v: 0, txt: "0" },
      { v: 1000, txt: "1k" },
      { v: 2000, txt: "2k" },
      { v: 3000, txt: "3k" },
      { v: 4000, txt: "4k" },
      { v: 5000, txt: "5k" },
    ];
    for (let v = 0; v <= 5000; v += 250) {
      const a = startA + (v / 5000) * spanA;
      const maj = v % 1000 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (maj ? 76 : 82), cy + Math.sin(a) * (maj ? 76 : 82));
      ctx.lineTo(cx + Math.cos(a) * 87, cy + Math.sin(a) * 87);
      ctx.strokeStyle = v <= 1000 ? "#ff6b7a" : maj ? "#fae0a8" : "rgba(214, 170, 104, 0.5)";
      ctx.lineWidth = maj ? 2 : 1;
      ctx.stroke();
    }
    for (const lb of labels) {
      const a = startA + (lb.v / 5000) * spanA;
      ctx.font = "700 12px 'JetBrains Mono', monospace";
      ctx.fillStyle = lb.v <= 1000 ? "#ff8592" : "#f3d59c";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lb.txt, cx + Math.cos(a) * 61, cy + Math.sin(a) * 61);
    }

    ctx.font = "700 10px Georgia, serif";
    ctx.fillStyle = "#e6c589";
    ctx.textAlign = "center";
    ctx.fillText("CEILING", cx, cy + 54);
    ctx.fillText("METERS", cx, cy + 67);

    const needleA = startA + clamp(s.visM / 5000, 0, 1) * spanA;
    drawBrassNeedle(ctx, cx, cy, needleA, 82, 20, "#ff6878", "#b31628");
    drawGlassSpecular(ctx, cx, cy, 108);
  }

  // ==================== 7. GYROSCOPIC SLEIGH ATTITUDE HORIZON ====================
  const gyroCanvas = document.getElementById("gyro-canvas");
  const gyroCtx = gyroCanvas.getContext("2d");

  function renderGyro(s) {
    const ctx = gyroCtx;
    const W = 212;
    const H = 212;
    const cx = W / 2;
    const cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    drawBrassBezel(ctx, cx, cy, 101, 86, 4);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 85, 0, Math.PI * 2);
    ctx.clip();

    // Rotate & shift sky/earth by bank & pitch
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-s.bankDeg * Math.PI) / 180);
    const pitchPx = s.pitchDeg * 3.4;

    // Cobalt observatory sky
    const skyGrad = ctx.createLinearGradient(0, -120 + pitchPx, 0, pitchPx);
    skyGrad.addColorStop(0, "#0b2556");
    skyGrad.addColorStop(1, "#1c4a82");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-130, -130 + pitchPx, 260, 130);

    // Warm dark-gold earth/horizon below
    const earthGrad = ctx.createLinearGradient(0, pitchPx, 0, 120 + pitchPx);
    earthGrad.addColorStop(0, "#5c3b1c");
    earthGrad.addColorStop(1, "#1f130a");
    ctx.fillStyle = earthGrad;
    ctx.fillRect(-130, pitchPx, 260, 140);

    // Horizon gold line
    ctx.strokeStyle = "#fae0a8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-120, pitchPx);
    ctx.lineTo(120, pitchPx);
    ctx.stroke();

    // Pitch ladder bars
    ctx.strokeStyle = "rgba(250, 224, 168, 0.75)";
    ctx.lineWidth = 1.3;
    for (const deg of [-10, -5, 5, 10]) {
      const y = pitchPx - deg * 3.4;
      const half = Math.abs(deg) === 10 ? 22 : 12;
      ctx.beginPath();
      ctx.moveTo(-half, y);
      ctx.lineTo(half, y);
      ctx.stroke();
    }
    ctx.restore();

    // Bank angle arc & ticks at top
    ctx.strokeStyle = "rgba(250, 224, 168, 0.75)";
    ctx.lineWidth = 1.4;
    for (const b of [-30, -20, -10, 0, 10, 20, 30]) {
      const a = ((-90 + b) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 74, cy + Math.sin(a) * 74);
      ctx.lineTo(cx + Math.cos(a) * 82, cy + Math.sin(a) * 82);
      ctx.stroke();
    }

    // Bank pointer triangle
    const bankA = ((-90 - s.bankDeg) * Math.PI) / 180;
    ctx.fillStyle = Math.abs(s.bankDeg) > 10 ? "#ff5c6e" : "#fae0a8";
    ctx.beginPath();
    ctx.arc(cx + Math.cos(bankA) * 69, cy + Math.sin(bankA) * 69, 4, 0, Math.PI * 2);
    ctx.fill();

    // Fixed Brass Sleigh-Runner Wing Reticle in Center
    ctx.strokeStyle = "#fae0a8";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 38, cy);
    ctx.lineTo(cx - 12, cy);
    ctx.lineTo(cx - 12, cy + 7);
    ctx.moveTo(cx + 38, cy);
    ctx.lineTo(cx + 12, cy);
    ctx.lineTo(cx + 12, cy + 7);
    ctx.stroke();

    ctx.fillStyle = "#ff5c6e";
    ctx.beginPath();
    ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    drawGlassSpecular(ctx, cx, cy, 86);
  }

  // ==================== 8. SLEIGH LIFT MARGIN GAUGE (+100% -> 0%) ====================
  const liftCanvas = document.getElementById("lift-canvas");
  const liftCtx = liftCanvas.getContext("2d");

  function renderLiftDial(s) {
    const ctx = liftCtx;
    const W = 212;
    const H = 212;
    const cx = W / 2;
    const cy = H / 2;
    ctx.clearRect(0, 0, W, H);

    drawBrassBezel(ctx, cx, cy, 101, 86, 4);

    const startA = (135 * Math.PI) / 180;
    const endA = (405 * Math.PI) / 180;
    const spanA = endA - startA;

    const zones = [
      { f0: 0.0, f1: 0.30, c: "#ff3b4e" },
      { f0: 0.30, f1: 0.62, c: "#f5b642" },
      { f0: 0.62, f1: 1.0, c: "#2ee6a6" },
    ];
    for (const z of zones) {
      ctx.beginPath();
      ctx.arc(cx, cy, 73, startA + z.f0 * spanA, startA + z.f1 * spanA);
      ctx.strokeStyle = z.c;
      ctx.lineWidth = 7;
      ctx.stroke();
    }

    for (let p = 0; p <= 100; p += 10) {
      const a = startA + (p / 100) * spanA;
      const maj = p % 20 === 0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (maj ? 59 : 64), cy + Math.sin(a) * (maj ? 59 : 64));
      ctx.lineTo(cx + Math.cos(a) * 69, cy + Math.sin(a) * 69);
      ctx.strokeStyle = p <= 20 ? "#ff6b7a" : "#fae0a8";
      ctx.lineWidth = maj ? 1.8 : 1;
      ctx.stroke();
      if (maj) {
        ctx.font = "700 10.5px 'JetBrains Mono', monospace";
        ctx.fillStyle = p <= 20 ? "#ff8592" : "#f3d59c";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(p), cx + Math.cos(a) * 47, cy + Math.sin(a) * 47);
      }
    }

    ctx.font = "700 9.5px Georgia, serif";
    ctx.fillStyle = "#e6c589";
    ctx.textAlign = "center";
    ctx.fillText("SLEIGH LIFT %", cx, cy + 46);

    const needleA = startA + clamp(s.liftMarginPct / 100, 0, 1) * spanA;
    drawBrassNeedle(ctx, cx, cy, needleA, 65, 16, "#fae0a8", "#b37a32");
    drawGlassSpecular(ctx, cx, cy, 86);
  }

  // ==================== 9. LIVE KAFKA TELEMETRY OSCILLOSCOPE ====================
  const oscCanvas = document.getElementById("osc-canvas");
  const oscCtx = oscCanvas.getContext("2d");

  function renderOscilloscope(s) {
    const ctx = oscCtx;
    const W = oscCanvas.width;
    const H = oscCanvas.height;
    ctx.clearRect(0, 0, W, H);

    // Subtle phosphor grid
    ctx.strokeStyle = "rgba(72, 229, 255, 0.11)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 35) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // SEV 5 Threshold dashed crimson line
    const threshY = 44;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "rgba(255, 59, 78, 0.52)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, threshY);
    ctx.lineTo(W, threshY);
    ctx.stroke();
    ctx.restore();

    ctx.font = "700 9.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = "rgba(255, 130, 145, 0.85)";
    ctx.fillText("SEV-5 THRESHOLD (54 KTS)", 8, threshY - 5);

    // Trace 1: Kafka Ingest Burst Energy (Cyan)
    ctx.save();
    ctx.beginPath();
    const samples = 115;
    for (let i = 0; i <= samples; i++) {
      const x = (i / samples) * W;
      const sampleT = s.t - (1 - i / samples) * 2.6;
      const subSurge = smoothstep(1.0, 3.8, Math.max(0, sampleT));
      const spike =
        Math.sin(sampleT * 19.0) * (10 + subSurge * 22) +
        Math.cos(sampleT * 37.0) * (5 + subSurge * 14) +
        Math.sin(sampleT * 7.5) * 8;
      const y = clamp(H * 0.72 - subSurge * 28 - spike * 0.55, 18, H - 14);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "rgba(72, 229, 255, 0.78)";
    ctx.lineWidth = 1.8;
    ctx.shadowColor = "rgba(72, 229, 255, 0.65)";
    ctx.shadowBlur = 7;
    ctx.stroke();
    ctx.restore();

    // Trace 2: Live Crosswind Gust Velocity Waveform (Gold -> Crimson)
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const x = (i / samples) * W;
      const sampleT = Math.max(0, s.t - (1 - i / samples) * 2.6);
      const sub = evaluateTelemetry(sampleT);
      const y = clamp(H - 18 - ((sub.windKts - 15) / 62) * (H - 36), 14, H - 12);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const isCrit = s.sev >= 5;
    ctx.strokeStyle = isCrit ? "#ff5266" : "#f7c17a";
    ctx.lineWidth = 2.6;
    ctx.shadowColor = isCrit ? "rgba(255, 59, 78, 0.85)" : "rgba(247, 193, 122, 0.75)";
    ctx.shadowBlur = 10;
    ctx.stroke();

    // Glowing live playhead dot on right edge
    const endY = clamp(H - 18 - ((s.windKts - 15) / 62) * (H - 36), 14, H - 12);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(W - 4, endY, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Legend top-right
    ctx.font = "700 9.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#f7c17a";
    ctx.textAlign = "right";
    ctx.fillText("● WIND GUSTS", W - 98, 15);
    ctx.fillStyle = "#48e5ff";
    ctx.fillText("● KAFKA BURST", W - 8, 15);
    ctx.textAlign = "left";
  }

  // ==================== 10. DOM & SVG CAPILLARY UPDATES ====================
  const els = {
    alertWash: document.getElementById("storm-alert-wash"),
    lampWatch: document.getElementById("lamp-watch"),
    lampSev5: document.getElementById("lamp-sev5"),
    kafkaOffset: document.getElementById("kafka-offset"),
    zetarisLatency: document.getElementById("zetaris-latency"),
    zetarisRate: document.getElementById("zetaris-rate"),
    tickerMsg: document.getElementById("ticker-stream-msg"),
    tickerSev: document.getElementById("ticker-sev-tag"),
    instSync: document.getElementById("inst-sync-state"),
    valBaro: document.getElementById("val-baro"),
    stBaro: document.getElementById("st-baro"),
    valIcing: document.getElementById("val-icing"),
    stIcing: document.getElementById("st-icing"),
    valVis: document.getElementById("val-vis"),
    stVis: document.getElementById("st-vis"),
    heroSevPill: document.getElementById("hero-sev-pill"),
    heroWindVal: document.getElementById("hero-wind-val"),
    heroSevVal: document.getElementById("hero-sev-val"),
    valGyro: document.getElementById("val-gyro"),
    stGyro: document.getElementById("st-gyro"),
    valLift: document.getElementById("val-lift"),
    stLift: document.getElementById("st-lift"),
    oscLiveTag: document.getElementById("osc-live-tag"),
    oscOffsetFooter: document.getElementById("osc-offset-footer"),
    capC: document.getElementById("cap-pulse-c"),
    capL: document.getElementById("cap-pulse-l"),
    capR: document.getElementById("cap-pulse-r"),
  };

  function updateDomAndPipes(s) {
    // Atmospheric crimson wash at SEV 5
    const washOpacity = s.sev >= 5 ? 0.72 + 0.22 * Math.sin(s.t * 7.5) : s.surge * 0.28;
    els.alertWash.style.opacity = washOpacity.toFixed(3);

    // Header Brass Jewel Lamps
    els.lampWatch.classList.toggle("on", s.sev >= 3);
    els.lampSev5.classList.toggle("on", s.sev >= 5);

    // Zetaris Conduit Live Counters & Event Readout
    const offStr = s.offset.toLocaleString("en-US");
    els.kafkaOffset.textContent = "OFF " + offStr;
    els.zetarisLatency.textContent = "QUERIED IN PLACE · " + s.latencyMs + " ms";
    els.zetarisRate.textContent = s.evtRate.toLocaleString("en-US") + " EVT/S";

    const activeSec = s.sectors[Math.floor(s.t * 2.5) % 3];
    els.tickerMsg.textContent =
      activeSec.sector_id +
      " · " +
      s.windKts.toFixed(1) +
      " KTS · " +
      s.pressureHpa.toFixed(1) +
      " hPa · VIS " +
      Math.round(s.visM).toLocaleString("en-US") +
      " m";
    els.tickerSev.textContent = "SEV " + s.sev + " · " + (s.sev >= 5 ? "CRITICAL LOCK" : "ROUTED LIVE");
    els.tickerSev.classList.toggle("crit", s.sev >= 5);
    els.instSync.textContent = s.sev >= 5 ? "SEV-5 ALERT LOCK" : "STREAM LOCKED";

    // Barometer Readout
    els.valBaro.textContent = s.pressureHpa.toFixed(1);
    els.valBaro.classList.toggle("crit", s.pressureHpa < 972);
    els.stBaro.textContent = s.pressureRate.toFixed(1) + " hPa/hr";
    els.stBaro.className = "drum-status " + (s.pressureHpa < 972 ? "crit" : "warn");

    // Icing Readout
    els.valIcing.textContent = s.icingTempC.toFixed(1) + "°C";
    els.stIcing.textContent = s.icingLabel;
    els.stIcing.className = "drum-status " + (s.icingLabel === "SEVERE" ? "crit" : "frost");

    // Visibility Readout
    els.valVis.textContent = Math.round(s.visM).toLocaleString("en-US") + " m";
    els.valVis.classList.toggle("crit", s.visM <= 600);
    els.stVis.textContent = s.visM <= 400 ? "CRITICAL" : s.visM <= 1800 ? "LOW CEIL" : "CLEAR";
    els.stVis.className = "drum-status " + (s.visM <= 400 ? "crit" : s.visM <= 1800 ? "warn" : "");

    // Hero Readouts
    els.heroWindVal.textContent = s.windKts.toFixed(1) + " KTS";
    els.heroWindVal.classList.toggle("crit", s.sev >= 5);
    els.heroSevVal.textContent = "SEV " + s.sev + " · " + s.sevLabel;
    els.heroSevVal.classList.toggle("crit", s.sev >= 5);
    els.heroSevPill.textContent = "SEV " + s.sev + " · " + s.sevLabel;
    els.heroSevPill.className = "hero-sev-pill " + (s.sev >= 5 ? "crit" : s.sev >= 3 ? "warn" : "");

    // Gyro Readout
    const bankSign = s.bankDeg >= 0 ? "+" : "";
    els.valGyro.textContent = bankSign + s.bankDeg.toFixed(1) + "°";
    els.valGyro.classList.toggle("crit", Math.abs(s.bankDeg) > 10);
    els.stGyro.textContent = Math.abs(s.bankDeg) > 10 ? "GUST ROLL" : Math.abs(s.bankDeg) > 4 ? "TURB" : "LEVEL";
    els.stGyro.className = "drum-status " + (Math.abs(s.bankDeg) > 10 ? "crit" : Math.abs(s.bankDeg) > 4 ? "warn" : "");

    // Lift Margin Readout
    els.valLift.textContent = "+" + Math.round(s.liftMarginPct) + "%";
    els.valLift.classList.toggle("crit", s.liftMarginPct <= 28);
    els.stLift.textContent = s.liftMarginPct <= 28 ? "CRITICAL" : s.liftMarginPct <= 58 ? "DEGRADED" : "NOMINAL";
    els.stLift.className = "drum-status " + (s.liftMarginPct <= 28 ? "crit" : s.liftMarginPct <= 58 ? "warn" : "");

    // Oscilloscope & Sectors
    els.oscLiveTag.textContent = "LIVE STREAM · " + s.latencyMs + " ms";
    els.oscOffsetFooter.textContent = "p0..p2 · OFFSET " + offStr;

    for (let i = 0; i < 3; i++) {
      const sec = s.sectors[i];
      const isCrit = sec.severity >= 5;
      document.getElementById("sec-tile-" + i).classList.toggle("crit", isCrit);
      document.getElementById("sec-jewel-" + i).classList.toggle("crit", isCrit);
      document.getElementById("sec-wind-" + i).textContent = sec.wind_kts.toFixed(1) + " kt";
      document.getElementById("sec-hpa-" + i).textContent = Math.round(sec.pressure_hpa) + " hPa";
      const badge = document.getElementById("sec-badge-" + i);
      badge.textContent = sec.status;
      badge.classList.toggle("crit", isCrit);
    }

    // Animate branching brass capillary pipe pulses from Zetaris Conduit down to the 3 wings
    const p = (s.t * (1.1 + s.surge * 1.4)) % 1.0;
    els.capC.setAttribute("cy", (168 + p * 18).toFixed(1));
    els.capL.setAttribute("cx", (934 - p * 660).toFixed(1));
    els.capR.setAttribute("cx", (934 + p * 660).toFixed(1));
  }

  function renderFrameAtTime(tSec) {
    const s = evaluateTelemetry(tSec);
    renderAmbient(s.t);
    renderOpticalTube(tubeLeftCtx, s.t, s.surge, "left");
    renderOpticalTube(tubeRightCtx, s.t, s.surge, "right");
    renderHeroCompass(s);
    renderBarometer(s);
    renderIcingDial(s);
    renderVisDial(s);
    renderGyro(s);
    renderLiftDial(s);
    renderOscilloscope(s);
    updateDomAndPipes(s);
  }

  // Expose deterministic capture API for Playwright 24 fps renderer + live Kafka event injection
  window.__stormConsole = {
    setTime: function (tSec) {
      renderFrameAtTime(tSec);
    },
    evaluateTelemetry: evaluateTelemetry,
  };

  function serverPayloadToState(payload, tSec) {
    const m = (payload && payload.metrics) || {};
    return {
      t: tSec,
      wake: Number(payload.wake ?? 1),
      surge: Number(payload.surge ?? 0.5),
      windKts: Number(m.crosswind_kts ?? 28),
      pressureHpa: Number(m.barometric_hpa ?? 1004),
      pressureRate: Number(m.barometric_rate_hpa_hr ?? -1.8),
      visM: Number(m.visibility_m ?? 4200),
      icingTempC: Number(m.icing_temp_c ?? -4),
      icingIndex: Number(m.icing_index ?? 0.14),
      icingLabel: m.icing_label || "TRACE",
      liftMarginPct: Number(m.lift_margin_pct ?? 92),
      bankDeg: Number(m.bank_deg ?? 0),
      pitchDeg: Number(m.pitch_deg ?? 0),
      sev: Number(m.severity_level ?? 2),
      sevLabel: m.severity_label || "MODERATE",
      offset: Number(payload.offset ?? 482910),
      evtRate: Number(payload.events_per_sec ?? 420),
      latencyMs: Number(payload.latency_ms ?? 128),
      sectors: Array.isArray(payload.sectors) && payload.sectors.length === 3
        ? payload.sectors
        : evaluateTelemetry(tSec).sectors,
    };
  }

  function renderState(s) {
    renderAmbient(s.t);
    renderOpticalTube(tubeLeftCtx, s.t, s.surge, "left");
    renderOpticalTube(tubeRightCtx, s.t, s.surge, "right");
    renderHeroCompass(s);
    renderBarometer(s);
    renderIcingDial(s);
    renderVisDial(s);
    renderGyro(s);
    renderLiftDial(s);
    renderOscilloscope(s);
    updateDomAndPipes(s);
  }

  // Boot mode: ?mode=capture waits for Playwright setTime(t), otherwise runs interactive loop
  const params = new URLSearchParams(window.location.search);
  const stormState = {
    source: (params.get("source") || "rehearsal").toLowerCase() === "live" ? "live" : "rehearsal",
    livePayload: null,
    pollTimer: null,
  };

  const btnReh = document.getElementById("btnStormRehearsal");
  const btnLive = document.getElementById("btnStormLive");
  const lampLabel = document.getElementById("lamp-kafka-label");
  const noticeEl = document.getElementById("stormLiveNotice");
  const noticeMsg = document.getElementById("stormLiveNoticeMsg");
  const btnRetry = document.getElementById("btnStormRetry");
  const btnBackReh = document.getElementById("btnStormBackRehearsal");

  function syncSourceButtons(isLiveBacked, noticeText) {
    if (btnReh) btnReh.classList.toggle("active", stormState.source === "rehearsal");
    if (btnLive) btnLive.classList.toggle("active", stormState.source === "live");
    if (lampLabel) {
      lampLabel.textContent = isLiveBacked ? "KAFKA LIVE" : "REHEARSAL";
    }
    if (noticeEl && noticeMsg) {
      if (stormState.source === "live" && noticeText && !isLiveBacked) {
        noticeMsg.textContent = noticeText;
        noticeEl.classList.remove("hidden");
      } else {
        noticeEl.classList.add("hidden");
      }
    }
  }

  async function pollLiveTelemetry() {
    if (stormState.source !== "live") return;
    try {
      const resp = await fetch("/api/telemetry?source=live", { cache: "no-store" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const data = await resp.json();
      if (stormState.source !== "live") return;
      if (data && data.live) {
        stormState.livePayload = data;
        syncSourceButtons(true, "");
      } else {
        stormState.livePayload = null;
        syncSourceButtons(false, (data && data.live_notice) || "Live Zetaris/Kafka unavailable — running Rehearsal Preview.");
      }
    } catch (err) {
      if (stormState.source !== "live") return;
      stormState.livePayload = null;
      syncSourceButtons(false, "Live telemetry probe failed (" + String(err) + ") — running Rehearsal Preview.");
    }
  }

  function setStormSource(nextSrc) {
    stormState.source = nextSrc === "live" ? "live" : "rehearsal";
    stormState.livePayload = null;
    if (stormState.pollTimer) {
      clearInterval(stormState.pollTimer);
      stormState.pollTimer = null;
    }
    if (stormState.source === "live") {
      syncSourceButtons(false, "");
      pollLiveTelemetry();
      stormState.pollTimer = setInterval(pollLiveTelemetry, 1500);
    } else {
      syncSourceButtons(false, "");
    }
  }

  if (btnReh) btnReh.addEventListener("click", () => setStormSource("rehearsal"));
  if (btnLive) btnLive.addEventListener("click", () => setStormSource("live"));
  if (btnRetry) btnRetry.addEventListener("click", () => pollLiveTelemetry());
  if (btnBackReh) btnBackReh.addEventListener("click", () => setStormSource("rehearsal"));

  if (params.get("mode") === "capture") {
    if (btnReh && btnReh.parentElement) btnReh.parentElement.style.display = "none";
    renderFrameAtTime(0);
  } else {
    setStormSource(stormState.source);
    const start = performance.now();
    function loop(now) {
      const elapsed = ((now - start) / 1000) % 6.0;
      if (stormState.source === "live" && stormState.livePayload && stormState.livePayload.live) {
        renderState(serverPayloadToState(stormState.livePayload, elapsed));
      } else {
        renderFrameAtTime(elapsed);
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }
})();
