(function (global) {
  'use strict';

  function createYouTubeAdapter() {
    function getPlayerElement() {
      return document.getElementById('movie_player');
    }

    function getVideoElement() {
      const player = getPlayerElement();
      if (player) {
        const mainVideo = player.querySelector('video.html5-main-video');
        if (mainVideo) return mainVideo;
      }
      return document.querySelector('video.html5-main-video') || document.querySelector('video');
    }

    function isWatchPage() {
      return location.pathname === '/watch' && new URLSearchParams(location.search).has('v');
    }

    function getVideoId() {
      if (!isWatchPage()) return null;
      return new URLSearchParams(location.search).get('v');
    }

    function getOverlayMountTarget() {
      const player = getPlayerElement();
      const fs = document.fullscreenElement;
      if (fs && (!player || !fs.contains(player))) {
        return fs;
      }
      return player || document.body;
    }

    function isAdPlaying() {
      const player = getPlayerElement();
      if (!player) return false;
      return (
        player.classList.contains('ad-showing') ||
        player.classList.contains('ad-interrupting')
      );
    }

    function isCaptionsEnabled() {
      const player = getPlayerElement();
      if (!player) return false;
      const ccButton = player.querySelector('.ytp-subtitles-button');
      if (ccButton) {
        return ccButton.getAttribute('aria-pressed') === 'true';
      }
      return Boolean(player.querySelector('.ytp-caption-segment'));
    }

    function getCaptionSnapshot() {
      const player = getPlayerElement();
      if (!player) return null;

      const windows = Array.from(
        player.querySelectorAll('.ytp-caption-window-container .caption-window')
      ).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      if (windows.length === 0) return null;

      const lines = [];
      let isAuto = false;

      for (const win of windows) {
        if (win.classList.contains('ytp-caption-window-rollup')) {
          isAuto = true;
        }
        const visualLines = win.querySelectorAll('.caption-visual-line');
        if (visualLines.length > 0) {
          for (const line of visualLines) {
            const text = (line.textContent || '').trim();
            if (text) lines.push(text);
          }
        } else {
          const segments = win.querySelectorAll('.ytp-caption-segment');
          for (const seg of segments) {
            const text = (seg.textContent || '').trim();
            if (text) lines.push(text);
          }
        }
      }

      const combined = lines.join(' ').replace(/\s+/g, ' ').trim();
      if (!combined) return null;

      return { text: combined, isAuto };
    }

    function pause() {
      const video = getVideoElement();
      if (video && !video.paused) {
        video.pause();
      }
    }

    function play() {
      const video = getVideoElement();
      if (video && video.paused) {
        const promise = video.play();
        if (promise && typeof promise.catch === 'function') {
          promise.catch(() => {});
        }
      }
    }

    function seek(timeSec) {
      const video = getVideoElement();
      if (!video) return;
      const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.max(0, Math.min(duration, timeSec));
    }

    function getCurrentTime() {
      const video = getVideoElement();
      return video ? video.currentTime : 0;
    }

    function getPlaybackRate() {
      const video = getVideoElement();
      return video ? video.playbackRate : 1;
    }

    function setPlaybackRate(rate) {
      const video = getVideoElement();
      if (video && Number.isFinite(rate) && rate > 0) {
        video.playbackRate = rate;
      }
    }

    function isPaused() {
      const video = getVideoElement();
      return !video || video.paused;
    }

    function isEnded() {
      const video = getVideoElement();
      return Boolean(video && video.ended);
    }

    function onNavigate(callback) {
      let lastHref = location.href;
      const notifyIfChanged = () => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          callback(getVideoId());
        }
      };

      const onYtNavigate = () => {
        lastHref = location.href;
        callback(getVideoId());
      };

      window.addEventListener('yt-navigate-finish', onYtNavigate);
      window.addEventListener('popstate', notifyIfChanged);
      const pollId = window.setInterval(notifyIfChanged, 1000);

      return () => {
        window.removeEventListener('yt-navigate-finish', onYtNavigate);
        window.removeEventListener('popstate', notifyIfChanged);
        window.clearInterval(pollId);
      };
    }

    return {
      name: 'youtube',
      isWatchPage,
      getVideoId,
      getVideoElement,
      getOverlayMountTarget,
      isAdPlaying,
      isCaptionsEnabled,
      getCaptionSnapshot,
      pause,
      play,
      seek,
      getCurrentTime,
      getPlaybackRate,
      setPlaybackRate,
      isPaused,
      isEnded,
      onNavigate,
    };
  }

  const api = { createYouTubeAdapter };

  global.MirrorCoach = global.MirrorCoach || {};
  global.MirrorCoach.YouTubeAdapter = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
