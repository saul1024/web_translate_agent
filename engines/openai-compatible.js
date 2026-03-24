/**
 * OpenAI 兼容引擎
 * 覆盖 OpenAI / DeepSeek / 通义千问 / Azure OpenAI / OpenRouter 等所有兼容 API
 *
 * 对齐 Trancy background.js:5630-6234 的优化：
 * - 用目标语言写 system prompt
 * - 分隔符 %% (节省 token)
 * - 推理模型关闭思维链
 */
import { TranslationEngine } from './base.js';

// 目标语言名称映射
const LANG_NAMES = {
  'zh-CN': '简体中文', 'zh-TW': '繁體中文', 'en': 'English',
  'ja': '日本語', 'ko': '한국어', 'fr': 'Français',
  'de': 'Deutsch', 'es': 'Español', 'ru': 'Русский',
  'pt': 'Português', 'it': 'Italiano', 'ar': 'العربية',
  'th': 'ไทย', 'vi': 'Tiếng Việt',
};

// 中文 system prompt（翻译到中文时使用，参照 Trancy）
const ZH_SYSTEM_PROMPT_MULTI = `你是一个专业的简体中文母语译者，需将文本流畅地翻译为简体中文。

## 翻译规则
1. 仅输出译文内容，禁止解释或添加任何额外内容（如"以下是翻译："、"译文如下："等）
2. 返回的译文必须和原文保持完全相同的段落数量和格式
3. 如果文本包含HTML标签，请在翻译后考虑标签应放在译文的哪个位置，同时保持译文的流畅性
4. 对于无需翻译的内容（如专有名词、代码等），请保留原文

## 输入输出格式示例

### 输入示例:
Paragraph A

%%

Paragraph B

### 输出示例:
译文 A

%%

译文 B`;

const ZH_USER_PROMPT = '{{text}}';

// 通用 system prompt（其他语言使用）
const GENERIC_SYSTEM_PROMPT_MULTI = `You are a professional {{to}} native translator who needs to fluently translate text into {{to}}.

## Translation Rules
1. Output only the translated content, without explanations or additional content (such as "Here is the translation:" or "Translation as follows:")
2. The returned translation must maintain exactly the same number of paragraphs and format as the original text
3. If the text contains HTML tags, consider where the tags should be placed in the translation while maintaining fluency
4. For content that should not be translated (such as proper nouns, code, etc.), keep the original text

## Input/Output Format Examples

### Input Example:
Paragraph A

%%

Paragraph B

### Output Example:
Translation A

%%

Translation B`;

const GENERIC_USER_PROMPT = '{{text}}';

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
    this.systemPrompt = config.systemPrompt || '';
  }

  /**
   * 自动补全 endpoint 路径
   */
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
   * 构建 system prompt（参照 Trancy，用目标语言写提示词）
   */
  _buildSystemPrompt(to) {
    if (this.systemPrompt) return this.systemPrompt;
    const langName = LANG_NAMES[to] || to;
    if (to === 'zh-CN' || to === 'zh') return ZH_SYSTEM_PROMPT_MULTI;
    return GENERIC_SYSTEM_PROMPT_MULTI.replaceAll('{{to}}', langName);
  }

  /**
   * 构建 user message
   */
  _buildUserMessage(texts, to) {
    const joined = texts.join('\n\n%%\n\n');
    const langName = LANG_NAMES[to] || to;
    if (to === 'zh-CN' || to === 'zh') return ZH_USER_PROMPT.replace('{{text}}', joined);
    return GENERIC_USER_PROMPT.replace('{{to}}', langName).replace('{{text}}', joined);
  }

  /**
   * 推理模型参数优化（参照 Trancy background.js:6195-6233）
   * 关闭思维链以加速翻译任务
   */
  _getReasoningParams() {
    const model = this.model.toLowerCase();
    const params = {};

    // OpenAI GPT-5 系列：最小推理努力
    if (model.startsWith('gpt-5') || model.startsWith('o1') || model.startsWith('o3') || model.startsWith('o4')) {
      params.reasoning_effort = 'low';
    }

    // DeepSeek-R1 系列
    if (model.includes('deepseek-r1') || model.includes('deepseek-reasoner')) {
      // DeepSeek R1 不支持关闭思维，但可以用低 temperature
    }

    // 通义千问 Qwen3 系列
    if (model.includes('qwen3') || model.includes('qwq')) {
      params.enable_thinking = false;
    }

    // 智谱 GLM 系列
    if (model.includes('glm')) {
      params.thinking = { type: 'disabled' };
    }

    // OpenRouter 通用（检测 endpoint）
    if (this.endpoint.includes('openrouter.ai')) {
      params.reasoning = { effort: 'low', exclude: true };
    }

    return params;
  }

  async translate(texts, from, to) {
    if (!this.apiKey) {
      return texts.map(() => ({ message: 'API Key not configured', translation: '' }));
    }

    try {
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      };

      // Azure OpenAI uses api-key header
      if (this.endpoint.includes('openai.azure.com')) {
        delete headers['Authorization'];
        headers['api-key'] = this.apiKey;
      }

      const body = {
        model: this.model,
        messages: [
          { role: 'system', content: this._buildSystemPrompt(to) },
          { role: 'user', content: this._buildUserMessage(texts, to) }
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

      // 按 %% 分隔符拆分翻译结果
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
