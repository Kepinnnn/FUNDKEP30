/**
 * FUNDAKEP30 — Configuration File
 * ============================================================
 * Ganti nilai SHEET_ID dengan ID Google Sheets Anda.
 * ID ada di URL: 
 * Pastikan sheet sudah di-set "Anyone with the link can VIEW"
 */

const CONFIG = {
  // ─── WAJIB DIISI ─────────────────────────────────────────
  SHEET_ID: "",

  // ─── Nama Tab / Sheet & Range ────────────────────────────
  SHEET_HASIL_RETURN:            "Hasil Return",
  SHEET_DETAIL_PORTFOLIO:        "Detail Portfolio Allocation",
  RANGE_HASIL_EMITEN:            "B27:J100",
  RANGE_DETAIL_MATRIX:           "A10:BB1000",
  RANGE_DETAIL_META_DATES:       "D7:BB8",
  RANGE_DETAIL_META_STATUS:      "E9:BB9",

  // ─── Polling Interval ────────────────────────────────────
  POLLING_MARKET_HOURS_MS:       30_000,   // 30 detik saat jam bursa
  POLLING_AFTER_HOURS_MS:        300_000,  // 5 menit di luar jam bursa

  // ─── Jam Bursa BEI (WIB = UTC+7) ─────────────────────────
  MARKET_OPEN_HOUR:   9,
  MARKET_OPEN_MIN:    0,
  MARKET_CLOSE_HOUR:  16,
  MARKET_CLOSE_MIN:   15,

  // ─── Info Indeks ─────────────────────────────────────────
  INDEX_NAME:         "FUNDAKEP30",
  INDEX_FULL_NAME:    "Fundamental Quality Equity Index",
  INDEX_INCEPTION:    "2026-11-02",   // ISO date
  INDEX_BASE:         100.00,
  INDEX_METHOD:       "Equal-Weight",
  INDEX_CONSTITUENTS: 30,

  // ─── Cache ───────────────────────────────────────────────
  CACHE_KEY_HASIL:    "fdk30_v2_hasil_return",
  CACHE_KEY_DETAIL:   "fdk30_v2_detail_portfolio",
  CACHE_KEY_TIMESTAMP:"fdk30_v2_last_synced",

  // ─── Google Viz API (JSONP agar berjalan dari file:// & HTTPS) ──
  gvizUrl(sheetName, callbackName, range = "", headers = 1) {
    const base = `https://docs.google.com/spreadsheets/d/${this.SHEET_ID}/gviz/tq`;
    const params = new URLSearchParams({
      tqx: callbackName ? `out:json;responseHandler:${callbackName}` : 'out:json',
      sheet: sheetName,
      headers: String(headers),
      cache: String(Date.now())
    });
    if (range) params.set('range', range);
    return `${base}?${params.toString()}`;
  }
};
