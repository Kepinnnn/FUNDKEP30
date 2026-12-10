/**
 * FUNDAKEP30 — Charts Module (charts.js)
 * ============================================================
 * Manages all Chart.js chart instances:
 *   - Main comparison line chart (Dashboard)
 *   - Sector allocation donut chart (Historis)
 *   - Inline sparklines for emiten table/cards
 */

const Charts = (() => {

  let _mainChart   = null;
  let _sectorChart = null;
  let _currentRange = 'ALL';
  let _dismissListenersBound = false;
  let _lastSectorSig = '';

  // ── Colour Palette ───────────────────────────────────────
  const C = {
    green:    '#10B981',
    greenDim: 'rgba(16,185,129,0.12)',
    greenFill:'rgba(16,185,129,0.08)',
    gold:     '#F59E0B',
    goldDim:  'rgba(245,158,11,0.12)',
    goldFill: 'rgba(245,158,11,0.06)',
    cyan:     '#06B6D4',
    red:      '#EF4444',
    text:     '#94A3B8',
    textDim:  '#475569',
    grid:     'rgba(31,41,55,0.8)',
    tooltip:  '#1a2234',
    sectors: [
      '#10B981','#F59E0B','#3B82F6','#8B5CF6','#EC4899',
      '#06B6D4','#F97316','#84CC16','#EF4444','#A78BFA',
      '#14B8A6','#FB923C','#60A5FA','#C084FC','#F472B6'
    ]
  };

  // ── Chart.js Global Defaults ─────────────────────────────
  function applyGlobalDefaults() {
    if (!window.Chart) return;
    Chart.defaults.devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    Chart.defaults.color          = C.text;
    Chart.defaults.borderColor    = C.grid;
    Chart.defaults.font.family    = "'Inter', system-ui, sans-serif";
    Chart.defaults.font.size      = 11;
    Chart.defaults.plugins.legend.display = false;
    Chart.defaults.animation.duration = 0;
  }

  // ── Custom Tooltip ───────────────────────────────────────
  function hideMainTooltip() {
    const el = document.getElementById('fdk30-tooltip');
    if (el) {
      el.style.opacity = '0';
      el.style.transform = 'translateY(4px) scale(0.97)';
    }
    if (_mainChart) {
      const hasActive = (_mainChart.getActiveElements?.().length || 0) > 0 ||
                        (_mainChart.tooltip?.getActiveElements?.().length || 0) > 0;
      if (hasActive) {
        _mainChart.setActiveElements([]);
        _mainChart.tooltip?.setActiveElements([], { x: 0, y: 0 });
        _mainChart.update('none');
      }
    }
  }

  function bindTooltipDismissListeners(canvas) {
    if (!canvas) return;
    if (!canvas._fdk30TooltipBound) {
      canvas._fdk30TooltipBound = true;
      canvas.addEventListener('touchend', hideMainTooltip, { passive: true });
      canvas.addEventListener('touchcancel', hideMainTooltip, { passive: true });
      canvas.addEventListener('mouseleave', hideMainTooltip, { passive: true });
      canvas.addEventListener('pointerup', (e) => {
        if (e.pointerType === 'touch') hideMainTooltip();
      }, { passive: true });
      canvas.addEventListener('pointercancel', hideMainTooltip, { passive: true });
    }
    if (!_dismissListenersBound) {
      _dismissListenersBound = true;
      window.addEventListener('scroll', hideMainTooltip, { passive: true, capture: true });
      document.addEventListener('touchstart', (e) => {
        const wrap = document.querySelector('#chart-section .chart-wrapper');
        if (wrap && !wrap.contains(e.target)) hideMainTooltip();
      }, { passive: true });
    }
  }

  function buildTooltipPlugin() {
    return {
      enabled: false,
      external(context) {
        const { chart, tooltip } = context;
        const container = chart.canvas.parentNode;
        if (!container) return;

        let el = document.getElementById('fdk30-tooltip');

        if (tooltip.opacity === 0) {
          if (el) {
            el.style.opacity = '0';
            el.style.transform = 'translateY(4px) scale(0.97)';
          }
          return;
        }
        if (!el) {
          el = document.createElement('div');
          el.id = 'fdk30-tooltip';
          el.style.cssText = `
            position:absolute; z-index:20; pointer-events:none;
            background:rgba(11,17,32,0.90);
            backdrop-filter:blur(12px) saturate(170%);
            -webkit-backdrop-filter:blur(12px) saturate(170%);
            border:1px solid rgba(255,255,255,0.14);
            border-radius:12px; padding:10px 14px; min-width:170px;
            box-shadow:0 12px 32px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.16);
            transition:opacity .16s cubic-bezier(.22,1,.36,1), transform .18s cubic-bezier(.22,1,.36,1);
            opacity:0; transform:translateY(4px) scale(0.97);
            font-size:12px; color:#F8FAFC;
            font-family:'Inter',system-ui,sans-serif;
          `;
          container.appendChild(el);
        } else if (el.parentNode !== container) {
          container.appendChild(el);
        }

        // Build content
        const dp = tooltip.dataPoints;
        if (!dp || dp.length === 0) return;

        const label = tooltip.title?.[0] || '';
        let html = `<div style="font-size:11px;color:#94A3B8;margin-bottom:6px;font-weight:600;">${label}</div>`;

        dp.forEach(pt => {
          const isAlpha = pt.dataset.label?.includes('Alpha');
          const color   = isAlpha ? C.cyan : (pt.datasetIndex === 0 ? C.green : C.gold);
          const val     = pt.parsed.y;
          const valStr  = val !== null && val !== undefined
            ? (isAlpha ? (val >= 0 ? '+' : '') + val.toFixed(2) + ' pts' : val.toFixed(2))
            : '—';

          html += `
            <div style="display:flex;align-items:center;gap:6px;margin:3px 0;">
              <span style="width:8px;height:8px;border-radius:50%;background:${color};flex-shrink:0;"></span>
              <span style="color:#94A3B8;flex:1;">${pt.dataset.label || ''}</span>
              <span style="font-weight:700;color:${color};font-variant-numeric:tabular-nums;">${valStr}</span>
            </div>`;
        });

        // Alpha row (computed)
        const fdkPt   = dp.find(p => p.datasetIndex === 0);
        const ihsgPt  = dp.find(p => p.datasetIndex === 1);
        if (fdkPt && ihsgPt && fdkPt.parsed.y !== null && ihsgPt.parsed.y !== null) {
          const alpha = fdkPt.parsed.y - ihsgPt.parsed.y;
          const col   = alpha >= 0 ? C.green : C.red;
          html += `
            <div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.1);display:flex;justify-content:space-between;font-size:11px;">
              <span style="color:#94A3B8;">α Alpha</span>
              <span style="font-weight:700;color:${col};">${alpha >= 0 ? '+' : ''}${alpha.toFixed(2)} pts</span>
            </div>`;
        }

        el.innerHTML = html;

        // Position cleanly inside chart container bounds
        const wrapW = container.clientWidth || 320;
        const wrapH = container.clientHeight || 220;
        const elW   = el.offsetWidth || 185;
        const elH   = el.offsetHeight || 110;

        let left = tooltip.caretX + 12;
        if (left + elW > wrapW - 8) left = tooltip.caretX - elW - 12;
        left = Math.max(8, Math.min(left, wrapW - elW - 8));

        let top = tooltip.caretY - elH / 2;
        top = Math.max(6, Math.min(top, wrapH - elH - 6));

        el.style.left      = left + 'px';
        el.style.top       = top + 'px';
        el.style.opacity   = '1';
        el.style.transform = 'none';
      }
    };
  }

  // ── Main Line Chart ──────────────────────────────────────
  function initMainChart() {
    const canvas = document.getElementById('main-chart');
    if (!canvas || !window.Chart) return;

    if (_mainChart) { _mainChart.destroy(); _mainChart = null; }

    applyGlobalDefaults();
    bindTooltipDismissListeners(canvas);

    _mainChart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'FUNDAKEP30',
            data: [],
            borderColor: C.green,
            borderWidth: 2.5,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: C.green,
            pointHoverBorderColor: '#fff',
            pointHoverBorderWidth: 2,
            tension: 0.35,
            fill: {
              target: 'origin',
              above: C.greenFill,
              below: 'transparent'
            },
            order: 1
          },
          {
            label: 'IHSG 100',
            data: [],
            borderColor: C.gold,
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 4,
            pointHoverBackgroundColor: C.gold,
            pointHoverBorderColor: '#fff',
            pointHoverBorderWidth: 2,
            tension: 0.35,
            fill: false,
            order: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: false },
          tooltip: buildTooltipPlugin(),
          annotation: {
            annotations: {
              baseLine: {
                type: 'line',
                yMin: 100, yMax: 100,
                borderColor: 'rgba(100,116,139,0.35)',
                borderWidth: 1,
                borderDash: [4, 4],
                label: {
                  display: true,
                  content: 'Base 100',
                  position: 'start',
                  backgroundColor: 'transparent',
                  color: '#475569',
                  font: { size: 10 }
                }
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(31,41,55,0.5)', drawBorder: false },
            ticks: {
              color: C.textDim,
              maxRotation: 0,
              maxTicksLimit: 8,
              font: { size: 10 }
            }
          },
          y: {
            position: 'right',
            grid: { color: 'rgba(31,41,55,0.5)', drawBorder: false },
            ticks: {
              color: C.textDim,
              font: { size: 10 },
              callback: v => v.toFixed(1)
            }
          }
        },
        elements: { line: { capBezierPoints: false } }
      }
    });
  }

  function updateMainChart(range) {
    if (range) _currentRange = range;
    if (!_mainChart) initMainChart();
    if (!_mainChart) return;

    const chartData = Data.getChartData(_currentRange);
    if (!chartData) return;

    _mainChart.data.labels              = chartData.labels;
    _mainChart.data.datasets[0].data    = chartData.fdk30;
    _mainChart.data.datasets[1].data    = chartData.ihsg100;

    // Auto-scale Y to actual value range (not from 0)
    const allVals = [...(chartData.fdk30 || []), ...(chartData.ihsg100 || [])].filter(v => v != null);
    if (allVals.length > 0) {
      const min = Math.min(...allVals);
      const max = Math.max(...allVals);
      const pad = (max - min) * 0.1 || 1;
      _mainChart.options.scales.y.min = Math.floor((min - pad) * 10) / 10;
      _mainChart.options.scales.y.max = Math.ceil((max + pad) * 10) / 10;
    }

    _mainChart.update('none');
  }

  function setRange(range) {
    // Update active button
    document.querySelectorAll('.range-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.range === range);
    });
    updateMainChart(range);
  }

  // ── Sector Donut Chart ───────────────────────────────────
  function initSectorChart() {
    const canvas = document.getElementById('sector-chart');
    if (!canvas || !window.Chart) return;

    const sectors = Data.getSectorAllocation();
    if (!sectors || sectors.length === 0) return;

    const sig = sectors.map(s => `${s.sector}:${s.count}`).join('|');
    if (_sectorChart && _lastSectorSig === sig) return;
    _lastSectorSig = sig;

    if (_sectorChart) { _sectorChart.destroy(); _sectorChart = null; }

    _sectorChart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: sectors.map(s => s.sector),
        datasets: [{
          data:            sectors.map(s => s.count),
          backgroundColor: sectors.map((_, i) => C.sectors[i % C.sectors.length]),
          borderColor:     '#111827',
          borderWidth:     2,
          hoverBorderWidth: 3,
          hoverOffset:     6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: C.tooltip,
            borderColor: 'rgba(31,41,55,.9)',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: (ctx) => {
                const s = sectors[ctx.dataIndex];
                return ` ${s.sector}: ${s.count} emiten (${s.pct.toFixed(1)}%)`;
              }
            }
          }
        }
      }
    });

    // Build custom legend
    const legendEl = document.getElementById('sector-legend');
    if (legendEl) {
      legendEl.innerHTML = sectors.map((s, i) => `
        <div class="donut-legend-item">
          <span class="donut-legend-dot" style="background:${C.sectors[i % C.sectors.length]}"></span>
          <span>${s.sector}</span>
          <span class="donut-legend-pct">${s.pct.toFixed(1)}%</span>
        </div>
      `).join('');
    }
  }

  // ── Sparklines ───────────────────────────────────────────
  /**
   * Draw a mini sparkline on a canvas element.
   * @param {HTMLCanvasElement} canvas
   * @param {number[]} data
   * @param {boolean} isPositive
   */
  function drawSparkline(canvas, data, isPositive) {
    if (!canvas || !data || data.length < 2) return;

    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;
    const pad = 2;

    const toY = v => H - pad - ((v - min) / range) * (H - pad * 2);
    const toX = (i) => (i / (data.length - 1)) * W;

    const color = isPositive ? '#10B981' : '#EF4444';

    ctx.beginPath();
    data.forEach((v, i) => {
      i === 0 ? ctx.moveTo(toX(i), toY(v)) : ctx.lineTo(toX(i), toY(v));
    });
    ctx.strokeStyle = color;
    ctx.lineWidth   = 1.5;
    ctx.lineJoin    = 'round';
    ctx.stroke();

    // Fill area under line
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fillStyle = isPositive
      ? 'rgba(16,185,129,0.12)'
      : 'rgba(239,68,68,0.12)';
    ctx.fill();
  }

  // ── Public API ───────────────────────────────────────────
  return {
    initMainChart,
    updateMainChart,
    setRange,
    hideMainTooltip,
    initSectorChart,
    drawSparkline,
    get currentRange() { return _currentRange; }
  };

})();
