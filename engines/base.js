/**
 * 翻译引擎基类
 * 所有翻译引擎继承此类，实现 translate() 方法
 */
export class TranslationEngine {
  constructor(config = {}) {
    this.id = config.id || '';
    this.name = config.name || '';
    this.type = config.type || 'custom';
  }

  /**
   * 翻译文本
   * @param {string[]} texts - 待翻译文本数组
   * @param {string} from - 源语言代码
   * @param {string} to - 目标语言代码
   * @returns {Promise<Array<{message: string, translation: string}>>}
   */
  async translate(texts, from, to) {
    throw new Error('translate() must be implemented by subclass');
  }

  /**
   * 测试引擎连接
   * @returns {Promise<{success: boolean, message: string}>}
   */
  async testConnection() {
    try {
      const result = await this.translate(['Hello'], 'en', 'zh-CN');
      if (result[0].message === 'ok') {
        return { success: true, message: `✅ 翻译成功: "${result[0].translation}"` };
      }
      return { success: false, message: `❌ ${result[0].message}` };
    } catch (e) {
      return { success: false, message: `❌ ${e.message}` };
    }
  }

  /**
   * 带超时的 fetch
   */
  async fetchWithTimeout(url, options = {}, timeout = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 保留换行符（Google/Microsoft 翻译用）
   */
  preserveNewlines(text) {
    return text.replace(/\n/g, ' _NL_ ');
  }

  restoreNewlines(text) {
    return text.replace(/ ?_NL_ ?/g, '\n');
  }
}
