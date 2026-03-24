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

  console.log(`[Translate] engine=${engineConfig.name}, texts=${texts.length} (${uncachedTexts.length} new, ${texts.length - uncachedTexts.length} cached), ${sl}→${tl}`);
  const apiResults = await engine.translate(uncachedTexts, sl, tl);

  // 回填结果并缓存
  uncachedIndices.forEach((origIdx, j) => {
    results[origIdx] = apiResults[j];
    if (apiResults[j] && apiResults[j].message === 'ok') {
      setCachedTranslation(texts[origIdx], targetEngineId, tl, apiResults[j]);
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
