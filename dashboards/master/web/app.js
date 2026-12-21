(() => {
  const $ = (id) => document.getElementById(id);

  function setPillState(el, status, label) {
    if (!el) return;
    el.classList.remove("is-live", "is-rehearsal", "is-offline");
    if (status === "live") el.classList.add("is-live");
    else if (status === "offline") el.classList.add("is-offline");
    else el.classList.add("is-rehearsal");
    if (label) el.textContent = label;
  }

  async function refreshStatus() {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();

      // Global mode pill
      const pill = $("globalModePill");
      const modeText = $("globalModeText");
      if (pill && modeText) {
        pill.classList.remove("is-live", "is-rehearsal");
        pill.classList.add(data.mode === "live" ? "is-live" : "is-rehearsal");
        modeText.textContent = data.mode_label || "REHEARSAL PREVIEW";
      }

      // KPIs
      if (data.kpis) {
        if ($("kpiDeliveries")) $("kpiDeliveries").textContent = data.kpis.global_deliveries;
        if ($("kpiRegions")) $("kpiRegions").textContent = String(data.kpis.global_regions);
        if ($("kpiSources")) $("kpiSources").textContent = String(data.kpis.live_sources);
        if ($("kpiPersonas")) $("kpiPersonas").textContent = String(data.kpis.governed_personas || 3);
      }

      // Dynamic links & badges
      const svcs = data.services || {};
      const map = [
        ["globe", "badge-globe", "link-globe"],
        ["command_centre", "badge-command_centre", "link-command_centre"],
        ["workshop", "badge-workshop", "link-workshop"],
        ["ledger", "badge-ledger", "link-ledger"],
        ["storm_console", "badge-storm_console", "link-storm_console"],
        ["zetaris", "badge-zetaris", "link-zetaris"],
      ];

      for (const [key, badgeId, linkId] of map) {
        const info = svcs[key];
        if (!info) continue;
        setPillState($(badgeId), info.status, info.label);
        const link = $(linkId);
        if (link && info.url) link.href = info.url;
      }

      // Update health strip pills
      const stripMap = {
        globe: svcs.globe,
        command_centre: svcs.command_centre,
        workshop: svcs.workshop,
        storm_console: svcs.storm_console,
        zetaris: svcs.zetaris,
      };
      const ports = data.ports || {};
      if (ports.globe && $("port-globe")) $("port-globe").textContent = "STATION 01 · :" + ports.globe;
      if (ports.command_centre && $("port-command_centre")) $("port-command_centre").textContent = "STATION 02 · :" + ports.command_centre;
      if (ports.workshop_ledger && $("port-workshop")) $("port-workshop").textContent = "STATION 03 · :" + ports.workshop_ledger;
      if (ports.workshop_ledger && $("port-ledger")) $("port-ledger").textContent = "STATION 04 · :" + ports.workshop_ledger;
      if (ports.storm_console && $("port-storm_console")) $("port-storm_console").textContent = "STATION 05 · :" + ports.storm_console;
      if (svcs.zetaris && svcs.zetaris.url && $("port-zetaris")) {
        try {
          const zu = new URL(svcs.zetaris.url);
          const zp = zu.port || (zu.protocol === "https:" ? "443" : "80");
          $("port-zetaris").textContent = "STATION 06 · :" + zp;
        } catch (_) {}
      }
      document.querySelectorAll(".svc-pill").forEach((el) => {
        const k = el.getAttribute("data-svc");
        const info = stripMap[k];
        if (!info) return;
        el.classList.remove("is-live", "is-rehearsal", "is-offline");
        el.classList.add(
          info.status === "live" ? "is-live" : info.status === "offline" ? "is-offline" : "is-rehearsal"
        );
        if (k === "globe" && ports.globe) el.lastChild.textContent = "3D Globe :" + ports.globe;
        if (k === "command_centre" && ports.command_centre) el.lastChild.textContent = "Command Centre :" + ports.command_centre;
        if (k === "workshop" && ports.workshop_ledger) el.lastChild.textContent = "Workshop & Ledger :" + ports.workshop_ledger;
        if (k === "storm_console" && ports.storm_console) el.lastChild.textContent = "Storm Console :" + ports.storm_console;
      });

      // Update Data Source Status Strip
      if (Array.isArray(data.sources)) {
        let onlineCount = 0;
        for (const src of data.sources) {
          if (src.status === "online") onlineCount += 1;
          const el = document.querySelector('.src-pill[data-src="' + src.id + '"]');
          if (!el) continue;
          el.classList.remove("is-online", "is-offline");
          el.classList.add(src.status === "online" ? "is-online" : "is-offline");
          el.title = src.name + " (" + src.role + ") · Port " + src.port + " · " + src.status.toUpperCase();
          const sm = el.querySelector("small");
          if (sm && src.port) sm.textContent = ":" + src.port + " · " + (src.status === "online" ? "ONLINE" : "OFFLINE");
        }
        if ($("sourcesSummary")) {
          $("sourcesSummary").textContent = onlineCount + "/" + data.sources.length + " online";
        }
      }

      if ($("healthTs")) {
        const now = new Date();
        $("healthTs").textContent = "Updated " + now.toLocaleTimeString();
      }
    } catch (err) {
      if ($("healthTs")) $("healthTs").textContent = "Status check retry…";
    }
  }

  // SQL Drawer
  let sqlLoaded = false;
  async function openSqlDrawer() {
    $("sqlBackdrop").classList.remove("hidden");
    $("sqlDrawer").classList.remove("hidden");
    if (sqlLoaded) return;
    try {
      const res = await fetch("/api/sql-examples", { cache: "no-store" });
      const data = await res.json();
      if ($("drawerZetarisUrl") && data.zetaris_url) {
        $("drawerZetarisUrl").textContent = data.zetaris_url;
      }
      const list = $("sqlExamplesList");
      list.innerHTML = "";
      (data.examples || []).forEach((ex) => {
        const card = document.createElement("div");
        card.className = "sql-item";
        card.innerHTML =
          '<div class="sql-item-head">' +
            '<div><h4></h4><div class="sql-meta"></div></div>' +
            '<button type="button" class="copy-btn">Copy SQL</button>' +
          '</div>' +
          '<p class="sql-desc"></p>' +
          '<pre class="sql-code"></pre>';
        card.querySelector("h4").textContent = ex.title;
        card.querySelector(".sql-meta").textContent = ex.engine + " · " + ex.sources;
        card.querySelector(".sql-desc").textContent = ex.description;
        card.querySelector(".sql-code").textContent = ex.sql;
        const btn = card.querySelector(".copy-btn");
        btn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(ex.sql);
            btn.textContent = "Copied!";
            setTimeout(() => (btn.textContent = "Copy SQL"), 1600);
          } catch {
            btn.textContent = "Select & Copy";
          }
        });
        list.appendChild(card);
      });
      sqlLoaded = true;
    } catch {
      $("sqlExamplesList").textContent = "Could not load SQL examples.";
    }
  }

  function closeSqlDrawer() {
    $("sqlBackdrop").classList.add("hidden");
    $("sqlDrawer").classList.add("hidden");
  }

  // Gentle Observatory Snowfall Canvas
  function initSnow() {
    const canvas = $("snowCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);
    const flakes = Array.from({ length: 58 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.9 + Math.random() * 1.9,
      vy: 0.25 + Math.random() * 0.55,
      vx: (Math.random() - 0.5) * 0.35,
      a: 0.25 + Math.random() * 0.55,
    }));

    window.addEventListener("resize", () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    });

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        if (f.x < -4) f.x = w + 4;
        if (f.x > w + 4) f.x = -4;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(244, 240, 224, " + f.a + ")";
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    tick();
  }

  $("openSqlDrawerBtn").addEventListener("click", openSqlDrawer);
  $("cardSqlDrawerBtn").addEventListener("click", openSqlDrawer);
  $("bannerSqlBtn").addEventListener("click", openSqlDrawer);
  $("closeSqlDrawerBtn").addEventListener("click", closeSqlDrawer);
  $("sqlBackdrop").addEventListener("click", closeSqlDrawer);
  $("refreshStatusBtn").addEventListener("click", refreshStatus);

  initSnow();
  refreshStatus();
  setInterval(refreshStatus, 10000);
})();
