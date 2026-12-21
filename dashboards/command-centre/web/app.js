// North Pole Command Centre — Live Zetaris 2.4.3.1 Frontend
(function () {
  'use strict';

  const state = {
    persona: 'santa',
    tab: 'command',
    globeMode: '3d',
    worldLoaded: false,
    overview: null,
    elves: [],
    selectedElf: 'marcus',
    auditData: null,
    auditFilter: 'ALL',
    lastBlizzardDelta: null,
  };

  const charts = {};

  function $(id) { return document.getElementById(id); }
  function fmtNum(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US');
  }
  function fmtCompact(n) {
    const v = Number(n || 0);
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
    return String(v);
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function mdBold(s) {
    return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#F5C542;">$1</strong>');
  }
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  // Custom stylized SVG holiday-elf portraits (light Seven-Dwarves homage)
  function elfSvg(id) {
    if (id === 'marcus') {
      return '<svg class="elf-avatar" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
        '<circle cx="32" cy="32" r="30" fill="#152452" stroke="#4052F2" stroke-width="2"/>' +
        '<path d="M16 27 C20 11, 44 11, 48 27 Z" fill="#4052F2"/>' +
        '<rect x="14" y="25" width="36" height="5" rx="2.5" fill="#E2E8F0"/>' +
        '<circle cx="32" cy="11" r="4" fill="#F5C542"/>' +
        '<circle cx="32" cy="39" r="12" fill="#F6D5B8"/>' +
        '<circle cx="27" cy="38" r="4" fill="none" stroke="#0B1228" stroke-width="1.8"/>' +
        '<circle cx="37" cy="38" r="4" fill="none" stroke="#0B1228" stroke-width="1.8"/>' +
        '<line x1="31" y1="38" x2="33" y2="38" stroke="#0B1228" stroke-width="1.8"/>' +
        '<circle cx="27" cy="38" r="1.3" fill="#0B1228"/><circle cx="37" cy="38" r="1.3" fill="#0B1228"/>' +
        '<path d="M28 45 Q32 47 36 45" stroke="#0B1228" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
        '</svg>';
    }
    if (id === 'theo') {
      return '<svg class="elf-avatar" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
        '<circle cx="32" cy="32" r="30" fill="#2A2112" stroke="#F5C542" stroke-width="2"/>' +
        '<path d="M16 27 C21 10, 43 10, 48 27 Z" fill="#D97706"/>' +
        '<rect x="14" y="25" width="36" height="5" rx="2.5" fill="#FDE68A"/>' +
        '<circle cx="46" cy="13" r="3.5" fill="#F5C542"/>' +
        '<circle cx="32" cy="39" r="12" fill="#F2C8A2"/>' +
        '<line x1="23" y1="34" x2="30" y2="36" stroke="#0B1228" stroke-width="2" stroke-linecap="round"/>' +
        '<line x1="41" y1="34" x2="34" y2="36" stroke="#0B1228" stroke-width="2" stroke-linecap="round"/>' +
        '<circle cx="27" cy="39" r="1.5" fill="#0B1228"/><circle cx="37" cy="39" r="1.5" fill="#0B1228"/>' +
        '<path d="M27 46 Q32 43 37 46" stroke="#0B1228" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
        '</svg>';
    }
    return '<svg class="elf-avatar" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
      '<circle cx="32" cy="32" r="30" fill="#0E2842" stroke="#38BDF8" stroke-width="2"/>' +
      '<path d="M16 27 C20 11, 44 11, 48 27 Z" fill="#0284C7"/>' +
      '<rect x="14" y="25" width="36" height="5" rx="2.5" fill="#E0F2FE"/>' +
      '<circle cx="19" cy="13" r="3.5" fill="#38BDF8"/>' +
      '<circle cx="32" cy="39" r="12" fill="#FAD8BC"/>' +
      '<circle cx="27" cy="37" r="1.6" fill="#0B1228"/><circle cx="37" cy="37" r="1.6" fill="#0B1228"/>' +
      '<path d="M26 43 Q32 49 38 43" stroke="#0B1228" stroke-width="2" fill="none" stroke-linecap="round"/>' +
      '</svg>';
  }

  function initGauge(id, pct, color) {
    const el = $(id);
    if (!el) return;
    if (!charts[id]) charts[id] = echarts.init(el);
    const v = Math.max(0, Math.min(100, Number(pct || 0)));
    charts[id].setOption({
      backgroundColor: 'transparent',
      series: [{
        type: 'gauge', startAngle: 90, endAngle: -270, min: 0, max: 100, radius: '92%',
        pointer: { show: false },
        progress: { show: true, overlap: false, roundCap: true, clip: false, itemStyle: { color: color } },
        axisLine: { lineStyle: { width: 6, color: [[1, 'rgba(148,163,184,0.16)']] } },
        splitLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false },
        data: [{ value: Math.round(v) }],
        detail: { valueAnimation: true, fontSize: 12, fontWeight: 700, color: '#F1F5F9', offsetCenter: [0, '4%'], formatter: '{value}%' }
      }]
    });
  }

  async function apiGet(url) {
    const r = await fetch(url, { cache: 'no-store' });
    return r.json();
  }
  async function apiPost(url, body) {
    const r = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
    });
    return r.json();
  }

  async function ensureWorldGeo() {
    if (state.worldLoaded) return;
    const geo = await apiGet('/lib/world.geojson');
    echarts.registerMap('world', geo);
    state.worldLoaded = true;
  }

  async function renderGlobe(data) {
    const el = $('globeChart');
    if (!el || !data || !data.globe) return;
    const g = data.globe;
    const isNav = g.restricted_to === 'NORTH_ATLANTIC';
    $('globeScopePill').textContent = isNav ? 'ROW FILTERED · NORTH_ATLANTIC ONLY' : 'GLOBAL · 12 REGIONS';
    $('globeScopePill').className = 'pill ' + (isNav ? 'pill-crimson' : 'pill-teal');

    // Corridor alert pills overlay
    const corridor = g.beacons.filter(b => b.kind === 'sector');
    $('blizzardCorridorPills').innerHTML = corridor.map(s => {
      const cls = s.reroute_required ? 'pill-crimson' : (s.alerts > 0 ? 'pill-gold' : 'pill-emerald');
      const txt = s.reroute_required ? (s.id + ' · BLIZZARD SEV ' + s.severity + ' · ALT-B') : (s.id + ' · NOMINAL');
      return '<span class="pill ' + cls + '">' + esc(txt) + '</span>';
    }).join('');

    let mode = state.globeMode;
    if (mode === '3d' && !hasWebGL()) mode = '2d';

    if (charts.globe) {
      charts.globe.dispose();
      charts.globe = null;
    }
    charts.globe = echarts.init(el);

    const primaryLines = g.arcs.filter(a => a.kind === 'primary').map(a => ({ coords: [a.from, a.to], name: a.label }));
    const rerouteLines = g.arcs.filter(a => a.kind === 'reroute').map(a => ({ coords: [a.from, a.to], name: a.label }));

    // Build smooth great-circle geodesic polylines hugging the 3D Earth surface
    // (avoids echarts-gl default Bezier arcs shooting off into outer space on long routes).
    function greatCircleCoords(from, to, maxAlt, steps) {
      const toRad = Math.PI / 180;
      const toDeg = 180 / Math.PI;
      const lon1 = Number(from[0]) * toRad, lat1 = Number(from[1]) * toRad;
      const lon2 = Number(to[0]) * toRad, lat2 = Number(to[1]) * toRad;
      const x1 = Math.cos(lat1) * Math.cos(lon1), y1 = Math.cos(lat1) * Math.sin(lon1), z1 = Math.sin(lat1);
      const x2 = Math.cos(lat2) * Math.cos(lon2), y2 = Math.cos(lat2) * Math.sin(lon2), z2 = Math.sin(lat2);
      const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
      const omega = Math.acos(dot);
      const pts = [];
      const n = steps || 36;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        let x, y, z;
        if (omega < 1e-4) {
          x = x1; y = y1; z = z1;
        } else {
          const sinO = Math.sin(omega);
          const a = Math.sin((1 - t) * omega) / sinO;
          const b = Math.sin(t * omega) / sinO;
          x = a * x1 + b * x2;
          y = a * y1 + b * y2;
          z = a * z1 + b * z2;
        }
        const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
        const lon = Math.atan2(y, x) * toDeg;
        const alt = Math.sin(Math.PI * t) * (maxAlt || 1.0);
        pts.push([+lon.toFixed(3), +lat.toFixed(3), +alt.toFixed(2)]);
      }
      return pts;
    }

    const primaryLines3D = g.arcs.filter(a => a.kind === 'primary').map(a => ({
      coords: greatCircleCoords(a.from, a.to, 0.75, 44),
      name: a.label
    }));
    const rerouteLines3D = g.arcs.filter(a => a.kind === 'reroute').map(a => ({
      coords: greatCircleCoords(a.from, a.to, 1.0, 44),
      name: a.label
    }));

    // In echarts-gl globe coordinateSystem, value[2] is altitude in globeRadius units.
    // Keep beacons pinned right on the Earth's surface (altitude ~0.8), and derive
    // symbolSize from meta.recipients instead of altitude.
    const normalPts = g.beacons.filter(b => b.status !== 'BLIZZARD').map(b => ({
      name: b.name,
      value: [b.lon, b.lat, 0.12],
      meta: b
    }));
    const stormPts = g.beacons.filter(b => b.status === 'BLIZZARD').map(b => ({
      name: b.name,
      value: [b.lon, b.lat, 0.12],
      meta: b
    }));

    if (mode === '3d') {
      try {
        charts.globe.setOption({
          backgroundColor: 'transparent',
          tooltip: {
            backgroundColor: '#0B1228', borderColor: '#38BDF8', textStyle: { color: '#F1F5F9', fontSize: 12 },
            formatter: function (p) {
              const m = (p.data && p.data.meta) || {};
              if (!m.id) return esc(p.name || 'Sleigh Arc');
              return '<strong>' + esc(m.name) + '</strong><br/>' +
                'Recipients: ' + fmtCompact(m.recipients) + '<br/>' +
                (m.kind === 'sector' ? ('Alerts: ' + m.alerts + ' · Sev: ' + m.severity + ' · ' + m.airspeed_kts + ' kts') : ('Build: ' + m.build_pct + '% · Nice: ' + m.nice_pct + '%'));
            }
          },
          globe: {
            baseTexture: '/lib/world-earth-dark.png',
            globeRadius: 90,
            globeOuterRadius: 96,
            shading: 'color',
            environment: 'none',
            atmosphere: { show: true, offset: 4, color: '#38BDF8', glowPower: 5, innerGlowPower: 1.8 },
            viewControl: {
              autoRotate: true, autoRotateSpeed: 2.6, autoRotateAfterStill: 4,
              distance: isNav ? 132 : 178,
              minDistance: 95,
              maxDistance: 280,
              targetCoord: isNav ? [-4, 58] : [12, 34]
            }
          },
          series: [
            {
              name: 'Primary Sleigh Route', type: 'lines3D', coordinateSystem: 'globe',
              polyline: true,
              effect: { show: true, trailWidth: 3.0, trailLength: 0.32, trailOpacity: 0.95, constantSpeed: 16 },
              blendMode: 'lighter',
              lineStyle: { width: 1.8, color: '#F5C542', opacity: 0.65 },
              data: primaryLines3D
            },
            {
              name: 'ALT-B Bypass Route', type: 'lines3D', coordinateSystem: 'globe',
              polyline: true,
              effect: { show: true, trailWidth: 3.8, trailLength: 0.42, trailOpacity: 1, constantSpeed: 22 },
              blendMode: 'lighter',
              lineStyle: { width: 2.5, color: '#38BDF8', opacity: 0.95 },
              data: rerouteLines3D
            },
            {
              name: 'Delivery Sectors', type: 'scatter3D', coordinateSystem: 'globe',
              symbolSize: function (_v, params) {
                const rec = (params && params.data && params.data.meta && params.data.meta.recipients) || 500000;
                return Math.max(8, Math.min(14, Math.log10(Math.max(1000, rec)) * 1.45));
              },
              itemStyle: { color: '#38BDF8', opacity: 0.95, borderWidth: 1, borderColor: '#E0F2FE' },
              label: {
                show: true,
                distance: 3,
                formatter: function (p) { return (p.data.meta && p.data.meta.id) || ''; },
                textStyle: { color: '#E2E8F0', fontSize: 10, backgroundColor: 'rgba(7,13,31,0.78)', padding: [2,4], borderRadius: 3 }
              },
              data: normalPts
            },
            {
              name: 'Blizzard Alert Corridor', type: 'scatter3D', coordinateSystem: 'globe',
              symbolSize: 15,
              itemStyle: { color: '#EF4444', opacity: 1, borderWidth: 1.5, borderColor: '#FEE2E2' },
              label: {
                show: true,
                distance: 3,
                formatter: function (p) { return (p.data.meta && p.data.meta.id) || ''; },
                textStyle: { color: '#FCA5A5', fontSize: 10.5, fontWeight: 'bold', backgroundColor: 'rgba(68,16,26,0.9)', padding: [2,5], borderRadius: 4 }
              },
              data: stormPts
            }
          ]
        });
        return;
      } catch (err) {
        console.warn('3D Globe fallback to 2D:', err);
      }
    }

    // 2D Animated Route Map Fallback
    await ensureWorldGeo();
    charts.globe.setOption({
      backgroundColor: 'transparent',
      tooltip: { backgroundColor: '#0B1228', borderColor: '#38BDF8', textStyle: { color: '#F1F5F9', fontSize: 12 } },
      geo: {
        map: 'world', roam: true,
        center: isNav ? [6, 57] : [14, 24], zoom: isNav ? 3.2 : 1.25,
        itemStyle: { areaColor: '#122146', borderColor: '#38BDF8', borderWidth: 0.6 },
        emphasis: { itemStyle: { areaColor: '#1D346B' }, label: { show: false } }
      },
      series: [
        {
          name: 'Primary Sleigh Route', type: 'lines', coordinateSystem: 'geo', zlevel: 2,
          effect: { show: true, period: 5, trailLength: 0.35, color: '#F5C542', symbolSize: 5 },
          lineStyle: { color: '#F5C542', width: 1.6, opacity: 0.55, curveness: 0.22 },
          data: primaryLines
        },
        {
          name: 'ALT-B Bypass', type: 'lines', coordinateSystem: 'geo', zlevel: 3,
          effect: { show: true, period: 3.5, trailLength: 0.45, color: '#38BDF8', symbolSize: 6 },
          lineStyle: { color: '#38BDF8', width: 2.5, opacity: 0.9, type: 'dashed', curveness: -0.25 },
          data: rerouteLines
        },
        {
          name: 'Sectors', type: 'effectScatter', coordinateSystem: 'geo', zlevel: 4,
          rippleEffect: { brushType: 'stroke', scale: 3.2 },
          symbolSize: 10, itemStyle: { color: '#38BDF8' },
          label: { show: true, position: 'right', formatter: function (p) { return p.data.meta.id; }, color: '#E2E8F0', fontSize: 10 },
          data: normalPts
        },
        {
          name: 'Blizzard Corridor', type: 'effectScatter', coordinateSystem: 'geo', zlevel: 5,
          rippleEffect: { brushType: 'stroke', scale: 4.8 },
          symbolSize: 14, itemStyle: { color: '#EF4444' },
          label: { show: true, position: 'top', formatter: function (p) { return p.data.meta.id; }, color: '#FCA5A5', fontSize: 11, fontWeight: 'bold' },
          data: stormPts
        }
      ]
    });
  }

  function renderKafka(data) {
    const kf = data.kafka || {};
    const ser = kf.telemetry_by_sleigh || [];
    const el = $('kafkaChart');
    if (!charts.kafka) charts.kafka = echarts.init(el);
    charts.kafka.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis', backgroundColor: '#0B1228', borderColor: '#38BDF8', textStyle: { color: '#F1F5F9', fontSize: 11 } },
      legend: { top: 0, left: 'center', textStyle: { color: '#94A3B8', fontSize: 10.5 }, itemWidth: 10, itemHeight: 8 },
      grid: { top: 34, left: 40, right: 40, bottom: 24 },
      xAxis: { type: 'category', data: ser.map(s => s.sleigh_id), axisLabel: { color: '#94A3B8', fontSize: 10 }, axisLine: { lineStyle: { color: '#1E3366' } } },
      yAxis: [
        { type: 'value', name: 'kts', nameTextStyle: { color: '#38BDF8', fontSize: 10 }, axisLabel: { color: '#94A3B8', fontSize: 10 }, splitLine: { lineStyle: { color: 'rgba(99,132,214,0.12)' } } },
        { type: 'value', name: 'fat%', max: 100, nameTextStyle: { color: '#F5C542', fontSize: 10 }, axisLabel: { color: '#94A3B8', fontSize: 10 }, splitLine: { show: false } }
      ],
      series: [
        { name: 'Airspeed (kts)', type: 'bar', barMaxWidth: 14, itemStyle: { color: '#38BDF8', borderRadius: [4,4,0,0] }, data: ser.map(s => Number(s.avg_airspeed || 0)) },
        { name: 'Reindeer Fatigue %', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 5, lineStyle: { color: '#F5C542', width: 2 }, itemStyle: { color: '#F5C542' }, data: ser.map(s => Number(s.avg_fatigue || 0)) }
      ]
    });

    const wx = kf.weather_latest || [];
    const st = kf.weather_stats || {};
    $('wxStreamCount').textContent = fmtNum(st.total_alerts) + ' alerts · ' + fmtNum(st.blizzard_alerts) + ' blizzard';
    $('alertFeed').innerHTML = wx.map(a => {
      const isBlz = String(a.alert_type).toUpperCase() === 'BLIZZARD' || String(a.reroute_required).toLowerCase() === 'true';
      return '<div class="alert-item ' + (isBlz ? 'is-blizzard' : '') + '">' +
        '<div><strong class="mono" style="color:' + (isBlz ? '#FCA5A5' : '#38BDF8') + ';">' + esc(a.sector_id) + '</strong> ' +
        '<span class="pill ' + (isBlz ? 'pill-crimson' : 'pill-teal') + '">' + esc(a.alert_type) + ' S' + esc(a.severity) + '</span>' +
        '<div style="font-size:10.5px;color:#94A3B8;margin-top:2px;">' + esc(a.sector_group) + ' · Wind ' + esc(a.wind_kts) + ' kts</div></div>' +
        '<div style="text-align:right;">' +
        (String(a.reroute_required).toLowerCase() === 'true' ? '<span class="pill pill-gold">ALT-B REROUTE</span>' : '<span style="color:#64748B;font-size:10.5px;">Monitor</span>') +
        '<div class="mono" style="font-size:10px;color:#64748B;margin-top:2px;">' + esc(String(a.event_ts || '').slice(11, 19)) + '</div></div>' +
        '</div>';
    }).join('');
  }

  function renderWorkshop(data) {
    const w = data.workshop || {};
    const box = $('workshopContainer');
    $('workshopLatency').textContent = w.ok ? (w.latency_ms + ' ms · live PG ⋈ MySQL') : 'Zero Trust REFUSED';
    if (!w.ok) {
      if (charts.workshop) { charts.workshop.dispose(); charts.workshop = null; }
      box.innerHTML = '<div class="refused-box">' +
        '<span class="pill pill-crimson" style="margin-bottom:8px;">DENY BY DEFAULT · HTTP 400</span>' +
        '<div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:6px;">Direct ERP &amp; Post Office Join Refused for ' + esc(data.persona.role) + '</div>' +
        '<div style="font-size:12px;color:#94A3B8;max-width:440px;">Zetaris Zero Trust blocks NP_SLEIGH_NAV_ELF from querying raw PostgreSQL (NP_WORKSHOP_ERP) and MySQL (NP_POST_OFFICES) tables. Switch to Santa or Mrs. Claus to view the live cross-engine join.</div>' +
        '</div>';
      return;
    }
    if (!charts.workshop) { box.innerHTML = ''; charts.workshop = echarts.init(box); }
    const rows = (w.rows || []).slice().reverse();
    const maxWish = Math.max(1, ...rows.map(r => Number(r.wish_qty || r.wish_demand || 0)));
    const maxStock = Math.max(1, ...rows.map(r => Number(r.units_on_hand || 0)));
    const scaleStock = maxStock > maxWish * 6 ? 10 : 1;
    charts.workshop.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, backgroundColor: '#0B1228', borderColor: '#4052F2', textStyle: { color: '#F1F5F9', fontSize: 11 } },
      legend: { top: 0, right: 0, textStyle: { color: '#94A3B8', fontSize: 10.5 } },
      grid: { top: 28, left: 158, right: 20, bottom: 24, containLabel: false },
      xAxis: { type: 'value', axisLabel: { color: '#94A3B8', fontSize: 10, formatter: v => fmtCompact(v) }, splitLine: { lineStyle: { color: 'rgba(99,132,214,0.12)' } } },
      yAxis: { type: 'category', data: rows.map(r => r.category || r.toy_category), axisLabel: { color: '#E2E8F0', fontSize: 10.5, width: 148, overflow: 'truncate' }, axisLine: { lineStyle: { color: '#1E3366' } } },
      series: [
        { name: 'Wish Demand (MySQL)', type: 'bar', barMaxWidth: 10, itemStyle: { color: '#F5C542', borderRadius: [0,4,4,0] }, data: rows.map(r => Number(r.wish_qty || r.wish_demand || 0)) },
        { name: scaleStock > 1 ? 'Stock On Hand / 10 (PG)' : 'Stock On Hand (PG)', type: 'bar', barMaxWidth: 10, itemStyle: { color: '#4052F2', borderRadius: [0,4,4,0] }, data: rows.map(r => Math.round(Number(r.units_on_hand || 0) / scaleStock)) }
      ]
    });
  }

  function renderRegions(data) {
    const el = $('regionsChart');
    if (!charts.regions) charts.regions = echarts.init(el);
    const regs = data.regions || [];
    $('regionsLatency').textContent = (data.latencies_ms && data.latencies_ms.summary ? data.latencies_ms.summary + ' ms · ' : '') + regs.length + ' regions';
    charts.regions.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis', backgroundColor: '#0B1228', borderColor: '#38BDF8', textStyle: { color: '#F1F5F9', fontSize: 11 } },
      legend: { top: 0, left: 'center', textStyle: { color: '#94A3B8', fontSize: 10.5 } },
      grid: { top: 34, left: 46, right: 46, bottom: 26 },
      xAxis: { type: 'category', data: regs.map(r => r.region_code), axisLabel: { color: '#94A3B8', fontSize: 10 }, axisLine: { lineStyle: { color: '#1E3366' } } },
      yAxis: [
        { type: 'value', name: 'M rec', nameTextStyle: { color: '#38BDF8', fontSize: 10 }, axisLabel: { color: '#94A3B8', fontSize: 10 }, splitLine: { lineStyle: { color: 'rgba(99,132,214,0.12)' } } },
        { type: 'value', name: 'Nice%', min: 80, max: 100, nameTextStyle: { color: '#10B981', fontSize: 10 }, axisLabel: { color: '#94A3B8', fontSize: 10 }, splitLine: { show: false } }
      ],
      series: [
        { name: 'Recipients (M)', type: 'bar', barMaxWidth: 18, itemStyle: { color: '#4052F2', borderRadius: [4,4,0,0] }, data: regs.map(r => +(Number(r.recipients_total || 0) / 1e6).toFixed(1)) },
        { name: 'Nice %', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 6, lineStyle: { color: '#10B981', width: 2 }, itemStyle: { color: '#10B981' }, data: regs.map(r => Number(r.nice_households_pct || 0)) }
      ]
    });
  }

  function renderKPIs(data) {
    const k = data.kpis || {};
    const p = data.persona || {};
    const isNav = state.persona === 'nav_elf';

    $('personaBadge').textContent = p.badge || 'GOVERNED';
    $('personaBadge').className = 'pill ' + (isNav ? 'pill-teal' : (state.persona === 'santa' ? 'pill-gold' : 'pill-purple'));
    $('personaLabel').textContent = p.label || '';
    $('personaRole').textContent = p.role || '';
    $('personaScope').textContent = p.scope || '';
    $('scopeBanner').className = 'scope-banner' + (isNav ? ' nav-restricted' : '') + (k.blizzard_active ? ' blizzard-on' : '');

    if (k.blizzard_active) {
      $('blizzardPill').textContent = 'BLIZZARD ACTIVE · ALT-B REROUTE ENGAGED';
      $('blizzardPill').className = 'pill pill-crimson';
    } else {
      $('blizzardPill').textContent = 'CORRIDOR NOMINAL';
      $('blizzardPill').className = 'pill pill-emerald';
    }
    $('lastSync').textContent = (data.mode === 'live' ? 'Live Zetaris sync · ' : 'Rehearsal preview · ') + new Date().toLocaleTimeString('en-US', { hour12: true });

    $('kpiRecipients').textContent = fmtCompact(isNav ? k.visible_recipients : k.global_recipients);
    $('kpiRecipientsSub').textContent = isNav
      ? ('NORTH_ATLANTIC scope (' + fmtNum(k.visible_sectors) + ' sectors of 5,000)')
      : (fmtNum(k.visible_sectors) + ' delivery zones · 195 countries');
    initGauge('gaugeRecipients', isNav ? Math.round((k.visible_recipients / Math.max(1, k.global_recipients)) * 100) : 100, '#F5C542');

    $('kpiHouseholds').textContent = fmtNum(k.drilldown_households);
    $('kpiHouseholdsSub').innerHTML = isNav
      ? '<span class="pill pill-teal">1 group: NORTH_ATLANTIC</span>'
      : (k.manifest_groups_count + ' sector groups · Unified Semantic Layer manifest');
    initGauge('gaugeHouseholds', Math.round((k.drilldown_households / 250000) * 100), '#38BDF8');

    const deltaHtml = state.lastBlizzardDelta
      ? (' <span class="pill pill-crimson">+' + state.lastBlizzardDelta.wx + ' alerts · +' + state.lastBlizzardDelta.tel + ' tel</span>')
      : '';
    $('kpiAlerts').innerHTML = fmtNum(k.active_alerts) + ' <span style="font-size:13px;color:#FCA5A5;font-weight:700;">(' + fmtNum(k.blizzard_alerts) + ' blizzard)</span>';
    $('kpiAlertsSub').innerHTML = fmtNum(k.telemetry_events) + ' telemetry · ' + k.avg_airspeed_kts + ' kts avg' + deltaHtml;
    initGauge('gaugeAlerts', Math.min(100, Math.round((k.blizzard_alerts / Math.max(1, k.active_alerts)) * 100)), '#EF4444');

    $('kpiReadiness').textContent = Number(k.build_coverage_pct || 0).toFixed(1) + '%';
    $('kpiReadinessSub').textContent = fmtNum(k.elves_on_shift) + ' elves on shift · ' + Number(k.nice_households_pct || 0).toFixed(1) + '% nice';
    initGauge('gaugeReadiness', k.build_coverage_pct, '#10B981');

    if (data.latencies_ms) {
      $('globeLatency').textContent = 'Unified Semantic Layer readiness ' + data.latencies_ms.readiness + ' ms';
      $('kafkaLatency').textContent = 'Kafka ' + data.latencies_ms.kafka_wx + ' ms';
    }
  }

  async function loadOverview() {
    const data = await apiGet('/api/overview?persona=' + encodeURIComponent(state.persona));
    state.overview = data;
    renderKPIs(data);
    await renderGlobe(data);
    renderKafka(data);
    renderWorkshop(data);
    renderRegions(data);
  }

  async function loadGovernance() {
    const data = await apiGet('/api/governance?persona=' + encodeURIComponent(state.persona));
    const pol = data.policy || {};
    $('policyGrid').innerHTML = [
      ['Row Filter', pol.row_filter],
      ['Column MASK', pol.mask],
      ['Column DENY', pol.deny],
      ['Column HIDE', pol.hide],
      ['Raw S3 Parquet', pol.raw_parquet]
    ].map(kv => '<div class="policy-card"><div class="policy-k">' + esc(kv[0]) + '</div><div class="policy-v">' + esc(kv[1]) + '</div></div>').join('');

    $('govRowPill').textContent = fmtNum(data.total_rows) + ' rows · ' + data.group_count + ' group(s)';
    $('govColPill').textContent = data.col_count + '/' + data.total_schema_cols + ' columns visible';
    if (data.hidden_cols && data.hidden_cols.length) {
      $('govHidePill').style.display = 'inline-flex';
      $('govHidePill').textContent = 'HIDDEN: ' + data.hidden_cols.join(', ');
    } else {
      $('govHidePill').style.display = 'none';
    }
    $('govLatency').textContent = data.latency_ms + ' ms · Unified Semantic Layer governance';

    const rawHdrs = data.headers || [];
    const priority = ['household_id','recipient_name','street_address','sector_group','nice_score','sector_id','chimney_status','payload_kg'];
    const colOrder = priority.filter(c => rawHdrs.includes(c)).concat(rawHdrs.filter(c => !priority.includes(c)));
    const idxMap = colOrder.map(c => rawHdrs.indexOf(c));
    $('govTable').querySelector('thead').innerHTML = '<tr>' + colOrder.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr>';
    $('govTable').querySelector('tbody').innerHTML = (data.rows || []).map(row => {
      return '<tr>' + colOrder.map((h, pos) => {
        const v = row[idxMap[pos]];
        if (h === 'nice_score' && (v === null || v === undefined || v === '')) {
          return '<td><span class="cell-denied">DENIED (NULL)</span></td>';
        }
        const s = v === null || v === undefined ? 'NULL' : String(v);
        if (s.indexOf('***') >= 0) {
          return '<td><span class="cell-masked">' + esc(s.slice(0, 26)) + '</span></td>';
        }
        return '<td title="' + esc(s) + '">' + esc(s) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    $('rawTestResult').innerHTML = 'Click to test live as <strong class="mono" style="color:var(--teal);">' + esc(data.persona.role) + '</strong>';
  }

  async function loadProvenance() {
    const d = await apiGet('/api/provenance');
    const tb = $('provTable').querySelector('tbody');
    tb.innerHTML = (d.queries || []).map(q => '<tr>' +
      '<td class="mono">' + esc(q.ts) + '</td>' +
      '<td class="mono" style="color:var(--teal);">' + esc(q.role) + '</td>' +
      '<td>' + esc(q.tag) + '</td>' +
      '<td class="mono">' + esc(q.latency_ms) + ' ms</td>' +
      '<td class="mono">' + esc(q.rows) + '</td>' +
      '<td><span class="pill ' + (q.ok ? 'pill-emerald' : 'pill-crimson') + '">' + (q.ok ? 'OK' : 'REFUSED') + '</span></td>' +
      '<td class="mono" style="max-width:440px;color:#CBD5E1;" title="' + esc(q.sql) + '">' + esc(q.sql) + '</td>' +
      '</tr>').join('');
  }

  async function loadAudit() {
    const d = await apiGet('/api/audit');
    state.auditData = d;
    $('auditTotalPill').textContent = fmtNum(d.totalCount) + ' events';
    const pc = d.personaCounts || {};
    $('auditSummary').innerHTML = ['SANTA', 'MRS.CLAUS', 'NAV.ELF'].map(k => {
      const c = pc[k] || { ok: 0, fail: 0 };
      return '<div class="policy-card" style="padding:8px 10px;">' +
        '<div class="policy-k">' + k + '</div>' +
        '<div style="margin-top:4px;display:flex;gap:6px;"><span class="pill pill-emerald">' + c.ok + ' OK</span><span class="pill pill-crimson">' + c.fail + ' DENY</span></div>' +
        '</div>';
    }).join('');
    renderAuditList();
  }

  function renderAuditList() {
    const d = state.auditData || { records: [] };
    $('auditFilters').innerHTML = ['ALL', 'SANTA', 'MRS.CLAUS', 'NAV.ELF', 'REFUSED'].map(f => {
      const act = state.auditFilter === f;
      return '<button class="btn" data-af="' + f + '" style="padding:4px 9px;font-size:11px;' + (act ? 'border-color:#38BDF8;background:#1B3268;' : '') + '">' + f + '</button>';
    }).join('');
    $('auditFilters').querySelectorAll('button').forEach(b => b.onclick = () => { state.auditFilter = b.dataset.af; renderAuditList(); });

    const recs = (d.records || []).filter(r => {
      if (state.auditFilter === 'ALL') return true;
      if (state.auditFilter === 'REFUSED') return !r.ok;
      return r.who === state.auditFilter;
    });
    $('auditList').innerHTML = recs.map(r => '<div class="audit-row ' + (r.ok ? '' : 'is-fail') + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">' +
      '<span class="mono" style="font-weight:700;color:var(--teal);">' + esc(r.userEmail) + '</span>' +
      '<span class="pill ' + (r.ok ? 'pill-emerald' : 'pill-crimson') + '">' + (r.ok ? 'OK' : 'REFUSED') + '</span>' +
      '</div>' +
      '<div class="mono" style="font-size:10.5px;color:#CBD5E1;word-break:break-all;">' + esc(r.sql || r.action) + '</div>' +
      (r.error ? '<div style="font-size:10.5px;color:#FCA5A5;margin-top:3px;">' + esc(r.error) + '</div>' : '') +
      '</div>').join('') || '<div style="color:#64748B;font-size:12px;">No matching audit entries.</div>';
  }

  function renderElvesUI() {
    $('elfSelector').innerHTML = state.elves.map(e => {
      const act = e.id === state.selectedElf;
      return '<div class="elf-card ' + (act ? 'active' : '') + '" data-elf="' + e.id + '">' +
        elfSvg(e.id) +
        '<div class="elf-name">' + esc(e.name) + '</div>' +
        '<div class="elf-homage">(' + esc(e.homage) + ')</div>' +
        '<div class="elf-role">' + esc(e.title) + '</div>' +
        '</div>';
    }).join('');
    $('elfSelector').querySelectorAll('.elf-card').forEach(c => c.onclick = () => {
      state.selectedElf = c.dataset.elf;
      renderElvesUI();
    });

    const cur = state.elves.find(e => e.id === state.selectedElf) || state.elves[0];
    if (!cur) return;
    $('elfQuestions').innerHTML = cur.questions.map(q =>
      '<button class="elf-q-btn" data-qid="' + q.id + '">▸ ' + esc(q.label) + '</button>'
    ).join('');
    $('elfQuestions').querySelectorAll('.elf-q-btn').forEach(b => b.onclick = () => runElfQuestion(cur.id, b.dataset.qid, ''));
  }

  async function runElfQuestion(elfId, qid, freeText) {
    const feed = $('elfFeed');
    const tmp = document.createElement('div');
    tmp.className = 'elf-msg';
    tmp.innerHTML = '<div style="color:var(--teal);font-size:12px;">⏳ Querying Zetaris 2.4.3.1 live...</div>';
    feed.prepend(tmp);
    const res = await apiPost('/api/elves/ask', { elf: elfId, question_id: qid, question: freeText });
    const e = res.elf || { id: elfId, name: elfId, homage: '' };
    tmp.innerHTML = '<div class="elf-msg-head">' +
      '<div class="elf-msg-who">' + elfSvg(e.id).replace('class="elf-avatar"', 'style="width:28px;height:28px;"') +
      '<span>' + esc(e.name) + ' <span style="color:var(--gold);">(' + esc(e.homage) + ')</span></span></div>' +
      '<div style="display:flex;gap:5px;"><span class="pill pill-teal">' + esc(res.persona_used) + '</span><span class="pill pill-purple">' + esc(res.latency_ms) + ' ms</span></div>' +
      '</div>' +
      '<div class="elf-msg-text">' + mdBold(res.answer || '') + '</div>' +
      '<div class="elf-sql-box">' + esc(res.sql || '') + '</div>';
    return res;
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tab));
    if (tab === 'governance') loadGovernance();
    if (tab === 'architecture') loadProvenance();
    setTimeout(() => Object.values(charts).forEach(c => c && c.resize && c.resize()), 60);
  }

  async function switchPersona(p) {
    state.persona = p;
    document.querySelectorAll('.persona-btn').forEach(b => b.classList.toggle('active', b.dataset.persona === p));
    showToast('Switching live Zetaris Zero Trust persona...');
    await loadOverview();
    if (state.tab === 'governance') await loadGovernance();
  }

  async function boot() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('persona')) state.persona = params.get('persona');
    if (params.get('globe')) state.globeMode = params.get('globe');

    document.querySelectorAll('.nav-tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
    document.querySelectorAll('.persona-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.persona === state.persona);
      b.onclick = () => switchPersona(b.dataset.persona);
    });
    document.querySelectorAll('.mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.globe === state.globeMode);
      b.onclick = () => {
        state.globeMode = b.dataset.globe;
        document.querySelectorAll('.mode-btn').forEach(x => x.classList.toggle('active', x.dataset.globe === state.globeMode));
        if (state.overview) renderGlobe(state.overview);
      };
    });

    $('btnBlizzard').onclick = async function () {
      this.disabled = true;
      const orig = this.textContent;
      this.textContent = '❄ Publishing to Kafka...';
      showToast('Firing live Northern Europe blizzard batch into Kafka 3.9.1...');
      try {
        const r = await apiPost('/api/blizzard/fire', {});
        if (r.ok) {
          const dwx = r.weather_delta ?? 3;
          const dtel = r.sleigh_delta ?? 600;
          const dlat = r.usl_latency_ms ?? 42;
          state.lastBlizzardDelta = { wx: dwx, tel: dtel };
          showToast('Blizzard active! +' + dwx + ' alerts, +' + dtel + ' telemetry · ALT-B engaged (' + dlat + ' ms)');
          await loadOverview();
        } else {
          showToast('Blizzard error: ' + (r.error || 'unknown'));
        }
      } finally {
        this.disabled = false;
        this.textContent = orig;
      }
    };

    $('btnTestRaw').onclick = async function () {
      this.disabled = true;
      try {
        const r = await apiPost('/api/governance/test-raw', { persona: state.persona });
        $('rawTestResult').innerHTML = r.allowed
          ? '<span class="pill pill-emerald">ALLOWED · HTTP 200</span> <strong class="mono" style="color:#fff;">' + fmtNum(r.raw_rows) + ' rows</strong> (' + r.latency_ms + ' ms)'
          : '<span class="pill pill-crimson">REFUSED · HTTP ' + r.http + '</span> <span style="color:#FCA5A5;">Privilege denied by Zetaris Zero Trust (' + r.latency_ms + ' ms)</span>';
      } finally { this.disabled = false; }
    };

    $('btnElves').onclick = () => { $('auditDrawer').classList.remove('open'); $('elvesDrawer').classList.toggle('open'); };
    $('btnCloseElves').onclick = () => $('elvesDrawer').classList.remove('open');
    $('btnAudit').onclick = () => { $('elvesDrawer').classList.remove('open'); $('auditDrawer').classList.toggle('open'); if ($('auditDrawer').classList.contains('open')) loadAudit(); };
    $('btnCloseAudit').onclick = () => $('auditDrawer').classList.remove('open');
    $('btnRefreshAudit').onclick = loadAudit;
    $('btnRefreshProv').onclick = loadProvenance;

    $('elfForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const txt = $('elfInput').value.trim();
      if (!txt) return;
      $('elfInput').value = '';
      await runElfQuestion(state.selectedElf, null, txt);
    };
    $('btnRunAllElves').onclick = async () => {
      $('elfFeed').innerHTML = '';
      await runElfQuestion('megan', 'megan_blizzard', '');
      await runElfQuestion('theo', 'theo_bottleneck', '');
      await runElfQuestion('marcus', 'marcus_policy', '');
    };

    function resizeAllCharts() { Object.values(charts).forEach(c => c && c.resize && c.resize()); }
  window.addEventListener('resize', resizeAllCharts);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resizeAllCharts());
    const mainEl = document.querySelector('.main');
    if (mainEl) ro.observe(mainEl);
  }

    const health = await apiGet('/api/health');
    if (health && health.master_url && document.getElementById('npMasterBackLink')) {
      document.getElementById('npMasterBackLink').href = health.master_url;
    }
    if (health && document.getElementById('npModePill')) {
      const p = document.getElementById('npModePill');
      const live = health.mode === 'live';
      p.textContent = health.mode_label || (live ? 'LIVE ZETARIS' : 'REHEARSAL PREVIEW');
      p.style.color = live ? '#3ee6a8' : '#f6b84c';
      p.style.borderColor = live ? 'rgba(62,230,168,0.5)' : 'rgba(246,184,76,0.5)';
      p.style.background = live ? 'rgba(12,54,42,0.72)' : 'rgba(58,42,14,0.72)';
    }
    state.elves = health.elves || [];
    renderElvesUI();

    await loadOverview();

    if (params.get('tab') && params.get('tab') !== 'command') {
      switchTab(params.get('tab'));
    }
    if (params.get('audit') === '1') {
      $('auditDrawer').classList.add('open');
      await loadAudit();
    }
    if (params.get('elves') === '1') {
      $('elvesDrawer').classList.add('open');
      if (params.get('demo_elves') === '1') {
        await runElfQuestion('megan', 'megan_scope', '');
        await runElfQuestion('theo', 'theo_bottleneck', '');
        await runElfQuestion('marcus', 'marcus_policy', '');
      }
    }
  }

  boot();
})();
