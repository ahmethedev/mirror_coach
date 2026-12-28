(function (global) {
  'use strict';

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    intervalMinutes: 5,
    dailyGoal: 5, // 0 means unlimited
    slowRate: 0.8,
  });

  function getLocalDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function createEmptyProgress(dateKey = getLocalDateKey()) {
    return {
      date: dateKey,
      completed: 0,
      skipped: 0,
      mutedUntilDate: null,
    };
  }

  function normalizeSettings(raw) {
    const merged = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    merged.enabled = Boolean(merged.enabled);
    merged.intervalMinutes = Number(merged.intervalMinutes) > 0 ? Number(merged.intervalMinutes) : DEFAULT_SETTINGS.intervalMinutes;
    merged.dailyGoal = Number(merged.dailyGoal) >= 0 ? Number(merged.dailyGoal) : DEFAULT_SETTINGS.dailyGoal;
    merged.slowRate = Number(merged.slowRate) >= 0.5 && Number(merged.slowRate) <= 1 ? Number(merged.slowRate) : DEFAULT_SETTINGS.slowRate;
    return merged;
  }

  function normalizeProgress(raw, today = getLocalDateKey()) {
    if (!raw || raw.date !== today) {
      const fresh = createEmptyProgress(today);
      if (raw && raw.mutedUntilDate === today) {
        fresh.mutedUntilDate = today;
      }
      return fresh;
    }
    return {
      date: today,
      completed: Math.max(0, Number(raw.completed) || 0),
      skipped: Math.max(0, Number(raw.skipped) || 0),
      mutedUntilDate: raw.mutedUntilDate === today ? today : null,
    };
  }

  function hasChromeStorage() {
    return typeof chrome !== 'undefined' && Boolean(chrome.storage && chrome.storage.local);
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!hasChromeStorage()) {
        resolve({});
        return;
      }
      chrome.storage.local.get(keys, (result) => {
        resolve(result || {});
      });
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!hasChromeStorage()) {
        resolve();
        return;
      }
      chrome.storage.local.set(obj, () => resolve());
    });
  }

  async function loadState(now = new Date()) {
    const today = getLocalDateKey(now);
    const data = await storageGet(['settings', 'progress']);
    const settings = normalizeSettings(data.settings);
    const progress = normalizeProgress(data.progress, today);

    // Persist rolled-over day cleanly if needed
    if (!data.progress || data.progress.date !== today) {
      await storageSet({ progress });
    }

    return { settings, progress };
  }

  async function saveSettings(partial) {
    const { settings } = await loadState();
    const next = normalizeSettings(Object.assign({}, settings, partial));
    await storageSet({ settings: next });
    return next;
  }

  async function incrementCompleted(now = new Date()) {
    const { progress } = await loadState(now);
    const next = Object.assign({}, progress, { completed: progress.completed + 1 });
    await storageSet({ progress: next });
    return next;
  }

  async function incrementSkipped(now = new Date()) {
    const { progress } = await loadState(now);
    const next = Object.assign({}, progress, { skipped: progress.skipped + 1 });
    await storageSet({ progress: next });
    return next;
  }

  async function setMutedForToday(muted, now = new Date()) {
    const today = getLocalDateKey(now);
    const { progress } = await loadState(now);
    const next = Object.assign({}, progress, {
      mutedUntilDate: muted ? today : null,
    });
    await storageSet({ progress: next });
    return next;
  }

  function isMutedToday(progress, now = new Date()) {
    return Boolean(progress && progress.mutedUntilDate === getLocalDateKey(now));
  }

  function isGoalReached(settings, progress) {
    if (!settings || settings.dailyGoal === 0) return false;
    return (progress ? progress.completed : 0) >= settings.dailyGoal;
  }

  function onStateChanged(callback) {
    if (!hasChromeStorage() || !chrome.storage.onChanged) {
      return () => {};
    }
    const listener = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.settings || changes.progress) {
        loadState().then(callback);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  const api = {
    DEFAULT_SETTINGS,
    getLocalDateKey,
    createEmptyProgress,
    normalizeSettings,
    normalizeProgress,
    loadState,
    saveSettings,
    incrementCompleted,
    incrementSkipped,
    setMutedForToday,
    isMutedToday,
    isGoalReached,
    onStateChanged,
  };

  global.MirrorCoach = global.MirrorCoach || {};
  global.MirrorCoach.Storage = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
