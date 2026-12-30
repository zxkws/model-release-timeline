(function () {
  const state = {
    allModels: [],
    filter: "all",
    modality: "all",
    query: "",
    days: 30,
    customFrom: "",
    customTo: "",
    loading: false,
  };

  const els = {
    timeline: document.getElementById("timeline"),
    empty: document.getElementById("empty-state"),
    total: document.getElementById("stat-total"),
    open: document.getElementById("stat-open"),
    prop: document.getElementById("stat-prop"),
    updated: document.getElementById("stat-updated"),
    windowNote: document.getElementById("window-note"),
    sourcePills: document.getElementById("source-pills"),
    search: document.getElementById("search-input"),
    typeChips: Array.from(document.querySelectorAll(".type-chip")),
    modChips: Array.from(document.querySelectorAll(".mod-chip")),
    windowChips: Array.from(document.querySelectorAll(".window-chip")),
    fromDate: document.getElementById("from-date"),
    toDate: document.getElementById("to-date"),
    applyRange: document.getElementById("apply-range"),
    refreshBtn: document.getElementById("refresh-btn"),
    themeToggle: document.getElementById("theme-toggle"),
  };

  function toIsoDate(d) {
    return d.toISOString().slice(0, 10);
  }

  function computeLocalWindow() {
    if (state.customFrom && state.customTo) {
      return {
        windowStart: state.customFrom,
        windowEnd: state.customTo,
        days: null,
      };
    }
    const now = new Date();
    const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const startDate = new Date(endDate.getTime() - (state.days - 1) * 86400000);
    return {
      windowStart: toIsoDate(startDate),
      windowEnd: toIsoDate(endDate),
      days: state.days,
    };
  }

  function initTheme() {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") {
      document.documentElement.setAttribute("data-theme", saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      document.documentElement.setAttribute("data-theme", "dark");
    }

    els.themeToggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("theme", next);
    });
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatHumanDate(isoDate) {
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return parsed.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }

  function formatFetchedTime(isoTimestamp) {
    const parsed = new Date(isoTimestamp);
    if (Number.isNaN(parsed.getTime())) return "Just now";
    return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function getFilteredModels() {
    const q = state.query.trim().toLowerCase();
    return state.allModels
      .filter((m) => {
        if (state.filter !== "all" && m.type !== state.filter) return false;
        if (state.modality !== "all" && !(m.modalities || []).includes(state.modality)) return false;
        if (!q) return true;
        const haystack = [m.name, m.provider, m.license, m.params, (m.modalities || []).join(" "), m.date]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  function renderTimeline() {
    const filtered = getFilteredModels();
    if (filtered.length === 0) {
      els.timeline.innerHTML = "";
      els.empty.classList.remove("hidden");
      return;
    }

    els.empty.classList.add("hidden");
    const groups = new Map();
    for (const model of filtered) {
      if (!groups.has(model.date)) groups.set(model.date, []);
      groups.get(model.date).push(model);
    }

    els.timeline.innerHTML = Array.from(groups.entries())
      .map(([date, models]) => {
        const cards = models
          .map((m) => {
            const isOpen = m.type === "open-weight";
            const typeBadge = isOpen
              ? '<span class="badge badge-open">Open Weights</span>'
              : '<span class="badge badge-prop">Proprietary</span>';
            const licenseBadge = m.license
              ? `<span class="badge badge-neutral">${escapeHtml(m.license)}</span>`
              : "";
            const sourceBadge =
              m.sourceTag && m.sourceTag !== "Verified Curated"
                ? `<span class="badge badge-neutral">${escapeHtml(m.sourceTag)}</span>`
                : "";
            const modBadges = (m.modalities || []).map((mod) => `<span class="mod-tag mod-${escapeHtml(mod)}">${escapeHtml(mod)}</span>`).join("");
            const metaRow = (modBadges || m.params) ? `<div class="meta-row">${modBadges}${m.params ? `<span class="meta-params">${escapeHtml(m.params)}</span>` : ""}</div>` : "";

            const hasDirectX = (m.evalLinks || []).some((l) => /x\.com|twitter\.com/i.test(l.url || ""));
            const xSearchUrl = "https://x.com/search?q=" + encodeURIComponent(m.name + " benchmark OR release") + "&f=live";
            const xSearchLink = hasDirectX ? "" : `<li><a class="eval-link x-search-link" href="${escapeHtml(xSearchUrl)}" target="_blank" rel="noopener noreferrer"><span class="link-kind kind-x">X</span><span>X 搜索: ${escapeHtml(m.name)}</span><span class="eval-source">Live Search ↗</span></a></li>`;
            const links = (m.evalLinks || [])
              .map(
                (link) => `
                <li>
                  <a
                    class="eval-link"
                    href="${escapeHtml(link.url)}"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    ${link.kind ? `<span class="link-kind kind-${escapeHtml(link.kind.toLowerCase())}">${escapeHtml(link.kind)}</span>` : ""}
                    <span>${escapeHtml(link.title)}</span>
                    <span class="eval-source">${escapeHtml(link.source)} ↗</span>
                  </a>
                </li>`
              )
              .join("");

            return `
              <article class="model-card type-${escapeHtml(m.type)}">
                <div class="card-head">
                  <div>
                    <h2 class="model-name">${escapeHtml(m.name)}</h2>
                    <div class="provider-line">${escapeHtml(m.provider)}</div>
                  </div>
                  <div class="badges">
                    ${typeBadge}
                    ${licenseBadge}
                    ${sourceBadge}
                  </div>
                </div>
                ${metaRow}
                <div class="eval-section">
                  <span class="eval-label">Articles, Papers &amp; Benchmarks</span>
                  <ul class="eval-list">${links}${xSearchLink}</ul>
                </div>
              </article>
            `;
          })
          .join("");

        return `
          <section class="date-group">
            <div class="date-rail">
              <span class="date-badge">${escapeHtml(date)}</span>
              <span class="date-human">${escapeHtml(formatHumanDate(date))}</span>
            </div>
            <div class="group-cards">${cards}</div>
          </section>
        `;
      })
      .join("");
  }

  function renderSources(sources) {
    if (!sources) {
      els.sourcePills.innerHTML = "";
      return;
    }
    const labels = [
      ["huggingface", "Hugging Face"],
      ["openrouter", "OpenRouter"],
      ["modelsdev", "models.dev"],
      ["curated", "Curated"],
      ["papers", "HF Papers"],
      ["hn", "HN"],
      ["blogs", "Blogs"],
    ];
    els.sourcePills.innerHTML = labels
      .map(([key, label]) => {
        const s = sources[key];
        if (!s) return "";
        const cls = s.ok ? "source-pill ok" : "source-pill err";
        const text = s.ok ? `${label}: ${s.count}` : `${label}: offline`;
        return `<span class="${cls}">${escapeHtml(text)}</span>`;
      })
      .join("");
  }

  function updateStats(payload) {
    const models = payload.models || [];
    els.total.textContent = String(models.length);
    els.open.textContent = String(models.filter((m) => m.type === "open-weight").length);
    els.prop.textContent = String(models.filter((m) => m.type === "proprietary").length);
    els.updated.textContent = formatFetchedTime(payload.fetchedAt);
    els.fromDate.value = payload.windowStart || "";
    els.toDate.value = payload.windowEnd || "";
    els.windowNote.textContent = `Live window: ${payload.windowStart} → ${payload.windowEnd} (${payload.days}d)`;
    renderSources(payload.sources);
  }

  async function loadModels({ refresh = false } = {}) {
    state.loading = true;
    els.refreshBtn.disabled = true;
    els.windowNote.textContent = refresh ? "Refreshing live feeds…" : "Fetching latest releases…";

    const params = new URLSearchParams();
    if (state.customFrom && state.customTo) {
      params.set("from", state.customFrom);
      params.set("to", state.customTo);
    } else {
      params.set("days", String(state.days));
    }
    if (refresh) params.set("refresh", "1");

    try {
      const apiRes = await fetch(`/api/models?${params.toString()}`, {
        cache: refresh ? "no-store" : "default",
      });
      if (!apiRes.ok) throw new Error(`API ${apiRes.status}`);
      const payload = await apiRes.json();
      state.allModels = Array.isArray(payload.models) ? payload.models : [];
      updateStats(payload);
      renderTimeline();
    } catch {
      // Clean fallback for local file preview without Vercel serverless runtime
      try {
        const res = await fetch("./data/models.json", { cache: "no-store" });
        const data = await res.json();
        const win = computeLocalWindow();
        const filtered = (data.models || []).filter(
          (m) => m.date >= win.windowStart && m.date <= win.windowEnd
        );
        state.allModels = filtered;
        updateStats({
          fetchedAt: new Date().toISOString(),
          windowStart: win.windowStart,
          windowEnd: win.windowEnd,
          days: win.days || state.days,
          sources: {
            curated: { ok: true, count: filtered.length },
            openrouter: { ok: false, count: 0 },
            huggingface: { ok: false, count: 0 },
          },
          models: filtered,
        });
        renderTimeline();
      } catch (err) {
        els.timeline.innerHTML = `<div class="empty-state">Failed to load model data: ${escapeHtml(
          err.message
        )}</div>`;
      }
    } finally {
      state.loading = false;
      els.refreshBtn.disabled = false;
    }
  }

  function bindEvents() {
    els.modChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        state.modality = chip.dataset.mod || "all";
        els.modChips.forEach((c) => c.classList.toggle("active", c === chip));
        renderTimeline();
      });
    });

    els.typeChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        state.filter = chip.dataset.filter || "all";
        els.typeChips.forEach((c) => c.classList.toggle("active", c === chip));
        renderTimeline();
      });
    });

    els.windowChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        state.days = parseInt(chip.dataset.days || "30", 10);
        state.customFrom = "";
        state.customTo = "";
        els.windowChips.forEach((c) => c.classList.toggle("active", c === chip));
        loadModels();
      });
    });

    els.applyRange.addEventListener("click", () => {
      const from = els.fromDate.value;
      const to = els.toDate.value;
      if (!from || !to || from > to) return;
      state.customFrom = from;
      state.customTo = to;
      els.windowChips.forEach((c) => c.classList.remove("active"));
      loadModels();
    });

    els.refreshBtn.addEventListener("click", () => loadModels({ refresh: true }));

    els.search.addEventListener("input", (event) => {
      state.query = event.target.value || "";
      renderTimeline();
    });
  }

  initTheme();
  bindEvents();
  loadModels();
})();
