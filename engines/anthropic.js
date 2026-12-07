/**
 * Anthropic Claude 翻译引擎
 * 提示词对齐 Trancy 官方实现
 */
import { TranslationEngine } from './base.js';
import { getPromptsForLang } from './prompts.js';

export class AnthropicEngine extends TranslationEngine {
  constructor(config = {}) {
    super({ type: 'anthropic', ...config });
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'claude-haiku-5-5';
    this.endpoint = this._normalizeEndpoint(config.endpoint || 'https://api.anthropic.com/v1/messages');
  }

  _normalizeEndpoint(url) {
    if (!url) return url;
    url = url.replace(/\/+$/, '');
    if (!url.includes('/v1/messages')) {
      return url + '/v1/messages';
    }
    return url;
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

    try {
      const response = await this.fetchWithTimeout(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: 4000,
          // Claude 5 系列默认开启思考，翻译用低强度以降低延迟（旧模型不支持该参数）
          ...(/claude-[a-z]+-5/.test(this.model) && { output_config: { effort: 'low' } }),
          system: systemText,
          messages: [{
            role: 'user',
            content: userText
          }]
        })
      }, 30000);

      if (response.status !== 200) {
        let errMsg = response.statusText;
        try { const e = await response.json(); errMsg = e.error?.message || errMsg; } catch {}
        return texts.map(() => ({ message: errMsg, translation: '' }));
      }

      const data = await response.json();
      const content = data.content?.map(c => c.text).join('') || '';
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
