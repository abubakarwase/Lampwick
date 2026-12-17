import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  type ReaderSettings,
} from "@/lib/reader";

const STORAGE_KEY = "readings.reader";

function readStoredSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw == null) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(readStoredSettings);
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
    }
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => sanitizeSettings({ ...prev, ...patch }));
  }, []);

  const togglePanel = useCallback(() => {
    setSettings((prev) => ({ ...prev, panel: !prev.panel }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings((prev) => ({
      ...DEFAULT_SETTINGS,
      panel: prev.panel,
      hlColor: prev.hlColor,
    }));
  }, []);

  return {
    settings,
    updateSettings,
    togglePanel,
    resetSettings,
  };
}
