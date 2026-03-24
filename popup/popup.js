/**
 * Popup 逻辑
 */
document.addEventListener('DOMContentLoaded', async () => {
  const inputText = document.getElementById('inputText');
  const outputText = document.getElementById('outputText');
  const engineSelect = document.getElementById('engineSelect');
  const translateBtn = document.getElementById('translateBtn');
  const immersiveBtn = document.getElementById('immersiveBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const statusText = document.getElementById('statusText');

  // 加载引擎列表
  try {
    const engines = await chrome.runtime.sendMessage({ action: 'getEngines' });
    const settings = await chrome.runtime.sendMessage({ action: 'getSettings' });

    engineSelect.innerHTML = '';
    engines.forEach(engine => {
      const opt = document.createElement('option');
      opt.value = engine.id;
      opt.textContent = engine.name;
      if (engine.id === settings.defaultEngine) opt.selected = true;
      engineSelect.appendChild(opt);
    });

    statusText.textContent = `目标语言: ${settings.targetLang}`;
    statusText.className = 'status-text ok';
  } catch (e) {
    statusText.textContent = '加载失败';
    statusText.className = 'status-text error';
  }

  // 翻译按钮
  translateBtn.addEventListener('click', async () => {
    const text = inputText.value.trim();
    if (!text) return;

    outputText.style.display = 'block';
    outputText.textContent = '翻译中...';
    outputText.className = 'output-area loading';

    try {
      const results = await chrome.runtime.sendMessage({
        action: 'translate',
        texts: [text],
        engineId: engineSelect.value
      });

      if (results[0].message === 'ok') {
        outputText.textContent = results[0].translation;
        outputText.className = 'output-area';
      } else {
        outputText.textContent = results[0].message;
        outputText.className = 'output-area error';
      }
    } catch (e) {
      outputText.textContent = `错误: ${e.message}`;
      outputText.className = 'output-area error';
    }
  });

  // 快捷键：Enter 翻译
  inputText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      translateBtn.click();
    }
  });

  // 沉浸式翻译
  immersiveBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.sendMessage(tab.id, { action: 'toggleImmersive' });
    window.close();
  });

  // 设置
  settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
});
