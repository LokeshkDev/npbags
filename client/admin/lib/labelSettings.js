'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Shared, persisted settings for the 80×12mm jewellery tag engine (browser,
 * local USB agent and cloud queue) plus the normal 35×25mm sticker roll.
 * Kept in localStorage so every print entry point (Barcodes, Products,
 * Vendors) uses the same calibration.
 */
export const LABEL_SETTINGS_KEYS = {
  topMarginMm: 'npgrand_jewel_top_margin_mm',
  gapMm: 'npgrand_jewel_gap_mm',
  offsetX: 'npgrand_jewel_offset_x',
  offsetY: 'npgrand_jewel_offset_y',
  driverOffsetX: 'npgrand_jewel_driver_offset_x',
  rollFeedMode: 'npgrand_jewel_roll_feed_mode',
  rollFeedModeV2: 'npgrand_jewel_roll_feed_v2',
  tsplPitchMode: 'npgrand_jewel_tspl_pitch_mode',
  printMethod: 'npgrand_jewel_print_method',
  printMethodAuto: 'npgrand_jewel_print_method_auto',
  tscAgentUrl: 'npgrand_tsc_agent_url',
  normalOffsetY: 'npgrand_normal_offset_y',
  normalOffsetX: 'npgrand_normal_offset_x',
  normalGapMm: 'npgrand_normal_gap_mm',
  normalHeaderPreset: 'npgrand_normal_header_preset',
  jewelBarWidthReduction: 'npgrand_jewel_bwr'
};

export const ALLOWED_PRINT_METHODS = ['browser', 'te244_usb', 'cloud_queue'];

export const LABEL_SETTINGS_DEFAULTS = {
  topMarginMm: 1.5, // extra top offset for the 80×12mm tag content
  gapMm: 3, // physical gap between labels on the roll
  offsetX: 0,
  offsetY: 0,
  driverOffsetX: 0, // Browser/Windows printhead origin offset (kept separate from preview)
  rollFeedMode: 'per_label', // 'per_label' (@page 80x12mm per tag) | 'strip' (single-shot continuous strip)
  rollFeedModeV2: true,
  tsplPitchMode: 'gap', // 'gap' (optical sensor) | 'continuous' (fixed pitch SIZE + GAP 0,0)
  printMethod: 'browser', // 'browser' | 'te244_usb' | 'cloud_queue'
  tscAgentUrl: (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_TSC_AGENT_URL) || 'http://127.0.0.1:9876/print-tag',
  normalOffsetY: 7.0, // 7.0mm top offset to print below pre-printed 'NP SIGNATURE' header
  normalOffsetX: 0,
  normalGapMm: 2,
  normalHeaderPreset: 'preprinted',
  jewelBarWidthReduction: 0.16 // Thermal ink-bleed trim (module fraction) so 1X white spaces stay open
};

const NUMERIC_SETTING_SPECS = [
  ['topMarginMm', 0, 3],
  ['gapMm', -6, 6],
  ['offsetX', -20, 20],
  ['offsetY', -6, 13],
  ['driverOffsetX', -20, 25],
  ['normalOffsetY', 0, 15],
  ['normalOffsetX', -5, 5],
  ['normalGapMm', 0, 8],
  ['jewelBarWidthReduction', 0, 0.35]
];

export function hasExplicitPrintMethodPreference() {
  if (typeof window === 'undefined') return false;
  try {
    const val = window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethod);
    if (val === null) return false;
    // An auto-detected agent choice should re-evaluate instead of locking out browser print when offline
    if (window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethodAuto) === '1') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizePrintMethod(value) {
  return ALLOWED_PRINT_METHODS.includes(value) ? value : LABEL_SETTINGS_DEFAULTS.printMethod;
}

export function getLabelSettings() {
  if (typeof window === 'undefined') return { ...LABEL_SETTINGS_DEFAULTS };
  try {
    const out = { ...LABEL_SETTINGS_DEFAULTS };
    for (const [field, min, max] of NUMERIC_SETTING_SPECS) {
      const raw = window.localStorage.getItem(LABEL_SETTINGS_KEYS[field]);
      if (raw !== null) {
        out[field] = clampNumber(raw, min, max, LABEL_SETTINGS_DEFAULTS[field]);
      }
    }
    const storedMethod = window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethod);
    const storedAgentUrl = window.localStorage.getItem(LABEL_SETTINGS_KEYS.tscAgentUrl);
    const storedRollMode = window.localStorage.getItem(LABEL_SETTINGS_KEYS.rollFeedMode);
    const storedRollV2 = window.localStorage.getItem(LABEL_SETTINGS_KEYS.rollFeedModeV2) === '1';
    const storedPitchMode = window.localStorage.getItem(LABEL_SETTINGS_KEYS.tsplPitchMode);
    const storedNormalPreset = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalHeaderPreset);

    out.printMethod = normalizePrintMethod(storedMethod);
    out.tscAgentUrl = storedAgentUrl || LABEL_SETTINGS_DEFAULTS.tscAgentUrl;
    out.rollFeedMode = storedRollV2
      ? (storedRollMode === 'strip' ? 'strip' : 'per_label')
      : LABEL_SETTINGS_DEFAULTS.rollFeedMode;
    out.rollFeedModeV2 = true;
    out.tsplPitchMode = storedPitchMode === 'continuous' ? 'continuous' : LABEL_SETTINGS_DEFAULTS.tsplPitchMode;
    out.normalHeaderPreset = storedNormalPreset || LABEL_SETTINGS_DEFAULTS.normalHeaderPreset;
    return out;
  } catch {
    return { ...LABEL_SETTINGS_DEFAULTS };
  }
}

export function saveLabelSettings(partial = {}) {
  if (typeof window === 'undefined') return;
  try {
    for (const [field, min, max] of NUMERIC_SETTING_SPECS) {
      if (partial[field] !== undefined) {
        window.localStorage.setItem(
          LABEL_SETTINGS_KEYS[field],
          String(clampNumber(partial[field], min, max, LABEL_SETTINGS_DEFAULTS[field]))
        );
      }
    }
    if (partial.rollFeedMode !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.rollFeedMode,
        partial.rollFeedMode === 'strip' ? 'strip' : 'per_label'
      );
      if (partial.rollFeedModeV2 !== false) {
        window.localStorage.setItem(LABEL_SETTINGS_KEYS.rollFeedModeV2, '1');
      }
    }
    if (partial.tsplPitchMode !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.tsplPitchMode,
        partial.tsplPitchMode === 'continuous' ? 'continuous' : 'gap'
      );
    }
    if (partial.printMethod !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.printMethod, normalizePrintMethod(partial.printMethod));
      if (partial._printMethodAuto === true) {
        window.localStorage.setItem(LABEL_SETTINGS_KEYS.printMethodAuto, '1');
      } else if (partial._printMethodAuto === false || partial._printMethodAuto === undefined) {
        window.localStorage.removeItem(LABEL_SETTINGS_KEYS.printMethodAuto);
      }
    }
    if (partial.tscAgentUrl !== undefined && String(partial.tscAgentUrl).trim()) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.tscAgentUrl, String(partial.tscAgentUrl).trim());
    }
    if (partial.normalHeaderPreset !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.normalHeaderPreset, String(partial.normalHeaderPreset));
    }
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('npgrand:label-settings-changed'));
    }
  } catch {}
}

let serverSyncPromise = null;
let hasSyncedFromServer = false;

export async function syncLabelSettingsFromServer(force = false) {
  if (typeof window === 'undefined') return getLabelSettings();
  if (hasSyncedFromServer && !force) return getLabelSettings();
  if (serverSyncPromise) return serverSyncPromise;

  serverSyncPromise = (async () => {
    try {
      const { getAdminToken, getAdminLabelSettings } = await import('./api.js');
      if (!getAdminToken()) {
        hasSyncedFromServer = true;
        return getLabelSettings();
      }
      const res = await getAdminLabelSettings();
      const data = res && res.offsetX !== undefined ? res : (res?.data || null);
      if (data && typeof data === 'object') {
        const autoPref = window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethodAuto) === '1';
        saveLabelSettings({
          ...data,
          ...(autoPref ? { _printMethodAuto: true } : {})
        });
      }
      hasSyncedFromServer = true;
    } catch {
      // Keep local settings silently if backend is unreachable
    } finally {
      serverSyncPromise = null;
    }
    return getLabelSettings();
  })();

  return serverSyncPromise;
}

export async function persistLabelSettings(partial = {}) {
  saveLabelSettings(partial);
  const full = getLabelSettings();
  if (typeof window === 'undefined') return { ok: true, settings: full, syncedToServer: false };
  try {
    const { getAdminToken, updateAdminLabelSettings } = await import('./api.js');
    if (!getAdminToken()) return { ok: true, settings: full, syncedToServer: false };
    const res = await updateAdminLabelSettings(full);
    const saved = res && res.offsetX !== undefined ? res : (res?.data || full);
    if (saved && typeof saved === 'object') {
      saveLabelSettings(saved);
    }
    hasSyncedFromServer = true;
    return { ok: true, settings: getLabelSettings(), syncedToServer: true };
  } catch {
    return { ok: true, settings: full, syncedToServer: false };
  }
}

export function useLabelSettings() {
  const [settings, setSettings] = useState(() => getLabelSettings());

  useEffect(() => {
    setSettings(getLabelSettings());
    syncLabelSettingsFromServer().then((synced) => setSettings(synced)).catch(() => {});
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    const onSync = () => setSettings(getLabelSettings());
    window.addEventListener('npgrand:label-settings-changed', onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener('npgrand:label-settings-changed', onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const updateSettings = useCallback((partial) => {
    saveLabelSettings(partial);
    const { _printMethodAuto: _ignored, ...rest } = partial || {};
    setSettings((prev) => ({ ...prev, ...rest }));
  }, []);

  return [settings, updateSettings];
}

export default useLabelSettings;
