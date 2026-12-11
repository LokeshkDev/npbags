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
  printMethod: 'npgrand_jewel_print_method',
  printMethodAuto: 'npgrand_jewel_print_method_auto',
  tscAgentUrl: 'npgrand_tsc_agent_url',
  normalOffsetY: 'npgrand_normal_offset_y',
  normalOffsetX: 'npgrand_normal_offset_x',
  normalGapMm: 'npgrand_normal_gap_mm',
  normalHeaderPreset: 'npgrand_normal_header_preset'
};

export const ALLOWED_PRINT_METHODS = ['browser', 'te244_usb', 'cloud_queue'];

export const LABEL_SETTINGS_DEFAULTS = {
  topMarginMm: 1.5, // extra top offset for the 80×12mm tag content
  gapMm: 3, // physical gap between labels on the roll
  offsetX: 0,
  offsetY: 0,
  printMethod: 'browser', // 'browser' | 'te244_usb' | 'cloud_queue'
  tscAgentUrl: (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_TSC_AGENT_URL) || 'http://127.0.0.1:9876/print-tag',
  normalOffsetY: 7.0, // 7.0mm top offset to print below pre-printed 'NP SIGNATURE' header
  normalOffsetX: 0,
  normalGapMm: 2,
  normalHeaderPreset: 'preprinted'
};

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
    const storedTop = window.localStorage.getItem(LABEL_SETTINGS_KEYS.topMarginMm);
    const storedGap = window.localStorage.getItem(LABEL_SETTINGS_KEYS.gapMm);
    const storedX = window.localStorage.getItem(LABEL_SETTINGS_KEYS.offsetX);
    const storedY = window.localStorage.getItem(LABEL_SETTINGS_KEYS.offsetY);
    const storedMethod = window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethod);
    const storedAgentUrl = window.localStorage.getItem(LABEL_SETTINGS_KEYS.tscAgentUrl);
    const storedNormalY = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalOffsetY);
    const storedNormalX = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalOffsetX);
    const storedNormalGap = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalGapMm);
    const storedNormalPreset = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalHeaderPreset);

    return {
      topMarginMm: storedTop === null ? LABEL_SETTINGS_DEFAULTS.topMarginMm : clampNumber(storedTop, 0, 3, LABEL_SETTINGS_DEFAULTS.topMarginMm),
      gapMm: storedGap === null ? LABEL_SETTINGS_DEFAULTS.gapMm : clampNumber(storedGap, -6, 6, LABEL_SETTINGS_DEFAULTS.gapMm),
      offsetX: clampNumber(storedX, -20, 20, 0),
      offsetY: clampNumber(storedY, -6, 13, 0),
      printMethod: normalizePrintMethod(storedMethod),
      tscAgentUrl: storedAgentUrl || LABEL_SETTINGS_DEFAULTS.tscAgentUrl,
      normalOffsetY: storedNormalY === null ? LABEL_SETTINGS_DEFAULTS.normalOffsetY : clampNumber(storedNormalY, 0, 15, LABEL_SETTINGS_DEFAULTS.normalOffsetY),
      normalOffsetX: clampNumber(storedNormalX, -5, 5, 0),
      normalGapMm: storedNormalGap === null ? LABEL_SETTINGS_DEFAULTS.normalGapMm : clampNumber(storedNormalGap, 0, 8, LABEL_SETTINGS_DEFAULTS.normalGapMm),
      normalHeaderPreset: storedNormalPreset || LABEL_SETTINGS_DEFAULTS.normalHeaderPreset
    };
  } catch {
    return { ...LABEL_SETTINGS_DEFAULTS };
  }
}

export function saveLabelSettings(partial = {}) {
  if (typeof window === 'undefined') return;
  try {
    if (partial.topMarginMm !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.topMarginMm, String(clampNumber(partial.topMarginMm, 0, 3, LABEL_SETTINGS_DEFAULTS.topMarginMm)));
    }
    if (partial.gapMm !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.gapMm, String(clampNumber(partial.gapMm, -6, 6, LABEL_SETTINGS_DEFAULTS.gapMm)));
    }
    if (partial.offsetX !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.offsetX, String(clampNumber(partial.offsetX, -20, 20, 0)));
    }
    if (partial.offsetY !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.offsetY, String(clampNumber(partial.offsetY, -6, 13, 0)));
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
    if (partial.normalOffsetY !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.normalOffsetY, String(clampNumber(partial.normalOffsetY, 0, 15, 7.0)));
    }
    if (partial.normalOffsetX !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.normalOffsetX, String(clampNumber(partial.normalOffsetX, -5, 5, 0)));
    }
    if (partial.normalGapMm !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.normalGapMm, String(clampNumber(partial.normalGapMm, 0, 8, LABEL_SETTINGS_DEFAULTS.normalGapMm)));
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
