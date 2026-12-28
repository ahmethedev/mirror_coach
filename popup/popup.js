(function (global) {
  'use strict';

  const Storage = global.MirrorCoach && global.MirrorCoach.Storage;
  if (!Storage) return;

  const els = {
    brandDot: document.getElementById('brandDot'),
    enabledToggle: document.getElementById('enabledToggle'),
    progressCount: document.getElementById('progressCount'),
    progressFill: document.getElementById('progressFill'),
    statusBadge: document.getElementById('statusBadge'),
    tabStatus: document.getElementById('tabStatus'),
    armNowBtn: document.getElementById('armNowBtn'),
    muteTodayBtn: document.getElementById('muteTodayBtn'),
    segmentedGroups: Array.from(document.querySelectorAll('.segmented')),
  };

  let activeTabId = null;
  let currentSettings = Storage.DEFAULT_SETTINGS;
  let currentProgress = Storage.createEmptyProgress();
  let tabStatusData = null;

  function formatDuration(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }

  function queryActiveTab() {
    return new Promise((resolve) => {
      if (!chrome.tabs || !chrome.tabs.query) {
        resolve(null);
        return;
      }
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError || !tabs || tabs.length === 0) {
          resolve(null);
          return;
        }
        resolve(tabs[0]);
      });
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise((resolve) => {
      if (tabId == null || !chrome.tabs || !chrome.tabs.sendMessage) {
        resolve(null);
        return;
      }
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    });
  }

  function renderSettings() {
    els.enabledToggle.checked = currentSettings.enabled;

    for (const group of els.segmentedGroups) {
      const key = group.dataset.setting;
      const currentVal = String(currentSettings[key]);
      for (const btn of group.querySelectorAll('button')) {
        btn.classList.toggle('selected', btn.dataset.value === currentVal);
      }
    }
  }

  function renderProgressAndStatus() {
    const goal = currentSettings.dailyGoal;
    const completed = currentProgress.completed;
    const mutedToday = Storage.isMutedToday(currentProgress);
    const goalReached = Storage.isGoalReached(currentSettings, currentProgress);

    els.progressCount.textContent = goal > 0 ? `${completed} / ${goal}` : `${completed}`;

    const pct = goal > 0 ? Math.min(100, (completed / goal) * 100) : completed > 0 ? 100 : 0;
    els.progressFill.style.width = `${pct}%`;

    const isActive = currentSettings.enabled && !mutedToday && !goalReached;
    els.brandDot.classList.toggle('off', !isActive);

    // Status badge
    els.statusBadge.className = 'badge';
    if (!currentSettings.enabled) {
      els.statusBadge.textContent = 'Off';
      els.statusBadge.classList.add('muted');
    } else if (mutedToday) {
      els.statusBadge.textContent = 'Muted today';
      els.statusBadge.classList.add('warn');
    } else if (tabStatusData && tabStatusData.state === 'ARMED') {
      els.statusBadge.textContent = 'Listening…';
    } else if (tabStatusData && (tabStatusData.state === 'COACHING' || tabStatusData.state === 'REPLAYING')) {
      els.statusBadge.textContent = 'Practicing';
    } else if (goalReached) {
      els.statusBadge.textContent = 'Goal reached';
    } else {
      els.statusBadge.textContent = 'Active';
    }

    // Mute today button
    els.muteTodayBtn.textContent = mutedToday ? 'Unmute today' : 'Mute for today';
    els.muteTodayBtn.classList.toggle('active', mutedToday);

    // Live tab status + Catch next phrase button
    renderTabStatus(mutedToday, goalReached);
  }

  function renderTabStatus(mutedToday, goalReached) {
    els.tabStatus.textContent = '';

    if (!tabStatusData || !tabStatusData.isWatchPage) {
      els.tabStatus.textContent = 'Open a YouTube video with English captions (CC).';
      els.armNowBtn.disabled = true;
      return;
    }

    const canArm =
      tabStatusData.state !== 'COACHING' &&
      tabStatusData.state !== 'REPLAYING';
    els.armNowBtn.disabled = !canArm;

    if (tabStatusData.state === 'COACHING' || tabStatusData.state === 'REPLAYING') {
      els.tabStatus.textContent = 'Practice overlay is open on the video.';
      return;
    }

    if (!tabStatusData.captionsEnabled && !tabStatusData.captionsSeen) {
      els.tabStatus.textContent = 'Turn on English captions (CC) on the video.';
      return;
    }

    if (tabStatusData.state === 'ARMED') {
      els.tabStatus.textContent = 'Ready — pausing after the next English line.';
      return;
    }

    if (tabStatusData.mutedVideo) {
      const span = document.createElement('span');
      span.textContent = 'Muted for this video.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inline-link';
      btn.textContent = 'Unmute';
      btn.addEventListener('click', async () => {
        const res = await sendTabMessage(activeTabId, { type: 'UNMUTE_VIDEO' });
        if (res && res.status) {
          tabStatusData = res.status;
          renderProgressAndStatus();
        }
      });
      els.tabStatus.appendChild(span);
      els.tabStatus.appendChild(btn);
      return;
    }

    if (!currentSettings.enabled) {
      els.tabStatus.textContent = 'Auto-nudges are turned off.';
      return;
    }

    if (mutedToday) {
      els.tabStatus.textContent = 'Auto-nudges muted until tomorrow.';
      return;
    }

    if (goalReached) {
      els.tabStatus.textContent = 'Daily goal complete — enjoy watching.';
      return;
    }

    els.tabStatus.textContent = `Next nudge in ~${formatDuration(tabStatusData.secondsUntilNudge)}`;
  }

  async function refreshTabStatus() {
    const tab = await queryActiveTab();
    activeTabId = tab ? tab.id : null;
    if (activeTabId == null) {
      tabStatusData = null;
      renderProgressAndStatus();
      return;
    }
    const res = await sendTabMessage(activeTabId, { type: 'GET_STATUS' });
    tabStatusData = res && res.ok ? res.status : null;
    renderProgressAndStatus();
  }

  async function init() {
    const state = await Storage.loadState();
    currentSettings = state.settings;
    currentProgress = state.progress;
    renderSettings();
    renderProgressAndStatus();
    await refreshTabStatus();

    Storage.onStateChanged(({ settings, progress }) => {
      currentSettings = settings;
      currentProgress = progress;
      renderSettings();
      renderProgressAndStatus();
    });

    // Keep countdown fresh while popup stays open
    window.setInterval(refreshTabStatus, 1000);
  }

  els.enabledToggle.addEventListener('change', async () => {
    currentSettings = await Storage.saveSettings({ enabled: els.enabledToggle.checked });
    renderSettings();
    renderProgressAndStatus();
  });

  for (const group of els.segmentedGroups) {
    const key = group.dataset.setting;
    group.addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const value = Number(btn.dataset.value);
      currentSettings = await Storage.saveSettings({ [key]: value });
      renderSettings();
      await refreshTabStatus();
    });
  }

  els.muteTodayBtn.addEventListener('click', async () => {
    const currentlyMuted = Storage.isMutedToday(currentProgress);
    currentProgress = await Storage.setMutedForToday(!currentlyMuted);
    renderProgressAndStatus();
  });

  els.armNowBtn.addEventListener('click', async () => {
    if (activeTabId == null) return;
    const res = await sendTabMessage(activeTabId, { type: 'ARM_NOW' });
    if (res && res.status) {
      tabStatusData = res.status;
      renderProgressAndStatus();
    }
  });

  init();
})(typeof globalThis !== 'undefined' ? globalThis : window);
