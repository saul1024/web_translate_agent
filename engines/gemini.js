/**
 * Google Gemini 翻译引擎
 * 提示词对齐 Trancy 官方实现
 */
import { TranslationEngine } from './base.js';
import { getPromptsForLang } from './prompts.js';

export class GeminiEngine extends TranslationEngine {
  constructor(config = {}) {
    super({ type: 'gemini', ...config });
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'gemini-3.5-flash-lite';
  }

  async translate(texts, from, to) {
    if (!this.apiKey) {
      return texts.map(() => ({ message: 'API Key not configured', translation: '' }));
    }

    const prompts = getPromptsForLang(to);
    const isMultiple = texts.length > 1;
    const joinedText = texts.join('\n\n%%\n\n');

    const systemText = isMultiple ? prompts.multipleSystemPrompt : prompts.systemPrompt;
    const userText = isMultiple
      ? prompts.multiplePrompt.replace('{{text}}', joinedText)
      : prompts.prompt.replace('{{text}}', joinedText);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;

    try {
      const response = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: userText }] }],
          system_instruction: { parts: [{ text: systemText }] },
          generationConfig: { temperature: 0.1, maxOutputTokens: 4000 }
        })
      }, 30000);

      if (response.status !== 200) {
        let errMsg = response.statusText;
        try { const e = await response.json(); errMsg = e.error?.message || errMsg; } catch {}
        return texts.map(() => ({ message: errMsg, translation: '' }));
      }

      const data = await response.json();
      const content = data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
      let translations = content.split('\n\n%%\n\n');

      if (translations.length !== texts.length) {
        translations = content.split(/\n?\s*%%\s*\n?/);
      }

      return texts.map((_, i) => ({
        message: 'ok',
        translation: (translations[i] || '').trim()
      }));
    } catch (e) {
      return texts.map(() => ({ message: `Error: ${e.message}`, translation: '' }));
    }
  }
}
