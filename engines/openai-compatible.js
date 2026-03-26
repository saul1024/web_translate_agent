/**
 * OpenAI 兼容引擎
 * 覆盖 OpenAI / DeepSeek / 通义千问 / Azure OpenAI / OpenRouter 等所有兼容 API
 *
 * 提示词完全对齐 Trancy background.js:5629-5708
 */
import { TranslationEngine } from './base.js';
import { getPromptsForLang } from './prompts.js';

export class OpenAICompatibleEngine extends TranslationEngine {
  constructor(config = {}) {
    super({
      type: 'openai-compatible',
      ...config
    });
    this.endpoint = this._normalizeEndpoint(config.endpoint || 'https://api.openai.com/v1/chat/completions');
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'gpt-4o-mini';
    this.maxTokens = config.maxTokens || 4000;
    this.temperature = config.temperature || 0.1;
    this.customSystemPrompt = config.systemPrompt || '';
  }

  _normalizeEndpoint(url) {
    if (!url) return url;
    url = url.replace(/\/+$/, '');
    if (url.endsWith('/v1') || url.endsWith('/v1/')) {
      return url.replace(/\/v1\/?$/, '/v1/chat/completions');
    }
    if (!url.includes('/chat/completions') && !url.includes('/deployments/')) {
      return url + '/chat/completions';
    }
    return url;
  }

  /**
   * 推理模型参数优化（参照 Trancy background.js:6195-6233）
   */
  _getReasoningParams() {
    const model = this.model.toLowerCase();
    const params = {};

    if (model.startsWith('gpt-5') || model.startsWith('o1') || model.startsWith('o3') || model.startsWith('o4')) {
      params.reasoning_effort = 'low';
    }
    if (model.includes('qwen3') || model.includes('qwq')) {
      params.enable_thinking = false;
    }
    if (model.includes('glm')) {
      params.thinking = { type: 'disabled' };
    }
    if (this.endpoint.includes('openrouter.ai')) {
      params.reasoning = { effort: 'low', exclude: true };
    }

    return params;
  }

  async translate(texts, from, to) {
    if (!this.apiKey) {
      return texts.map(() => ({ message: 'API Key not configured', translation: '' }));
    }

    const prompts = getPromptsForLang(to);
    const isMultiple = texts.length > 1;

    // 构建 messages（完全对齐 Trancy createMessages/createSingleMessages）
    const systemPrompt = this.customSystemPrompt || (isMultiple ? prompts.multipleSystemPrompt : prompts.systemPrompt);
    const joinedText = texts.join('\n\n%%\n\n');
    const userPrompt = isMultiple
      ? prompts.multiplePrompt.replace('{{text}}', joinedText)
      : prompts.prompt.replace('{{text}}', joinedText);

    try {
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      };

      if (this.endpoint.includes('openai.azure.com')) {
        delete headers['Authorization'];
        headers['api-key'] = this.apiKey;
      }

      const body = {
        model: this.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: this.temperature,
        max_tokens: this.maxTokens,
        ...this._getReasoningParams()
      };

      const response = await this.fetchWithTimeout(this.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }, 30000);

      if (response.status !== 200) {
        let errMsg = response.statusText;
        try {
          const errData = await response.json();
          errMsg = errData.error?.message || errData.error || errMsg;
        } catch {}
        return texts.map(() => ({ message: errMsg, translation: '' }));
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || '';

      // 按 %% 拆分（对齐 Trancy: content.split('\n\n%%\n\n')）
      let translations = content.split('\n\n%%\n\n');

      // 段数不匹配时 fallback 到宽松拆分
      if (translations.length !== texts.length) {
        console.warn(`[WTA] Segment count mismatch: expected ${texts.length}, got ${translations.length}, trying loose split`);
        const looseSplit = content.split(/\n?\s*%%\s*\n?/);
        if (looseSplit.length === texts.length) {
          return texts.map((_, i) => ({
            message: 'ok',
            translation: (looseSplit[i] || '').trim()
          }));
        }
        if (texts.length === 1) {
          return [{ message: 'ok', translation: content.trim() }];
        }
        console.warn(`[WTA] Fallback: loose split also mismatched (${looseSplit.length}), returning partial results`);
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
