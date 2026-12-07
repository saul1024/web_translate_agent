/**
 * Options 页面逻辑
 * 引擎 CRUD、测试连接、语言设置
 */

// ─── 预设模板 ──────────────────────────────────────────
const PRESETS = {
  openai: {
    type: 'openai-compatible',
    name: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-6-luna'
  },
  deepseek: {
    type: 'openai-compatible',
    name: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash'
  },
  qwen: {
    type: 'openai-compatible',
    name: '通义千问 Qwen',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen3.8-flash'
  },
  siliconflow: {
    type: 'openai-compatible',
    name: 'SiliconFlow',
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash'
  },
  zenmux: {
    type: 'openai-compatible',
    name: 'ZenMux',
    endpoint: 'https://zenmux.ai/api/v1/chat/completions',
    model: 'google/gemini-3.5-flash-lite'
  },
  gemini: {
    type: 'gemini',
    name: 'Google Gemini',
    endpoint: '',
    model: 'gemini-3.5-flash-lite'
  },
  claude: {
    type: 'anthropic',
    name: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1/messages',
    model: 'claude-haiku-5-5'
  },

};

// Endpoint 提示
const ENDPOINT_HINTS = {
  'openai-compatible': '（OpenAI 兼容格式的 chat/completions 端点）',
  'gemini': '（留空使用默认 googleapis.com）',
  'anthropic': '（留空使用默认 api.anthropic.com）',

};

// ─── 状态 ──────────────────────────────────────────
let customEngines = [];
let editingIndex = -1; // -1 = add new, >= 0 = editing

// ─── DOM ──────────────────────────────────────────
const $ = id => document.getElementById(id);

// ─── 初始化 ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await loadEngines();
  bindEvents();
});

async function loadSettings() {
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' });
  $('sourceLang').value = settings.sourceLang || 'auto';
  $('targetLang').value = settings.targetLang || 'zh-CN';
}

async function loadEngines() {
  const engines = await chrome.runtime.sendMessage({ action: 'getEngines' });
  // 分离内置和自定义取出自定义引擎
  customEngines = engines.filter(e => e.type !== 'google' && e.type !== 'microsoft');

  // 更新默认引擎下拉
  const defaultSelect = $('defaultEngine');
  const currentDefault = defaultSelect.value || (await chrome.runtime.sendMessage({ action: 'getSettings' })).defaultEngine || 'google';
  defaultSelect.innerHTML = '';
  engines.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    if (e.id === currentDefault) opt.selected = true;
    defaultSelect.appendChild(opt);
  });

  renderCustomEngines();
}

function renderCustomEngines() {
  const list = $('customEngineList');

  if (customEngines.length === 0) {
    list.innerHTML = '<div class="empty-state">暂无自定义引擎，点击上方按钮添加</div>';
    return;
  }

  list.innerHTML = customEngines.map((engine, index) => `
    <div class="engine-item" data-index="${index}">
      <div class="engine-info">
        <span class="engine-name">${escapeHtml(engine.name)}</span>
        <span class="engine-badge custom">${engine.type}</span>
        <span class="engine-type">${engine.model || ''}</span>
      </div>
      <div class="engine-actions">
        <button title="编辑" class="edit-btn" data-index="${index}">✏️</button>
        <button title="测试" class="test-item-btn" data-index="${index}">🧪</button>
        <button title="删除" class="delete-btn" data-index="${index}">🗑️</button>
      </div>
    </div>
  `).join('');

  // 绑定事件
  list.querySelectorAll('.edit-btn').forEach(btn => {
    btn.addEventListener('click', () => openEditModal(parseInt(btn.dataset.index)));
  });
  list.querySelectorAll('.test-item-btn').forEach(btn => {
    btn.addEventListener('click', () => testExistingEngine(parseInt(btn.dataset.index)));
  });
  list.querySelectorAll('.delete-btn').forEach(btn => {
    btn.addEventListener('click', () => deleteEngine(parseInt(btn.dataset.index)));
  });
}

// ─── 事件绑定 ──────────────────────────────────────────
function bindEvents() {
  // 语言和引擎变更自动保存
  $('sourceLang').addEventListener('change', saveSettings);
  $('targetLang').addEventListener('change', saveSettings);
  $('defaultEngine').addEventListener('change', saveSettings);

  // 添加引擎按钮
  $('addEngineBtn').addEventListener('click', () => openAddModal());

  // 弹窗按钮
  $('modalCloseBtn').addEventListener('click', closeModal);
  $('cancelBtn').addEventListener('click', closeModal);
  $('saveEngineBtn').addEventListener('click', saveEngine);
  $('testBtn').addEventListener('click', testCurrentEngine);

  // 弹窗背景点击关闭
  document.querySelector('.modal-backdrop').addEventListener('click', closeModal);

  // 引擎类型切换
  $('engineType').addEventListener('change', onEngineTypeChange);

  // API Key 可见性切换
  $('toggleKeyBtn').addEventListener('click', () => {
    const input = $('engineApiKey');
    input.type = input.type === 'password' ? 'text' : 'password';
  });

  // 预设按钮
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });
}

// ─── 设置保存 ──────────────────────────────────────────
async function saveSettings() {
  const settings = {
    sourceLang: $('sourceLang').value,
    targetLang: $('targetLang').value,
    defaultEngine: $('defaultEngine').value
  };
  await chrome.runtime.sendMessage({ action: 'saveSettings', settings });
  showToast('✅ 设置已保存');
}

async function saveCustomEngines() {
  await chrome.runtime.sendMessage({ action: 'saveEngines', engines: customEngines });
  await loadEngines(); // 刷新列表和默认引擎下拉
}

// ─── 弹窗操作 ──────────────────────────────────────────
function openAddModal() {
  editingIndex = -1;
  $('modalTitle').textContent = '添加翻译引擎';
  $('engineType').value = 'openai-compatible';
  $('engineName').value = '';
  $('engineEndpoint').value = '';
  $('engineApiKey').value = '';
  $('engineModel').value = '';
  $('testResult').textContent = '';
  onEngineTypeChange();
  $('engineModal').classList.remove('hidden');
}

function openEditModal(index) {
  editingIndex = index;
  const engine = customEngines[index];

  $('modalTitle').textContent = '编辑翻译引擎';
  $('engineType').value = engine.type;
  $('engineName').value = engine.name;
  $('engineEndpoint').value = engine.endpoint || '';
  $('engineApiKey').value = engine.apiKey || '';
  $('engineModel').value = engine.model || '';
  $('testResult').textContent = '';
  onEngineTypeChange();
  $('engineModal').classList.remove('hidden');
}

function closeModal() {
  $('engineModal').classList.add('hidden');
}

function onEngineTypeChange() {
  const type = $('engineType').value;
  $('endpointHint').textContent = ENDPOINT_HINTS[type] || '';

  // 显示/隐藏 Model 字段
  const showModel = (type !== 'deepl');
  $('modelRow').style.display = showModel ? '' : 'none';

  // 显示/隐藏 Endpoint 字段
  const showEndpoint = (type === 'openai-compatible' || type === 'anthropic');
  $('endpointRow').style.display = showEndpoint ? '' : 'none';
}

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;

  $('engineType').value = preset.type;
  $('engineName').value = preset.name;
  $('engineEndpoint').value = preset.endpoint;
  $('engineModel').value = preset.model;
  onEngineTypeChange();
}

// ─── 保存引擎 ──────────────────────────────────────────
async function saveEngine() {
  const name = $('engineName').value.trim();
  const apiKey = $('engineApiKey').value.trim();
  const type = $('engineType').value;

  if (!name) return alert('请填写引擎名称');
  if (!apiKey) return alert('请填写 API Key');

  const engine = {
    id: editingIndex >= 0 ? customEngines[editingIndex].id : `custom-${Date.now()}`,
    type,
    name,
    apiKey,
    endpoint: $('engineEndpoint').value.trim() || undefined,
    model: $('engineModel').value.trim() || undefined
  };

  if (editingIndex >= 0) {
    customEngines[editingIndex] = engine;
  } else {
    customEngines.push(engine);
  }

  await saveCustomEngines();
  closeModal();
  showToast(`✅ 引擎 "${name}" 已保存`);
}

// ─── 删除引擎 ──────────────────────────────────────────
async function deleteEngine(index) {
  const engine = customEngines[index];
  if (!confirm(`确定删除引擎 "${engine.name}" 吗？`)) return;

  customEngines.splice(index, 1);
  await saveCustomEngines();
  showToast(`🗑️ 引擎 "${engine.name}" 已删除`);
}

// ─── 测试引擎 ──────────────────────────────────────────
async function testCurrentEngine() {
  const type = $('engineType').value;
  const apiKey = $('engineApiKey').value.trim();

  if (!apiKey) {
    $('testResult').textContent = '❌ 请先填写 API Key';
    $('testResult').className = 'test-result error';
    return;
  }

  const engineConfig = {
    id: 'test-temp',
    type,
    name: 'Test',
    apiKey,
    endpoint: $('engineEndpoint').value.trim() || undefined,
    model: $('engineModel').value.trim() || undefined
  };

  $('testResult').textContent = '⏳ 测试中...';
  $('testResult').className = 'test-result loading';

  const result = await chrome.runtime.sendMessage({ action: 'testEngine', engineConfig });
  $('testResult').textContent = result.message;
  $('testResult').className = `test-result ${result.success ? 'ok' : 'error'}`;
}

async function testExistingEngine(index) {
  const engine = customEngines[index];
  const btn = document.querySelectorAll('.test-item-btn')[index];
  const origText = btn.textContent;
  btn.textContent = '⏳';

  const result = await chrome.runtime.sendMessage({ action: 'testEngine', engineConfig: engine });
  btn.textContent = result.success ? '✅' : '❌';
  btn.title = result.message;
  setTimeout(() => { btn.textContent = origText; }, 3000);
}

// ─── 工具函数 ──────────────────────────────────────────
function showToast(message) {
  const toast = $('saveToast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 2000);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
