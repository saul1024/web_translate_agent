/**
 * Content Script ↔ Background 通信模块
 * 在内容脚本中使用，封装 chrome.runtime.sendMessage
 */

const Messenger = {
  /**
   * 翻译文本
   * @param {string[]} texts
   * @param {object} options - { from, to, engineId }
   * @returns {Promise<Array<{message: string, translation: string}>>}
   */
  async translate(texts, options = {}) {
    return chrome.runtime.sendMessage({
      action: 'translate',
      texts,
      from: options.from || 'auto',
      to: options.to || '',
      engineId: options.engineId || ''
    });
  },

  /**
   * 获取设置
   */
  async getSettings() {
    return chrome.runtime.sendMessage({ action: 'getSettings' });
  },

  /**
   * 获取引擎列表
   */
  async getEngines() {
    return chrome.runtime.sendMessage({ action: 'getEngines' });
  },

  /**
   * 保存设置
   */
  async saveSettings(settings) {
    return chrome.runtime.sendMessage({ action: 'saveSettings', settings });
  }
};

// 监听来自 background 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'toggleImmersive':
      // 由 immersive.js 处理
      document.dispatchEvent(new CustomEvent('wta-toggle-immersive'));
      break;
    case 'translateSelection':
      // 由 selection.js 处理
      document.dispatchEvent(new CustomEvent('wta-translate-selection', {
        detail: { text: message.text }
      }));
      break;
  }
});

// 导出到全局（content scripts 不支持 ES modules）
window.__WTA_Messenger = Messenger;
