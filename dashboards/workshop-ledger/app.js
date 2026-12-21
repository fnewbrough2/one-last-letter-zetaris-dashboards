(() => {
  const qs = new URLSearchParams(window.location.search);
  const state = {
    view: (qs.get("view") || "workshop").toLowerCase() === "ledger" ? "ledger" : "workshop",
    source: (qs.get("source") || "rehearsal").toLowerCase() === "live" ? "live" : "rehearsal",
    mode: (qs.get("mode") || "interactive").toLowerCase(),
    demo: (qs.get("demo") || "").toLowerCase(),
    category: qs.get("category") || "All",
    role: qs.get("role") || "santa",
    workshopData: null,
    ledgerData: null,
    ledgerCache: {},
    displayedRowCount: 250000,
    stemScale: 1.0,
    shutterProgress: 1.0,
    auditVisible: true,
  };

  if (state.mode === "prop") {
    document.body.classList.add("prop-mode");
  }

  const $ = (id) => document.getElementById(id);

  function fmtNum(n) {
    if (n === null || n === undefined) return "UNKNOWN";
    return Number(n).toLocaleString("en-US");
  }

  function fmtShort(n) {
    if (n === null || n === undefined) return "UNKNOWN";
    const v = Number(n);
    if (Math.abs(v) >= 1000000) return (v / 1000000).toFixed(2) + "M";
    if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1) + "k";
    return String(v);
  }

  function matchCategoryName(item, target) {
    if (!item || !target) return false;
    const t = String(target).trim().toLowerCase();
    const c = String(item.category || "").trim().toLowerCase();
    const id = String(item.id || "").trim().toLowerCase();
    if (c === t || id === t) return true;
    if ((t === "plush" || t === "plush / bears") && (c === "plush" || c === "plush / bears" || c.startsWith("plush"))) return true;
    return false;
  }

  function pickPlushCategory(items) {
    const found = (items || []).find((i) => matchCategoryName(i, "Plush"));
    return found ? found.category : ((items && items[0]) ? items[0].category : "All");
  }

  function setHeaderForView() {
    const shellEl = $("shell");
    if (shellEl) shellEl.classList.toggle("scene-ledger", state.view === "ledger");
    const isLedger = state.view === "ledger";
    $("viewWorkshop").classList.toggle("hidden", isLedger);
    $("viewLedger").classList.toggle("hidden", !isLedger);
    $("workshopControls").classList.toggle("hidden", isLedger);
    $("ledgerControls").classList.toggle("hidden", !isLedger);
    $("btnViewWorkshop").classList.toggle("active", !isLedger);
    $("btnViewLedger").classList.toggle("active", isLedger);
    $("btnSrcRehearsal").classList.toggle("active", state.source === "rehearsal");
    $("btnSrcLive").classList.toggle("active", state.source === "live");

    $("brandTitle").textContent = isLedger
      ? "NORTH POLE OBSERVATORY · ENCHANTED PRIVACY LEDGER"
      : "NORTH POLE OBSERVATORY · PEPPERMINT WORKSHOP GAUGE";
    $("brandSub").textContent = isLedger
      ? "Unified Semantic Layer · Zero Trust CBAC, Masking, Denial & Audit"
      : "Unified Semantic Layer · Query Director · PostgreSQL 16 × MySQL 8.4";
  }

  function updateProvenance(payload) {
    const badge = $("provenanceBadge");
    badge.textContent = payload.provenance_badge || (payload.live ? "LIVE ZETARIS" : "REHEARSAL · ILLUSTRATIVE");
    badge.className = "pill " + (payload.live ? "pill-live" : "pill-amber");
  }

  // ---------------- SCENE 04: WORKSHOP ----------------
  function renderWorkshop(data) {
    if (!data) return;
    state.workshopData = data;
    updateProvenance(data);

    const items = data.all_items || data.items || [];
    const rawMax = Math.max(
      200000,
      ...items.flatMap((it) => [Number(it.stock || 0), Number(it.demand || 0)])
    );
    const maxVal = rawMax > 200000 ? Math.ceil(rawMax / 200000) * 200000 : 200000;
    const yTicks = [maxVal, maxVal * 0.75, maxVal * 0.5, maxVal * 0.25, 0];
    ["yTick4", "yTick3", "yTick2", "yTick1", "yTick0"].forEach((id, idx) => {
      const el = $(id);
      if (el) el.textContent = idx === 4 ? "0" : fmtShort(yTicks[idx]);
    });

    // Category buttons in control rail
    const btnHost = $("categoryButtons");
    btnHost.innerHTML = "";
    const cats = ["All", ...items.map((i) => i.category)];
    for (const c of cats) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ctrl-btn" + (state.category.toLowerCase() === c.toLowerCase() ? " active" : "");
      b.textContent = c;
      b.addEventListener("click", () => {
        state.category = c;
        renderWorkshop(state.workshopData);
      });
      btnHost.appendChild(b);
    }

    // Peppermint bars from shared zero baseline
    const barsHost = $("peppermintBars");
    barsHost.innerHTML = "";
    const hasSpotlight = state.category.toLowerCase() !== "all" && items.some((i) => matchCategoryName(i, state.category));
    barsHost.className = "bars-row" + (items.length > 6 ? " compact-cols" : "") + (hasSpotlight ? " has-spotlight" : "");
    barsHost.style.gridTemplateColumns = `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))`;
    const maxStemPx = document.body.classList.contains("prop-mode") ? 355 : 490;
    const scale = Math.max(0.02, Math.min(1.0, state.stemScale));

    for (const it of items) {
      const col = document.createElement("div");
      const isSpot = hasSpotlight && matchCategoryName(it, state.category);
      col.className = "cat-col" + (isSpot ? " spotlight" : "");
      col.setAttribute("role", "listitem");

      const stockKnown = it.stock !== null && it.stock !== undefined;
      const stockH = stockKnown ? Math.max(12, Math.round((Number(it.stock) / maxVal) * maxStemPx * scale)) : 0;
      const demandH = it.demand !== null && it.demand !== undefined
        ? Math.max(12, Math.round((Number(it.demand) / maxVal) * maxStemPx * scale))
        : 0;

      const chipCls = it.state === "SHORTAGE" ? "chip-scarlet" : (it.state === "UNKNOWN" ? "chip-amber" : "chip-mint");
      const isCompact = items.length > 6;
      const chipText = it.state === "UNKNOWN"
        ? "UNKNOWN"
        : (it.state === "SHORTAGE"
            ? (isCompact ? fmtShort(it.gap) : "SHORT " + fmtShort(it.gap))
            : (isCompact ? "+" + fmtShort(it.gap) : "SURPLUS +" + fmtShort(it.gap)));

      col.innerHTML = `
        ${isSpot ? '<span class="spot-pill">SPOTLIGHT</span>' : ''}
        <div class="stems-area">
          <div class="stem-wrap">
            <span class="stem-val ${stockKnown ? "mint" : "amber"}">${stockKnown ? fmtShort(it.stock) : "UNKNOWN"}</span>
            ${stockKnown
              ? `<div class="candy-hook mint" aria-hidden="true"></div><div class="stem-bar mint" style="height:${stockH}px"></div>`
              : `<div class="stem-bar unknown" title="Missing PostgreSQL stock (UNKNOWN, never zero)">?</div>`
            }
          </div>
          <div class="stem-wrap">
            <span class="stem-val crimson">${fmtShort(it.demand)}</span>
            <div class="candy-hook crimson" aria-hidden="true"></div>
            <div class="stem-bar crimson" style="height:${demandH}px"></div>
          </div>
        </div>
        <div class="cat-foot">
          <div class="cat-name">${it.category}</div>
          <span class="cat-chip ${chipCls}">${chipText}</span>
        </div>
      `;
      col.addEventListener("click", () => {
        state.category = it.category;
        renderWorkshop(state.workshopData);
      });
      barsHost.appendChild(col);
    }

    // Theo card reflects selected category (or overall summary)
    const activeItem = state.category.toLowerCase() === "all"
      ? null
      : items.find((i) => matchCategoryName(i, state.category));
    const sum = activeItem
      ? {
          selected_category: activeItem.category,
          state: activeItem.state,
          badge_tone: activeItem.badge_tone,
          theo_line: activeItem.theo_line,
          stock_total: activeItem.stock,
          demand_total: activeItem.demand,
          gap: activeItem.gap,
          coverage_pct: activeItem.coverage_pct,
        }
      : data.summary;

    const theoCard = $("theoCard");
    theoCard.className = "panel theo-panel tone-" + (sum.badge_tone || "mint");
    $("theoCategory").textContent = sum.selected_category || "All Categories";
    const badge = $("theoStateBadge");
    badge.textContent = sum.state || "UNKNOWN";
    badge.className = "state-badge badge-" + (sum.badge_tone || "amber");
    $("theoStockVal").textContent = sum.stock_total === null ? "UNKNOWN" : fmtNum(sum.stock_total);
    $("theoDemandVal").textContent = sum.demand_total === null ? "UNKNOWN" : fmtNum(sum.demand_total);
    $("theoGapVal").textContent =
      sum.gap === null || sum.coverage_pct === null
        ? "UNKNOWN"
        : `${sum.gap >= 0 ? "+" : ""}${fmtShort(sum.gap)} (${sum.coverage_pct}%)`;
    $("theoQuote").textContent = "“" + (sum.theo_line || "") + "”";

    // Telemetry
    const t = data.telemetry || {};
    if (t.build_queues) {
      $("teleQueuesMain").textContent = `${fmtNum(t.build_queues.active)} Active`;
      $("teleQueuesSub").textContent = `${fmtNum(t.build_queues.blocked)} blocked · ${fmtShort(t.build_queues.units_completed)} / ${fmtShort(t.build_queues.units_queued)} built`;
    }
    if (t.elf_shifts) {
      $("teleShiftsMain").textContent = `${fmtNum(t.elf_shifts.on_shift)} On Shift`;
      $("teleShiftsSub").textContent = `${fmtShort(t.elf_shifts.units_built)} units · ${t.elf_shifts.defect_rate_pct}% defect rate`;
    }
    if (t.mail_hubs) {
      $("teleHubsMain").textContent = `${fmtNum(t.mail_hubs.hubs_online)} Online`;
      $("teleHubsSub").textContent = `${fmtNum(t.mail_hubs.letters_today)} letters today · ${fmtShort(t.mail_hubs.backlog_letters)} backlog`;
    }
    $("workshopJoinNote").textContent = data.join_strategy || "";
    $("workshopLatency").textContent = `${Number(data.latency_ms || 0).toFixed(1)} ms`;
  }

  // ---------------- SCENE 05: LEDGER ----------------

  function fmtChildrenCount(millions) {
    if (millions >= 1000) {
      return (millions / 1000).toFixed(2) + "B";
    }
    return Math.round(millions) + "M";
  }

  function catmullRomPath(pts) {
    if (!pts.length) return "";
    if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function evalCatmullRom(pts, u) {
    // u in [0, pts.length - 1]
    const n = pts.length - 1;
    const clamped = Math.max(0, Math.min(n, u));
    const i = Math.min(n - 1, Math.floor(clamped));
    const t = clamped - i;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    const mt = 1 - t;
    const x = mt * mt * mt * p1.x + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * p2.x;
    const y = mt * mt * mt * p1.y + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * p2.y;
    return { x, y };
  }

  function renderNiceNaughtyTrend(trend, progress = 1.0, showNavPolicyPill = false, pulsePhase = 0) {
    const svg = $("trendSvg");
    if (!svg || !trend || !Array.isArray(trend.points) || !trend.points.length) return;

    const pts = trend.points;
    const W = 1180;
    const H = 258;
    const padL = 72;
    const padR = 86;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const yMax = 2100; // 2.10B ceiling for generous headroom above 1.98B

    const xAt = (idx) => padL + (idx / (pts.length - 1)) * plotW;
    const yAt = (m) => padT + plotH - (m / yMax) * plotH;

    const niceCoords = pts.map((p, i) => ({ x: xAt(i), y: yAt(p.nice_m), v: p.nice_m, m: p.month }));
    const naughtyCoords = pts.map((p, i) => ({ x: xAt(i), y: yAt(p.naughty_m), v: p.naughty_m, m: p.month }));

    const niceLine = catmullRomPath(niceCoords);
    const naughtyLine = catmullRomPath(naughtyCoords);
    const baselineY = (padT + plotH).toFixed(1);
    const niceArea = `${niceLine} L ${niceCoords[niceCoords.length - 1].x.toFixed(1)} ${baselineY} L ${niceCoords[0].x.toFixed(1)} ${baselineY} Z`;
    const naughtyArea = `${naughtyLine} L ${naughtyCoords[naughtyCoords.length - 1].x.toFixed(1)} ${baselineY} L ${naughtyCoords[0].x.toFixed(1)} ${baselineY} Z`;

    const clampedProg = Math.max(0.05, Math.min(1.0, progress));
    const u = clampedProg * (pts.length - 1);
    const tipNice = evalCatmullRom(niceCoords, u);
    const tipNaughty = evalCatmullRom(naughtyCoords, u);
    const clipW = Math.max(2, tipNice.x - padL + 2);

    // Interpolated live headline values
    const idxLo = Math.min(pts.length - 2, Math.floor(u));
    const frac = u - idxLo;
    const curNiceM = pts[idxLo].nice_m + (pts[idxLo + 1].nice_m - pts[idxLo].nice_m) * frac;
    const curNaughtyM = pts[idxLo].naughty_m + (pts[idxLo + 1].naughty_m - pts[idxLo].naughty_m) * frac;
    const curTotalM = curNiceM + curNaughtyM;
    const nicePct = ((curNiceM / curTotalM) * 100).toFixed(1);
    const naughtyPct = ((curNaughtyM / curTotalM) * 100).toFixed(1);
    const deltaNice = Math.round(curNiceM - pts[0].nice_m);
    const deltaNaughty = Math.round(curNaughtyM - pts[0].naughty_m);
    const curMonthLabel = pts[Math.min(pts.length - 1, Math.round(u))].month.toUpperCase();

    if ($("trendNiceVal")) $("trendNiceVal").textContent = fmtChildrenCount(curNiceM);
    if ($("trendNaughtyVal")) $("trendNaughtyVal").textContent = fmtChildrenCount(curNaughtyM);
    if ($("trendNiceDelta")) $("trendNiceDelta").textContent = `${nicePct}% · +${deltaNice}M YTD`;
    if ($("trendNaughtyDelta")) $("trendNaughtyDelta").textContent = `${naughtyPct}% · ${deltaNaughty}M YTD`;
    if ($("trendCurMonth")) $("trendCurMonth").textContent = curMonthLabel;

    const navPill = $("trendNavPolicyPill");
    if (navPill) {
      navPill.textContent = trend.nav_policy_pill || "ZERO TRUST POLICY · ROW-LEVEL SPLIT WITHHELD FOR NAV ROLE";
      navPill.classList.toggle("hidden", !showNavPolicyPill);
    }

    const haloR = 11 + Math.sin(pulsePhase * Math.PI * 2) * 2.5;
    const yTicks = [
      { v: 0, lbl: "0" },
      { v: 500, lbl: "500M" },
      { v: 1000, lbl: "1.00B" },
      { v: 1500, lbl: "1.50B" },
      { v: 2000, lbl: "2.00B" },
    ];

    const gridHtml = yTicks.map((tk) => {
      const yy = yAt(tk.v).toFixed(1);
      return `
        <line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="rgba(215,173,116,${tk.v === 0 ? "0.34" : "0.14"})" stroke-width="${tk.v === 0 ? "1.3" : "1"}" ${tk.v === 0 ? "" : 'stroke-dasharray="5 6"'} />
        <text x="${padL - 12}" y="${(Number(yy) + 4.5).toFixed(1)}" text-anchor="end" fill="#D7AD74" font-family="JetBrains Mono, ui-monospace, monospace" font-size="12.5" font-weight="700">${tk.lbl}</text>
      `;
    }).join("");

    const xTicksHtml = pts.map((p, i) => {
      const xx = xAt(i).toFixed(1);
      const isReached = i <= u + 0.05;
      return `
        <line x1="${xx}" y1="${padT + plotH}" x2="${xx}" y2="${padT + plotH + 5}" stroke="rgba(215,173,116,${isReached ? "0.55" : "0.22"})" stroke-width="1.2" />
        <text x="${xx}" y="${H - 8}" text-anchor="middle" fill="${isReached ? "#F7C17A" : "#64748B"}" font-family="JetBrains Mono, ui-monospace, monospace" font-size="12.5" font-weight="700">${p.month}</text>
      `;
    }).join("");

    // Subtle milestone dots on reached months
    const milestoneDots = pts.map((p, i) => {
      if (i > u - 0.15) return "";
      const nx = niceCoords[i].x.toFixed(1), ny = niceCoords[i].y.toFixed(1);
      const ax = naughtyCoords[i].x.toFixed(1), ay = naughtyCoords[i].y.toFixed(1);
      return `
        <circle cx="${nx}" cy="${ny}" r="3.4" fill="#0B1220" stroke="#38D39F" stroke-width="2"/>
        <circle cx="${ax}" cy="${ay}" r="3.4" fill="#0B1220" stroke="#E85D5D" stroke-width="2"/>
      `;
    }).join("");

    // Position floating tip value pills cleanly to the right of the tip
    const tagX = Math.min(W - padR + 10, tipNice.x + 14).toFixed(1);
    const niceTagY = Math.max(padT + 14, tipNice.y - 10).toFixed(1);
    const naughtyTagY = Math.min(padT + plotH - 8, tipNaughty.y + 14).toFixed(1);

    svg.innerHTML = `
      <defs>
        <linearGradient id="niceAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38D39F" stop-opacity="0.34"/>
          <stop offset="65%" stop-color="#38D39F" stop-opacity="0.09"/>
          <stop offset="100%" stop-color="#38D39F" stop-opacity="0.0"/>
        </linearGradient>
        <linearGradient id="naughtyAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#E85D5D" stop-opacity="0.32"/>
          <stop offset="70%" stop-color="#F28C52" stop-opacity="0.08"/>
          <stop offset="100%" stop-color="#E85D5D" stop-opacity="0.0"/>
        </linearGradient>
        <linearGradient id="niceStrokeGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#2BB888"/>
          <stop offset="70%" stop-color="#38D39F"/>
          <stop offset="100%" stop-color="#F7C17A"/>
        </linearGradient>
        <linearGradient id="naughtyStrokeGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#E85D5D"/>
          <stop offset="100%" stop-color="#F28C52"/>
        </linearGradient>
        <filter id="lineGlow" x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="3" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <clipPath id="trendRevealClip">
          <rect x="${padL - 4}" y="0" width="${(clipW + 4).toFixed(1)}" height="${H}"/>
        </clipPath>
      </defs>

      ${gridHtml}
      ${xTicksHtml}

      <!-- Leading edge tracking hairline -->
      <line x1="${tipNice.x.toFixed(1)}" y1="${padT}" x2="${tipNice.x.toFixed(1)}" y2="${padT + plotH}" stroke="rgba(247,193,122,0.34)" stroke-width="1.2" stroke-dasharray="3 4"/>

      <!-- Clipped progressive areas & dual smooth lines -->
      <g clip-path="url(#trendRevealClip)">
        <path d="${niceArea}" fill="url(#niceAreaGrad)"/>
        <path d="${naughtyArea}" fill="url(#naughtyAreaGrad)"/>
        <path d="${niceLine}" fill="none" stroke="url(#niceStrokeGrad)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" filter="url(#lineGlow)"/>
        <path d="${naughtyLine}" fill="none" stroke="url(#naughtyStrokeGrad)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#lineGlow)"/>
        ${milestoneDots}
      </g>

      <!-- Glowing live-tip dots -->
      <circle cx="${tipNice.x.toFixed(1)}" cy="${tipNice.y.toFixed(1)}" r="${haloR.toFixed(1)}" fill="rgba(56,211,159,0.22)"/>
      <circle cx="${tipNice.x.toFixed(1)}" cy="${tipNice.y.toFixed(1)}" r="6" fill="#38D39F" stroke="#F7C17A" stroke-width="2.2"/>
      <circle cx="${tipNice.x.toFixed(1)}" cy="${tipNice.y.toFixed(1)}" r="2.2" fill="#FFFFFF"/>

      <circle cx="${tipNaughty.x.toFixed(1)}" cy="${tipNaughty.y.toFixed(1)}" r="${haloR.toFixed(1)}" fill="rgba(232,93,93,0.22)"/>
      <circle cx="${tipNaughty.x.toFixed(1)}" cy="${tipNaughty.y.toFixed(1)}" r="6" fill="#E85D5D" stroke="#F28C52" stroke-width="2.2"/>
      <circle cx="${tipNaughty.x.toFixed(1)}" cy="${tipNaughty.y.toFixed(1)}" r="2.2" fill="#FFFFFF"/>

      <!-- Crisp floating live-tip value tags -->
      <g transform="translate(${tagX}, ${niceTagY})">
        <rect x="-4" y="-13" width="66" height="22" rx="6" fill="rgba(11,18,32,0.92)" stroke="#38D39F" stroke-width="1.3"/>
        <text x="29" y="2.5" text-anchor="middle" fill="#7CF0C7" font-family="JetBrains Mono, ui-monospace, monospace" font-size="12.5" font-weight="800">${fmtChildrenCount(curNiceM)}</text>
      </g>
      <g transform="translate(${tagX}, ${naughtyTagY})">
        <rect x="-4" y="-13" width="66" height="22" rx="6" fill="rgba(11,18,32,0.92)" stroke="#E85D5D" stroke-width="1.3"/>
        <text x="29" y="2.5" text-anchor="middle" fill="#FFA899" font-family="JetBrains Mono, ui-monospace, monospace" font-size="12.5" font-weight="800">${fmtChildrenCount(curNaughtyM)}</text>
      </g>
    `;
  }

  function renderLedger(data, overrideRowCount = null, trendOpts = null) {
    if (!data) return;
    state.ledgerData = data;
    updateProvenance(data);

    const roleId = data.persona?.id || state.role;
    document.querySelectorAll(".role-card, .role-btn").forEach((el) => {
      el.classList.toggle("active", el.dataset.role === roleId);
    });

    const rowDisplay = overrideRowCount !== null ? Math.round(overrideRowCount) : Number(data.total_rows || 0);
    $("rowOdometer").textContent = fmtNum(rowDisplay);
    $("rowScopeSub").textContent =
      roleId === "nav_elf"
        ? "1 / 12 Sector Groups · NORTH_ATLANTIC Only"
        : `${data.region_count || 12} / 12 Sector Groups · Global`;

    // Raw S3 probe stamp
    const raw = data.raw_probe || {};
    const stamp = $("rawProbeStamp");
    stamp.className = "raw-stamp " + (raw.allowed ? "stamp-allowed" : "stamp-refused");
    $("rawProbeTitle").textContent = raw.status_label || (raw.allowed ? "ALLOWED · HTTP 200" : "HTTP 400 · REFUSED");

    $("colCountPill").textContent = `${(data.visible_cols || []).length} / ${data.total_schema_cols || 15} COLUMNS`;
    $("cacheWipePill").textContent = data.cache_wipe_count > 0
      ? `CACHE WIPED (${data.cache_wipe_count})`
      : "CACHE ISOLATED";

    // Render manifest rows with animated brass shutters
    const colPol = data.column_policy || {};
    const tbody = $("ledgerTbody");
    tbody.innerHTML = "";
    const rows = (data.rows || []).slice(0, 6);

    function shutterCell(colName, val) {
      const pol = colPol[colName] || "CLEAR";
      if (pol === "CLEAR") {
        const display = val === null || val === undefined ? "—" : String(val);
        return `<td><span class="cell-inner">${display}</span></td>`;
      }
      if (pol === "MASKED") {
        const maskedVal = val ? String(val) : "***MASKED***";
        return `<td><span class="cell-inner">${maskedVal}</span><div class="brass-shutter shutter-masked closed">MASKED · ${maskedVal.slice(0, 9)}</div></td>`;
      }
      if (pol === "DENIED") {
        return `<td><span class="cell-inner">NULL</span><div class="brass-shutter shutter-denied closed">DENIED · NULL</div></td>`;
      }
      return `<td><span class="cell-inner"></span><div class="brass-shutter shutter-hidden closed">HIDDEN BY POLICY</div></td>`;
    }

    for (const r of rows) {
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td class="mono-num">${r.household_id || ""}</td>` +
        `<td class="mono-num">${r.sector_group || ""}</td>` +
        `<td class="mono-num">${r.route_id || ""}</td>` +
        shutterCell("recipient_name", r.recipient_name) +
        shutterCell("street_address", r.street_address) +
        shutterCell("nice_score", r.nice_score) +
        shutterCell("behaviour_notes", r.behaviour_notes) +
        shutterCell("naughty_flag", r.naughty_flag === false ? "false" : (r.naughty_flag === true ? "true" : ""));
      tbody.appendChild(tr);
    }

    // Nice / Naughty denominator card
    const nn = data.nice_naughty || {};
    const shutter = $("niceShutter");
    if (nn.status === "PERMITTED") {
      shutter.classList.remove("closed");
      $("nicePctVal").textContent = `${nn.nice_pct}%`;
      $("naughtyPctVal").textContent = `${nn.naughty_pct}%`;
      $("niceCntVal").textContent = fmtNum(nn.nice_count);
      $("naughtyCntVal").textContent = fmtNum(nn.naughty_count);
      $("niceBarFill").style.width = `${nn.nice_pct}%`;
      $("niceMetaLine").textContent = nn.message || "";
    } else {
      shutter.classList.add("closed");
      $("nicePctVal").textContent = "—";
      $("naughtyPctVal").textContent = "—";
      $("niceCntVal").textContent = "—";
      $("naughtyCntVal").textContent = "—";
      $("niceBarFill").style.width = "0%";
      $("niceMetaLine").textContent = "Withheld by Zero Trust policy";
    }

    // Policy matrix
    const p = data.policy || {};
    $("polRowFilter").textContent = p.row_filter || "None";
    $("polMask").textContent = p.mask || "None";
    $("polDeny").textContent = p.deny || "None";
    $("polHide").textContent = p.hide || "None";
    $("ledgerPolicyLine").textContent = `Row Filter: ${p.row_filter || "None"} · Raw S3: ${p.raw_parquet || ""}`;
    $("ledgerLatency").textContent = `${Number(data.latency_ms || 0).toFixed(1)} ms`;

    // Audit drawer
    const aud = data.audit || {};
    $("auditPanel").classList.toggle("hidden", !state.auditVisible);
    $("auditCountBadge").textContent = `${fmtNum(aud.totalCount || 0)} EVENTS`;
    const list = $("auditList");
    list.innerHTML = "";
    for (const rec of (aud.records || []).slice(0, 5)) {
      const li = document.createElement("li");
      li.className = "audit-item";
      li.innerHTML = `
        <div>
          <div class="audit-role">${rec.role}</div>
          <div class="audit-api">${rec.api} · ${rec.ts || ""}</div>
        </div>
        <span class="audit-status ${rec.ok ? "audit-ok" : "audit-fail"}">${rec.ok ? "OK" : "REFUSED"}</span>
      `;
      list.appendChild(li);
    }

    // Query Director row-filter footer (keeps table card balanced when filtered to 3 NORTH_ATLANTIC rows)
    const rff = $("rowFilterFooter");
    if (rff) {
      const isFiltered = roleId === "nav_elf";
      rff.classList.toggle("hidden", !isFiltered);
      if (isFiltered && $("rowFilterText")) {
        $("rowFilterText").textContent =
          "225,000 non-NORTH_ATLANTIC rows pruned at source · 25,000 visible · queried in place";
      }
    }

    // Centerpiece Naughty vs. Nice 12-Month Line Chart
    const tProg = trendOpts && typeof trendOpts.progress === "number" ? trendOpts.progress : 1.0;
    const tPill = trendOpts && typeof trendOpts.showNavPolicyPill === "boolean"
      ? trendOpts.showNavPolicyPill
      : roleId === "nav_elf";
    const tPulse = trendOpts && typeof trendOpts.pulsePhase === "number" ? trendOpts.pulsePhase : 0;
    if (data.nice_naughty_trend) {
      renderNiceNaughtyTrend(data.nice_naughty_trend, tProg, tPill, tPulse);
    }
  }

  async function loadWorkshop() {
    const res = await fetch(`/api/workshop?source=${encodeURIComponent(state.source)}&category=${encodeURIComponent(state.category)}`);
    const data = await res.json();
    renderWorkshop(data);
    return data;
  }

  async function loadLedger(role = state.role) {
    state.role = role;
    const res = await fetch(`/api/ledger?source=${encodeURIComponent(state.source)}&role=${encodeURIComponent(role)}`);
    const data = await res.json();
    state.ledgerCache[role] = data;
    renderLedger(data);
    return data;
  }

  // Controls wiring
  $("btnViewWorkshop").addEventListener("click", () => {
    state.view = "workshop";
    setHeaderForView();
    loadWorkshop();
  });
  $("btnViewLedger").addEventListener("click", () => {
    state.view = "ledger";
    setHeaderForView();
    loadLedger(state.role);
  });
  $("btnSrcRehearsal").addEventListener("click", () => {
    state.source = "rehearsal";
    setHeaderForView();
    state.view === "workshop" ? loadWorkshop() : loadLedger(state.role);
  });
  $("btnSrcLive").addEventListener("click", () => {
    state.source = "live";
    setHeaderForView();
    state.view === "workshop" ? loadWorkshop() : loadLedger(state.role);
  });
  document.querySelectorAll(".role-card, .role-btn").forEach((el) => {
    el.addEventListener("click", () => loadLedger(el.dataset.role));
  });
  $("btnAuditToggle").addEventListener("click", () => {
    state.auditVisible = !state.auditVisible;
    $("auditPanel").classList.toggle("hidden", !state.auditVisible);

  });

  // Deterministic frame-step API for headless 1080p prop clip capture
  window.__part2Prop = {
    async initClip(clipId) {
      document.body.classList.add("prop-mode");
      if (clipId === "workshop") {
        state.view = "workshop";
        state.category = "All";
        state.stemScale = 0.35;
        setHeaderForView();
        await loadWorkshop();
        const items = (state.workshopData && (state.workshopData.all_items || state.workshopData.items)) || [];
        state.category = pickPlushCategory(items);
        renderWorkshop(state.workshopData);
      } else {
        state.view = "ledger";
        state.auditVisible = true;
        setHeaderForView();
        // Preload all 3 roles cleanly for deterministic frame stepping
        for (const r of ["santa", "mrs_claus", "nav_elf"]) {
          const resp = await fetch(`/api/ledger?source=${encodeURIComponent(state.source)}&role=${r}`);
          state.ledgerCache[r] = await resp.json();
        }
        renderLedger(state.ledgerCache["santa"], 250000);
      }
      return { ok: true, clipId };
    },
    stepFrame(clipId, tSec) {
      if (clipId === "workshop") {
        // Gate 3 v2: Plush FIRST & highlighted immediately at t=0.0s (no "All Categories" opener)
        // Smooth stem rise 0.0 - 1.2s starting from 0.35 so frame 1 is unmistakably legible
        const rise = Math.min(1.0, Math.max(0.35, 0.35 + (tSec / 1.2) * 0.65));
        state.stemScale = 1 - Math.pow(1 - rise, 3);
        const items = (state.workshopData && (state.workshopData.all_items || state.workshopData.items)) || [];
        const hasUnknown = items.some((i) => matchCategoryName(i, "Unknown Stock"));
        if (tSec < 4.5) {
          state.category = pickPlushCategory(items);
        } else if (tSec < 8.6) {
          state.category = "Bikes";
        } else {
          state.category = hasUnknown ? "Unknown Stock" : "All";
        }
        renderWorkshop(state.workshopData);
      } else if (clipId === "ledger") {
        // Smooth left-to-right line-chart draw: 0.12 at t=0.0s -> 1.00 at t=8.4s, then gentle pulse hold
        const rawChart = Math.min(1.0, Math.max(0.0, tSec / 8.4));
        const easedChart = rawChart < 1.0 ? 0.12 + 0.88 * (1 - Math.pow(1 - rawChart, 1.35)) : 1.0;
        const pulsePhase = (tSec * 0.75) % 1.0;
        const showNavPolicyPill = tSec >= 9.5;
        const trendOpts = { progress: easedChart, showNavPolicyPill, pulsePhase };

        if (tSec < 3.6) {
          renderLedger(state.ledgerCache["santa"], 250000, trendOpts);
        } else if (tSec < 7.6) {
          renderLedger(state.ledgerCache["mrs_claus"], 250000, trendOpts);
        } else {
          // Smooth odometer roll 250,000 -> 25,000 over 1.2s
          const prog = Math.min(1.0, Math.max(0.0, (tSec - 7.6) / 1.2));
          const eased = 1 - Math.pow(1 - prog, 3);
          const odo = 250000 - (250000 - 25000) * eased;
          renderLedger(state.ledgerCache["nav_elf"], odo, trendOpts);
        }
      }
    },
    getState() {
      return {
        view: state.view,
        source: state.source,
        category: state.category,
        role: state.role,
        ready: Boolean(state.view === "workshop" ? state.workshopData : state.ledgerData),
      };
    },
  };

  setHeaderForView();
  if (state.view === "workshop") {
    loadWorkshop();
  } else {
    loadLedger(state.role);
  }
})();
