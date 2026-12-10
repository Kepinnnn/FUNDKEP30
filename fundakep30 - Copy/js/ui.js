/**
 * FUNDAKEP30 — UI Module (ui.js)
 * ============================================================
 * Handles all DOM rendering, page switching, filters,
 * status indicators, and responsive UI logic.
 */

const UI = (() => {

  // ── State ────────────────────────────────────────────────
  let _statusFilter = 'ALL';
  let _emitenViewMode = 'table';   // 'table' | 'cards'
  let _isMobile = false;
  let _historisSelection = null;   // null = auto (1st ticker on mobile, ALL on desktop)
  let _historisRenderKey = '';
  const onSearchInput = debounce(() => filterEmiten(), 80);

  // ── Init ─────────────────────────────────────────────────
  function init() {
    checkViewport(true);
    requestAnimationFrame(updateNavPills);
    window.addEventListener('resize', debounce(() => checkViewport(false), 250));
    updateMarketStatus();
    // Update market status every minute
    setInterval(updateMarketStatus, 60_000);
  }

  function checkViewport(isInitial = false) {
    const wasMobile = _isMobile;
    _isMobile = window.innerWidth <= 768;
    if (isInitial || _isMobile !== wasMobile) {
      setEmitenViewMode(_isMobile ? 'cards' : 'table');
      if (!isInitial) filterEmiten();
    }
    updateNavPills();
  }

  function updateNavPills() {
    // Desktop sliding glass pill
    const activeDesktop = document.querySelector('.desktop-nav .nav-item.active');
    const desktopPill   = document.getElementById('desktop-nav-pill');
    if (activeDesktop && desktopPill && activeDesktop.offsetWidth > 0) {
      desktopPill.style.width = `${activeDesktop.offsetWidth}px`;
      desktopPill.style.transform = `translateX(${activeDesktop.offsetLeft}px)`;
      desktopPill.style.opacity = '1';
    }
    // Mobile floating glass pill
    const bottomNav = document.getElementById('bottom-nav');
    const mobileBtns = [...document.querySelectorAll('.bottom-nav-item')];
    const activeIdx = mobileBtns.findIndex(b => b.classList.contains('active'));
    if (bottomNav && activeIdx >= 0) {
      bottomNav.style.setProperty('--active-idx', String(activeIdx));
    }
  }

  // ── Debounce ─────────────────────────────────────────────
  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  // ── Loading State ─────────────────────────────────────────
  function showLoading(text) {
    const overlay = document.getElementById('loading-overlay');
    const sub     = document.getElementById('loading-sub-text');
    if (overlay) overlay.classList.remove('hidden');
    if (sub && text) sub.textContent = text;
  }

  function hideLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
      setTimeout(() => overlay.classList.add('hidden'), 300);
    }
  }

  // ── Error / Cache Banners ─────────────────────────────────
  function showError(msg) {
    const banner  = document.getElementById('error-banner');
    const msgEl   = document.getElementById('error-message');
    if (banner) banner.classList.remove('hidden');
    if (msgEl)  msgEl.textContent = msg;
  }

  function hideError() {
    const banner = document.getElementById('error-banner');
    if (banner) banner.classList.add('hidden');
  }

  function dismissError() { hideError(); }

  function showCacheBanner() {
    const el = document.getElementById('cache-banner');
    if (el) el.classList.remove('hidden');
  }

  function hideCacheBanner() {
    const el = document.getElementById('cache-banner');
    if (el) el.classList.add('hidden');
  }

  // ── Refresh Button ────────────────────────────────────────
  function setRefreshing(isRefreshing) {
    const btn  = document.getElementById('btn-refresh-main');
    const icon = document.getElementById('refresh-icon');
    if (btn)  btn.classList.toggle('refreshing', isRefreshing);
    if (icon) icon.style.animation = isRefreshing ? 'spin 1s linear infinite' : '';
  }

  // ── Sync Time ────────────────────────────────────────────
  function updateSyncTime(date) {
    if (!date) return;
    const h = String(date.getHours()).padStart(2,'0');
    const m = String(date.getMinutes()).padStart(2,'0');
    const s = String(date.getSeconds()).padStart(2,'0');
    const timeStr = `${h}:${m}:${s} WIB`;

    const els = ['sync-value', 'mobile-sync-value'];
    els.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = timeStr;
    });
  }

  // ── Market Status Indicator ───────────────────────────────
  function updateMarketStatus() {
    const isLive = Data.isMarketHours();
    const indicators = [
      { dot: 'live-dot',        label: 'live-label',        wrap: 'live-indicator' },
      { dot: 'mobile-live-dot', label: 'mobile-live-label', wrap: 'mobile-live-indicator' }
    ];
    indicators.forEach(({ dot, label, wrap }) => {
      const dotEl   = document.getElementById(dot);
      const labelEl = document.getElementById(label);
      const wrapEl  = document.getElementById(wrap);
      if (!dotEl || !labelEl || !wrapEl) return;
      wrapEl.classList.remove('live', 'closed', 'error');
      if (isLive) {
        wrapEl.classList.add('live');
        labelEl.textContent = 'LIVE';
      } else {
        wrapEl.classList.add('closed');
        labelEl.textContent = 'MARKET CLOSED';
      }
    });
  }

  // ── Navigation ───────────────────────────────────────────
  function navigate(pageId) {
    Charts.hideMainTooltip?.();
    // Hide all pages
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    // Show target page
    const page = document.getElementById('page-' + pageId);
    if (page) page.classList.add('active');

    // Update nav active state — desktop
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === pageId);
    });
    // Update nav active state — mobile bottom nav
    document.querySelectorAll('.bottom-nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === pageId);
    });
    requestAnimationFrame(updateNavPills);

    // Update URL hash
    try {
      history.replaceState(null, '', '#' + pageId);
    } catch {}

    // Render page-specific content
    if (pageId === 'historis') {
      Charts.initSectorChart();
      renderHistorisTable();
    }
  }

  // ── Format Helpers ────────────────────────────────────────
  function fmt(n, decimals = 2) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return n.toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function fmtPct(n, plusSign = true) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const sign = plusSign && n > 0 ? '+' : '';
    return `${sign}${n.toFixed(2)}%`;
  }

  function fmtIDR(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return n.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  function colorClass(n) {
    if (n > 0)  return 'positive';
    if (n < 0)  return 'negative';
    return 'neutral';
  }

  function badgeClass(n) {
    if (n > 0)  return 'change-badge positive';
    if (n < 0)  return 'change-badge negative';
    return 'change-badge neutral';
  }

  // ── Dashboard: KPI Cards ──────────────────────────────────
  function renderKPICards() {
    const kpi = Data.getKPIData();
    if (!kpi) return;

    // FDK30
    setEl('kpi-fdk-value',  fmt(kpi.fdkLatest,  2));
    setEl('kpi-fdk-badge',  fmtPct(kpi.fdkReturn), badgeClass(kpi.fdkReturn));

    // IHSG 100
    setEl('kpi-ihsg-value', fmt(kpi.ihsgLatest, 2));
    setEl('kpi-ihsg-badge', fmtPct(kpi.ihsgReturn), badgeClass(kpi.ihsgReturn));

    // Alpha
    const alphaStr = kpi.alpha !== null ? `${kpi.alpha >= 0 ? '+' : ''}${fmt(kpi.alpha, 2)} pts` : '—';
    setEl('kpi-alpha-value', alphaStr);
    setEl('kpi-alpha-badge', fmtPct(kpi.alphaReturn), badgeClass(kpi.alphaReturn));

    // Roster
    setEl('kpi-roster-value', `${kpi.emitenCount} / ${CONFIG.INDEX_CONSTITUENTS}`);
    const wr = kpi.winRate;
    setEl('kpi-winrate-badge', `${wr.toFixed(1)}%`, wr >= 50 ? 'change-badge positive' : 'change-badge negative');
    setEl('kpi-roster-sub', `${kpi.outperformCount} / ${kpi.emitenCount} emiten OUTPERFORM`);
  }

  // ── Dashboard: Top/Bottom Performers ─────────────────────
  function renderPerformers() {
    const { gainers, laggards } = Data.getTopPerformers();

    function renderList(containerId, items, isGainer) {
      const container = document.getElementById(containerId);
      if (!container) return;
      if (!items || items.length === 0) {
        container.innerHTML = '<p style="padding:1rem;color:#64748B;font-size:.8rem;text-align:center;">Data belum tersedia</p>';
        return;
      }
      container.innerHTML = items.map((e, i) => `
        <div class="performer-item">
          <span class="performer-rank">${i + 1}</span>
          <div class="performer-info">
            <div class="performer-ticker">${e.ticker}</div>
            <div class="performer-price">Rp ${fmtIDR(e.nowPrice)}</div>
          </div>
          <span class="performer-return ${isGainer ? 'gainer-return' : 'laggard-return'}">
            ${fmtPct(e.returnPct)}
          </span>
        </div>
      `).join('');
    }

    renderList('top-gainers',  gainers,  true);
    renderList('top-laggards', laggards, false);
  }

  // ── Dashboard: Summary Table ──────────────────────────────
  function renderSummaryTable() {
    const tbody = document.getElementById('summary-table-body');
    if (!tbody) return;

    const m = Data.getSummaryMetrics();
    if (!m) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#64748B;padding:2rem;">Data belum tersedia</td></tr>';
      return;
    }

    const rows = [
      ['Base Level',          fmt(100, 2),          fmt(100, 2)],
      ['Latest Close',        fmt(m.fdk.latest, 2), fmt(m.ihsg.latest, 2)],
      ['Cumulative Return',   fmtPct(m.fdk.cumRet), fmtPct(m.ihsg.cumRet)],
      ['Period High',         fmt(m.fdk.high, 2),   fmt(m.ihsg.high, 2)],
      ['Period Low',          fmt(m.fdk.low, 2),    fmt(m.ihsg.low, 2)],
      ['Max Drawdown',        fmtPct(m.fdk.maxDD),  fmtPct(m.ihsg.maxDD)],
      ['Price Range',         fmt(m.fdk.range, 2),  fmt(m.ihsg.range, 2)],
      ['Daily Volatility (σ)',fmt(m.fdk.stdDev, 2), fmt(m.ihsg.stdDev, 2)],
      ['Hari di Atas Base 100', `${m.fdk.aboveBase} / ${m.tradingDays} hari`, `${m.ihsg.aboveBase} / ${m.tradingDays} hari`]
    ];

    tbody.innerHTML = rows.map(([label, fdkVal, ihsgVal]) => `
      <tr>
        <td class="metric-label">${label}</td>
        <td class="text-right metric-val-fdk">${fdkVal}</td>
        <td class="text-right metric-val-ihsg">${ihsgVal}</td>
      </tr>
    `).join('');
  }

  // ── Emiten: Render table rows or cards ───────────────────
  function renderEmiten(emiten) {
    // Populate sector filter
    const sectorSelect = document.getElementById('emiten-sector-filter');
    if (sectorSelect) {
      const sectors = [...new Set(emiten.map(e => e.sector))].sort();
      const currentVal = sectorSelect.value;
      sectorSelect.innerHTML = `<option value="">Semua Sektor</option>` +
        sectors.map(s => `<option value="${s}"${s === currentVal ? ' selected' : ''}>${s}</option>`).join('');
    }

    filterEmiten(emiten);
  }

  function filterEmiten(allEmiten) {
    const data = allEmiten || (Data.hasilReturn?.emiten || []);
    const query  = (document.getElementById('emiten-search')?.value || '').toLowerCase().trim();
    const sector = document.getElementById('emiten-sector-filter')?.value || '';
    const sortBy = document.getElementById('emiten-sort')?.value || 'return-desc';

    let filtered = data.filter(e => {
      const matchQuery  = !query || e.ticker.toLowerCase().includes(query) || e.name.toLowerCase().includes(query);
      const matchSector = !sector || e.sector === sector;
      const matchStatus = _statusFilter === 'ALL' || e.status === _statusFilter;
      return matchQuery && matchSector && matchStatus;
    });

    // Sort
    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'return-asc':  return a.returnPct - b.returnPct;
        case 'alpha':       return a.ticker.localeCompare(b.ticker);
        case 'alpha-desc':  return b.ticker.localeCompare(a.ticker);
        default:            return b.returnPct - a.returnPct;
      }
    });

    // Update shown count
    setEl('shown-count', `${filtered.length} emiten`);

    // Render footer stats
    if (filtered.length > 0) {
      const avg = filtered.reduce((s, e) => s + e.returnPct, 0) / filtered.length;
      const kpi = Data.getKPIData();
      const spread = kpi?.ihsgReturn !== null ? (avg - (kpi?.ihsgReturn || 0)) : null;
      setEl('avg-return-val', fmtPct(avg), colorClass(avg));
      if (spread !== null) setEl('spread-val', fmtPct(spread), colorClass(spread));
    }

    // Render based on view mode
    if (_emitenViewMode === 'table') {
      renderEmitenTable(filtered);
    } else {
      renderEmitenCards(filtered);
    }
  }

  function renderEmitenTable(data) {
    const tbody = document.getElementById('emiten-table-body');
    if (!tbody) return;

    if (data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:2.5rem;color:#64748B;">
        Tidak ada emiten yang sesuai filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.map((e, i) => {
      const retClass  = colorClass(e.returnPct);
      const chgClass  = colorClass(e.changeIDR);
      const statusCls = e.status === 'OUTPERFORM' ? 'outperform' : 'underperform';
      return `
        <tr>
          <td class="col-no">${i + 1}</td>
          <td class="col-ticker"><strong>${escHtml(e.ticker)}</strong></td>
          <td class="col-name" title="${escHtml(e.name)}">${escHtml(e.name)}</td>
          <td class="col-sector"><span class="sector-badge">${escHtml(e.sector)}</span></td>
          <td class="col-price-init text-right">Rp ${fmtIDR(e.initPrice)}</td>
          <td class="col-price-now text-right">Rp ${fmtIDR(e.nowPrice)}</td>
          <td class="col-change text-right ${chgClass}">${e.changeIDR >= 0 ? '+' : ''}${fmtIDR(e.changeIDR)}</td>
          <td class="col-return text-right ${retClass}">${fmtPct(e.returnPct)}</td>
          <td class="col-status"><span class="status-badge ${statusCls}">${e.status}</span></td>
          <td class="col-spark">
            <canvas class="sparkline-canvas" width="80" height="28"
              data-sparkline="${encodeSparkline(e.sparkline)}"
              data-positive="${e.returnPct >= 0}"></canvas>
          </td>
        </tr>
      `;
    }).join('');

    // Draw sparklines
    requestAnimationFrame(() => {
      tbody.querySelectorAll('.sparkline-canvas').forEach(canvas => {
        try {
          const data   = decodeSparkline(canvas.dataset.sparkline);
          const isPos  = canvas.dataset.positive === 'true';
          Charts.drawSparkline(canvas, data, isPos);
        } catch {}
      });
    });
  }

  function renderEmitenCards(data) {
    const container = document.getElementById('emiten-cards-container');
    if (!container) return;

    if (data.length === 0) {
      container.innerHTML = `<p style="text-align:center;padding:2rem;color:#64748B;font-size:.85rem;">
        Tidak ada emiten yang sesuai filter.</p>`;
      return;
    }

    container.innerHTML = data.map((e, i) => {
      const retClass  = colorClass(e.returnPct);
      const chgClass  = colorClass(e.changeIDR);
      const statusCls = e.status === 'OUTPERFORM' ? 'outperform' : 'underperform';
      return `
        <div class="emiten-card" style="--stagger-i: ${Math.min(i, 12)}">
          <div class="ec-left">
            <div class="ec-ticker">${escHtml(e.ticker)}</div>
            <div class="ec-name">${escHtml(e.name)}</div>
            <div class="ec-badges">
              <span class="sector-badge" style="font-size:.62rem">${escHtml(e.sector)}</span>
              <span class="status-badge ${statusCls}" style="font-size:.62rem">${e.status}</span>
            </div>
          </div>
          <div class="ec-middle">
            <span class="ec-price">Rp ${fmtIDR(e.nowPrice)}</span>
            <span class="ec-change ${chgClass}">${e.changeIDR >= 0 ? '+' : ''}${fmtIDR(e.changeIDR)}</span>
          </div>
          <div class="ec-right">
            <span class="ec-return ${retClass}">${fmtPct(e.returnPct)}</span>
            <canvas class="ec-sparkline" width="60" height="22"
              data-sparkline="${encodeSparkline(e.sparkline)}"
              data-positive="${e.returnPct >= 0}"></canvas>
          </div>
        </div>
      `;
    }).join('');

    // Draw sparklines
    requestAnimationFrame(() => {
      container.querySelectorAll('[data-sparkline]').forEach(canvas => {
        try {
          const data  = decodeSparkline(canvas.dataset.sparkline);
          const isPos = canvas.dataset.positive === 'true';
          Charts.drawSparkline(canvas, data, isPos);
        } catch {}
      });
    });
  }

  // ── Historis Table ────────────────────────────────────────
  function populateHistorisSelect(activeTickers) {
    const sel = document.getElementById('historis-ticker-select');
    if (!sel) return;

    const emitenMap = {};
    (Data.hasilReturn?.emiten || []).forEach(e => { emitenMap[e.ticker] = e.name; });

    // Default: on mobile pick first ticker (no horizontal scroll), on desktop ALL
    if (!_historisSelection) {
      _historisSelection = _isMobile ? (activeTickers[0] || 'IHSG_CLOSE') : 'ALL';
    }

    const tickersSig = activeTickers.join(',');
    if (sel.dataset.sig !== tickersSig) {
      sel.dataset.sig = tickersSig;
      const opts = [
        ...activeTickers.map(t => {
          const label = emitenMap[t] ? `${t} — ${emitenMap[t]}` : t;
          return `<option value="${escHtml(t)}">${escHtml(label)}</option>`;
        }),
        `<option value="IHSG_CLOSE">IHSG Close (Indeks Harga Gabungan)</option>`,
        `<option value="ALL">Semua Emiten (Matriks Penuh · ${activeTickers.length})</option>`
      ];
      sel.innerHTML = opts.join('');
    }
    sel.value = _historisSelection;
    if (!sel.value) {
      _historisSelection = activeTickers[0] || 'ALL';
      sel.value = _historisSelection;
    }
  }

  function onHistorisFilterChange() {
    const sel = document.getElementById('historis-ticker-select');
    if (sel) _historisSelection = sel.value;
    renderHistorisTable();
  }

  function renderHistorisTable() {
    const loading  = document.getElementById('historis-loading');
    const wrapper  = document.getElementById('historis-scroll-wrapper');
    const table    = document.getElementById('historis-table');
    const thead    = document.getElementById('historis-thead');
    const tbody    = document.getElementById('historis-tbody');
    const metaEl   = document.getElementById('historis-ticker-meta');
    if (!thead || !tbody) return;

    if (!Data.detailPortfolio) {
      if (loading) loading.classList.remove('hidden');
      return;
    }

    if (loading) loading.classList.add('hidden');
    if (wrapper) wrapper.style.display = 'block';

    const { historicalRows, activeTickers, tickerMeta = {} } = Data.detailPortfolio;

    // Update stats cards & dropdown
    renderHistorisStats();
    populateHistorisSelect(activeTickers);

    const sel = _historisSelection || 'ALL';
    const lastHist = historicalRows[historicalRows.length - 1];
    const renderKey = `${sel}|${historicalRows.length}|${lastHist?.date || ''}|${lastHist?.fdk30 || ''}`;
    if (_historisRenderKey === renderKey && tbody.children.length > 0) return;
    _historisRenderKey = renderKey;

    const isFocused = sel !== 'ALL';
    if (table) table.classList.toggle('focused-mode', isFocused);

    // Update meta pill
    if (metaEl) {
      if (sel === 'ALL') {
        metaEl.textContent = `${activeTickers.length} Emiten Aktif · Geser ke samping`;
      } else if (sel === 'IHSG_CLOSE') {
        metaEl.textContent = `Benchmark IHSG Harian`;
      } else {
        const meta = tickerMeta[sel];
        metaEl.textContent = meta
          ? `${meta.status || 'ACTIVE'}${meta.entryDate ? ' · Entry ' + meta.entryDate : ''}${meta.exitDate ? ' · Exit ' + meta.exitDate : ''}`
          : `${sel} · ACTIVE`;
      }
    }

    if (isFocused) {
      // Clean 4-column table (no horizontal scroll needed on mobile!)
      const colTitle = sel === 'IHSG_CLOSE' ? 'IHSG Close' : sel;
      const meta = sel !== 'IHSG_CLOSE' ? tickerMeta[sel] : null;
      const metaSub = meta ? `${meta.status || 'ACTIVE'}${meta.entryDate ? ' · ' + meta.entryDate : ''}` : '';

      thead.innerHTML = `<tr>
        <th>Tanggal</th>
        <th class="ht-header-ihsg">IHSG 100</th>
        <th class="ht-header-fdk">FDK30</th>
        <th class="ht-header-ticker">${escHtml(colTitle)}${metaSub ? `<div class="ht-meta">${escHtml(metaSub)}</div>` : ''}</th>
      </tr>`;

      tbody.innerHTML = historicalRows.map(r => {
        let valStr = '—';
        if (sel === 'IHSG_CLOSE') {
          valStr = r.ihsgClose !== null ? fmt(r.ihsgClose, 2) : '—';
        } else {
          const v = r.tickers[sel];
          valStr = v !== null && v !== undefined ? `Rp ${fmtIDR(v)}` : '—';
        }
        return `<tr>
          <td>${escHtml(r.dateLabel || r.date)}</td>
          <td>${r.ihsg100 !== null ? fmt(r.ihsg100, 2) : '—'}</td>
          <td>${fmt(r.fdk30, 2)}</td>
          <td class="ht-focused-val">${valStr}</td>
        </tr>`;
      }).join('');
      return;
    }

    // Full matrix mode (3 sticky left cols: Tanggal, IHSG 100, FDK30, then IHSG Close, then active tickers)
    thead.innerHTML = `<tr>
      <th>Tanggal</th>
      <th class="ht-header-ihsg">IHSG 100</th>
      <th class="ht-header-fdk">FDK30</th>
      <th>IHSG Close</th>
      ${activeTickers.map(t => {
        const meta = tickerMeta[t];
        const metaStr = meta
          ? `${meta.status || 'ACTIVE'}${meta.entryDate ? ' · ' + meta.entryDate : ''}${meta.exitDate ? ' → ' + meta.exitDate : ''}`
          : 'ACTIVE';
        return `<th class="ht-header-ticker">${escHtml(t)}<div class="ht-meta">${escHtml(metaStr)}</div></th>`;
      }).join('')}
    </tr>`;

    // Build body
    const CHUNK = 50;  // render in chunks to avoid blocking
    let rowIdx = 0;
    tbody.innerHTML = '';

    function renderChunk() {
      const frag = document.createDocumentFragment();
      const end  = Math.min(rowIdx + CHUNK, historicalRows.length);
      for (let i = rowIdx; i < end; i++) {
        const r = historicalRows[i];
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${escHtml(r.dateLabel || r.date)}</td>
          <td>${r.ihsg100 !== null ? fmt(r.ihsg100, 2) : '—'}</td>
          <td>${fmt(r.fdk30, 2)}</td>
          <td>${r.ihsgClose !== null ? fmt(r.ihsgClose, 2) : '—'}</td>
          ${activeTickers.map(t => {
            const v = r.tickers[t];
            return `<td>${v !== null && v !== undefined ? fmtIDR(v) : '—'}</td>`;
          }).join('')}
        `;
        frag.appendChild(tr);
      }
      tbody.appendChild(frag);
      rowIdx = end;
      if (rowIdx < historicalRows.length) {
        requestIdleCallback ? requestIdleCallback(renderChunk) : setTimeout(renderChunk, 10);
      }
    }

    renderChunk();
  }

  function renderHistorisStats() {
    const m = Data.getSummaryMetrics();
    if (!m) return;
    setEl('hs-trading-days', `${m.tradingDays} hari`);
    setEl('hs-date-range',   m.dateRange);
    setEl('hs-fdk-high',     fmt(m.fdk.high,  2));
    setEl('hs-fdk-low',      fmt(m.fdk.low,   2));
    setEl('hs-ihsg-high',    fmt(m.ihsg.high, 2));
    setEl('hs-ihsg-low',     fmt(m.ihsg.low,  2));
  }

  // ── View Toggle (emiten) ──────────────────────────────────
  function toggleEmitenView() {
    const newMode = _emitenViewMode === 'table' ? 'cards' : 'table';
    setEmitenViewMode(newMode);
    filterEmiten();
  }

  function setEmitenViewMode(mode) {
    _emitenViewMode = mode;
    const tableView  = document.getElementById('emiten-table-view');
    const cardView   = document.getElementById('emiten-card-view');
    const toggleIcon = document.getElementById('view-toggle-icon');
    const toggleLbl  = document.getElementById('view-toggle-label');

    if (mode === 'cards') {
      tableView?.classList.add('hidden');
      cardView?.classList.remove('hidden');
      if (toggleIcon) toggleIcon.textContent = '⊟';
      if (toggleLbl)  toggleLbl.textContent  = 'Kartu';
    } else {
      tableView?.classList.remove('hidden');
      cardView?.classList.add('hidden');
      if (toggleIcon) toggleIcon.textContent = '⊞';
      if (toggleLbl)  toggleLbl.textContent  = 'Tabel';
    }
  }

  // ── Status Filter ─────────────────────────────────────────
  function setStatusFilter(status, btn) {
    _statusFilter = status;
    document.querySelectorAll('.status-btn').forEach(b => {
      const isActive = b.dataset.status === status;
      b.classList.toggle('active', isActive);
      // Re-apply outperform/underperform class only when active
      if (isActive) {
        if (status === 'OUTPERFORM')   b.className = 'status-btn outperform active';
        if (status === 'UNDERPERFORM') b.className = 'status-btn underperform active';
        if (status === 'ALL')          b.className = 'status-btn active';
      } else {
        b.className = `status-btn ${b.dataset.status?.toLowerCase() || ''}`;
      }
    });
    filterEmiten();
  }

  // ── Utility ──────────────────────────────────────────────
  function setEl(id, text, className) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text !== null && text !== undefined ? String(text) : '—';
    if (className !== undefined) {
      // Preserve base class(es) and add color class
      const base = el.dataset.baseClass || '';
      el.className = [base, className].filter(Boolean).join(' ');
    }
  }

  function escHtml(str) {
    if (!str && str !== 0) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function encodeSparkline(arr) {
    if (!arr || arr.length === 0) return '';
    return arr.join(',');
  }

  function decodeSparkline(str) {
    if (!str) return [];
    return str.split(',').map(Number).filter(n => !isNaN(n));
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init,
    navigate,
    showLoading,
    hideLoading,
    showError,
    hideError,
    dismissError,
    showCacheBanner,
    hideCacheBanner,
    setRefreshing,
    updateSyncTime,
    updateMarketStatus,
    renderKPICards,
    renderPerformers,
    renderSummaryTable,
    renderEmiten,
    filterEmiten,
    onSearchInput,
    renderHistorisTable,
    onHistorisFilterChange,
    renderHistorisStats,
    toggleEmitenView,
    setEmitenViewMode,
    setStatusFilter,
    fmt,
    fmtPct,
    fmtIDR,
    get isMobile() { return _isMobile; }
  };

})();
