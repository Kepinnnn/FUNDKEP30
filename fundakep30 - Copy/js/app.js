/**
 * FUNDAKEP30 — App Orchestrator (app.js)
 * ============================================================
 * Main entry point: wires up Data, UI, Charts modules,
 * handles navigation, polling, PWA registration, and
 * the initial data load sequence.
 */

const App = (() => {

  let _currentPage = 'dashboard';
  let _firstLoad   = true;

  // ── Init ──────────────────────────────────────────────────
  async function init() {
    // 1. Init UI (responsive check, market status indicator)
    UI.init();
    UI.showLoading('Memuat data FUNDAKEP30…');

    // 2. Register Service Worker
    registerSW();

    // 3. Init chart shell early (canvas ready)
    Charts.initMainChart();

    // 4. Navigate to hash or default page
    const hash = location.hash.replace('#', '');
    _currentPage = ['dashboard', 'emiten', 'historis'].includes(hash) ? hash : 'dashboard';
    UI.navigate(_currentPage);

    // 5. Initial data fetch (shows cached data instantly if available)
    await Data.fetchAll();
    UI.hideLoading();

    // 6. Start auto-polling
    Data.startPolling();

    // 7. Listen for visibility change to pause/resume polling
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        Data.stopPolling();
      } else {
        Data.fetchAll();
        Data.startPolling();
      }
    });

    // 8. Handle hash navigation from browser back/forward
    window.addEventListener('hashchange', () => {
      const h = location.hash.replace('#', '');
      if (['dashboard', 'emiten', 'historis'].includes(h)) {
        navigate(h);
      }
    });

    console.log('[FUNDAKEP30] App initialized');
  }

  // ── Render All Pages ─────────────────────────────────────
  function renderAll() {
    renderDashboard();
    renderEmiten();
    if (_currentPage === 'historis') {
      Charts.initSectorChart();
      UI.renderHistorisTable();
    }
    if (_firstLoad) {
      _firstLoad = false;
      UI.hideLoading();
    }
  }

  function renderDashboard() {
    UI.renderKPICards();
    UI.renderPerformers();
    UI.renderSummaryTable();
    Charts.updateMainChart();
  }

  function renderEmiten() {
    if (!Data.hasilReturn) return;
    UI.renderEmiten(Data.hasilReturn.emiten);
  }

  // ── Navigation ───────────────────────────────────────────
  function navigate(pageId) {
    _currentPage = pageId;
    UI.navigate(pageId);
  }

  // ── Manual Refresh ────────────────────────────────────────
  async function manualRefresh() {
    await Data.fetchAll(true);
    if (_currentPage === 'historis') {
      UI.renderHistorisTable();
    }
  }

  // ── Service Worker ────────────────────────────────────────
  function registerSW() {
    if (location.protocol === 'file:' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js')
      .then(reg => {
        console.log('[FUNDAKEP30] SW registered:', reg.scope);
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          newWorker?.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              console.log('[FUNDAKEP30] New SW available. Reload for update.');
            }
          });
        });
      })
      .catch(err => console.warn('[FUNDAKEP30] SW registration failed:', err));
  }

  // ── DOMContentLoaded ─────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init,
    renderAll,
    navigate,
    manualRefresh,
    get currentPage() { return _currentPage; }
  };

})();
