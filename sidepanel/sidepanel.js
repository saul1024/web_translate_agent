/**
 * Side Panel 逻辑
 */
document.addEventListener('DOMContentLoaded', async () => {
  const immersiveBtn = document.getElementById('immersiveBtn');
  const quickTranslateBtn = document.getElementById('quickTranslateBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const engineSelect = document.getElementById('engineSelect');
  const srcLang = document.getElementById('srcLang');
  const tgtLang = document.getElementById('tgtLang');
  const quickPanel = document.getElementById('quickPanel');
  const inputText = document.getElementById('inputText');
  const outputArea = document.getElementById('outputArea');
  const translateBtn = document.getElementById('translateBtn');
  const copyBtn = document.getElementById('copyBtn');
  const immersiveStatus = document.getElementById('immersiveStatus');
  const siteInfo = document.getElementById('siteInfo');

  // ─── 加载设置 ─────────────────────────────────────────

  let settings = {};
  try {
    settings = await chrome.runtime.sendMessage({ action: 'getSettings' });
    const engines = await chrome.runtime.sendMessage({ action: 'getEngines' });

    // 填充引擎列表
    engineSelect.innerHTML = '';
    engines.forEach(engine => {
      const opt = document.createElement('option');
      opt.value = engine.id;
      opt.textContent = engine.name;
      if (engine.id === settings.defaultEngine) opt.selected = true;
      engineSelect.appendChild(opt);
    });

    // 设置语言选择
    if (settings.sourceLang) srcLang.value = settings.sourceLang;
    if (settings.targetLang) tgtLang.value = settings.targetLang;

    // 设置翻译模式
    if (settings.translationMode) {
      const radio = document.querySelector(`input[value="${settings.translationMode}"]`);
      if (radio) radio.checked = true;
    }
  } catch (e) {
    console.error('[SidePanel] Failed to load settings:', e);
  }

  // 显示当前网站
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url) {
      const url = new URL(tab.url);
      siteInfo.textContent = url.hostname;
    }
  } catch (e) {}

  // ─── 保存设置 ─────────────────────────────────────────

  async function saveSettings() {
    const newSettings = {
      ...settings,
      sourceLang: srcLang.value,
      targetLang: tgtLang.value,
      defaultEngine: engineSelect.value,
    };
    await chrome.runtime.sendMessage({ action: 'saveSettings', settings: newSettings });
    settings = newSettings;
  }

  srcLang.addEventListener('change', saveSettings);
  tgtLang.addEventListener('change', saveSettings);
  engineSelect.addEventListener('change', saveSettings);

  // ─── 翻译模式切换 ─────────────────────────────────────

  document.querySelectorAll('input[name="translationMode"]').forEach(radio => {
    radio.addEventListener('change', async () => {
      settings.translationMode = radio.value;
      await chrome.runtime.sendMessage({
        action: 'saveSettings',
        settings: { ...settings, translationMode: radio.value }
      });
    });
  });

  // ─── 沉浸式翻译 ─────────────────────────────────────

  immersiveBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.sendMessage(tab.id, { action: 'toggleImmersive' });
      const isNowActive = !immersiveBtn.classList.contains('active');
      immersiveBtn.classList.toggle('active');
      immersiveStatus.textContent = isNowActive ? '已开启' : '点击启用';
    } catch (e) {
      console.error('[SidePanel] Failed to toggle immersive:', e);
    }
  });

  // ─── 快捷翻译 ─────────────────────────────────────────

  quickTranslateBtn.addEventListener('click', () => {
    const isVisible = quickPanel.style.display !== 'none';
    quickPanel.style.display = isVisible ? 'none' : 'block';
    quickTranslateBtn.classList.toggle('active', !isVisible);
    if (!isVisible) inputText.focus();
  });

  async function doTranslate() {
    const text = inputText.value.trim();
    if (!text) return;

    outputArea.style.display = 'block';
    outputArea.textContent = '翻译中...';
    outputArea.className = 'sp-output loading';
    copyBtn.style.display = 'none';

    try {
      const results = await chrome.runtime.sendMessage({
        action: 'translate',
        texts: [text],
        engineId: engineSelect.value,
        from: srcLang.value,
        to: tgtLang.value,
      });

      if (results[0].message === 'ok') {
        outputArea.textContent = results[0].translation;
        outputArea.className = 'sp-output';
        copyBtn.style.display = 'inline-flex';
      } else {
        outputArea.textContent = results[0].message;
        outputArea.className = 'sp-output error';
      }
    } catch (e) {
      outputArea.textContent = `错误: ${e.message}`;
      outputArea.className = 'sp-output error';
    }
  }

  translateBtn.addEventListener('click', doTranslate);

  inputText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      doTranslate();
    }
  });

  // 复制
  copyBtn.addEventListener('click', () => {
    const text = outputArea.textContent;
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      copyBtn.textContent = '已复制';
      copyBtn.classList.add('copied');
      setTimeout(() => {
        copyBtn.textContent = '复制';
        copyBtn.classList.remove('copied');
      }, 1500);
    });
  });

  // ─── 设置页 ───────────────────────────────────────────

  settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
});
