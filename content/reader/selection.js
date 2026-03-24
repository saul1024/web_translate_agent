/**
 * 划词翻译内容脚本
 * 选中文本 → 显示翻译按钮 → 点击后弹出翻译结果悬浮框
 */
(function () {
  'use strict';

  let triggerBtn = null;
  let popup = null;
  let Messenger = null;

  // ─── 初始化 ──────────────────────────────────────────
  function init() {
    Messenger = window.__WTA_Messenger;
    if (!Messenger) {
      console.warn('[WTA] Messenger not ready for selection');
      return;
    }

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);

    // 来自 background 的翻译选中文本指令
    document.addEventListener('wta-translate-selection', (e) => {
      if (e.detail?.text) {
        showPopupAtSelection(e.detail.text);
      }
    });

    console.log('[WTA] Selection translation ready');
  }

  // ─── 鼠标事件 ──────────────────────────────────────────
  function onMouseDown(e) {
    // 点击到翻译按钮或弹窗内部不处理
    if (triggerBtn && triggerBtn.contains(e.target)) return;
    if (popup && popup.contains(e.target)) return;
    removeTriggerBtn();
    removePopup();
  }

  function onMouseUp(e) {
    // 忽略翻译按钮和弹窗内的点击
    if (triggerBtn && triggerBtn.contains(e.target)) return;
    if (popup && popup.contains(e.target)) return;

    setTimeout(() => {
      const selection = window.getSelection();
      const text = selection?.toString().trim();
      if (text && text.length >= 2 && text.length < 5000) {
        showTriggerBtn(e.clientX, e.clientY, text);
      }
    }, 10);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      removeTriggerBtn();
      removePopup();
    }
  }

  // ─── 翻译触发按钮 ──────────────────────────────────────────
  function showTriggerBtn(x, y, text) {
    removeTriggerBtn();

    triggerBtn = document.createElement('div');
    triggerBtn.className = 'wta-trigger-btn';
    triggerBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"/>
    </svg>`;

    triggerBtn.style.left = `${x + 8}px`;
    triggerBtn.style.top = `${y - 36}px`;

    triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeTriggerBtn();
      showPopupAtPosition(x, y, text);
    });

    document.body.appendChild(triggerBtn);
  }

  function removeTriggerBtn() {
    if (triggerBtn) {
      triggerBtn.remove();
      triggerBtn = null;
    }
  }

  // ─── 翻译弹窗 ──────────────────────────────────────────
  async function showPopupAtSelection(text) {
    const selection = window.getSelection();
    if (selection.rangeCount > 0) {
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      showPopupAtPosition(rect.left + rect.width / 2, rect.bottom + 4, text);
    }
  }

  async function showPopupAtPosition(x, y, text) {
    removePopup();

    popup = document.createElement('div');
    popup.className = 'wta-selection-popup';

    // 原文
    const sourceDiv = document.createElement('div');
    sourceDiv.className = 'wta-source';
    sourceDiv.textContent = text.length > 120 ? text.slice(0, 120) + '...' : text;
    popup.appendChild(sourceDiv);

    // 加载中
    const resultDiv = document.createElement('div');
    resultDiv.className = 'wta-result wta-loading';
    resultDiv.textContent = '翻译中...';
    popup.appendChild(resultDiv);

    // 引擎信息
    const engineDiv = document.createElement('div');
    engineDiv.className = 'wta-engine';
    popup.appendChild(engineDiv);

    // 定位
    popup.style.left = `${Math.min(x, window.innerWidth - 400)}px`;
    popup.style.top = `${y + 8}px`;

    document.body.appendChild(popup);

    // 翻译
    try {
      const settings = await Messenger.getSettings();
      const engines = await Messenger.getEngines();
      const engineName = engines.find(e => e.id === settings.defaultEngine)?.name || settings.defaultEngine;
      engineDiv.textContent = `— ${engineName}`;

      const results = await Messenger.translate([text]);
      if (results[0].message === 'ok') {
        resultDiv.textContent = results[0].translation;
        resultDiv.className = 'wta-result';
      } else {
        resultDiv.textContent = results[0].message;
        resultDiv.className = 'wta-result wta-error';
      }
    } catch (e) {
      resultDiv.textContent = `错误: ${e.message}`;
      resultDiv.className = 'wta-result wta-error';
    }

    // 确保弹窗不超出屏幕
    requestAnimationFrame(() => {
      if (!popup) return;
      const rect = popup.getBoundingClientRect();
      if (rect.bottom > window.innerHeight) {
        popup.style.top = `${y - rect.height - 8}px`;
      }
      if (rect.right > window.innerWidth) {
        popup.style.left = `${window.innerWidth - rect.width - 12}px`;
      }
    });
  }

  function removePopup() {
    if (popup) {
      popup.remove();
      popup = null;
    }
  }

  // ─── 启动 ──────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 150));
  } else {
    setTimeout(init, 150);
  }
})();
