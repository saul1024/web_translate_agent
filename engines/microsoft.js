/**
 * Microsoft 翻译引擎（免费，使用 Edge auth token）
 * 参考 Trancy background.js:5809-5831, 6440-6473
 */
import { TranslationEngine } from './base.js';

// 语言代码映射
const LANG_MAP = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' };

export class MicrosoftTranslateEngine extends TranslationEngine {
  constructor(config = {}) {
    super({ id: 'microsoft', name: 'Microsoft 翻译', type: 'built-in', ...config });
    this._auth = null;
    this._authPromise = null;
  }

  /**
   * 获取 Edge 翻译 auth token（有效期 15 分钟）
   */
  async _getAuth() {
    if (this._auth && this._auth.expiresAt > Date.now()) {
      return this._auth.token;
    }

    if (!this._authPromise) {
      this._authPromise = (async () => {
        try {
          const resp = await fetch('https://edge.microsoft.com/translate/auth', {
            headers: { 'accept': '*/*', 'sec-fetch-mode': 'cors' },
            method: 'GET'
          });
          if (!resp.ok) return null;
          const token = await resp.text();
          this._auth = { token, expiresAt: Date.now() + 9 * 60 * 1000 };
          return token;
        } finally {
          this._authPromise = null;
        }
      })();
    }

    return this._authPromise;
  }

  async translate(texts, from, to) {
    const token = await this._getAuth();
    if (!token) {
      return texts.map(() => ({
        message: 'Auth token error',
        translation: ''
      }));
    }

    const sl = LANG_MAP[from] || from;
    const tl = LANG_MAP[to] || to;
    const body = texts.map(t => ({ Text: this.preserveNewlines(t.replace(/[\u202A-\u202E\u200E\u200F]/g, '')) }));
    // Microsoft API: omit 'from' to enable auto-detection
    const fromParam = (from && from !== 'auto') ? `from=${sl}&` : '';

    try {
      const response = await this.fetchWithTimeout(
        `https://api-edge.cognitive.microsofttranslator.com/translate?${fromParam}to=${tl}&api-version=3.0`,
        {
          headers: {
            'content-type': 'application/json',
            'authorization': `Bearer ${token}`
          },
          body: JSON.stringify(body),
          method: 'POST'
        }
      );

      if (response.status !== 200) {
        return texts.map(() => ({
          message: `HTTP ${response.status}: ${response.statusText}`,
          translation: ''
        }));
      }

      const data = await response.json();
      return texts.map((_, i) => ({
        message: 'ok',
        translation: this.restoreNewlines(data[i].translations[0].text)
      }));
    } catch (e) {
      return texts.map(() => ({
        message: `Error: ${e.message}`,
        translation: ''
      }));
    }
  }
}
