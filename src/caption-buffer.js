(function (global) {
  'use strict';

  // Common spoken English words used as a lightweight guard against non-English captions
  // that share the Latin alphabet (e.g., Turkish, Spanish, German).
  const COMMON_ENGLISH_WORDS = new Set([
    'a', 'about', 'after', 'again', 'all', 'also', 'am', 'an', 'and', 'any',
    'are', 'as', 'at', 'back', 'be', 'because', 'been', 'before', 'being', 'but',
    'by', 'can', 'come', 'could', 'day', 'did', 'do', 'does', 'doing', 'done',
    'down', 'even', 'every', 'first', 'for', 'from', 'get', 'getting', 'give', 'go',
    'going', 'good', 'got', 'great', 'had', 'has', 'have', 'having', 'he', 'her',
    'here', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
    'its', 'just', 'keep', 'know', 'let', 'like', 'little', 'look', 'make', 'man',
    'many', 'may', 'me', 'mean', 'more', 'most', 'much', 'must', 'my', 'need',
    'never', 'new', 'no', 'not', 'now', 'of', 'off', 'oh', 'ok', 'okay',
    'on', 'one', 'only', 'or', 'other', 'our', 'out', 'over', 'people', 'put',
    'really', 'right', 'said', 'same', 'say', 'see', 'she', 'should', 'so', 'some',
    'something', 'still', 'sure', 'take', 'talk', 'tell', 'than', 'thank', 'thanks', 'that',
    'the', 'their', 'them', 'then', 'there', 'these', 'they', 'thing', 'things', 'think',
    'this', 'those', 'though', 'time', 'to', 'today', 'too', 'try', 'two', 'up',
    'us', 'use', 'very', 'wait', 'want', 'was', 'way', 'we', 'well', 'were',
    'what', 'when', 'where', 'which', 'while', 'who', 'why', 'will', 'with', 'work',
    'would', 'yeah', 'yes', 'yet', 'you', 'your',
  ]);

  const NON_ENGLISH_DIACRITICS_RE = /[ğĞşŞıİ]/;
  const STAGE_DIRECTION_RE = /[\[\]♪♫♬]|^\s*\([^)]*\)\s*$/;
  const TERMINAL_PUNCTUATION_RE = /[.?!]["'”’)]*$/;

  const MIN_WORDS = 4;
  const MAX_WORDS = 18;
  const AUTO_IDEAL_WORDS = 11;
  const MIN_DURATION_SEC = 0.8;
  const MAX_DURATION_SEC = 8.5;
  const AUTO_STALE_PAUSE_SEC = 0.75;
  const SEEK_JUMP_THRESHOLD_SEC = 2.5;
  const MANUAL_STITCH_MAX_GAP_SEC = 0.9;

  function normalizeText(text) {
    if (!text) return '';
    return String(text)
      .replace(/\u200B/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(text) {
    const clean = normalizeText(text);
    return clean ? clean.split(' ') : [];
  }

  function normalizeWordForCompare(word) {
    return word
      .toLowerCase()
      .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  }

  function hasTerminalPunctuation(text) {
    return TERMINAL_PUNCTUATION_RE.test(normalizeText(text));
  }

  function isLikelyEnglish(text) {
    const clean = normalizeText(text);
    if (!clean) return false;
    if (NON_ENGLISH_DIACRITICS_RE.test(clean)) return false;

    const letters = clean.match(/\p{L}/gu) || [];
    if (letters.length < 8) return false;

    const asciiLetters = clean.match(/[A-Za-z]/g) || [];
    if (asciiLetters.length / letters.length < 0.9) return false;

    const words = tokenize(clean);
    let englishHits = 0;
    for (const rawWord of words) {
      const stripped = normalizeWordForCompare(rawWord);
      const base = stripped.split("'")[0];
      if (COMMON_ENGLISH_WORDS.has(stripped) || COMMON_ENGLISH_WORDS.has(base)) {
        englishHits += 1;
      }
    }

    return englishHits >= 1;
  }

  function isGoodPhrase(text, durationSec) {
    const clean = normalizeText(text);
    if (!clean) return false;
    if (STAGE_DIRECTION_RE.test(clean)) return false;
    if (/https?:\/\/|www\.|@\w+/i.test(clean)) return false;

    const words = tokenize(clean);
    if (words.length < MIN_WORDS || words.length > MAX_WORDS) return false;

    const alphaWords = words.filter((w) => /[A-Za-z]{2,}/.test(w));
    if (alphaWords.length / words.length < 0.7) return false;

    if (typeof durationSec === 'number') {
      if (durationSec < MIN_DURATION_SEC || durationSec > MAX_DURATION_SEC) {
        return false;
      }
    }

    return isLikelyEnglish(clean);
  }

  /**
   * Finds the longest suffix of `existingWords` that matches a prefix of `incomingWords`.
   */
  function findWordOverlap(existingWords, incomingWords) {
    const maxOverlap = Math.min(existingWords.length, incomingWords.length);
    for (let len = maxOverlap; len >= 1; len -= 1) {
      let matches = true;
      for (let i = 0; i < len; i += 1) {
        const a = normalizeWordForCompare(existingWords[existingWords.length - len + i]);
        const b = normalizeWordForCompare(incomingWords[i]);
        if (!a || a !== b) {
          matches = false;
          break;
        }
      }
      if (matches) return len;
    }
    return 0;
  }

  /**
   * Computes how `incomingWords` relate to `existingWords`.
   * Handles initial cues, exact extensions, slight ASR tail revisions, rolling shifts, and new cues.
   */
  function diffIncomingWords(existingWords, incomingWords) {
    if (incomingWords.length === 0) {
      return { kind: 'none', dropTailCount: 0, newWords: [] };
    }
    if (existingWords.length === 0) {
      return { kind: 'initial', dropTailCount: 0, newWords: incomingWords };
    }

    const overlap = findWordOverlap(existingWords, incomingWords);
    if (overlap > 0) {
      const newWords = incomingWords.slice(overlap);
      if (newWords.length === 0) {
        return { kind: 'same', dropTailCount: 0, newWords: [] };
      }
      return { kind: 'append', dropTailCount: 0, newWords };
    }

    // Handle minor ASR revision on the last 1-2 words (e.g., "the mane" -> "the main reason")
    const maxDrop = Math.min(2, existingWords.length - 1);
    for (let drop = 1; drop <= maxDrop; drop += 1) {
      const trimmed = existingWords.slice(0, existingWords.length - drop);
      const revOverlap = findWordOverlap(trimmed, incomingWords);
      if (revOverlap >= 2) {
        return {
          kind: 'append',
          dropTailCount: drop,
          newWords: incomingWords.slice(revOverlap),
        };
      }
    }

    return { kind: 'new_cue', dropTailCount: 0, newWords: incomingWords };
  }

  class CaptionBuffer {
    constructor(options = {}) {
      this.onPhraseReady = typeof options.onPhraseReady === 'function' ? options.onPhraseReady : () => {};
      this.reset();
    }

    reset() {
      this.entries = []; // [{ word, time }]
      this.isAuto = false;
      this.lastVideoTime = null;
      this.lastChangeTime = null;
      this.lastSeenCaptionTime = null;
      this.lastRawText = '';
      this.lastEmittedText = '';
      this.lastEmittedAt = -Infinity;
      this.seenAnyCaption = false;
    }

    getCurrentText() {
      return normalizeText(this.entries.map((e) => e.word).join(' '));
    }

    buildPhraseFromEntries(entries, endTime) {
      if (!entries || entries.length === 0) return null;
      const text = normalizeText(entries.map((e) => e.word).join(' '));
      const startTime = entries[0].time;
      const safeEnd = Math.max(endTime, startTime + 0.1);
      const duration = safeEnd - startTime;

      if (!isGoodPhrase(text, duration)) {
        return null;
      }

      if (text === this.lastEmittedText && Math.abs(safeEnd - this.lastEmittedAt) < 2) {
        return null;
      }

      const leadPadding = this.isAuto ? 0.55 : 0.35;
      const tailPadding = 0.25;

      return {
        text,
        startTime,
        endTime: safeEnd,
        replayStart: Math.max(0, startTime - leadPadding),
        replayEnd: safeEnd + tailPadding,
        isAuto: this.isAuto,
      };
    }

    emitEntries(entries, endTime) {
      const phrase = this.buildPhraseFromEntries(entries, endTime);
      if (phrase) {
        this.lastEmittedText = phrase.text;
        this.lastEmittedAt = phrase.endTime;
        this.onPhraseReady(phrase);
      }
      return phrase;
    }

    emitAndClear(endTime) {
      const snapshot = this.entries;
      this.entries = [];
      return this.emitEntries(snapshot, endTime);
    }

    /**
     * For punctuated auto-captions, split and emit a completed sentence if terminal
     * punctuation landed in the middle or at the end of the rolling stream.
     */
    tryEmitAutoSentenceBoundary(videoTime) {
      let boundaryIndex = -1;
      for (let i = 0; i < this.entries.length; i += 1) {
        if (hasTerminalPunctuation(this.entries[i].word)) {
          boundaryIndex = i;
          break;
        }
      }
      if (boundaryIndex === -1) return null;

      const candidate = this.entries.slice(0, boundaryIndex + 1);
      const remainder = this.entries.slice(boundaryIndex + 1);
      const endTime = remainder.length > 0 ? this.entries[boundaryIndex].time : videoTime;
      const duration = endTime - candidate[0].time;

      if (candidate.length >= MIN_WORDS && duration >= MIN_DURATION_SEC) {
        const phrase = this.emitEntries(candidate, endTime);
        this.entries = remainder;
        return phrase;
      }

      // If punctuation landed too early (e.g. "Yeah."), discard the short fragment and keep remainder
      if (remainder.length > 0) {
        this.entries = remainder;
      }
      return null;
    }

    /**
     * Feed a caption snapshot observed at `videoTime` (in seconds).
     * `snapshot` is `{ text: string, isAuto: boolean } | null`.
     */
    update(snapshot, videoTime) {
      if (typeof videoTime !== 'number' || Number.isNaN(videoTime)) {
        return null;
      }

      if (this.lastVideoTime !== null) {
        const jump = videoTime - this.lastVideoTime;
        if (jump < -0.5 || jump > SEEK_JUMP_THRESHOLD_SEC) {
          this.reset();
        }
      }
      this.lastVideoTime = videoTime;

      const text = snapshot ? normalizeText(snapshot.text) : '';
      const isAuto = Boolean(snapshot && snapshot.isAuto);

      if (!text) {
        this.lastRawText = '';
        if (this.entries.length > 0) {
          // For manual captions that ended without punctuation, keep briefly only if another
          // fragment arrives? No: a clear screen in YouTube means a silence gap, so finalize now.
          return this.emitAndClear(videoTime);
        }
        return null;
      }

      this.seenAnyCaption = true;

      if (STAGE_DIRECTION_RE.test(text)) {
        this.lastRawText = '';
        if (this.entries.length > 0) {
          return this.emitAndClear(videoTime);
        }
        return null;
      }

      const gapSinceSeen =
        this.lastSeenCaptionTime !== null ? videoTime - this.lastSeenCaptionTime : 0;
      this.lastSeenCaptionTime = videoTime;

      if (text === this.lastRawText) {
        // Same rolling auto-caption still on screen after a natural pause -> emit chunk
        if (
          this.isAuto &&
          this.entries.length >= 6 &&
          this.lastChangeTime !== null &&
          videoTime - this.lastChangeTime >= AUTO_STALE_PAUSE_SEC
        ) {
          return this.emitAndClear(videoTime);
        }
        return null;
      }

      this.lastRawText = text;
      const incomingWords = tokenize(text);
      const existingWords = this.entries.map((e) => e.word);
      const diff = diffIncomingWords(existingWords, incomingWords);

      if (diff.kind === 'same' || diff.kind === 'none') {
        return null;
      }

      if (diff.kind === 'initial') {
        this.isAuto = isAuto;
        for (const word of diff.newWords) {
          this.entries.push({ word, time: videoTime });
        }
        this.lastChangeTime = videoTime;
        // Wait for the utterance to actually play out before emitting
        return null;
      }

      if (diff.kind === 'append') {
        this.isAuto = this.isAuto || isAuto;
        if (diff.dropTailCount > 0) {
          this.entries.splice(this.entries.length - diff.dropTailCount, diff.dropTailCount);
        }
        for (const word of diff.newWords) {
          this.entries.push({ word, time: videoTime });
        }
        this.lastChangeTime = videoTime;

        if (this.isAuto) {
          const boundaryPhrase = this.tryEmitAutoSentenceBoundary(videoTime);
          if (boundaryPhrase) return boundaryPhrase;

          const duration = videoTime - this.entries[0].time;
          if (this.entries.length >= AUTO_IDEAL_WORDS && duration >= MIN_DURATION_SEC) {
            return this.emitAndClear(videoTime);
          }
        }

        if (this.entries.length > MAX_WORDS) {
          this.entries = this.entries.slice(-Math.floor(MAX_WORDS / 2));
        }
        return null;
      }

      // diff.kind === 'new_cue'
      const currentText = this.getCurrentText();
      const combinedCount = this.entries.length + incomingWords.length;
      const combinedDuration = this.entries.length > 0 ? videoTime - this.entries[0].time : 0;

      // For manual captions, stitch consecutive short fragments of the same sentence
      const shouldStitch =
        !isAuto &&
        !this.isAuto &&
        this.entries.length > 0 &&
        !hasTerminalPunctuation(currentText) &&
        gapSinceSeen <= MANUAL_STITCH_MAX_GAP_SEC &&
        combinedCount <= MAX_WORDS &&
        combinedDuration <= MAX_DURATION_SEC - 1.5;

      let emitted = null;
      if (!shouldStitch && this.entries.length > 0) {
        emitted = this.emitAndClear(videoTime);
      }

      this.isAuto = isAuto;
      for (const word of incomingWords) {
        this.entries.push({ word, time: videoTime });
      }
      this.lastChangeTime = videoTime;

      return emitted;
    }
  }

  const api = {
    CaptionBuffer,
    normalizeText,
    tokenize,
    isLikelyEnglish,
    isGoodPhrase,
    findWordOverlap,
    diffIncomingWords,
    hasTerminalPunctuation,
  };

  global.MirrorCoach = global.MirrorCoach || {};
  global.MirrorCoach.CaptionBuffer = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
