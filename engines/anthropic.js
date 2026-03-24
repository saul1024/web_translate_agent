/**
 * Anthropic Claude 翻译引擎
 * 对齐 Trancy prompt 风格 + %% 分隔符
 */
import { TranslationEngine } from './base.js';

const LANG_NAMES = {
  'zh-CN': '简体中文', 'zh-TW': '繁體中文', 'en': 'English',
  'ja': '日本語', 'ko': '한국어', 'fr': 'Français',
  'de': 'Deutsch', 'es': 'Español', 'ru': 'Русский',
};

const ZH_SYSTEM = '你是一个专业的简体中文母语译者，将文本流畅地翻译为简体中文。遵循以下规则：\n1. 仅输出译文内容，禁止解释或添加任何额外内容（如"以下是翻译："等）\n2. 返回的译文必须和原文保持完全相同的段落数量和格式\n3. 如果文本包含HTML标签，翻译后保持标签位置正确\n4. 对于无需翻译的内容（如专有名词、代码等），请保留原文\n5. 多段文本以 %% 分隔，翻译后保持 %% 分隔符';

export class AnthropicEngine extends TranslationEngine {
  constructor(config = {}) {
    super({ type: 'anthropic', ...config });
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'claude-sonnet-4-20250514';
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

    const joinedText = texts.join('\n\n%%\n\n');
    const langName = LANG_NAMES[to] || to;
    const isZh = to === 'zh-CN' || to === 'zh';

    const systemText = isZh
      ? ZH_SYSTEM
      : `You are a professional ${langName} native translator who fluently translates text into ${langName}. Follow these rules:\n1. Output only the translated content, without explanations or additional content\n2. Maintain the same number of paragraphs and format as the original\n3. If the text contains HTML tags, maintain correct tag placement after translation\n4. For content that should not be translated (proper nouns, code), keep original text\n5. Multiple texts are separated by %%, keep the %% separator after translation`;

    const userText = joinedText;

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
          temperature: 0.1,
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
      const translations = content.split(/\n?\s*%%\s*\n?/);

      return texts.map((_, i) => ({
        message: 'ok',
        translation: (translations[i] || '').trim()
      }));
    } catch (e) {
      return texts.map(() => ({ message: `Error: ${e.message}`, translation: '' }));
    }
  }
}
