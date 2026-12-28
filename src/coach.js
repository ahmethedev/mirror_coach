(function (global) {
  'use strict';

  const STATES = Object.freeze({
    IDLE: 'IDLE',
    ARMED: 'ARMED',
    COACHING: 'COACHING',
    REPLAYING: 'REPLAYING',
  });

  const TICK_MS = 200;
  const REPLAY_CHECK_MS = 50;
  const SKIP_COOLDOWN_SEC = 90;

  class Coach {
    constructor({ adapter, storage, overlay, CaptionBuffer }) {
      this.adapter = adapter;
      this.storage = storage;
      this.overlay = overlay;
      this.buffer = new CaptionBuffer({
        onPhraseReady: (phrase) => this.handlePhraseReady(phrase),
      });

      this.state = STATES.IDLE;
      this.settings = Object.assign({}, storage.DEFAULT_SETTINGS);
      this.progress = storage.createEmptyProgress();
      this.watchedSeconds = 0;
      this.manualArmed = false;
      this.mutedVideoIds = new Set();
      this.currentVideoId = null;
      this.activePhrase = null;
      this.replayMode = null;

      this.tickTimer = null;
      this.replayTimer = null;
      this.lastTickAt = null;
      this.unsubStorage = null;
      this.unsubNavigate = null;
    }

    async start() {
      const { settings, progress } = await this.storage.loadState();
      this.settings = settings;
      this.progress = progress;
      this.currentVideoId = this.adapter.getVideoId();

      this.unsubStorage = this.storage.onStateChanged(({ settings: nextSettings, progress: nextProgress }) => {
        this.settings = nextSettings;
        this.progress = nextProgress;
        if (!this.isEligibleForAutoNudge() && !this.manualArmed && this.state === STATES.ARMED) {
          this.state = STATES.IDLE;
        }
      });

      this.unsubNavigate = this.adapter.onNavigate((videoId) => {
        this.handleNavigation(videoId);
      });

      this.lastTickAt = Date.now();
      this.tickTimer = setInterval(() => {
        const now = Date.now();
        const dt = Math.min(1, Math.max(0, (now - this.lastTickAt) / 1000));
        this.lastTickAt = now;
        this.tick(dt);
      }, TICK_MS);
    }

    stop() {
      if (this.tickTimer) {
        clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
      this.stopReplayWatcher();
      if (this.unsubStorage) {
        this.unsubStorage();
        this.unsubStorage = null;
      }
      if (this.unsubNavigate) {
        this.unsubNavigate();
        this.unsubNavigate = null;
      }
      this.abortSession();
      if (this.overlay && typeof this.overlay.destroy === 'function') {
        this.overlay.destroy();
      }
    }

    handleNavigation(videoId) {
      if (videoId !== this.currentVideoId) {
        this.abortSession();
        this.currentVideoId = videoId;
        this.buffer.reset();
        this.manualArmed = false;
        if (this.state === STATES.ARMED) {
          this.state = STATES.IDLE;
        }
      }
    }

    isVideoMuted() {
      return Boolean(this.currentVideoId && this.mutedVideoIds.has(this.currentVideoId));
    }

    isEligibleForAutoNudge() {
      if (!this.settings.enabled) return false;
      if (this.storage.isMutedToday(this.progress)) return false;
      if (this.storage.isGoalReached(this.settings, this.progress)) return false;
      if (this.isVideoMuted()) return false;
      return true;
    }

    isPageVisible() {
      return typeof document === 'undefined' || document.visibilityState === 'visible';
    }

    tick(dtSeconds) {
      if (!this.adapter.isWatchPage()) {
        if (this.state === STATES.COACHING || this.state === STATES.REPLAYING) {
          this.abortSession();
        }
        return;
      }

      const videoId = this.adapter.getVideoId();
      if (videoId !== this.currentVideoId) {
        this.handleNavigation(videoId);
      }

      // If user manually hit YouTube's play button while overlay was paused, respect it and dismiss
      if (this.state === STATES.COACHING) {
        if (!this.adapter.isPaused()) {
          this.dismissWithoutCounting();
        }
        return;
      }

      if (this.state === STATES.REPLAYING) {
        this.checkReplayEnd();
        return;
      }

      if (this.adapter.isAdPlaying() || this.adapter.isPaused() || this.adapter.isEnded()) {
        return;
      }

      const currentTime = this.adapter.getCurrentTime();
      const snapshot = this.adapter.getCaptionSnapshot();

      // Count active watch time when eligible and tab is visible
      if (this.state === STATES.IDLE && this.isEligibleForAutoNudge() && this.isPageVisible()) {
        this.watchedSeconds += dtSeconds;
        const intervalSec = this.settings.intervalMinutes * 60;
        if (this.watchedSeconds >= intervalSec) {
          this.state = STATES.ARMED;
        }
      }

      // Always keep caption buffer fresh so arming catches the next natural phrase cleanly
      this.buffer.update(snapshot, currentTime);
    }

    armNow() {
      if (!this.adapter.isWatchPage()) {
        return false;
      }
      if (this.state === STATES.COACHING || this.state === STATES.REPLAYING) {
        return false;
      }
      if (this.currentVideoId) {
        this.mutedVideoIds.delete(this.currentVideoId);
      }
      this.manualArmed = true;
      this.state = STATES.ARMED;

      if (this.overlay && typeof this.overlay.showToast === 'function') {
        const msg = this.adapter.isCaptionsEnabled()
          ? 'Mirror Coach: listening for the next line…'
          : 'Mirror Coach: turn on English captions (CC) to catch a line';
        this.overlay.showToast(msg);
      }
      return true;
    }

    unmuteCurrentVideo() {
      if (this.currentVideoId) {
        this.mutedVideoIds.delete(this.currentVideoId);
      }
    }

    handlePhraseReady(phrase) {
      if (this.state !== STATES.ARMED) return;
      if (!this.manualArmed && !this.isEligibleForAutoNudge()) {
        this.state = STATES.IDLE;
        return;
      }

      const originalRate = this.adapter.getPlaybackRate();
      const resumeTime = this.adapter.getCurrentTime();

      this.activePhrase = Object.assign({}, phrase, {
        originalRate,
        resumeTime,
        wasManual: this.manualArmed,
      });

      this.manualArmed = false;
      this.state = STATES.COACHING;
      this.adapter.pause();

      this.overlay.show({
        text: phrase.text,
        completed: this.progress.completed,
        dailyGoal: this.settings.dailyGoal,
        slowRate: this.settings.slowRate,
        onReplay: () => this.startReplay('normal'),
        onSlowReplay: () => this.startReplay('slow'),
        onDone: () => this.completeSession(),
        onSkip: () => this.skipSession(),
        onMuteVideo: () => this.muteCurrentVideoAndResume(),
      });
    }

    startReplay(mode) {
      if (!this.activePhrase) return;
      if (this.state !== STATES.COACHING && this.state !== STATES.REPLAYING) return;

      this.replayMode = mode;
      this.state = STATES.REPLAYING;
      const rate = mode === 'slow' ? this.settings.slowRate : 1;

      this.adapter.setPlaybackRate(rate);
      this.adapter.seek(this.activePhrase.replayStart);
      this.adapter.play();
      this.overlay.setReplaying(mode);

      this.startReplayWatcher();
    }

    startReplayWatcher() {
      this.stopReplayWatcher();
      this.replayTimer = setInterval(() => this.checkReplayEnd(), REPLAY_CHECK_MS);
    }

    stopReplayWatcher() {
      if (this.replayTimer) {
        clearInterval(this.replayTimer);
        this.replayTimer = null;
      }
    }

    checkReplayEnd() {
      if (this.state !== STATES.REPLAYING || !this.activePhrase) {
        this.stopReplayWatcher();
        return;
      }
      const now = this.adapter.getCurrentTime();
      if (now >= this.activePhrase.replayEnd || this.adapter.isEnded()) {
        this.stopReplayWatcher();
        this.adapter.pause();
        this.state = STATES.COACHING;
        this.replayMode = null;
        this.overlay.setReplaying(null);
      }
    }

    restorePlaybackForResume() {
      this.stopReplayWatcher();
      if (this.activePhrase) {
        this.adapter.setPlaybackRate(this.activePhrase.originalRate);
        const current = this.adapter.getCurrentTime();
        if (current < this.activePhrase.resumeTime - 0.1) {
          this.adapter.seek(this.activePhrase.resumeTime);
        }
      }
      this.activePhrase = null;
      this.replayMode = null;
      this.overlay.hide();
      this.buffer.reset();
    }

    async completeSession() {
      if (this.state !== STATES.COACHING && this.state !== STATES.REPLAYING) return;

      this.restorePlaybackForResume();
      this.watchedSeconds = 0;
      this.state = STATES.IDLE;
      this.adapter.play();

      this.progress = await this.storage.incrementCompleted();
    }

    async skipSession() {
      if (this.state !== STATES.COACHING && this.state !== STATES.REPLAYING) return;

      const wasManual = Boolean(this.activePhrase && this.activePhrase.wasManual);
      this.restorePlaybackForResume();
      const intervalSec = this.settings.intervalMinutes * 60;
      this.watchedSeconds = wasManual ? 0 : Math.max(0, intervalSec - SKIP_COOLDOWN_SEC);
      this.state = STATES.IDLE;
      this.adapter.play();

      this.progress = await this.storage.incrementSkipped();
    }

    muteCurrentVideoAndResume() {
      if (this.currentVideoId) {
        this.mutedVideoIds.add(this.currentVideoId);
      }
      this.restorePlaybackForResume();
      this.state = STATES.IDLE;
      this.adapter.play();
    }

    dismissWithoutCounting() {
      this.stopReplayWatcher();
      if (this.activePhrase) {
        this.adapter.setPlaybackRate(this.activePhrase.originalRate);
      }
      this.activePhrase = null;
      this.replayMode = null;
      this.overlay.hide();
      this.buffer.reset();
      const intervalSec = this.settings.intervalMinutes * 60;
      this.watchedSeconds = Math.max(0, intervalSec - SKIP_COOLDOWN_SEC);
      this.state = STATES.IDLE;
    }

    abortSession() {
      this.stopReplayWatcher();
      if (this.activePhrase) {
        this.adapter.setPlaybackRate(this.activePhrase.originalRate);
      }
      this.activePhrase = null;
      this.replayMode = null;
      if (this.overlay) {
        this.overlay.hide();
      }
      if (this.state === STATES.COACHING || this.state === STATES.REPLAYING) {
        this.state = STATES.IDLE;
      }
    }

    getStatus() {
      const intervalSeconds = this.settings.intervalMinutes * 60;
      return {
        state: this.state,
        isWatchPage: this.adapter.isWatchPage(),
        videoId: this.currentVideoId,
        captionsEnabled: this.adapter.isCaptionsEnabled(),
        captionsSeen: this.buffer.seenAnyCaption,
        watchedSeconds: Math.floor(this.watchedSeconds),
        intervalSeconds,
        secondsUntilNudge: Math.max(0, Math.ceil(intervalSeconds - this.watchedSeconds)),
        completed: this.progress.completed,
        dailyGoal: this.settings.dailyGoal,
        enabled: this.settings.enabled,
        mutedToday: this.storage.isMutedToday(this.progress),
        mutedVideo: this.isVideoMuted(),
        goalReached: this.storage.isGoalReached(this.settings, this.progress),
        manualArmed: this.manualArmed,
      };
    }
  }

  const api = { Coach, STATES };

  global.MirrorCoach = global.MirrorCoach || {};
  global.MirrorCoach.Coach = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
