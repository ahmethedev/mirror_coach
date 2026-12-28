'use strict';

const assert = require('assert');
const Storage = require('../src/storage.js');
const CaptionBufferMod = require('../src/caption-buffer.js');
const CoachMod = require('../src/coach.js');

const { CaptionBuffer, isGoodPhrase, isLikelyEnglish, diffIncomingWords } = CaptionBufferMod;
const { Coach, STATES } = CoachMod;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.stack || err.message}`);
  }
}

function createMemoryStorage(initialSettings, initialProgress) {
  let settings = Storage.normalizeSettings(initialSettings);
  let progress = Storage.normalizeProgress(initialProgress);
  const listeners = new Set();

  function notify() {
    for (const cb of listeners) {
      cb({ settings: Object.assign({}, settings), progress: Object.assign({}, progress) });
    }
  }

  return {
    DEFAULT_SETTINGS: Storage.DEFAULT_SETTINGS,
    createEmptyProgress: Storage.createEmptyProgress,
    isMutedToday: Storage.isMutedToday,
    isGoalReached: Storage.isGoalReached,
    async loadState() {
      return { settings: Object.assign({}, settings), progress: Object.assign({}, progress) };
    },
    async saveSettings(partial) {
      settings = Storage.normalizeSettings(Object.assign({}, settings, partial));
      notify();
      return Object.assign({}, settings);
    },
    async incrementCompleted() {
      progress = Object.assign({}, progress, { completed: progress.completed + 1 });
      notify();
      return Object.assign({}, progress);
    },
    async incrementSkipped() {
      progress = Object.assign({}, progress, { skipped: progress.skipped + 1 });
      notify();
      return Object.assign({}, progress);
    },
    async setMutedForToday(muted) {
      progress = Object.assign({}, progress, {
        mutedUntilDate: muted ? Storage.getLocalDateKey() : null,
      });
      notify();
      return Object.assign({}, progress);
    },
    onStateChanged(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

function createMockAdapter() {
  const state = {
    watchPage: true,
    videoId: 'abc123',
    adPlaying: false,
    captionsEnabled: true,
    caption: null,
    paused: false,
    ended: false,
    currentTime: 0,
    playbackRate: 1.25,
    navigateListeners: [],
  };

  const adapter = {
    state,
    name: 'mock',
    isWatchPage: () => state.watchPage,
    getVideoId: () => (state.watchPage ? state.videoId : null),
    isAdPlaying: () => state.adPlaying,
    isCaptionsEnabled: () => state.captionsEnabled,
    getCaptionSnapshot: () => state.caption,
    pause: () => {
      state.paused = true;
    },
    play: () => {
      state.paused = false;
    },
    seek: (t) => {
      state.currentTime = t;
    },
    getCurrentTime: () => state.currentTime,
    getPlaybackRate: () => state.playbackRate,
    setPlaybackRate: (r) => {
      state.playbackRate = r;
    },
    isPaused: () => state.paused,
    isEnded: () => state.ended,
    onNavigate: (cb) => {
      state.navigateListeners.push(cb);
      return () => {};
    },
    triggerNavigate(newVideoId) {
      state.videoId = newVideoId;
      for (const cb of state.navigateListeners) cb(newVideoId);
    },
  };

  return adapter;
}

function createMockOverlay() {
  return {
    visible: false,
    lastShowOptions: null,
    replayingMode: null,
    lastToast: null,
    show(opts) {
      this.visible = true;
      this.lastShowOptions = opts;
    },
    setReplaying(mode) {
      this.replayingMode = mode;
    },
    showToast(msg) {
      this.lastToast = msg;
    },
    hide() {
      this.visible = false;
      this.replayingMode = null;
    },
    isVisible() {
      return this.visible;
    },
    destroy() {
      this.hide();
    },
  };
}

async function run() {
  console.log('\nStorage tests');
  await test('formats local date key as YYYY-MM-DD', () => {
    const key = Storage.getLocalDateKey(new Date(2026, 0, 5));
    assert.strictEqual(key, '2026-01-05');
  });

  await test('resets progress on a new day while preserving defaults', () => {
    const rolled = Storage.normalizeProgress(
      { date: '2026-01-04', completed: 5, skipped: 2, mutedUntilDate: '2026-01-04' },
      '2026-01-05'
    );
    assert.deepStrictEqual(rolled, {
      date: '2026-01-05',
      completed: 0,
      skipped: 0,
      mutedUntilDate: null,
    });
  });

  await test('supports unlimited daily goal when dailyGoal is 0', () => {
    assert.strictEqual(Storage.isGoalReached({ dailyGoal: 0 }, { completed: 99 }), false);
    assert.strictEqual(Storage.isGoalReached({ dailyGoal: 5 }, { completed: 4 }), false);
    assert.strictEqual(Storage.isGoalReached({ dailyGoal: 5 }, { completed: 5 }), true);
  });

  console.log('\nCaptionBuffer tests');
  await test('filters natural English phrases vs noise and non-English lines', () => {
    assert.strictEqual(isLikelyEnglish('Wait, are you serious?'), true);
    assert.strictEqual(isGoodPhrase('That makes total sense to me.', 2.4), true);
    assert.strictEqual(isGoodPhrase('[Music]', 3.0), false);
    assert.strictEqual(isGoodPhrase('♪ Never gonna give you up ♪', 3.0), false);
    assert.strictEqual(isGoodPhrase('Yeah sure.', 1.5), false);
    assert.strictEqual(isGoodPhrase('Bunu gerçekten çok beğendim ben.', 2.5), false);
    assert.strictEqual(isGoodPhrase('Bunu ben de anlamadim ama neyse.', 2.5), false);
    assert.strictEqual(isGoodPhrase('Check out https://example.com right now.', 2.5), false);
  });

  await test('does not emit manual caption at the moment it first appears, emits on clear', () => {
    const emitted = [];
    const buf = new CaptionBuffer({ onPhraseReady: (p) => emitted.push(p) });

    buf.update({ text: 'Wait, are you serious?', isAuto: false }, 10.0);
    assert.strictEqual(emitted.length, 0);

    buf.update({ text: 'Wait, are you serious?', isAuto: false }, 11.2);
    assert.strictEqual(emitted.length, 0);

    buf.update(null, 12.1);
    assert.strictEqual(emitted.length, 1);
    assert.strictEqual(emitted[0].text, 'Wait, are you serious?');
    assert.strictEqual(emitted[0].startTime, 10.0);
    assert.strictEqual(emitted[0].endTime, 12.1);
  });

  await test('stitches consecutive manual caption fragments into a full sentence', () => {
    const emitted = [];
    const buf = new CaptionBuffer({ onPhraseReady: (p) => emitted.push(p) });

    buf.update({ text: 'I was going to call you,', isAuto: false }, 20.0);
    buf.update({ text: 'I was going to call you,', isAuto: false }, 21.5);
    buf.update({ text: 'but my phone died on the way.', isAuto: false }, 21.7);
    assert.strictEqual(emitted.length, 0);

    buf.update(null, 23.6);
    assert.strictEqual(emitted.length, 1);
    assert.strictEqual(emitted[0].text, 'I was going to call you, but my phone died on the way.');
    assert.strictEqual(emitted[0].startTime, 20.0);
    assert.strictEqual(emitted[0].endTime, 23.6);
  });

  await test('merges rolling auto-generated captions without duplicating overlapping words', () => {
    const emitted = [];
    const buf = new CaptionBuffer({ onPhraseReady: (p) => emitted.push(p) });

    buf.update({ text: 'so I think', isAuto: true }, 30.0);
    buf.update({ text: 'so I think the main reason', isAuto: true }, 30.8);
    buf.update({ text: 'the main reason people struggle with this', isAuto: true }, 31.8);
    buf.update({ text: 'people struggle with this is simple', isAuto: true }, 32.8);

    assert.strictEqual(emitted.length, 1);
    assert.strictEqual(emitted[0].text, 'so I think the main reason people struggle with this is simple');
    assert.strictEqual(emitted[0].isAuto, true);
    assert.strictEqual(emitted[0].startTime, 30.0);
  });

  await test('handles minor ASR tail word revision cleanly', () => {
    const diff = diffIncomingWords(
      ['so', 'I', 'think', 'the', 'mane'],
      ['I', 'think', 'the', 'main', 'reason']
    );
    assert.strictEqual(diff.kind, 'append');
    assert.strictEqual(diff.dropTailCount, 1);
    assert.deepStrictEqual(diff.newWords, ['main', 'reason']);
  });

  await test('splits punctuated auto-captions cleanly at sentence boundary', () => {
    const emitted = [];
    const buf = new CaptionBuffer({ onPhraseReady: (p) => emitted.push(p) });

    buf.update({ text: 'I really like', isAuto: true }, 40.0);
    buf.update({ text: 'I really like how simple this is. Now let us', isAuto: true }, 41.8);

    assert.strictEqual(emitted.length, 1);
    assert.strictEqual(emitted[0].text, 'I really like how simple this is.');
    assert.strictEqual(buf.getCurrentText(), 'Now let us');
  });

  await test('resets buffer on timeline seek jump', () => {
    const emitted = [];
    const buf = new CaptionBuffer({ onPhraseReady: (p) => emitted.push(p) });

    buf.update({ text: 'First half before jump', isAuto: false }, 10.0);
    buf.update({ text: 'Completely different scene after jump.', isAuto: false }, 90.0);
    assert.strictEqual(emitted.length, 0);
    assert.strictEqual(buf.getCurrentText(), 'Completely different scene after jump.');
  });

  console.log('\nCoach state machine tests');
  await test('arms after active watch interval, skips ads, pauses on completed phrase, and replays cleanly', async () => {
    const adapter = createMockAdapter();
    const storage = createMemoryStorage({ enabled: true, intervalMinutes: 1, dailyGoal: 5, slowRate: 0.8 });
    const overlay = createMockOverlay();
    const coach = new Coach({ adapter, storage, overlay, CaptionBuffer });
    await coach.start();
    // Prevent real intervals from keeping Node alive
    clearInterval(coach.tickTimer);
    coach.tickTimer = null;

    // Ads should not accumulate watch time
    adapter.state.adPlaying = true;
    for (let i = 0; i < 40; i += 1) {
      adapter.state.currentTime += 1;
      coach.tick(1);
    }
    assert.strictEqual(coach.watchedSeconds, 0);
    assert.strictEqual(coach.state, STATES.IDLE);

    // Watch 60s of real video
    adapter.state.adPlaying = false;
    for (let i = 0; i < 60; i += 1) {
      adapter.state.currentTime += 1;
      coach.tick(1);
    }
    assert.strictEqual(coach.state, STATES.ARMED);

    // Caption appears and finishes
    adapter.state.caption = { text: 'You should definitely try saying this out loud.', isAuto: false };
    adapter.state.currentTime = 100.0;
    coach.tick(0.2);
    assert.strictEqual(coach.state, STATES.ARMED);

    adapter.state.currentTime = 102.5;
    adapter.state.caption = null;
    coach.tick(0.2);

    assert.strictEqual(coach.state, STATES.COACHING);
    assert.strictEqual(adapter.state.paused, true);
    assert.strictEqual(overlay.visible, true);
    assert.strictEqual(overlay.lastShowOptions.text, 'You should definitely try saying this out loud.');

    // Trigger Slow Replay (S)
    overlay.lastShowOptions.onSlowReplay();
    assert.strictEqual(coach.state, STATES.REPLAYING);
    assert.strictEqual(adapter.state.paused, false);
    assert.strictEqual(adapter.state.playbackRate, 0.8);
    assert.strictEqual(overlay.replayingMode, 'slow');

    // Simulate reaching replayEnd
    adapter.state.currentTime = coach.activePhrase.replayEnd + 0.05;
    coach.checkReplayEnd();
    assert.strictEqual(coach.state, STATES.COACHING);
    assert.strictEqual(adapter.state.paused, true);
    assert.strictEqual(overlay.replayingMode, null);

    // Complete session -> restores original 1.25x playbackRate, seeks back to resumeTime, increments daily goal
    adapter.state.currentTime = 100.5; // Pretend user hit Space mid-replay
    await overlay.lastShowOptions.onDone();
    assert.strictEqual(coach.state, STATES.IDLE);
    assert.strictEqual(adapter.state.paused, false);
    assert.strictEqual(adapter.state.playbackRate, 1.25);
    assert.strictEqual(adapter.state.currentTime, 102.5);
    assert.strictEqual(overlay.visible, false);
    assert.strictEqual(coach.progress.completed, 1);
    assert.strictEqual(coach.watchedSeconds, 0);
  });

  await test('respects daily quota for auto-nudges while allowing manual armNow()', async () => {
    const adapter = createMockAdapter();
    const storage = createMemoryStorage(
      { enabled: true, intervalMinutes: 1, dailyGoal: 2 },
      { date: Storage.getLocalDateKey(), completed: 2, skipped: 0, mutedUntilDate: null }
    );
    const overlay = createMockOverlay();
    const coach = new Coach({ adapter, storage, overlay, CaptionBuffer });
    await coach.start();
    clearInterval(coach.tickTimer);
    coach.tickTimer = null;

    for (let i = 0; i < 80; i += 1) {
      adapter.state.currentTime += 1;
      coach.tick(1);
    }
    assert.strictEqual(coach.state, STATES.IDLE);

    // Manual arm works even after daily goal is reached
    assert.strictEqual(coach.armNow(), true);
    assert.strictEqual(coach.state, STATES.ARMED);

    adapter.state.caption = { text: 'Practice whenever you feel like it.', isAuto: false };
    adapter.state.currentTime = 100;
    coach.tick(0.2);
    adapter.state.caption = null;
    adapter.state.currentTime = 102.2;
    coach.tick(0.2);

    assert.strictEqual(coach.state, STATES.COACHING);
    assert.strictEqual(overlay.visible, true);

    // Skip does not increment completed
    await overlay.lastShowOptions.onSkip();
    assert.strictEqual(coach.progress.completed, 2);
    assert.strictEqual(coach.progress.skipped, 1);
  });

  await test('mutes current video until navigating to a new video', async () => {
    const adapter = createMockAdapter();
    const storage = createMemoryStorage({ enabled: true, intervalMinutes: 1, dailyGoal: 5 });
    const overlay = createMockOverlay();
    const coach = new Coach({ adapter, storage, overlay, CaptionBuffer });
    await coach.start();
    clearInterval(coach.tickTimer);
    coach.tickTimer = null;

    coach.armNow();
    adapter.state.caption = { text: 'Let us test muting this video cleanly.', isAuto: false };
    adapter.state.currentTime = 10;
    coach.tick(0.2);
    adapter.state.caption = null;
    adapter.state.currentTime = 12.5;
    coach.tick(0.2);

    assert.strictEqual(coach.state, STATES.COACHING);
    overlay.lastShowOptions.onMuteVideo();
    assert.strictEqual(coach.isVideoMuted(), true);
    assert.strictEqual(coach.isEligibleForAutoNudge(), false);

    // Navigating to a different video restores eligibility
    adapter.triggerNavigate('xyz789');
    assert.strictEqual(coach.isVideoMuted(), false);
    assert.strictEqual(coach.isEligibleForAutoNudge(), true);
  });

  await test('dismisses overlay cleanly if user externally resumes video', async () => {
    const adapter = createMockAdapter();
    const storage = createMemoryStorage({ enabled: true, intervalMinutes: 1, dailyGoal: 5 });
    const overlay = createMockOverlay();
    const coach = new Coach({ adapter, storage, overlay, CaptionBuffer });
    await coach.start();
    clearInterval(coach.tickTimer);
    coach.tickTimer = null;

    coach.armNow();
    adapter.state.caption = { text: 'External play should dismiss without trapping.', isAuto: false };
    adapter.state.currentTime = 20;
    coach.tick(0.2);
    adapter.state.caption = null;
    adapter.state.currentTime = 22.5;
    coach.tick(0.2);

    assert.strictEqual(coach.state, STATES.COACHING);
    adapter.state.paused = false;
    coach.tick(0.2);

    assert.strictEqual(coach.state, STATES.IDLE);
    assert.strictEqual(overlay.visible, false);
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run();
