/**
 * Google 翻译引擎（免费，无需 API Key）
 * 参考 Trancy background.js:6353-6380
 */
import { TranslationEngine } from './base.js';

export class GoogleTranslateEngine extends TranslationEngine {
  constructor(config = {}) {
    super({ id: 'google', name: 'Google 翻译', type: 'built-in', ...config });
  }

  async translate(texts, from, to) {
    const body = texts
      .map(t => this.preserveNewlines(t))
      .map(t => `q=${encodeURIComponent(t)}`)
      .join('&');

    try {
      const response = await this.fetchWithTimeout(
        `https://translate.googleapis.com/translate_a/t?client=gtx&dt=t&sl=${from}&tl=${to}&format=html`,
        {
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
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
      console.log('[Google Translate] raw response:', JSON.stringify(data));
      return texts.map((_, i) => {
        // API returns different formats:
        // Single text:   [["translated"]] or "translated"
        // Multiple texts: ["text1", "text2"] or [["text1"],["text2"]]
        let raw = data[i];
        if (Array.isArray(raw)) raw = raw[0];
        if (typeof raw !== 'string') raw = String(raw || '');
        return {
          message: 'ok',
          translation: this.restoreNewlines(raw)
        };
      });
    } catch (e) {
      return texts.map(() => ({
        message: `Error: ${e.message}`,
        translation: ''
      }));
    }
  }
}
