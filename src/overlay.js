(function (global) {
  'use strict';

  const HOST_ID = 'mirror-coach-overlay-host';

  const OVERLAY_STYLES = `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 2147483000;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      padding: 0 24px 76px;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    }

    * {
      box-sizing: border-box;
    }

    .mc-card {
      pointer-events: auto;
      width: min(640px, 92%);
      background: rgba(14, 17, 23, 0.92);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 14px;
      padding: 18px 20px 16px;
      color: #f8fafc;
      box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55);
      opacity: 0;
      transform: translateY(10px) scale(0.99);
      transition: opacity 160ms ease, transform 160ms ease;
    }

    .mc-card.visible {
      opacity: 1;
      transform: translateY(0) scale(1);
    }

    .mc-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 10px;
      font-size: 12px;
      color: #94a3b8;
    }

    .mc-brand {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #cbd5e1;
    }

    .mc-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #34d399;
      box-shadow: 0 0 8px rgba(52, 211, 153, 0.7);
    }

    .mc-meta {
      display: inline-flex;
      align-items: center;
      gap: 12px;
    }

    .mc-progress {
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }

    .mc-mute-btn {
      background: none;
      border: none;
      padding: 2px 6px;
      border-radius: 6px;
      color: #64748b;
      font-size: 12px;
      cursor: pointer;
      transition: color 120ms ease, background 120ms ease;
    }

    .mc-mute-btn:hover {
      color: #cbd5e1;
      background: rgba(255, 255, 255, 0.06);
    }

    .mc-prompt {
      font-size: 12px;
      color: #94a3b8;
      margin-bottom: 6px;
    }

    .mc-phrase {
      font-size: 21px;
      line-height: 1.42;
      font-weight: 500;
      color: #f8fafc;
      margin: 0 0 16px;
      letter-spacing: -0.01em;
    }

    .mc-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .mc-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #e2e8f0;
      border-radius: 9px;
      padding: 8px 12px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease, transform 80ms ease;
    }

    .mc-btn:hover {
      background: rgba(255, 255, 255, 0.12);
      border-color: rgba(255, 255, 255, 0.24);
    }

    .mc-btn:active {
      transform: scale(0.98);
    }

    .mc-btn.active {
      border-color: rgba(56, 189, 248, 0.7);
      background: rgba(56, 189, 248, 0.18);
      color: #e0f2fe;
    }

    .mc-btn.primary {
      background: #10b981;
      border-color: #10b981;
      color: #042f2e;
      font-weight: 600;
      margin-left: auto;
    }

    .mc-btn.primary:hover {
      background: #34d399;
      border-color: #34d399;
    }

    .mc-btn.ghost {
      background: transparent;
      border-color: transparent;
      color: #94a3b8;
    }

    .mc-btn.ghost:hover {
      color: #e2e8f0;
      background: rgba(255, 255, 255, 0.06);
    }

    .mc-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 5px;
      font-size: 11px;
      font-weight: 600;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: rgba(255, 255, 255, 0.1);
      color: inherit;
    }

    .mc-btn.primary .mc-kbd {
      background: rgba(4, 47, 46, 0.16);
      color: #042f2e;
    }

    .mc-toast {
      pointer-events: none;
      background: rgba(14, 17, 23, 0.9);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 8px 16px;
      font-size: 13px;
      color: #e2e8f0;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
      opacity: 0;
      transform: translateY(6px);
      transition: opacity 160ms ease, transform 160ms ease;
    }

    .mc-toast.visible {
      opacity: 1;
      transform: translateY(0);
    }
  `;

  function isEditableTarget(target) {
    if (!target || !(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(target.isContentEditable);
  }

  class Overlay {
    constructor(getMountTarget) {
      this.getMountTarget = getMountTarget;
      this.host = null;
      this.shadow = null;
      this.card = null;
      this.toastEl = null;
      this.toastTimer = null;
      this.visible = false;
      this.handlers = null;
      this.boundKeyDown = this.handleKeyDown.bind(this);
    }

    ensureMounted() {
      const target = this.getMountTarget ? this.getMountTarget() : document.body;
      if (!target) return false;

      if (this.host && this.host.parentElement === target) {
        return true;
      }

      if (this.host && this.host.parentElement) {
        this.host.remove();
      }

      const existing = document.getElementById(HOST_ID);
      if (existing) existing.remove();

      const host = document.createElement('div');
      host.id = HOST_ID;
      const shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = OVERLAY_STYLES;
      shadow.appendChild(style);

      target.appendChild(host);
      this.host = host;
      this.shadow = shadow;
      return true;
    }

    stopPropagation(el) {
      for (const evt of ['click', 'mousedown', 'mouseup', 'dblclick', 'pointerdown']) {
        el.addEventListener(evt, (e) => e.stopPropagation());
      }
    }

    show(options) {
      if (!this.ensureMounted()) return;
      this.clearToast();
      this.removeCard();

      this.handlers = {
        onReplay: options.onReplay || (() => {}),
        onSlowReplay: options.onSlowReplay || (() => {}),
        onDone: options.onDone || (() => {}),
        onSkip: options.onSkip || (() => {}),
        onMuteVideo: options.onMuteVideo || (() => {}),
      };

      const progressText =
        options.dailyGoal > 0
          ? `${options.completed} / ${options.dailyGoal} today`
          : `${options.completed} today`;

      const slowLabel = `${options.slowRate || 0.8}×`;

      const card = document.createElement('div');
      card.className = 'mc-card';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-label', 'Mirror Coach practice');

      const header = document.createElement('div');
      header.className = 'mc-header';

      const brand = document.createElement('span');
      brand.className = 'mc-brand';
      const dot = document.createElement('span');
      dot.className = 'mc-dot';
      brand.appendChild(dot);
      brand.appendChild(document.createTextNode('Mirror Coach'));

      const meta = document.createElement('span');
      meta.className = 'mc-meta';

      const progress = document.createElement('span');
      progress.className = 'mc-progress';
      progress.textContent = progressText;

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'mc-mute-btn';
      muteBtn.textContent = 'Mute video';
      muteBtn.addEventListener('click', () => this.handlers && this.handlers.onMuteVideo());

      meta.appendChild(progress);
      meta.appendChild(muteBtn);
      header.appendChild(brand);
      header.appendChild(meta);

      const prompt = document.createElement('div');
      prompt.className = 'mc-prompt';
      prompt.textContent = 'Repeat this line out loud';

      const phrase = document.createElement('p');
      phrase.className = 'mc-phrase';
      phrase.textContent = `“${options.text}”`;

      const actions = document.createElement('div');
      actions.className = 'mc-actions';

      const replayBtn = this.createButton('R', 'Replay', 'replay', () => {
        this.handlers && this.handlers.onReplay();
      });
      const slowBtn = this.createButton('S', `Slow ${slowLabel}`, 'slow', () => {
        this.handlers && this.handlers.onSlowReplay();
      });
      const skipBtn = this.createButton('Esc', 'Skip', 'skip', () => {
        this.handlers && this.handlers.onSkip();
      }, 'ghost');
      const doneBtn = this.createButton('Space', 'Done & Continue', 'done', () => {
        this.handlers && this.handlers.onDone();
      }, 'primary');

      actions.appendChild(replayBtn);
      actions.appendChild(slowBtn);
      actions.appendChild(skipBtn);
      actions.appendChild(doneBtn);

      card.appendChild(header);
      card.appendChild(prompt);
      card.appendChild(phrase);
      card.appendChild(actions);

      this.stopPropagation(card);
      this.shadow.appendChild(card);
      this.card = card;
      this.visible = true;

      window.addEventListener('keydown', this.boundKeyDown, true);

      requestAnimationFrame(() => {
        if (this.card === card) {
          card.classList.add('visible');
        }
      });
    }

    createButton(shortcut, label, actionName, onClick, variant) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = variant ? `mc-btn ${variant}` : 'mc-btn';
      btn.dataset.action = actionName;

      const kbd = document.createElement('span');
      kbd.className = 'mc-kbd';
      kbd.textContent = shortcut;

      btn.appendChild(kbd);
      btn.appendChild(document.createTextNode(label));
      btn.addEventListener('click', onClick);
      return btn;
    }

    setReplaying(mode) {
      if (!this.card) return;
      const replayBtn = this.card.querySelector('[data-action="replay"]');
      const slowBtn = this.card.querySelector('[data-action="slow"]');
      if (replayBtn) replayBtn.classList.toggle('active', mode === 'normal');
      if (slowBtn) slowBtn.classList.toggle('active', mode === 'slow');
    }

    showToast(message, durationMs = 2600) {
      if (this.visible) return;
      if (!this.ensureMounted()) return;
      this.clearToast();

      const toast = document.createElement('div');
      toast.className = 'mc-toast';
      toast.textContent = message;
      this.shadow.appendChild(toast);
      this.toastEl = toast;

      requestAnimationFrame(() => {
        if (this.toastEl === toast) {
          toast.classList.add('visible');
        }
      });

      this.toastTimer = window.setTimeout(() => {
        this.clearToast();
      }, durationMs);
    }

    clearToast() {
      if (this.toastTimer) {
        window.clearTimeout(this.toastTimer);
        this.toastTimer = null;
      }
      if (this.toastEl) {
        this.toastEl.remove();
        this.toastEl = null;
      }
    }

    handleKeyDown(e) {
      if (!this.visible || !this.handlers) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      let handled = false;
      if (e.code === 'KeyR') {
        handled = true;
        this.handlers.onReplay();
      } else if (e.code === 'KeyS') {
        handled = true;
        this.handlers.onSlowReplay();
      } else if (e.code === 'Space' || e.code === 'Enter') {
        handled = true;
        this.handlers.onDone();
      } else if (e.code === 'Escape' || e.code === 'KeyX') {
        handled = true;
        this.handlers.onSkip();
      }

      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }

    removeCard() {
      window.removeEventListener('keydown', this.boundKeyDown, true);
      if (this.card) {
        this.card.remove();
        this.card = null;
      }
      this.visible = false;
      this.handlers = null;
    }

    hide() {
      this.removeCard();
    }

    isVisible() {
      return this.visible;
    }

    destroy() {
      this.clearToast();
      this.removeCard();
      if (this.host) {
        this.host.remove();
        this.host = null;
        this.shadow = null;
      }
    }
  }

  const api = { Overlay };

  global.MirrorCoach = global.MirrorCoach || {};
  global.MirrorCoach.Overlay = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
