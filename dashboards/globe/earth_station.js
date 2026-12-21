import {
  Euler,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderer,
} from './public/vendor/three.module.min.js';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const TAU = Math.PI * 2;
const RADIUS = 300;
const DIAMETER = 0.9;

// Coordinates in the same local frame as Three.js equirectangular SphereGeometry.
function latLonToVec3(lat, lon) {
  const c = Math.cos(lat * RAD);
  return new Vector3(
    c * Math.cos(lon * RAD),
    Math.sin(lat * RAD),
    -c * Math.sin(lon * RAD)
  );
}

// Illustrative rehearsal waypoints (art reference only — explicitly labeled REHEARSAL).
const REHEARSAL_PINS = {
  pole: { id: 'pole', label: 'North Pole', lat: 90, lon: 0, vec: latLonToVec3(90, 0) },
  nuuk: { id: 'nuuk', label: 'Nuuk', lat: 64.18, lon: -51.72, vec: latLonToVec3(64.18, -51.72) },
  newfoundland: { id: 'newfoundland', label: "St. John's", lat: 47.56, lon: -52.71, vec: latLonToVec3(47.56, -52.71) },
  iceland: { id: 'iceland', label: 'Reykjavik', lat: 64.15, lon: -21.94, vec: latLonToVec3(64.15, -21.94) },
  edinburgh: { id: 'edinburgh', label: 'Edinburgh', lat: 55.95, lon: -3.19, vec: latLonToVec3(55.95, -3.19) },
};

const NORTH_ATLANTIC_STORM = {
  lat: 54,
  lon: -29,
  vec: latLonToVec3(54, -29),
};

function buildArc(start, end, height, steps = 80) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push(
      start
        .clone()
        .lerp(end, t)
        .normalize()
        .multiplyScalar(1 + height * Math.sin(t * Math.PI))
    );
  }
  return out;
}

const REHEARSAL_MAIN_ARCS = [
  buildArc(REHEARSAL_PINS.pole.vec, REHEARSAL_PINS.nuuk.vec, 0.09),
  buildArc(REHEARSAL_PINS.nuuk.vec, REHEARSAL_PINS.newfoundland.vec, 0.07),
  buildArc(REHEARSAL_PINS.newfoundland.vec, REHEARSAL_PINS.edinburgh.vec, 0.16),
];

const REHEARSAL_BYPASS_ARCS = [
  buildArc(REHEARSAL_PINS.nuuk.vec, REHEARSAL_PINS.iceland.vec, 0.1),
  buildArc(REHEARSAL_PINS.iceland.vec, REHEARSAL_PINS.edinburgh.vec, 0.08),
];

// Orthographic CPU Canvas 2D sphere fallback — casts parallel rays onto the same unit sphere as GPU.
function createSoftwareSphere(canvas, atlas) {
  const source = document.createElement('canvas');
  const w = (source.width = atlas.width);
  const h = (source.height = atlas.height);
  const input = source.getContext('2d');
  input.drawImage(atlas, 0, 0);
  const pixels = new Uint32Array(input.getImageData(0, 0, w, h).data.buffer);
  source.width = source.height = 0;
  const ctx = canvas.getContext('2d');
  let frame = null;

  return (size, latitude, longitude, moving) => {
    const side = Math.max(128, Math.min(size, moving ? 384 : 1024));
    if (canvas.width !== side || !frame) {
      canvas.width = canvas.height = side;
      frame = ctx.createImageData(side, side);
    }
    const target = new Uint32Array(frame.data.buffer);
    target.fill(0);
    const c = Math.cos(latitude);
    const s = Math.sin(latitude);
    for (let row = 0; row < side; row++) {
      const y = 1 - (2 * row + 1) / side;
      const y2 = y * y;
      for (let col = 0; col < side; col++) {
        const x = (2 * col + 1) / side - 1;
        const z2 = 1 - x * x - y2;
        if (z2 < 0) continue;
        const z = Math.sqrt(z2);
        const u = 0.5 + (longitude + Math.atan2(x, z * c - y * s)) / TAU;
        const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, y * c + z * s))) / Math.PI;
        const tx = Math.floor((u - Math.floor(u)) * w);
        const ty = Math.min(h - 1, Math.max(0, Math.floor(v * h)));
        target[row * side + col] = pixels[ty * w + tx];
      }
    }
    ctx.putImageData(frame, 0, 0);
  };
}

function drawGlow(ctx, x, y, size, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, size);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, color.slice(0, 7) + '00');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - size, y - size, size * 2, size * 2);
}

function drawAtmosphere(ctx) {
  const halo = ctx.createRadialGradient(0, 0, RADIUS * 0.68, 0, 0, RADIUS * 1.11);
  halo.addColorStop(0, '#2079dd00');
  halo.addColorStop(0.52, '#187bff24');
  halo.addColorStop(0.69, '#3ba6ff7a');
  halo.addColorStop(0.739, '#a3eaffdf');
  halo.addColorStop(0.748, '#52bcffbf');
  halo.addColorStop(0.78, '#218cff55');
  halo.addColorStop(0.9, '#0a83ff16');
  halo.addColorStop(1, '#0879ff00');
  ctx.fillStyle = halo;
  ctx.fillRect(-334, -334, 668, 668);

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, RADIUS, 0, TAU);
  ctx.clip();
  const light = ctx.createLinearGradient(-180, -240, 180, 240);
  light.addColorStop(0, '#99edffbe');
  light.addColorStop(0.15, '#57bfff26');
  light.addColorStop(0.55, '#00255700');
  light.addColorStop(1, '#00082588');
  ctx.fillStyle = light;
  ctx.fill();
  ctx.restore();
}

function drawStorm(ctx, center, image, time, phase) {
  // Strictly occluded on reverse hemisphere
  if (center.z <= 0.02) return false;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, RADIUS, 0, TAU);
  ctx.clip();
  ctx.translate(center.x * RADIUS, -center.y * RADIUS);
  // Foreshorten the cloud deck along the radial direction as it nears the limb
  ctx.rotate(Math.atan2(-center.y, center.x));
  ctx.scale(center.z, 1);
  ctx.rotate(-time * 0.22);

  drawGlow(ctx, 0, 0, 78, '#a62d55a6');
  if (image && image.naturalWidth) {
    ctx.drawImage(image, -86, -86, 172, 172);
  }
  drawGlow(ctx, 0, 0, 32, '#ff5d2deb');

  ctx.strokeStyle = phase === 'hold' ? '#ffd584' : '#ffab79';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 13 + Math.sin(time * 2.2) * 2.2, 0, TAU);
  ctx.stroke();

  // Outer North Atlantic hazard perimeter ring
  ctx.strokeStyle = 'rgba(255, 130, 88, 0.52)';
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Crisp upright scarlet storm sector callout (NA-0412 · NA-0413 · NA-0414)
  if (center.z > 0.2) {
    ctx.save();
    const sx = center.x * RADIUS;
    const sy = -center.y * RADIUS + 54;
    const label = 'SEV-5 · NA-0412 / 0413 / 0414';
    ctx.font = '700 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(42, 10, 18, 0.88)';
    ctx.strokeStyle = 'rgba(255, 86, 71, 0.88)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(sx - w / 2, sy - 10, w, 20, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd4cf';
    ctx.fillText(label, sx, sy);
    ctx.restore();
  }
  return true;
}

export function mountEarth(el, options = {}) {
  let phase = options.initialPhase || 'bypass';
  let bypassProgress = 1;
  let textOnly = Boolean(options.textOnly);
  let textOnlyReason = options.textOnlyReason || '';
  let modeLabel = options.modeLabel || 'REHEARSAL';
  let incidentId = options.incidentId || 'rehearsal-na-01';
  let forceFallback2D = Boolean(options.forceFallback2D);
  let authorizedArcs = null; // Array<Array<Vector3>> when supplied by an authorized Order 02 envelope
  let authorizedPins = null; // Array<{id, label, vec}>

  const root = document.createElement('div');
  root.style.cssText =
    'position:relative;width:100%;height:100%;touch-action:none;cursor:grab;user-select:none;outline:none';
  root.tabIndex = 0;
  root.setAttribute('role', 'img');
  root.setAttribute(
    'aria-label',
    '3D Earth and North Atlantic flight paths. Drag or use arrow keys to rotate.'
  );

  let surface = document.createElement('canvas');
  surface.style.cssText =
    'position:absolute;inset:0;margin:auto;border-radius:50%;background:radial-gradient(circle at 30% 20%,#2d6a91,#071c3b 56%,#01081c)';
  const layer = document.createElement('canvas');
  layer.style.cssText = 'position:absolute;inset:0;margin:auto;pointer-events:none';
  root.append(surface, layer);
  el.append(root);

  const ctx = layer.getContext('2d');
  const atlas = new Image();
  const cyclone = new Image();

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 3;
  const scene = new Scene();
  const texture = new Texture(atlas);
  texture.colorSpace = SRGBColorSpace;
  const earth = new Mesh(
    new SphereGeometry(1, 192, 128),
    new MeshBasicMaterial({ map: texture })
  );
  scene.add(earth);

  let gpu = null;
  let cpu = null;
  let activeRenderer = 'initializing';
  let atlasLoaded = false;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Default front view centered on the North Atlantic
  let latitude = 38 * RAD;
  let longitude = -30 * RAD;
  let size = 0;
  let dirty = true;
  let visible = true;
  let disposed = false;
  let pointer = null;
  let startX = 0;
  let startY = 0;
  let last = 0;
  let velocity = 0;
  let frame = 0;
  let previous = 0;
  let deterministicTime = null;

  let lastDiagnostics = {
    renderer: activeRenderer,
    phase,
    textOnly,
    modeLabel,
    incidentId,
    latitudeDeg: 38,
    longitudeDeg: -30,
    visiblePins: [],
    visibleArcSegments: 0,
    stormVisible: false,
    authorizedWaypointsCount: 0,
  };

  function notify() {
    if (typeof options.onStateChange === 'function') {
      options.onStateChange({ ...lastDiagnostics });
    }
  }

  function request() {
    if (!disposed && !frame && size && visible) {
      frame = requestAnimationFrame(draw);
    }
  }

  function replaceSurfaceCanvas() {
    const replacement = document.createElement('canvas');
    replacement.style.cssText = surface.style.cssText;
    surface.replaceWith(replacement);
    surface = replacement;
  }

  function activateFallback2D() {
    if (disposed || !atlasLoaded) return;
    if (gpu) {
      gpu.dispose();
      gpu = null;
    }
    replaceSurfaceCanvas();
    cpu = createSoftwareSphere(surface, atlas);
    activeRenderer = 'canvas2d-fallback';
    dirty = true;
    request();
    notify();
  }

  function activateWebGL() {
    if (disposed || !atlasLoaded) return false;
    if (cpu) {
      cpu = null;
      replaceSurfaceCanvas();
    }
    try {
      const context = surface.getContext('webgl2', { alpha: true, antialias: true });
      if (!context) {
        activateFallback2D();
        return false;
      }
      gpu = new WebGLRenderer({ canvas: surface, context, alpha: true, preserveDrawingBuffer: true });
      surface.addEventListener('webglcontextlost', activateFallback2D, { once: true });
      texture.needsUpdate = true;
      activeRenderer = 'webgl-3d';
      dirty = true;
      request();
      notify();
      return true;
    } catch {
      activateFallback2D();
      return false;
    }
  }

  atlas.onload = () => {
    atlasLoaded = true;
    if (disposed) return;
    if (forceFallback2D) {
      activateFallback2D();
    } else {
      activateWebGL();
    }
  };
  cyclone.onload = () => {
    dirty = true;
    request();
  };
  atlas.src = './public/earth/twilight.webp';
  cyclone.src = './public/earth/cyclone.webp';

  function drawRoutesAndPins(rotation, time) {
    const visiblePins = [];
    let visibleArcSegments = 0;

    // Missing geometry stays strictly textual: draw NO invented arcs or pins.
    if (textOnly) {
      return { visiblePins, visibleArcSegments };
    }

    const gold = '#ffbe53';
    const cyan = '#40eaff';
    const pos = new Vector3();

    function projectArcPoint(p) {
      pos.copy(p).applyQuaternion(rotation);
      // Occlude any segment behind the globe silhouette
      return pos.z >= 0 || pos.x * pos.x + pos.y * pos.y > 1.002;
    }

    function projectSurfacePin(p) {
      pos.copy(p).applyQuaternion(rotation);
      // Strictly hide pins on the reverse hemisphere
      return pos.z >= 0.02;
    }

    function drawArcPath(samples, color, offset, progress = 1) {
      const clamped = Math.max(0, Math.min(1, progress));
      const maxIdx = Math.max(1, Math.floor(clamped * (samples.length - 1)));
      if (clamped <= 0.01) return;
      let segVisible = false;
      ctx.beginPath();
      for (let k = 0; k <= maxIdx; k++) {
        const p = samples[k];
        if (!projectArcPoint(p)) {
          segVisible = false;
          continue;
        }
        const x = RADIUS * pos.x;
        const y = -RADIUS * pos.y;
        if (segVisible) {
          ctx.lineTo(x, y);
          visibleArcSegments++;
        } else {
          ctx.moveTo(x, y);
        }
        segVisible = true;
      }
      ctx.shadowColor = color;
      ctx.shadowBlur = 9;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffffd8';
      ctx.lineWidth = 1;
      ctx.stroke();

      const index = Math.floor(((time / 4 + offset) % 1) * samples.length);
      if (phase !== 'hold' && projectArcPoint(samples[index])) {
        drawGlow(ctx, pos.x * RADIUS, -pos.y * RADIUS, 13, color);
        drawGlow(ctx, pos.x * RADIUS, -pos.y * RADIUS, 5, '#ffffff');
      }
    }

    function drawBeacon(pin, color, pinSize, showLabel = true) {
      if (!projectSurfacePin(pin.vec)) return;
      visiblePins.push(pin.id);
      const x = RADIUS * pos.x;
      const y = -RADIUS * pos.y;
      drawGlow(ctx, x, y, pinSize * 4, color);
      ctx.beginPath();
      ctx.arc(x, y, pinSize * (1.7 + Math.sin(time * 2) * 0.14), 0, TAU);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, pinSize, 0, TAU);
      ctx.fillStyle = '#fffcea';
      ctx.fill();

      if (showLabel && pin.label && pos.z > 0.18) {
        ctx.save();
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        const dx = x > 0 ? 10 : -10;
        ctx.textAlign = x > 0 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(5, 11, 24, 0.78)';
        const metrics = ctx.measureText(pin.label);
        const padX = 5;
        const boxW = metrics.width + padX * 2;
        const boxX = x > 0 ? x + dx - padX : x + dx - boxW + padX;
        ctx.fillRect(boxX, y - 9, boxW, 18);
        ctx.fillStyle = '#f2f6ff';
        ctx.fillText(pin.label, x + dx, y);
        ctx.restore();
      }
    }

    if (authorizedArcs && authorizedArcs.length > 0) {
      // Authorized Order 02 waypoints supplied directly via applyEnvelope
      authorizedArcs.forEach((arc, i) => drawArcPath(arc, cyan, i * 0.25));
      if (authorizedPins) {
        authorizedPins.forEach((pin) => drawBeacon(pin, cyan, 5, true));
      }
    } else {
      // Illustrative rehearsal North Atlantic geography
      REHEARSAL_MAIN_ARCS.forEach((route, i) => {
        if (phase === 'hold') {
          ctx.globalAlpha = i === 0 ? 0.55 : 0.26;
          drawArcPath(route, i === 0 ? gold : '#6c7ca3', i * 0.3);
        } else {
          ctx.globalAlpha = phase === 'bypass' && i > 0 ? 0.28 : 1;
          drawArcPath(route, gold, i * 0.3);
        }
      });
      ctx.globalAlpha = 1;

      if (phase === 'bypass') {
        const p0 = Math.min(1, bypassProgress * 2);
        const p1 = Math.max(0, Math.min(1, (bypassProgress - 0.5) * 2));
        drawArcPath(REHEARSAL_BYPASS_ARCS[0], cyan, 0.25, p0);
        if (p1 > 0.01) drawArcPath(REHEARSAL_BYPASS_ARCS[1], cyan, 0.75, p1);
        if (p0 > 0.7) drawBeacon(REHEARSAL_PINS.iceland, cyan, 5.2, true);
      }

      drawBeacon(REHEARSAL_PINS.newfoundland, gold, 4.2, true);
      drawBeacon(REHEARSAL_PINS.nuuk, gold, 5, true);
      drawBeacon(REHEARSAL_PINS.pole, gold, 6.5, true);
      drawBeacon(REHEARSAL_PINS.edinburgh, phase === 'bypass' ? cyan : gold, 5.8, true);
    }

    return { visiblePins, visibleArcSegments };
  }

  function draw(now) {
    frame = 0;
    const elapsed = now - previous;
    if (!dirty && !velocity && elapsed < 32) return request();
    previous = now;

    if (pointer === null && velocity) {
      const step = Math.min(elapsed, 40);
      longitude += velocity * step;
      velocity *= Math.exp(-step / 210);
      if (Math.abs(velocity) < 0.00004) velocity = 0;
      dirty = true;
    }

    const time = deterministicTime !== null ? deterministicTime : (reduced.matches ? 0 : now / 1000);
    if (dirty) {
      earth.quaternion.setFromEuler(new Euler(latitude, -Math.PI / 2 - longitude, 0));
      const side = Math.round(layer.width * DIAMETER);
      if (gpu) {
        if (surface.width !== side) gpu.setSize(side, side, false);
        gpu.render(scene, camera);
      } else if (cpu) {
        cpu(side, latitude, longitude, pointer !== null || Boolean(velocity));
      }
      dirty = false;
    }

    const scale = (layer.width * DIAMETER) / (2 * RADIUS);
    ctx.setTransform(scale, 0, 0, scale, layer.width / 2, layer.height / 2);
    ctx.clearRect(-335, -335, 670, 670);
    drawAtmosphere(ctx);

    let stormVisible = false;
    if (!textOnly && phase !== 'watch') {
      stormVisible = drawStorm(
        ctx,
        NORTH_ATLANTIC_STORM.vec.clone().applyQuaternion(earth.quaternion),
        cyclone,
        time,
        phase
      );
    }

    const { visiblePins, visibleArcSegments } = drawRoutesAndPins(earth.quaternion, time);

    const normLon = ((((longitude * DEG + 180) % 360) + 360) % 360) - 180;
    lastDiagnostics = {
      renderer: activeRenderer,
      phase,
      textOnly,
      textOnlyReason,
      modeLabel,
      incidentId,
      latitudeDeg: Number((latitude * DEG).toFixed(1)),
      longitudeDeg: Number(normLon.toFixed(1)),
      visiblePins,
      visibleArcSegments,
      stormVisible,
      authorizedWaypointsCount: authorizedPins ? authorizedPins.length : 0,
    };
    notify();

    if (!reduced.matches || velocity) request();
  }

  const resize = new ResizeObserver(() => {
    size = Math.min(root.clientWidth, root.clientHeight);
    if (!size) return;
    layer.width = layer.height = Math.min(1920, Math.round(size * Math.min(2, devicePixelRatio || 1)));
    layer.style.width = layer.style.height = size + 'px';
    surface.style.width = surface.style.height = size * DIAMETER + 'px';
    dirty = true;
    request();
  });
  resize.observe(root);

  const observer = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry && entry.isIntersecting);
    request();
  });
  observer.observe(root);

  reduced.addEventListener('change', request);

  function rotate(dx, dy) {
    longitude -= dx;
    latitude = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, latitude + dy));
    dirty = true;
    request();
  }

  root.onpointerdown = (e) => {
    if (pointer !== null || e.button !== 0) return;
    root.setPointerCapture(e.pointerId);
    root.style.cursor = 'grabbing';
    pointer = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    last = e.timeStamp;
    velocity = 0;
  };

  root.onpointermove = (e) => {
    if (e.pointerId !== pointer || !size) return;
    const dx = ((e.clientX - startX) * 2.8) / size;
    rotate(dx, ((e.clientY - startY) * 2.8) / size);
    velocity = 0.5 * velocity - (0.5 * dx) / Math.max(6, e.timeStamp - last);
    startX = e.clientX;
    startY = e.clientY;
    last = e.timeStamp;
  };

  root.onlostpointercapture = (e) => {
    if (pointer !== e.pointerId) return;
    root.style.cursor = 'grab';
    pointer = null;
    if (e.timeStamp - last > 75 || reduced.matches) velocity = 0;
    dirty = true;
    request();
  };

  root.onkeydown = (e) => {
    const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!x && !y) return;
    e.preventDefault();
    velocity = 0;
    rotate(x * 0.15, y * 0.15);
  };

  return {
    setPhase(nextPhase) {
      if (!['watch', 'storm', 'hold', 'bypass'].includes(nextPhase)) return;
      phase = nextPhase;
      // Preserve viewing angle across phase changes
      dirty = true;
      request();
    },
    setTextOnly(flag, reason = '') {
      textOnly = Boolean(flag);
      textOnlyReason =
        reason ||
        'Missing authorized route/hazard geometry. Displaying textual status only — zero coordinates, pins, or arcs fabricated.';
      dirty = true;
      request();
    },
    setBypassProgress(p) {
      bypassProgress = Math.max(0, Math.min(1, Number(p)));
      dirty = true;
      request();
    },
    setView(latDeg, lonDeg) {
      velocity = 0;
      latitude = Math.max(-90, Math.min(90, latDeg)) * RAD;
      longitude = lonDeg * RAD;
      dirty = true;
      request();
    },
    setRendererMode(mode) {
      if (mode === '2d') {
        forceFallback2D = true;
        activateFallback2D();
      } else {
        forceFallback2D = false;
        activateWebGL();
      }
    },
    // Authorized Order 01 / Order 02 envelope integration hook
    applyEnvelope(envelope) {
      if (!envelope || typeof envelope !== 'object') {
        return { accepted: false, reason: 'malformed_envelope' };
      }
      const envMode = String(envelope.mode || 'rehearsal').toUpperCase();
      modeLabel = envMode === 'LIVE' ? 'LIVE' : 'REHEARSAL';
      if (envelope.incident) incidentId = String(envelope.incident);

      // Weather Event 01 (Order 01)
      const scope = envelope.scope || (envelope.payload && envelope.payload.sectorGroup);
      if (envelope.eventType === 'weather' || envelope.kind === 'weather') {
        if (scope !== 'NORTH_ATLANTIC') {
          return { accepted: false, reason: 'out_of_scope_ocean' };
        }
        const sev = Number((envelope.payload && envelope.payload.severity) ?? envelope.severity ?? 0);
        if (envelope.status === 'ok' && sev >= 5) {
          textOnly = false;
          textOnlyReason = '';
          authorizedArcs = null;
          authorizedPins = null;
          phase = 'storm';
          dirty = true;
          request();
          return { accepted: true, phase: 'storm', ocean: 'NORTH_ATLANTIC' };
        }
        return { accepted: false, reason: 'non_storm_or_stale_weather' };
      }

      // Route Result (Order 02)
      if (envelope.eventType === 'route' || envelope.kind === 'route') {
        const payload = envelope.payload || {};
        const waypoints = Array.isArray(payload.waypoints) ? payload.waypoints : [];
        const validWaypoints = waypoints.filter(
          (wp) =>
            wp &&
            typeof wp.lat === 'number' &&
            Number.isFinite(wp.lat) &&
            typeof wp.lon === 'number' &&
            Number.isFinite(wp.lon) &&
            Math.abs(wp.lat) <= 90 &&
            Math.abs(wp.lon) <= 180
        );

        if (envelope.textOnlyStatus || payload.geometry === null || validWaypoints.length < 2) {
          authorizedArcs = null;
          authorizedPins = null;
          phase = 'hold';
          textOnly = true;
          textOnlyReason =
            envelope.reason ||
            'Route result arrived without authorized geometry (text-only status). No detour arc or pins fabricated.';
          dirty = true;
          request();
          return { accepted: true, phase: 'hold', textOnly: true };
        }

        const pins = validWaypoints.map((wp, idx) => ({
          id: wp.id || 'wp-' + (idx + 1),
          label: wp.label || 'WP ' + (idx + 1),
          vec: latLonToVec3(wp.lat, wp.lon),
        }));
        const arcs = [];
        for (let i = 0; i < pins.length - 1; i++) {
          arcs.push(buildArc(pins[i].vec, pins[i + 1].vec, 0.09));
        }
        authorizedPins = pins;
        authorizedArcs = arcs;
        textOnly = false;
        textOnlyReason = '';
        phase = 'bypass';
        dirty = true;
        request();
        return { accepted: true, phase: 'bypass', waypoints: pins.length };
      }

      return { accepted: false, reason: 'unsupported_event_type' };
    },
    setDeterministicTime(tSec) {
      deterministicTime = tSec;
      dirty = true;
      draw(tSec * 1000);
    },
    getDiagnostics() {
      return { ...lastDiagnostics };
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      reduced.removeEventListener('change', request);
      surface.removeEventListener('webglcontextlost', activateFallback2D);
      atlas.onload = cyclone.onload = null;
      earth.geometry.dispose();
      earth.material.dispose();
      texture.dispose();
      if (gpu) gpu.dispose();
      root.remove();
    },
  };
}
