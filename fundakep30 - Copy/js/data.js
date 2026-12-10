/**
 * FUNDAKEP30 — Data Module (data.js)
 * ============================================================
 * Handles all Google Sheets fetching via GViz API,
 * data parsing, caching, and auto-polling.
 */

const Data = (() => {

  // ── State ────────────────────────────────────────────────
  let _hasilReturn    = null;   // parsed data from "Hasil Return" tab
  let _detailPortfolio = null;  // parsed data from "Detail Portfolio Allocation" tab
  let _pollingTimer   = null;
  let _isLoading      = false;
  let _lastSynced     = null;
  let _lastDataSig    = '';

  // ── Helpers ──────────────────────────────────────────────
  /**
   * Convert GViz table object to array of plain objects with column headers,
   * preserving formatted display strings in __fmt.
   */
  function gvizToRows(gvizData) {
    const cols = gvizData.table.cols.map(c => ({
      id:    c.id    || '',
      label: (c.label || '').trim(),
      type:  c.type  || 'string'
    }));
    const rows = (gvizData.table.rows || []).map(r => {
      const obj = {};
      const fmtMap = {};
      cols.forEach((col, i) => {
        const key = col.label || col.id;
        const cell = r.c ? r.c[i] : null;
        obj[key] = cell ? cell.v : null;
        fmtMap[key] = cell ? (cell.f || null) : null;
      });
      Object.defineProperty(obj, '__fmt', { value: fmtMap, enumerable: false });
      return obj;
    });
    return { cols, rows };
  }

  /**
   * Fetch one sheet tab (and optional range) via JSONP (works from file:// and HTTPS alike).
   */
  let _jsonpCounter = 0;
  function fetchSheetJSONP(sheetName, range = '', headers = 1) {
    return new Promise((resolve, reject) => {
      const reqId = ++_jsonpCounter;
      const callbackName = `_fdk30_cb_${reqId}_${Date.now()}`;
      const scriptId = `_fdk30_jsonp_${reqId}`;
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout fetching "${sheetName}" — pastikan Sheet ID benar dan sheet sudah dipublikasikan.`));
      }, 15000);

      function cleanup() {
        clearTimeout(timeout);
        delete window[callbackName];
        const old = document.getElementById(scriptId);
        if (old) old.remove();
      }

      window[callbackName] = function(gvizData) {
        cleanup();
        try {
          if (!gvizData || !gvizData.table) {
            reject(new Error(`Tidak ada data dari sheet "${sheetName}"`));
            return;
          }
          if (gvizData.status === 'error') {
            const msg = (gvizData.errors || []).map(e => e.detailed_message || e.message).join('; ') || 'GViz error';
            reject(new Error(msg));
            return;
          }
          resolve(gvizToRows(gvizData));
        } catch (e) {
          reject(e);
        }
      };

      const url = CONFIG.gvizUrl(sheetName, callbackName, range, headers);
      const script = document.createElement('script');
      script.id  = scriptId;
      script.src = url;
      script.onerror = () => {
        cleanup();
        reject(new Error(`Gagal memuat data dari Google Sheets untuk "${sheetName}". Periksa koneksi internet dan izin akses sheet ("Anyone with the link can view").`));
      };
      document.head.appendChild(script);
    });
  }

  // Alias untuk kemudahan
  const fetchSheet = fetchSheetJSONP;

  // ── Cache ────────────────────────────────────────────────
  function saveCache(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      localStorage.setItem(CONFIG.CACHE_KEY_TIMESTAMP, new Date().toISOString());
    } catch (e) { /* Storage full or private mode */ }
  }

  function loadCache(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function getLastSyncedFromCache() {
    try {
      const ts = localStorage.getItem(CONFIG.CACHE_KEY_TIMESTAMP);
      return ts ? new Date(ts) : null;
    } catch { return null; }
  }

  // ── Parsing: Hasil Return ─────────────────────────────────
  /**
   * Parses "Hasil Return" table (range B27:J100, headers=1):
   * No | Ticker | Nama Emiten | Sektor | Harga Awal (02 Nov) | Harga Terkini | Perubahan (IDR) | Return (%) | Status vs. IHSG
   */
  function parseHasilReturn(tableData) {
    const { cols, rows } = tableData;
    const colLabels = cols.map(c => (c.label || c.id || '').trim());

    // Filter out completely empty rows
    const dataRows = rows.filter(r =>
      Object.values(r).some(v => v !== null && v !== '' && v !== undefined)
    );

    // Try to find key columns (case-insensitive fuzzy match)
    const findCol = (keywords) => colLabels.find(l =>
      keywords.some(kw => l.toLowerCase().includes(kw.toLowerCase()))
    ) || null;

    const COL_NO        = findCol(['no', '#', 'nomor']);
    const COL_TICKER    = findCol(['ticker', 'kode', 'emiten', 'symbol']);
    const COL_NAME      = findCol(['nama', 'name', 'perusahaan', 'issuer']);
    const COL_SECTOR    = findCol(['sektor', 'sector', 'industri']);
    const COL_INIT_PRC  = findCol(['awal', 'initial', 'base price', 'harga awal']);
    const COL_NOW_PRC   = findCol(['terkini', 'current', 'last', 'close', 'harga terkini']);
    const COL_CHANGE    = findCol(['perubahan', 'change', 'delta', 'idr']);
    const COL_RETURN    = findCol(['return', '% return', 'rtn', 'gain']);
    const COL_STATUS    = findCol(['status', 'outperform', 'perform']);

    const emiten = [];
    let fdkIndexRow  = null;
    let ihsgIndexRow = null;
    let summaryRow   = null;

    for (const row of dataRows) {
      const ticker = row[COL_TICKER] || '';
      const name   = row[COL_NAME]   || '';
      const sector = (row[COL_SECTOR] || '').toString().trim();
      const status = (row[COL_STATUS] || '').toString().toUpperCase();
      let ret      = parseFloat(row[COL_RETURN]);
      const retFmt = row.__fmt?.[COL_RETURN] || '';

      // Google Sheets stores percentages as decimals (0.1647 -> "+16,47%")
      if (!isNaN(ret) && (retFmt.includes('%') || (COL_RETURN && COL_RETURN.includes('%') && Math.abs(ret) < 5))) {
        ret = ret * 100;
      }

      // Detect equal-weighted footer summary row
      if (!ticker && sector.toLowerCase().includes('equal-weight')) {
        summaryRow = {
          avgReturn: isNaN(ret) ? null : ret,
          spreadText: row[COL_STATUS] ? String(row[COL_STATUS]) : ''
        };
        continue;
      }

      // Detect index rows (if present)
      const combined = (String(ticker) + String(name)).toUpperCase();
      if (combined.includes('FUNDAKEP30') || combined.includes('FDK30')) {
        fdkIndexRow = row;
        continue;
      }
      if (combined.includes('IHSG')) {
        ihsgIndexRow = row;
        continue;
      }

      // Skip obvious header/empty/total rows
      if (!ticker || ticker === 'Ticker' || ticker === 'No') continue;

      emiten.push({
        no:        parseInt(row[COL_NO]) || emiten.length + 1,
        ticker:    ticker.toString().trim().toUpperCase(),
        name:      name.toString().trim(),
        sector:    sector || 'N/A',
        initPrice: parseFloat(row[COL_INIT_PRC]) || 0,
        nowPrice:  parseFloat(row[COL_NOW_PRC])  || 0,
        changeIDR: parseFloat(row[COL_CHANGE])   || 0,
        returnPct: isNaN(ret) ? 0 : ret,
        status:    status.includes('OUT') ? 'OUTPERFORM' : status.includes('UNDER') ? 'UNDERPERFORM' : 'N/A',
        sparkline: []
      });
    }

    return { emiten, fdkIndexRow, ihsgIndexRow, summaryRow, colLabels };
  }

  // ── Parsing: Detail Portfolio Allocation ─────────────────
  /**
   * Parses "Detail Portfolio Allocation" (range A10:BB1000, headers=1):
   * Tanggal | IHSG Close | IHSG 100 | FUNDAKEP30 | [Ticker1] | ... | [Slot #31..]
   * Skips rows where FUNDAKEP30 value is empty/null (future dates).
   */
  function parseGvizDate(val, fmtVal) {
    if (val instanceof Date && !isNaN(val)) return val;
    if (typeof val === 'string') {
      const m = val.match(/Date\((\d+),(\d+),(\d+)\)/);
      if (m) return new Date(+m[1], +m[2], +m[3]);
      const d = new Date(val);
      if (!isNaN(d)) return d;
    }
    if (typeof fmtVal === 'string' && fmtVal) {
      const d = new Date(fmtVal);
      if (!isNaN(d)) return d;
    }
    return null;
  }

  function parseDetailPortfolio(tableData, metaDatesData = null, metaStatusData = null) {
    const { cols, rows } = tableData;
    const colLabels = cols.map(c => (c.label || c.id || '').trim());

    // Find core columns
    const findColIdx = (keywords) => {
      const idx = colLabels.findIndex(l =>
        keywords.some(kw => l.toLowerCase().includes(kw.toLowerCase()))
      );
      return idx >= 0 ? colLabels[idx] : null;
    };

    const COL_DATE       = findColIdx(['tanggal', 'date', 'tgl']);
    const COL_IHSG_CLOSE = findColIdx(['ihsg close', 'ihsg_close', 'close ihsg']);
    const COL_IHSG_100   = findColIdx(['ihsg 100', 'ihsg100', 'ihsg rebased', 'benchmark']);
    const COL_FDK30      = findColIdx(['fundakep30', 'fdk30', 'fdk', 'index']);

    // Ticker columns: everything that isn't a core column and isn't an empty Slot #xx placeholder
    const knownCore = new Set([COL_DATE, COL_IHSG_CLOSE, COL_IHSG_100, COL_FDK30].filter(Boolean));
    const tickerCols = colLabels.filter(l => !knownCore.has(l) && l !== '' && l !== null);

    // Parse optional ticker metadata (Entry Date, Exit Date, Status Rebalancing) by col id (E..BB)
    const tickerMeta = {};
    if (metaDatesData && metaStatusData) {
      const entryRow  = metaDatesData.rows?.[0] || {};
      const exitRow   = metaDatesData.rows?.[1] || {};
      const statusRow = metaStatusData.rows?.[0] || {};
      cols.forEach(c => {
        const label = c.label;
        if (!label || knownCore.has(label)) return;
        const colId = c.id;
        const entryD = parseGvizDate(entryRow[colId], entryRow.__fmt?.[colId]);
        const exitD  = parseGvizDate(exitRow[colId], exitRow.__fmt?.[colId]);
        const rawStatus = statusRow[colId] ? String(statusRow[colId]).trim().toUpperCase() : '';
        tickerMeta[label] = {
          entryDate: entryD ? formatDateShort(entryD) : (entryRow.__fmt?.[colId] || ''),
          exitDate:  exitD  ? formatDateShort(exitD)  : (exitRow.__fmt?.[colId] || ''),
          status:    rawStatus || 'ACTIVE'
        };
      });
    }

    // Parse rows — skip rows where FDK30 is null/empty (future dates)
    const historicalRows = rows
      .map(row => {
        const fdk30Val = COL_FDK30 ? row[COL_FDK30] : null;
        if (fdk30Val === null || fdk30Val === '' || fdk30Val === undefined) return null;
        const fdk30Num = parseFloat(fdk30Val);
        if (isNaN(fdk30Num) || fdk30Num <= 0) return null;

        const dateVal = COL_DATE ? row[COL_DATE] : null;
        const dateFmt = COL_DATE ? row.__fmt?.[COL_DATE] : null;
        const parsedDate = parseGvizDate(dateVal, dateFmt);
        const dateStr = parsedDate ? formatDate(parsedDate) : (dateFmt || String(dateVal || ''));

        const record = {
          date:       dateStr,
          dateLabel:  dateFmt || dateStr,
          ihsgClose:  parseFloat(row[COL_IHSG_CLOSE]) || null,
          ihsg100:    parseFloat(row[COL_IHSG_100])   || null,
          fdk30:      fdk30Num,
          tickers:    {}
        };

        tickerCols.forEach(col => {
          const v = parseFloat(row[col]);
          record.tickers[col] = isNaN(v) ? null : v;
        });

        return record;
      })
      .filter(Boolean);

    // Extract active tickers (skip empty standby Slot #xx columns)
    const activeTickers = tickerCols.filter(col =>
      !col.toLowerCase().startsWith('slot #') &&
      historicalRows.some(r => r.tickers[col] !== null && r.tickers[col] > 0)
    );

    return { historicalRows, activeTickers, tickerCols, tickerMeta, colLabels };
  }

  // ── Utility ──────────────────────────────────────────────
  function formatDate(d) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    const dd = String(d.getDate()).padStart(2,'0');
    const mm  = String(d.getMonth() + 1).padStart(2,'0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function formatDateShort(d) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    return `${String(d.getDate()).padStart(2,'0')} ${months[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`;
  }

  // ── Market Hours ─────────────────────────────────────────
  function isMarketHours() {
    const now = new Date();
    // Convert to WIB (UTC+7)
    const wib = new Date(now.getTime() + (7 * 60 - now.getTimezoneOffset()) * 60000);
    const day  = wib.getDay(); // 0=Sun, 1=Mon...5=Fri, 6=Sat
    if (day === 0 || day === 6) return false;
    const h = wib.getHours(), m = wib.getMinutes();
    const totalMin = h * 60 + m;
    const openMin  = CONFIG.MARKET_OPEN_HOUR  * 60 + CONFIG.MARKET_OPEN_MIN;
    const closeMin = CONFIG.MARKET_CLOSE_HOUR * 60 + CONFIG.MARKET_CLOSE_MIN;
    return totalMin >= openMin && totalMin <= closeMin;
  }

  function getWIBTimeString() {
    const now = new Date();
    const wib = new Date(now.getTime() + (7 * 60 - now.getTimezoneOffset()) * 60000);
    const hh = String(wib.getHours()).padStart(2,'0');
    const mm = String(wib.getMinutes()).padStart(2,'0');
    const ss = String(wib.getSeconds()).padStart(2,'0');
    return `${hh}:${mm}:${ss}`;
  }

  // ── Fetch All Data ────────────────────────────────────────
  async function fetchAll(isManual = false) {
    if (_isLoading && !isManual) return;
    _isLoading = true;

    try {
      UI.setRefreshing(true);

      // Load from cache first on first load
      if (!_hasilReturn && !_detailPortfolio) {
        const cachedHasil  = loadCache(CONFIG.CACHE_KEY_HASIL);
        const cachedDetail = loadCache(CONFIG.CACHE_KEY_DETAIL);
        const cachedTs     = getLastSyncedFromCache();
        if (cachedHasil && cachedDetail) {
          _hasilReturn     = cachedHasil;
          _detailPortfolio = cachedDetail;
          _lastSynced      = cachedTs;
          UI.showCacheBanner();
          if (_lastSynced) UI.updateSyncTime(_lastSynced);
          App.renderAll();
        }
      }

      // Fetch main ranges + optional metadata in parallel
      const [hasilRaw, detailRaw, metaDatesRaw, metaStatusRaw] = await Promise.all([
        fetchSheet(CONFIG.SHEET_HASIL_RETURN,     CONFIG.RANGE_HASIL_EMITEN,       1),
        fetchSheet(CONFIG.SHEET_DETAIL_PORTFOLIO, CONFIG.RANGE_DETAIL_MATRIX,      1),
        fetchSheet(CONFIG.SHEET_DETAIL_PORTFOLIO, CONFIG.RANGE_DETAIL_META_DATES,  0).catch(() => null),
        fetchSheet(CONFIG.SHEET_DETAIL_PORTFOLIO, CONFIG.RANGE_DETAIL_META_STATUS, 0).catch(() => null)
      ]);

      const nextHasil    = parseHasilReturn(hasilRaw);
      const nextDetail   = parseDetailPortfolio(detailRaw, metaDatesRaw, metaStatusRaw);

      // Populate emiten sparklines directly from daily closing prices
      if (nextHasil?.emiten && nextDetail?.historicalRows) {
        nextHasil.emiten.forEach(e => {
          e.sparkline = nextDetail.historicalRows
            .map(r => r.tickers[e.ticker])
            .filter(v => v !== null && v !== undefined && v > 0);
        });
      }

      const lastHist = nextDetail.historicalRows[nextDetail.historicalRows.length - 1];
      const nextSig = `${nextHasil.emiten.length}|${nextHasil.emiten.map(e => e.nowPrice).join(',')}|${nextDetail.historicalRows.length}|${lastHist?.date || ''}|${lastHist?.fdk30 || ''}`;
      const changed = nextSig !== _lastDataSig;

      _hasilReturn     = nextHasil;
      _detailPortfolio = nextDetail;
      _lastDataSig     = nextSig;
      _lastSynced      = new Date();

      UI.hideCacheBanner();
      UI.hideError();
      UI.updateSyncTime(_lastSynced);

      if (changed || isManual) {
        saveCache(CONFIG.CACHE_KEY_HASIL,  _hasilReturn);
        saveCache(CONFIG.CACHE_KEY_DETAIL, _detailPortfolio);
        App.renderAll();
      }

    } catch (err) {
      console.error('[FUNDAKEP30] Fetch error:', err);
      const msg = err.message || 'Gagal mengambil data dari Google Sheets.';
      UI.showError(
        CONFIG.SHEET_ID === '[TEMPEL_GOOGLE_SHEET_ID_ANDA_DISINI]'
          ? 'Sheet ID belum dikonfigurasi. Edit config.js dan isi SHEET_ID.'
          : msg
      );
      if (_hasilReturn || _detailPortfolio) {
        UI.showCacheBanner();
      }
    } finally {
      _isLoading = false;
      UI.setRefreshing(false);
      UI.updateMarketStatus();
    }
  }

  // ── Polling ──────────────────────────────────────────────
  function scheduleNextPoll() {
    clearTimeout(_pollingTimer);
    const interval = isMarketHours()
      ? CONFIG.POLLING_MARKET_HOURS_MS
      : CONFIG.POLLING_AFTER_HOURS_MS;
    _pollingTimer = setTimeout(() => {
      fetchAll();
      scheduleNextPoll();
    }, interval);
  }

  function startPolling() {
    scheduleNextPoll();
  }

  function stopPolling() {
    clearTimeout(_pollingTimer);
  }

  // ── Computed / Derived Data ───────────────────────────────
  function getKPIData() {
    if (!_hasilReturn) return null;
    const { emiten, fdkIndexRow, ihsgIndexRow } = _hasilReturn;

    // Try to read from index rows; fallback to computing from emiten
    let fdkLatest  = null, fdkReturn = null;
    let ihsgLatest = null, ihsgReturn = null;

    if (fdkIndexRow) {
      fdkLatest  = parseFloat(Object.values(fdkIndexRow).find(v => typeof v === 'number' && v > 50 && v < 500) || 0);
      fdkReturn  = ((fdkLatest - 100) / 100) * 100;
    }
    if (ihsgIndexRow) {
      ihsgLatest = parseFloat(Object.values(ihsgIndexRow).find(v => typeof v === 'number' && v > 50 && v < 500) || 0);
      ihsgReturn = ((ihsgLatest - 100) / 100) * 100;
    }

    // Also check detail portfolio for latest values
    if (_detailPortfolio && _detailPortfolio.historicalRows.length > 0) {
      const lastRow = _detailPortfolio.historicalRows[_detailPortfolio.historicalRows.length - 1];
      if (lastRow.fdk30)   { fdkLatest  = lastRow.fdk30;   fdkReturn  = ((fdkLatest  - 100) / 100) * 100; }
      if (lastRow.ihsg100) { ihsgLatest = lastRow.ihsg100; ihsgReturn = ((ihsgLatest - 100) / 100) * 100; }
    }

    const alpha = (fdkLatest && ihsgLatest) ? (fdkLatest - ihsgLatest) : null;
    const alphaReturn = (fdkReturn !== null && ihsgReturn !== null) ? (fdkReturn - ihsgReturn) : null;

    const outperformCount = emiten.filter(e => e.status === 'OUTPERFORM').length;
    const winRate = emiten.length > 0 ? (outperformCount / emiten.length * 100) : 0;

    return {
      fdkLatest,  fdkReturn,
      ihsgLatest, ihsgReturn,
      alpha, alphaReturn,
      emitenCount: emiten.length,
      outperformCount,
      winRate
    };
  }

  function getChartData(range = 'ALL') {
    if (!_detailPortfolio) return null;
    let rows = [..._detailPortfolio.historicalRows];

    if (rows.length === 0) return null;

    // Filter by range relative to latest trading date in dataset
    const latestDate = parseDateStr(rows[rows.length - 1].date) || new Date();
    if (range === '5D') {
      rows = rows.slice(-5);
    } else if (range === '1M') {
      const cutoff = new Date(latestDate);
      cutoff.setMonth(cutoff.getMonth() - 1);
      rows = rows.filter(r => {
        const d = parseDateStr(r.date);
        return d && d >= cutoff;
      });
      if (rows.length === 0) rows = _detailPortfolio.historicalRows.slice(-22);
    }

    return {
      labels: rows.map(r => r.dateLabel || r.date),
      fdk30:  rows.map(r => r.fdk30),
      ihsg100: rows.map(r => r.ihsg100),
      alpha:  rows.map(r => (r.fdk30 && r.ihsg100) ? +(r.fdk30 - r.ihsg100).toFixed(4) : null)
    };
  }

  function parseDateStr(str) {
    if (!str) return null;
    if (str instanceof Date) return str;
    // Format: DD/MM/YYYY
    const parts = String(str).split('/');
    if (parts.length === 3) {
      return new Date(+parts[2], +parts[1] - 1, +parts[0]);
    }
    const gvizMatch = String(str).match(/Date\((\d+),(\d+),(\d+)\)/);
    if (gvizMatch) return new Date(+gvizMatch[1], +gvizMatch[2], +gvizMatch[3]);
    const d = new Date(str);
    return isNaN(d) ? null : d;
  }

  function getSummaryMetrics() {
    if (!_detailPortfolio) return null;
    const rows = _detailPortfolio.historicalRows;
    if (rows.length === 0) return null;

    const fdkValues  = rows.map(r => r.fdk30).filter(Boolean);
    const ihsgValues = rows.map(r => r.ihsg100).filter(Boolean);

    const stat = (arr) => {
      if (!arr.length) return {};
      const latest = arr[arr.length - 1];
      const high   = Math.max(...arr);
      const low    = Math.min(...arr);
      const cumRet = ((latest - 100) / 100) * 100;
      const maxDD  = (() => {
        let peak = arr[0], dd = 0;
        arr.forEach(v => { if (v > peak) peak = v; dd = Math.min(dd, (v - peak) / peak * 100); });
        return dd;
      })();
      const range  = high - low;
      const mean   = arr.reduce((s, v) => s + v, 0) / arr.length;
      const denom  = arr.length > 1 ? arr.length - 1 : 1; // STDEV.S matches Google Sheets
      const variance = arr.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / denom;
      const stdDev = Math.sqrt(variance);
      const aboveBase = arr.filter(v => v >= 100).length;
      return { latest, high, low, cumRet, maxDD, range, stdDev, aboveBase };
    };

    return {
      fdk:  stat(fdkValues),
      ihsg: stat(ihsgValues),
      tradingDays: rows.length,
      dateRange: rows.length > 0 ? `${rows[0].date} – ${rows[rows.length-1].date}` : '—'
    };
  }

  function getTopPerformers() {
    if (!_hasilReturn) return { gainers: [], laggards: [] };
    const sorted = [..._hasilReturn.emiten].sort((a, b) => b.returnPct - a.returnPct);
    return {
      gainers:  sorted.slice(0, 3),
      laggards: sorted.slice(-3).reverse()
    };
  }

  function getSectorAllocation() {
    if (!_hasilReturn) return [];
    const counts = {};
    _hasilReturn.emiten.forEach(e => {
      const s = e.sector || 'N/A';
      counts[s] = (counts[s] || 0) + 1;
    });
    const total = Object.values(counts).reduce((s, v) => s + v, 0);
    return Object.entries(counts)
      .map(([sector, count]) => ({ sector, count, pct: total > 0 ? (count / total * 100) : 0 }))
      .sort((a, b) => b.count - a.count);
  }

  // ── Public API ───────────────────────────────────────────
  return {
    fetchAll,
    startPolling,
    stopPolling,
    isMarketHours,
    getWIBTimeString,
    // Getters
    get hasilReturn()    { return _hasilReturn; },
    get detailPortfolio(){ return _detailPortfolio; },
    get lastSynced()     { return _lastSynced; },
    get isLoading()      { return _isLoading; },
    // Derived
    getKPIData,
    getChartData,
    getSummaryMetrics,
    getTopPerformers,
    getSectorAllocation,
    formatDate,
    formatDateShort,
    parseDateStr
  };

})();
