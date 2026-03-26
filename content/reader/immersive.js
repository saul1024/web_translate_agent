/**
 * 沉浸式翻译内容脚本
 * 遍历页面 DOM，提取文本段落，批量翻译后在原文下方插入译文
 */
(function () {
  'use strict';

  // ─── 配置 ──────────────────────────────────────────
  const BATCH_SIZE = 15; // 每批翻译的段落数
  const MIN_TEXT_LENGTH = 4; // 忽略太短的文本
  const WTA_ATTR = 'data-wta-translated'; // 标记已翻译的元素
  const WTA_CLASS = 'wta-translation'; // 译文样式类
  const WTA_WRAPPER = 'wta-translated-block'; // 包装类

  // 排除不翻译的元素选择器（参考 Trancy edreader-main.js:36497）
  const EXCLUDE_SELECTORS_BASE = [
    // 功能性元素
    'script', 'style', 'noscript', 'head', 'meta', 'link',
    'input', 'select', 'textarea', 'form', 'button',
    'svg', 'canvas', 'video', 'audio', 'iframe', 'embed', 'object',
    // 代码块
    'pre', 'code', 'kbd', 'samp', 'var',
    '.prism-code', '.enlighter-code', '.rc-CodeBlock', '[role=code]',
    'div[class^=codeBlockContent]', 'div[class^=codeBlockLines]', 'div[class^=token-line]',
    '.hljs', '.highlight', '.codehilite',
    // 数学公式
    'math', 'math-renderer', '.MathJax', '.MathJax_SVG', '.MathJax_Display',
    '.MathJax_CHTML', '.MathJax_Preview', '.math-container', '.math-block',
    'span.katex', '.mathjax-block', '.mwe-math-element',
    'span.math.inline', 'span.math.display', '.ltx_Math',
    // 翻译/UI 相关排除
    '.wta-translation', '.wta-translated-block', '.wta-selection-popup', '.wta-trigger-btn',
    '.notranslate', '[translate=no]', 'em[translate=no]', 'code[translate=no]',
    // 图标字体
    'i.fa', 'i[class^=fa-]', '.material-icons', 'material-icon',
    '.material-symbols', 'span[class^=material-symbols-]', '.google-symbols',
    // Ruby 注释
    'rp', 'rt', 'ruby',
    // 第三方插件
    '[contenteditable=true]',
    '#monica-content-root', '#immersive-translate-popup', '#immersive-translate-float-ball',
    '#omni-extension', '.omni-item',
  ];

  // 导航区域排除（双语模式下不在这些元素上插入译文，但仍遍历其子元素）
  const NAV_SELECTORS = ['nav', 'footer', 'header'];

  // 双语模式完整排除列表
  const EXCLUDE_SELECTORS = [...EXCLUDE_SELECTORS_BASE, ...NAV_SELECTORS];

  // 翻译的目标标签（只包含纯文本块级元素，不包含容器元素）
  const BLOCK_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'LI', 'TD', 'TH', 'DD', 'DT',
    'BLOCKQUOTE', 'FIGCAPTION', 'SUMMARY',
  ]);

  // ─── 状态 ──────────────────────────────────────────
  let isActive = false;
  let isTranslating = false;
  let Messenger = null;
  let fab = null; // 悬浮按钮
  let translationMode = 'bilingual'; // 'bilingual' | 'translation-only'

  // ─── 入口 ──────────────────────────────────────────
  function init() {
    Messenger = window.__WTA_Messenger;
    if (!Messenger) {
      console.warn('[WTA] Messenger not ready');
      return;
    }

    // 加载翻译模式设置
    Messenger.getSettings().then(s => {
      translationMode = s.translationMode || 'bilingual';
    });

    // 创建悬浮按钮
    createFAB();

    // 监听来自 popup / background 的切换指令
    document.addEventListener('wta-toggle-immersive', toggleTranslation);

    // 也监听来自 background 的直接消息
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.action === 'toggleImmersive') toggleTranslation();
    });

    console.log('[WTA] Immersive translation ready');
  }

  // ─── 悬浮按钮 (FAB) ──────────────────────────────────────────
  function createFAB() {
    if (fab) return;

    fab = document.createElement('div');
    fab.className = 'wta-fab';
    fab.innerHTML = `
      <div class="wta-fab-items">
        <div class="wta-fab-sub" data-action="settings" title="设置">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
        </div>
        <div class="wta-fab-sub" data-action="quicktranslate" title="快捷翻译">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
        </div>
      </div>
      <div class="wta-fab-main" title="沉浸式翻译">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"/>
        </svg>
      </div>
    `;

    // 主按钮 — 沉浸式翻译
    fab.querySelector('.wta-fab-main').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleTranslation();
    });

    // 子按钮 — 设置
    fab.querySelector('[data-action="settings"]').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSettingsPanel();
    });

    // 子按钮 — 快捷翻译面板
    fab.querySelector('[data-action="quicktranslate"]').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleQuickPanel();
    });

    // 拖拽支持
    let isDragging = false;
    let startY = 0;
    let startTop = 0;

    fab.addEventListener('mousedown', (e) => {
      if (e.target.closest('.wta-fab-main')) {
        isDragging = false;
        startY = e.clientY;
        startTop = fab.offsetTop;
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (startY && Math.abs(e.clientY - startY) > 5) {
        isDragging = true;
        const newTop = startTop + (e.clientY - startY);
        fab.style.top = `${Math.max(50, Math.min(window.innerHeight - 80, newTop))}px`;
        fab.style.bottom = 'auto';
      }
    });

    document.addEventListener('mouseup', () => {
      startY = 0;
      if (isDragging) {
        isDragging = false;
        // 保存位置
        localStorage.setItem('wta-fab-top', fab.style.top);
      }
    });

    // 恢复上次位置
    const savedTop = localStorage.getItem('wta-fab-top');
    if (savedTop) {
      fab.style.top = savedTop;
      fab.style.bottom = 'auto';
    }

    document.body.appendChild(fab);
  }

  function updateFABState() {
    if (!fab) return;
    const main = fab.querySelector('.wta-fab-main');
    if (isTranslating) {
      main.classList.add('wta-fab-loading');
      main.classList.remove('wta-fab-active');
      main.title = '翻译中...';
    } else if (isActive) {
      main.classList.add('wta-fab-active');
      main.classList.remove('wta-fab-loading');
      main.title = '关闭翻译';
    } else {
      main.classList.remove('wta-fab-active', 'wta-fab-loading');
      main.title = '沉浸式翻译';
    }
  }

  // ─── 设置侧边栏 ──────────────────────────────────────
  let settingsPanel = null;

  async function toggleSettingsPanel() {
    if (settingsPanel) {
      closeSettingsPanel();
      return;
    }

    const settings = await Messenger.getSettings();
    const engines = await Messenger.getEngines();

    const langOptions = [
      ['auto', '检测语言'], ['en', 'English'], ['zh-CN', '中文'],
      ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어'],
      ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'],
      ['pt', 'Português'], ['ru', 'Русский'], ['ar', 'العربية'],
      ['hi', 'हिन्दी'], ['vi', 'Tiếng Việt'], ['it', 'Italiano'], ['tr', 'Türkçe']
    ];

    const srcOptions = langOptions.map(([v, l]) => `<option value="${v}" ${v === (settings.sourceLang || 'auto') ? 'selected' : ''}>${l}</option>`).join('');
    const tgtOptions = langOptions.filter(([v]) => v !== 'auto').map(([v, l]) => `<option value="${v}" ${v === (settings.targetLang || 'zh-CN') ? 'selected' : ''}>${l}</option>`).join('');
    const engineOptions = engines.map(e => `<option value="${e.id}" ${e.id === (settings.defaultEngine || 'google') ? 'selected' : ''}>${e.name}</option>`).join('');

    // 遮罩
    const overlay = document.createElement('div');
    overlay.className = 'wta-drawer-overlay';
    overlay.addEventListener('click', closeSettingsPanel);
    document.body.appendChild(overlay);

    settingsPanel = document.createElement('div');
    settingsPanel.className = 'wta-drawer';
    settingsPanel.innerHTML = `
      <div class="wta-drawer-header">
        <span class="wta-drawer-title">设置</span>
        <button class="wta-drawer-close">&times;</button>
      </div>
      <div class="wta-drawer-body">
        <div class="wta-drawer-section">
          <div class="wta-drawer-section-title">翻译设置</div>
          <div class="wta-drawer-item">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>源语言</label>
              <select id="wta-s-src">${srcOptions}</select>
            </div>
          </div>
          <div class="wta-drawer-item">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>翻译语言</label>
              <select id="wta-s-tgt">${tgtOptions}</select>
            </div>
          </div>
          <div class="wta-drawer-item">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>默认引擎</label>
              <select id="wta-s-engine">${engineOptions}</select>
            </div>
          </div>
        </div>

        <div class="wta-drawer-section">
          <div class="wta-drawer-section-title">翻译模式</div>
          <div class="wta-drawer-item clickable wta-drawer-radio" data-mode="bilingual" id="wta-s-mode-bilingual">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>双语对照</label>
              <span class="wta-drawer-radio-dot ${translationMode === 'bilingual' ? 'active' : ''}"></span>
            </div>
          </div>
          <div class="wta-drawer-item clickable wta-drawer-radio" data-mode="translation-only" id="wta-s-mode-transonly">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>仅显示译文</label>
              <span class="wta-drawer-radio-dot ${translationMode === 'translation-only' ? 'active' : ''}"></span>
            </div>
          </div>
        </div>

        <div class="wta-drawer-section">
          <div class="wta-drawer-section-title">功能开关</div>
          <div class="wta-drawer-item clickable" id="wta-s-immersive">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>沉浸翻译</label>
              <span class="wta-drawer-value">${isActive ? '已开启' : '未开启'}</span>
            </div>
          </div>
          <div class="wta-drawer-item clickable" id="wta-s-selection">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l14 9-14 9V3z"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>划词翻译</label>
              <span class="wta-drawer-value">显示按钮</span>
            </div>
          </div>
          <div class="wta-drawer-item clickable" id="wta-s-fab">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 12h6M12 9v6"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>浮动按钮</label>
              <span class="wta-drawer-value">已开启</span>
            </div>
          </div>
        </div>

        <div class="wta-drawer-section">
          <div class="wta-drawer-item clickable" id="wta-s-fullsettings">
            <div class="wta-drawer-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18M3 12h18"/></svg>
            </div>
            <div class="wta-drawer-item-content">
              <label>完整设置</label>
              <span class="wta-drawer-arrow">›</span>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(settingsPanel);

    // 动画延迟让 DOM 渲染后触发
    requestAnimationFrame(() => {
      overlay.classList.add('visible');
      settingsPanel.classList.add('open');
    });

    // 事件绑定
    settingsPanel.querySelector('.wta-drawer-close').addEventListener('click', closeSettingsPanel);

    // 保存设置
    const saveSettings = async () => {
      const newSettings = {
        ...settings,
        sourceLang: settingsPanel.querySelector('#wta-s-src').value,
        targetLang: settingsPanel.querySelector('#wta-s-tgt').value,
        defaultEngine: settingsPanel.querySelector('#wta-s-engine').value,
      };
      await Messenger.saveSettings(newSettings);
    };

    settingsPanel.querySelector('#wta-s-src').addEventListener('change', saveSettings);
    settingsPanel.querySelector('#wta-s-tgt').addEventListener('change', saveSettings);
    settingsPanel.querySelector('#wta-s-engine').addEventListener('change', saveSettings);

    // 翻译模式切换
    settingsPanel.querySelectorAll('.wta-drawer-radio').forEach(item => {
      item.addEventListener('click', async () => {
        const mode = item.dataset.mode;
        translationMode = mode;
        // 更新 radio UI
        settingsPanel.querySelectorAll('.wta-drawer-radio-dot').forEach(d => d.classList.remove('active'));
        item.querySelector('.wta-drawer-radio-dot').classList.add('active');
        // 保存
        const s = await Messenger.getSettings();
        await Messenger.saveSettings({ ...s, translationMode: mode });
        // 切换模式需要重新翻译（双语和仅译文使用不同 DOM 策略）
        if (isActive) {
          removeTranslations();
          startTranslation();
        }
      });
    });

    // 沉浸翻译切换
    settingsPanel.querySelector('#wta-s-immersive').addEventListener('click', () => {
      toggleTranslation();
      const val = settingsPanel.querySelector('#wta-s-immersive .wta-drawer-value');
      val.textContent = isActive ? '已开启' : '未开启';
    });

    // 完整设置页
    settingsPanel.querySelector('#wta-s-fullsettings').addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'openOptions' });
      closeSettingsPanel();
    });
  }

  function closeSettingsPanel() {
    const overlay = document.querySelector('.wta-drawer-overlay');
    if (overlay) {
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 250);
    }
    if (settingsPanel) {
      settingsPanel.classList.remove('open');
      setTimeout(() => { settingsPanel?.remove(); settingsPanel = null; }, 250);
    }
  }

  // ─── 快捷翻译面板 ──────────────────────────────────────
  let quickPanel = null;

  async function toggleQuickPanel() {
    if (quickPanel) {
      quickPanel.remove();
      quickPanel = null;
      return;
    }

    const settings = await Messenger.getSettings();
    const engines = await Messenger.getEngines();

    const langList = [
      ['auto', '检测语言'], ['en', 'English'], ['zh-CN', '中文'],
      ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어'],
      ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'],
      ['pt', 'Português'], ['ru', 'Русский'], ['ar', 'العربية'],
      ['hi', 'हिन्दी'], ['vi', 'Tiếng Việt'], ['it', 'Italiano'], ['tr', 'Türkçe']
    ];

    const srcOpts = langList.map(([v, l]) =>
      `<option value="${v}" ${v === (settings.sourceLang || 'auto') ? 'selected' : ''}>${l}</option>`
    ).join('');
    const tgtOpts = langList.filter(([v]) => v !== 'auto').map(([v, l]) =>
      `<option value="${v}" ${v === (settings.targetLang || 'zh-CN') ? 'selected' : ''}>${l}</option>`
    ).join('');
    const engineOpts = engines.map(e =>
      `<option value="${e.id}" ${e.id === (settings.defaultEngine || 'google') ? 'selected' : ''}>${e.name}</option>`
    ).join('');

    quickPanel = document.createElement('div');
    quickPanel.className = 'wta-quick-panel';
    quickPanel.innerHTML = `
      <div class="wta-qp-lang-bar">
        <div class="wta-qp-lang-select">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>
          <select id="wta-qp-src">${srcOpts}</select>
        </div>
        <button class="wta-qp-swap" title="交换语言">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/></svg>
        </button>
        <div class="wta-qp-lang-select">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>
          <select id="wta-qp-tgt">${tgtOpts}</select>
        </div>
      </div>
      <div class="wta-qp-body">
        <div class="wta-qp-side wta-qp-left">
          <textarea class="wta-qp-input" placeholder="Enter Text..."></textarea>
        </div>
        <div class="wta-qp-divider">
          <button class="wta-qp-go" title="翻译">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </button>
        </div>
        <div class="wta-qp-side wta-qp-right">
          <div class="wta-qp-output"></div>
        </div>
      </div>
      <div class="wta-qp-bottom">
        <div class="wta-qp-bottom-left">
          <select class="wta-qp-engine-select" title="切换翻译引擎">${engineOpts}</select>
        </div>
        <div class="wta-qp-bottom-right">
          <button class="wta-qp-copy" title="复制译文">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
          </button>
          <button class="wta-qp-close-btn" title="关闭">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
    `;

    const input = quickPanel.querySelector('.wta-qp-input');
    const output = quickPanel.querySelector('.wta-qp-output');
    const goBtn = quickPanel.querySelector('.wta-qp-go');
    const srcSelect = quickPanel.querySelector('#wta-qp-src');
    const tgtSelect = quickPanel.querySelector('#wta-qp-tgt');
    const engineSelect = quickPanel.querySelector('.wta-qp-engine-select');

    // 当前使用的引擎 ID
    let currentEngineId = settings.defaultEngine || 'google';

    // 翻译函数
    let translateTimer = null;
    async function doTranslate() {
      const text = input.value.trim();
      if (!text) { output.textContent = ''; output.className = 'wta-qp-output'; return; }
      output.textContent = '...';
      output.className = 'wta-qp-output loading';
      try {
        const from = srcSelect.value;
        const to = tgtSelect.value;
        const results = await Messenger.translate([text], { from, to, engineId: currentEngineId });
        if (results[0].message === 'ok') {
          output.textContent = results[0].translation;
          output.className = 'wta-qp-output';
        } else {
          output.textContent = results[0].message;
          output.className = 'wta-qp-output error';
        }
      } catch (e) {
        output.textContent = e.message;
        output.className = 'wta-qp-output error';
      }
    }

    // 点击翻译
    goBtn.addEventListener('click', doTranslate);

    // 输入自动翻译（防抖 800ms）
    input.addEventListener('input', () => {
      clearTimeout(translateTimer);
      translateTimer = setTimeout(doTranslate, 800);
    });

    // Enter 立即翻译
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        clearTimeout(translateTimer);
        doTranslate();
      }
    });

    // 语言切换后重新翻译
    srcSelect.addEventListener('change', () => { if (input.value.trim()) doTranslate(); });
    tgtSelect.addEventListener('change', () => { if (input.value.trim()) doTranslate(); });

    // 引擎切换
    engineSelect.addEventListener('change', () => {
      currentEngineId = engineSelect.value;
      if (input.value.trim()) doTranslate();
    });

    // 交换语言
    quickPanel.querySelector('.wta-qp-swap').addEventListener('click', () => {
      const src = srcSelect.value;
      const tgt = tgtSelect.value;
      if (src === 'auto') return; // auto 不能交换
      tgtSelect.value = src;
      srcSelect.value = tgt === 'auto' ? src : tgt;
      // swap input/output
      const prevOutput = output.textContent;
      if (prevOutput && output.className === 'wta-qp-output') {
        input.value = prevOutput;
        doTranslate();
      }
    });

    // 复制译文
    quickPanel.querySelector('.wta-qp-copy').addEventListener('click', () => {
      const text = output.textContent;
      if (!text || output.className !== 'wta-qp-output') return;
      navigator.clipboard.writeText(text).then(() => {
        const btn = quickPanel.querySelector('.wta-qp-copy');
        btn.classList.add('copied');
        btn.title = '已复制';
        setTimeout(() => { btn.classList.remove('copied'); btn.title = '复制译文'; }, 1500);
      });
    });

    // 关闭
    quickPanel.querySelector('.wta-qp-close-btn').addEventListener('click', () => {
      quickPanel.remove();
      quickPanel = null;
    });

    // 定位在 FAB 左侧
    const fabRect = fab.getBoundingClientRect();
    quickPanel.style.right = `${window.innerWidth - fabRect.left + 12}px`;
    quickPanel.style.top = `${Math.max(20, fabRect.top - 80)}px`;

    document.body.appendChild(quickPanel);
    input.focus();
  }

  // ─── 切换翻译 ──────────────────────────────────────────
  function toggleTranslation() {
    if (isActive) {
      removeTranslations();
    } else {
      startTranslation();
    }
    updateFABState();
  }

  // ─── 移除翻译 ──────────────────────────────────────────
  function removeTranslations() {
    // 移除双语模式的译文 span 和骨架屏
    document.querySelectorAll(`.${WTA_CLASS}, .wta-skeleton`).forEach(el => el.remove());
    document.querySelectorAll(`[${WTA_ATTR}]`).forEach(el => {
      el.removeAttribute(WTA_ATTR);
      el.classList.remove(WTA_WRAPPER);
    });

    // 移除仅译文模式的 wta-trans 元素，恢复原文
    document.querySelectorAll('.wta-trans').forEach(el => {
      const original = el.getAttribute('data-wta-origin');
      if (original) {
        const textNode = document.createTextNode(original);
        el.parentNode.insertBefore(textNode, el);
      }
      el.remove();
    });

    isActive = false;
    updateFABState();
    console.log('[WTA] Translations removed');
  }

  // ─── 开始翻译 ──────────────────────────────────────────
  async function startTranslation() {
    if (isTranslating) return;
    isTranslating = true;
    isActive = true;
    updateFABState();

    console.log(`[WTA] Starting immersive translation (mode: ${translationMode})...`);

    try {
      if (translationMode === 'translation-only') {
        await startTranslationOnly();
      } else {
        await startDualTranslation();
      }
      console.log('[WTA] Translation complete');
    } finally {
      isTranslating = false;
      updateFABState();
    }
  }

  /**
   * 根据当前引擎类型返回批次大小（参照 Trancy translateDual 的引擎分级策略）
   * 内置引擎（Google/Microsoft）速度快 → 大批次 15
   * LLM 引擎（OpenAI/Gemini/Claude 等）→ 小批次 5，配合并发发送
   */
  async function getEngineBatchSize() {
    try {
      const settings = await Messenger.getSettings();
      const engines = await Messenger.getEngines();
      const currentEngine = engines.find(e => e.id === settings.defaultEngine);
      if (currentEngine) {
        const builtInTypes = ['google', 'microsoft'];
        if (builtInTypes.includes(currentEngine.type)) {
          return BATCH_SIZE; // 15
        }
      }
    } catch (e) {
      console.warn('[WTA] Failed to detect engine type, using LLM batch size');
    }
    return 8; // LLM 引擎：8段/批，配合并发5
  }

  /**
   * 创建骨架屏占位（对齐 Trancy 的 loading 蒙层效果）
   * 根据原文长度生成数行灰色条纹
   */
  function createSkeleton(text) {
    const skeleton = document.createElement('span');
    skeleton.className = 'wta-skeleton';
    // 估算行数：中文约 20 字/行，英文约 60 字符/行
    const avgCharsPerLine = /[\u4e00-\u9fa5]/.test(text) ? 20 : 60;
    const lineCount = Math.max(1, Math.min(6, Math.ceil(text.length / avgCharsPerLine)));
    const widths = [100, 95, 90, 85, 75, 60]; // 每行宽度逐渐变短
    for (let i = 0; i < lineCount; i++) {
      const line = document.createElement('span');
      line.className = 'wta-skeleton-line';
      line.style.width = (widths[i] || 70) + '%';
      skeleton.appendChild(line);
    }
    return skeleton;
  }

  // ─── 双语对照翻译 ──────────────────────────────────────
  async function startDualTranslation() {
    const paragraphs = collectParagraphs();
    console.log(`[WTA] [dual] Found ${paragraphs.length} paragraphs`);
    if (paragraphs.length === 0) return;

    const batchSize = await getEngineBatchSize();
    const maxConcurrent = batchSize <= 8 ? 5 : 10;

    const batches = [];
    for (let i = 0; i < paragraphs.length; i += batchSize) {
      batches.push(paragraphs.slice(i, i + batchSize));
    }
    console.log(`[WTA] [dual] ${batches.length} batches (size=${batchSize}, concurrency=${maxConcurrent})`);

    // 先为所有段落插入骨架屏占位
    const skeletonMap = new Map();
    paragraphs.forEach(para => {
      if (para.element.hasAttribute(WTA_ATTR)) return;
      const skeleton = createSkeleton(para.text);
      para.element.setAttribute(WTA_ATTR, 'loading');
      para.element.classList.add(WTA_WRAPPER);
      para.element.appendChild(skeleton);
      skeletonMap.set(para.element, skeleton);
    });

    // 并发翻译，完成后替换骨架屏为译文
    let idx = 0;
    async function processNext() {
      while (idx < batches.length && isActive) {
        const batchIdx = idx++;
        const batch = batches[batchIdx];
        const texts = batch.map(p => p.text);
        try {
          const results = await Messenger.translate(texts);
          if (!results || !Array.isArray(results)) {
            console.warn(`[WTA] Batch ${batchIdx} returned invalid results:`, results);
            // 移除骨架屏
            batch.forEach(para => {
              const sk = skeletonMap.get(para.element);
              if (sk) sk.remove();
              para.element.removeAttribute(WTA_ATTR);
              para.element.classList.remove(WTA_WRAPPER);
            });
            continue;
          }
          let translated = 0;
          batch.forEach((para, i) => {
            const sk = skeletonMap.get(para.element);
            if (results[i] && results[i].message === 'ok' && results[i].translation) {
              // 替换骨架屏为真实译文
              const translationEl = document.createElement('span');
              translationEl.className = WTA_CLASS;
              translationEl.textContent = results[i].translation;
              if (sk) sk.replaceWith(translationEl);
              para.element.setAttribute(WTA_ATTR, 'true');
              translated++;
            } else {
              // 翻译失败，移除骨架屏
              if (sk) sk.remove();
              para.element.removeAttribute(WTA_ATTR);
              para.element.classList.remove(WTA_WRAPPER);
            }
          });
          console.log(`[WTA] Batch ${batchIdx}/${batches.length}: ${translated}/${texts.length} translated`);
        } catch (e) {
          console.error(`[WTA] Batch ${batchIdx} error:`, e);
          batch.forEach(para => {
            const sk = skeletonMap.get(para.element);
            if (sk) sk.remove();
            para.element.removeAttribute(WTA_ATTR);
            para.element.classList.remove(WTA_WRAPPER);
          });
        }
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(maxConcurrent, batches.length); i++) {
      workers.push(processNext());
    }
    await Promise.all(workers);
  }

  // ─── 仅译文翻译（参照 Trancy replaceTextNodes + translateTranslation）──
  async function startTranslationOnly() {
    const transElements = collectAndReplaceTextNodes();
    console.log(`[WTA] [translation-only] Found ${transElements.length} text segments`);
    if (transElements.length === 0) return;

    const batchSize = await getEngineBatchSize();
    const maxConcurrent = batchSize <= 8 ? 5 : 10;

    const batches = [];
    for (let i = 0; i < transElements.length; i += batchSize) {
      batches.push(transElements.slice(i, i + batchSize));
    }
    console.log(`[WTA] [translation-only] ${batches.length} batches (size=${batchSize}, concurrency=${maxConcurrent})`);

    // 先为所有元素添加 loading 骨架屏效果
    transElements.forEach(el => el.classList.add('wta-loading'));

    let idx = 0;
    async function processNext() {
      while (idx < batches.length && isActive) {
        const batchIdx = idx++;
        const batch = batches[batchIdx];
        const texts = batch.map(el => el.getAttribute('data-wta-origin'));
        try {
          const results = await Messenger.translate(texts);
          if (!results || !Array.isArray(results)) {
            console.warn(`[WTA] Batch ${batchIdx} returned invalid results:`, results);
            batch.forEach(el => {
              el.classList.remove('wta-loading');
              el.textContent = el.getAttribute('data-wta-origin');
            });
            continue;
          }
          batch.forEach((el, i) => {
            el.classList.remove('wta-loading');
            if (results[i] && results[i].message === 'ok' && results[i].translation) {
              el.textContent = results[i].translation;
              el.setAttribute('data-wta-done', 'true');
            } else {
              el.textContent = el.getAttribute('data-wta-origin');
            }
          });
          console.log(`[WTA] Batch ${batchIdx}/${batches.length} done`);
        } catch (e) {
          console.error(`[WTA] Batch ${batchIdx} error:`, e);
          batch.forEach(el => {
            el.classList.remove('wta-loading');
            if (!el.getAttribute('data-wta-done')) {
              el.textContent = el.getAttribute('data-wta-origin');
            }
          });
        }
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(maxConcurrent, batches.length); i++) {
      workers.push(processNext());
    }
    await Promise.all(workers);
  }

  /**
   * 收集文本节点并替换为 wta-trans 元素（参照 Trancy replaceTextNodes）
   * 遍历 body 中所有可见文本节点，跳过排除区域，
   * 将文本节点替换为 <span class="wta-trans" data-wta-origin="原文">原文</span>
   */
  function collectAndReplaceTextNodes() {
    // 仅译文模式使用宽松排除（不排除 nav/header/footer）
    const excludeSelector = EXCLUDE_SELECTORS_BASE.join(',');
    const transElements = [];

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const text = node.textContent.trim();
          if (!text || text.length < MIN_TEXT_LENGTH) return NodeFilter.FILTER_REJECT;
          // 跳过排除区域内的文本
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest(excludeSelector)) return NodeFilter.FILTER_REJECT;
          if (parent.closest('.wta-trans')) return NodeFilter.FILTER_REJECT;
          // 跳过不可见元素
          if (parent.offsetHeight === 0 && parent.offsetWidth === 0) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    // 先收集所有文本节点（不能在遍历时修改 DOM）
    const textNodes = [];
    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    // 逐个替换
    for (const textNode of textNodes) {
      const text = textNode.textContent;
      if (!text || /^[\s\W]*$/.test(text)) continue;
      if (!isTranslatable(text.trim())) continue;

      const transEl = document.createElement('span');
      transEl.className = 'wta-trans';
      transEl.setAttribute('data-wta-origin', text);
      transEl.textContent = text; // 先显示原文，翻译后替换

      const parent = textNode.parentNode;
      if (parent) {
        parent.insertBefore(transEl, textNode);
        textNode.textContent = ''; // 清空原文本节点
        transElements.push(transEl);
      }
    }

    return transElements;
  }

  // ─── 收集段落 ──────────────────────────────────────────
  function collectParagraphs() {
    const paragraphs = [];
    const excludeSelector = EXCLUDE_SELECTORS.join(',');

    // 从 body 开始遍历
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_ELEMENT,
      {
        acceptNode(node) {
          // 已翻译的跳过
          if (node.hasAttribute(WTA_ATTR)) return NodeFilter.FILTER_REJECT;
          // 匹配基础排除选择器的跳过（包括子节点）
          if (node.matches && node.matches(EXCLUDE_SELECTORS_BASE.join(','))) return NodeFilter.FILTER_REJECT;
          // nav/header/footer：跳过元素自身但继续遍历子元素
          if (node.matches && node.matches(NAV_SELECTORS.join(','))) return NodeFilter.FILTER_SKIP;
          // 不可见的跳过
          if (node.offsetHeight === 0 && node.offsetWidth === 0) return NodeFilter.FILTER_REJECT;
          // 块级文本元素接受
          if (BLOCK_TAGS.has(node.tagName)) return NodeFilter.FILTER_ACCEPT;
          // 其他元素跳过自身但继续遍历子节点
          return NodeFilter.FILTER_SKIP;
        }
      }
    );

    let node;
    while (node = walker.nextNode()) {
      // 获取直接文本内容（不含子块级元素的文本）
      const text = getDirectText(node).trim();
      if (text.length >= MIN_TEXT_LENGTH && isTranslatable(text)) {
        paragraphs.push({ element: node, text });
      }
    }

    return paragraphs;
  }

  /**
   * 获取元素的直接文本内容
   * 排除嵌套的块级子元素的文本，避免重复翻译
   */
  function getDirectText(element) {
    let text = '';
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.textContent;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        // 内联元素的文本算在父元素中
        if (!BLOCK_TAGS.has(child.tagName) && !child.matches(EXCLUDE_SELECTORS.join(','))) {
          text += child.textContent;
        }
      }
    }
    return text;
  }

  /**
   * 判断文本是否是外语（简单启发式：包含较多拉丁字母）
   */
  function isTranslatable(text) {
    // 移除数字和符号
    const cleaned = text.replace(/[\d\s\p{P}\p{S}]/gu, '');
    if (cleaned.length < 3) return false;
    // 如果大部分是中文字符，不翻译
    const cjk = cleaned.match(/[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g);
    if (cjk && cjk.length > cleaned.length * 0.5) return false;
    return true;
  }

  // ─── 插入译文（双语模式专用）──────────────────────────────
  function insertTranslation(element, translation) {
    if (element.hasAttribute(WTA_ATTR)) return;

    const translationEl = document.createElement('span');
    translationEl.className = WTA_CLASS;
    translationEl.textContent = translation;

    element.setAttribute(WTA_ATTR, 'true');
    element.classList.add(WTA_WRAPPER);
    element.appendChild(translationEl);
  }

  // ─── 启动 ──────────────────────────────────────────
  // 等待 messaging.js 加载完成
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 100));
  } else {
    setTimeout(init, 100);
  }
})();
