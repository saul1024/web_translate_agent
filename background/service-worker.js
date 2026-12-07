/**
 * Background Service Worker
 * 所有翻译请求的中央调度器，解决 CORS 问题
 */
import { GoogleTranslateEngine } from '../engines/google.js';
import { MicrosoftTranslateEngine } from '../engines/microsoft.js';
import { OpenAICompatibleEngine } from '../engines/openai-compatible.js';
import { GeminiEngine } from '../engines/gemini.js';
import { AnthropicEngine } from '../engines/anthropic.js';


// ─── 引擎注册表 ──────────────────────────────────────────

const ENGINE_CLASSES = {
  'google': GoogleTranslateEngine,
  'microsoft': MicrosoftTranslateEngine,
  'openai-compatible': OpenAICompatibleEngine,
  'gemini': GeminiEngine,
  'anthropic': AnthropicEngine,

};

// 内置引擎（不需要 API Key）
const BUILT_IN_ENGINES = [
  { id: 'google', name: 'Google 翻译', type: 'google' },
  { id: 'microsoft', name: 'Microsoft 翻译', type: 'microsoft' }
];

// 引擎实例缓存
const engineInstances = new Map();

/**
 * 获取或创建引擎实例
 */
function getEngine(engineConfig) {
  const key = engineConfig.id;
  if (engineInstances.has(key)) return engineInstances.get(key);

  const EngineClass = ENGINE_CLASSES[engineConfig.type];
  if (!EngineClass) {
    console.error(`Unknown engine type: ${engineConfig.type}`);
    return null;
  }

  const instance = new EngineClass(engineConfig);
  engineInstances.set(key, instance);
  return instance;
}

/**
 * 当引擎配置变化时清除缓存
 */
function clearEngineCache() {
  engineInstances.clear();
}

/**
 * 从 storage 加载所有引擎配置
 */
async function loadEngines() {
  const { engines = [] } = await chrome.storage.local.get('engines');
  return [...BUILT_IN_ENGINES, ...engines];
}

/**
 * 从 storage 加载设置
 */
async function loadSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  return {
    defaultEngine: settings.defaultEngine || 'google',
    targetLang: settings.targetLang || 'zh-CN',
    sourceLang: settings.sourceLang || 'auto',
    ...settings
  };
}

// ─── 消息处理 ──────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action } = message;

  switch (action) {
    case 'translate':
      handleTranslate(message).then(sendResponse);
      return true; // async response

    case 'testEngine':
      handleTestEngine(message).then(sendResponse);
      return true;

    case 'getEngines':
      loadEngines().then(sendResponse);
      return true;

    case 'getSettings':
      loadSettings().then(sendResponse);
      return true;

    case 'saveEngines':
      chrome.storage.local.set({ engines: message.engines }).then(() => {
        clearEngineCache();
        sendResponse({ success: true });
      });
      return true;

    case 'saveSettings':
      chrome.storage.local.set({ settings: message.settings }).then(() => {
        sendResponse({ success: true });
      });
      return true;

    case 'openOptions':
      chrome.runtime.openOptionsPage();
      sendResponse({ success: true });
      return true;

    default:
      sendResponse({ error: `Unknown action: ${action}` });
  }
});

/**
 * 处理翻译请求
 */
/**
 * 翻译缓存（参照 Trancy useCache: true）
 * 相同文本+引擎+语言组合不重复翻译
 */
const translationCache = new Map();
const CACHE_MAX = 2000;
const CACHE_TTL = 30 * 60 * 1000; // 30 分钟

function getCacheKey(text, engineId, to) {
  return `${engineId}:${to}:${text}`;
}

function getCachedTranslation(text, engineId, to) {
  const key = getCacheKey(text, engineId, to);
  const entry = translationCache.get(key);
  if (entry && Date.now() - entry.time < CACHE_TTL) {
    return entry.result;
  }
  if (entry) translationCache.delete(key);
  return null;
}

function setCachedTranslation(text, engineId, to, result) {
  // LRU: 超出上限删除最早的
  if (translationCache.size >= CACHE_MAX) {
    const firstKey = translationCache.keys().next().value;
    translationCache.delete(firstKey);
  }
  translationCache.set(getCacheKey(text, engineId, to), { result, time: Date.now() });
}

/**
 * 长文本拆分（对齐 Trancy edreader-main.js:53747-53766）
 * 超过 maxLen 字符的文本按句子边界拆分
 */
function splitLongText(text, maxLen = 1200) {
  if (text.length <= maxLen) return [text];

  const totalLen = text.length;
  const numChunks = Math.ceil(totalLen / maxLen);
  // 如果尾部太短（<30%），调整块大小使分布更均匀
  const chunkSize = (totalLen % maxLen || maxLen) < 0.3 * maxLen || (totalLen > maxLen && totalLen <= 1.3 * maxLen)
    ? Math.ceil(totalLen / numChunks)
    : maxLen;

  const chunks = [];
  let current = '';
  // 按句子边界拆分
  const parts = text.split(/([。！？.!?\n]+)/);

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (current.length + part.length > chunkSize) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      // 单个 part 就超长，强制按字符截断
      if (part.length > maxLen) {
        let remaining = part;
        while (remaining.length > maxLen) {
          chunks.push(remaining.substring(0, maxLen));
          remaining = remaining.substring(maxLen);
        }
        if (remaining) current = remaining;
      } else {
        current = part;
      }
    } else {
      current += part;
    }
  }
  if (current) chunks.push(current.trim());

  return chunks.filter(c => c.length > 0);
}

async function handleTranslate({ texts, from, to, engineId }) {
  const settings = await loadSettings();
  const engines = await loadEngines();
  const targetEngineId = engineId || settings.defaultEngine;
  const engineConfig = engines.find(e => e.id === targetEngineId);

  if (!engineConfig) {
    return texts.map(() => ({ message: `Engine "${targetEngineId}" not found`, translation: '' }));
  }

  const engine = getEngine(engineConfig);
  if (!engine) {
    return texts.map(() => ({ message: `Failed to create engine "${targetEngineId}"`, translation: '' }));
  }

  const sl = from || settings.sourceLang || 'auto';
  const tl = to || settings.targetLang || 'zh-CN';

  // 查缓存：区分命中和未命中的文本
  const results = new Array(texts.length);
  const uncachedIndices = [];
  const uncachedTexts = [];

  for (let i = 0; i < texts.length; i++) {
    const cached = getCachedTranslation(texts[i], targetEngineId, tl);
    if (cached) {
      results[i] = cached;
    } else {
      uncachedIndices.push(i);
      uncachedTexts.push(texts[i]);
    }
  }

  // 全部命中缓存
  if (uncachedTexts.length === 0) {
    console.log(`[Translate] engine=${engineConfig.name}, ALL ${texts.length} cached, ${sl}→${tl}`);
    return results;
  }

  // 长文本拆分：记录每段原文对应的拆分块范围
  const splitMap = []; // { start, end } 每个原文对应 flatTexts 的起止索引
  const flatTexts = [];
  let splitCount = 0;

  for (const text of uncachedTexts) {
    const chunks = splitLongText(text, 1200);
    splitMap.push({ start: flatTexts.length, end: flatTexts.length + chunks.length });
    flatTexts.push(...chunks);
    if (chunks.length > 1) splitCount++;
  }

  if (splitCount > 0) {
    console.log(`[Translate] engine=${engineConfig.name}, texts=${texts.length} (${uncachedTexts.length} new, ${splitCount} split into ${flatTexts.length} chunks), ${sl}→${tl}`);
  } else {
    console.log(`[Translate] engine=${engineConfig.name}, texts=${texts.length} (${uncachedTexts.length} new, ${texts.length - uncachedTexts.length} cached), ${sl}→${tl}`);
  }

  const apiResults = await engine.translate(flatTexts, sl, tl);

  // 合并拆分的结果：将多个 chunk 的译文拼接回一段
  const mergedResults = splitMap.map(({ start, end }) => {
    const chunkResults = apiResults.slice(start, end);
    const hasError = chunkResults.find(r => r.message !== 'ok');
    if (hasError) return hasError;
    return {
      message: 'ok',
      translation: chunkResults.map(r => r.translation).join('')
    };
  });

  // 回填结果并缓存
  uncachedIndices.forEach((origIdx, j) => {
    results[origIdx] = mergedResults[j];
    if (mergedResults[j] && mergedResults[j].message === 'ok') {
      setCachedTranslation(texts[origIdx], targetEngineId, tl, mergedResults[j]);
    }
  });

  return results;
}

/**
 * 处理引擎测试
 */
async function handleTestEngine({ engineConfig }) {
  const EngineClass = ENGINE_CLASSES[engineConfig.type];
  if (!EngineClass) {
    return { success: false, message: `Unknown engine type: ${engineConfig.type}` };
  }
  const engine = new EngineClass(engineConfig);
  return engine.testConnection();
}

// ─── 右键菜单 ──────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'translate-selection',
    title: '翻译选中文字',
    contexts: ['selection']
  });

  chrome.contextMenus.create({
    id: 'translate-page',
    title: '沉浸式翻译此页面',
    contexts: ['page']
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'translate-selection' && info.selectionText) {
    chrome.tabs.sendMessage(tab.id, {
      action: 'translateSelection',
      text: info.selectionText
    });
  } else if (info.menuItemId === 'translate-page') {
    chrome.tabs.sendMessage(tab.id, { action: 'toggleImmersive' });
  }
});

// ─── 快捷键 ──────────────────────────────────────────

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-translate') {
    chrome.tabs.sendMessage(tab.id, { action: 'toggleImmersive' });
  }
});

// ─── 工具栏图标点击 → 打开侧边栏 ──────────────────────

chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

console.log('[Web Translate Agent] Service Worker loaded');
