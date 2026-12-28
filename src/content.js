(function (global) {
  'use strict';

  const ns = global.MirrorCoach;
  if (!ns || !ns.Storage || !ns.CaptionBuffer || !ns.YouTubeAdapter || !ns.Overlay || !ns.Coach) {
    return;
  }

  const adapter = ns.YouTubeAdapter.createYouTubeAdapter();
  const overlay = new ns.Overlay.Overlay(() => adapter.getOverlayMountTarget());
  const coach = new ns.Coach.Coach({
    adapter,
    storage: ns.Storage,
    overlay,
    CaptionBuffer: ns.CaptionBuffer.CaptionBuffer,
  });

  coach.start();

  // Optional keyboard shortcut: Alt+M arms the coach to catch the next English line
  window.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyM') return;
    const target = e.target;
    if (
      target instanceof Element &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    if (adapter.isWatchPage() && !overlay.isVisible()) {
      e.preventDefault();
      coach.armNow();
    }
  });

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return;

      if (message.type === 'GET_STATUS') {
        sendResponse({ ok: true, status: coach.getStatus() });
        return;
      }

      if (message.type === 'ARM_NOW') {
        const armed = coach.armNow();
        sendResponse({ ok: armed, status: coach.getStatus() });
        return;
      }

      if (message.type === 'UNMUTE_VIDEO') {
        coach.unmuteCurrentVideo();
        sendResponse({ ok: true, status: coach.getStatus() });
      }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
