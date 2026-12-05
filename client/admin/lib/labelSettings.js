'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Shared, persisted settings for the 50×12mm jewellery tag print engine.
 * Kept in localStorage so every print entry point (Barcodes, Products,
 * Vendors) uses the same calibration.
 */
export const LABEL_SETTINGS_KEYS = {
  pitchMm: 'npgrand_jewel_pitch_mm',
  tagWidthMm: 'npgrand_jewel_width_mm',
  offsetX: 'npgrand_jewel_offset_x',
  offsetY: 'npgrand_jewel_offset_y',
  printMethod: 'npgrand_jewel_print_method',
  tscAgentUrl: 'npgrand_tsc_agent_url',
  normalOffsetY: 'npgrand_normal_offset_y',
  normalOffsetX: 'npgrand_normal_offset_x',
  normalHeaderPreset: 'npgrand_normal_header_preset'
};

export const ALLOWED_JEWEL_WIDTHS = [48, 50, 52, 80];
export const ALLOWED_PRINT_METHODS = ['browser', 'te244_usb', 'cloud_queue'];

export const LABEL_SETTINGS_DEFAULTS = {
  pitchMm: 12.4, // @page height of one tag
  tagWidthMm: 50, // 48 / 50 / 52 (flaps only) or 80 (50mm flaps + 30mm tail full roll)
  offsetX: 0,
  offsetY: 0,
  printMethod: 'browser', // 'browser' | 'te244_usb' | 'cloud_queue'
  tscAgentUrl: (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_TSC_AGENT_URL) || 'http://127.0.0.1:9876/print-tag',
  normalOffsetY: 7.0, // 7.0mm top offset to print below pre-printed 'NP SIGNATURE' header
  normalOffsetX: 0,
  normalHeaderPreset: 'preprinted'
};

export function hasExplicitPrintMethodPreference() {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethod) !== null;
  } catch {
    return false;
  }
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeJewelWidth(value) {
  const n = Number(value);
  return ALLOWED_JEWEL_WIDTHS.includes(n) ? n : LABEL_SETTINGS_DEFAULTS.tagWidthMm;
}

function normalizePrintMethod(value) {
  return ALLOWED_PRINT_METHODS.includes(value) ? value : LABEL_SETTINGS_DEFAULTS.printMethod;
}

export function getLabelSettings() {
  if (typeof window === 'undefined') return { ...LABEL_SETTINGS_DEFAULTS };
  try {
    const storedPitch = window.localStorage.getItem(LABEL_SETTINGS_KEYS.pitchMm);
    const storedWidth = window.localStorage.getItem(LABEL_SETTINGS_KEYS.tagWidthMm);
    const storedX = window.localStorage.getItem(LABEL_SETTINGS_KEYS.offsetX);
    const storedY = window.localStorage.getItem(LABEL_SETTINGS_KEYS.offsetY);
    const storedMethod = window.localStorage.getItem(LABEL_SETTINGS_KEYS.printMethod);
    const storedAgentUrl = window.localStorage.getItem(LABEL_SETTINGS_KEYS.tscAgentUrl);
    const storedNormalY = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalOffsetY);
    const storedNormalX = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalOffsetX);
    const storedNormalPreset = window.localStorage.getItem(LABEL_SETTINGS_KEYS.normalHeaderPreset);

    const effectivePitch = storedPitch === null ? LABEL_SETTINGS_DEFAULTS.pitchMm : clampNumber(storedPitch, 12, 30, 12.4);
    return {
      pitchMm: effectivePitch,
      tagWidthMm: normalizeJewelWidth(storedWidth),
      offsetX: clampNumber(storedX, -20, 20, 0),
      offsetY: clampNumber(storedY, -6, 6, 0),
      printMethod: normalizePrintMethod(storedMethod),
      tscAgentUrl: storedAgentUrl || LABEL_SETTINGS_DEFAULTS.tscAgentUrl,
      normalOffsetY: storedNormalY === null ? LABEL_SETTINGS_DEFAULTS.normalOffsetY : clampNumber(storedNormalY, 0, 15, LABEL_SETTINGS_DEFAULTS.normalOffsetY),
      normalOffsetX: clampNumber(storedNormalX, -5, 5, 0),
      normalHeaderPreset: storedNormalPreset || LABEL_SETTINGS_DEFAULTS.normalHeaderPreset
    };
  } catch {
    return { ...LABEL_SETTINGS_DEFAULTS };
  }
}

export function saveLabelSettings(partial = {}) {
  if (typeof window === 'undefined') return;
  try {
    if (partial.pitchMm !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.pitchMm,
        String(clampNumber(partial.pitchMm, 12, 30, 12.4))
      );
    }
    if (partial.tagWidthMm !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.tagWidthMm,
        String(normalizeJewelWidth(partial.tagWidthMm))
      );
    }
    if (partial.offsetX !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.offsetX,
        String(clampNumber(partial.offsetX, -20, 20, 0))
      );
    }
    if (partial.offsetY !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.offsetY,
        String(clampNumber(partial.offsetY, -6, 6, 0))
      );
    }
    if (partial.printMethod !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.printMethod,
        normalizePrintMethod(partial.printMethod)
      );
    }
    if (partial.tscAgentUrl !== undefined && String(partial.tscAgentUrl).trim()) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.tscAgentUrl,
        String(partial.tscAgentUrl).trim()
      );
    }
    if (partial.normalOffsetY !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.normalOffsetY,
        String(clampNumber(partial.normalOffsetY, 0, 15, 7.0))
      );
    }
    if (partial.normalOffsetX !== undefined) {
      window.localStorage.setItem(
        LABEL_SETTINGS_KEYS.normalOffsetX,
        String(clampNumber(partial.normalOffsetX, -5, 5, 0))
      );
    }
    if (partial.normalHeaderPreset !== undefined) {
      window.localStorage.setItem(LABEL_SETTINGS_KEYS.normalHeaderPreset, String(partial.normalHeaderPreset));
    }
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('npgrand:label-settings-changed'));
    }
  } catch {}
}

export function useLabelSettings() {
  const [settings, setSettings] = useState(() => getLabelSettings());

  useEffect(() => {
    setSettings(getLabelSettings());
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
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  return [settings, updateSettings];
}

export default useLabelSettings;
