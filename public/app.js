/* ============================================
   FAHAD Smart AI Browser - Full Application
   ============================================ */
(function () {
  'use strict';

  // ============================================
  // State
  // ============================================
  const state = {
    chats: [],
    activeChatId: null,
    isStreaming: false,
    settings: {},
    currentUrl: '',
    previewVisible: false,
    currentCode: '',
    mode: 'pro', // 'pro' only (chat mode removed)
    openFiles: [], // {path, name, content, modified, language, history: [{content, timestamp}]}
    activeFileIndex: -1,
    pendingProposal: null, // {filePath, newContent, oldContent, language}
    todoList: [],
    currentDir: '',
    proChatMessages: [],
    isProStreaming: false,
    searchMode: false,
    agentMode: false,
    autoApprove: false,
    backgroundMode: false,
    agentRunning: false,
    agentAbort: null,
    agentChatId: null,
    bgSessionId: null,
    bgPollInterval: null,
    todoDeleting: null, // Set of createdAt keys for TODOs queued for auto-deletion
  };

  const defaults = {
    temperature: 0.7, maxTokens: 393216, theme: 'dark',
    baseUrl: '', apiKey: '', modelName: '', thinkingMode: 'high',
    providerPreset: 'xiaomimimo', contextLimitEnabled: false, contextLimit: 393216,
  };
  try {
    state.chats = JSON.parse(localStorage.getItem('fahad-chats') || '[]') || [];
  } catch (e) { state.chats = []; }

  try {
    state.settings = JSON.parse(localStorage.getItem('fahad-settings') || '{}') || {};
  } catch (e) { state.settings = {}; }

  Object.keys(defaults).forEach(k => { if (state.settings[k] === undefined || state.settings[k] === '') state.settings[k] = defaults[k]; });

  // AI Provider Presets
  const PROVIDER_PRESETS = {
    custom: { name: 'Custom', baseUrl: '', model: '' },
    xiaomimimo: { name: 'Xiaomi', baseUrl: 'https://token-plan-sgp.xiaomimimo.com/v1', model: 'mimo-v2.5-pro' },
    'openai-compatible': { name: 'OpenAI Compatible', baseUrl: '', model: '' },
    deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    'zhipu-glm': { name: 'Zhipu GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    'moonshot-kimi': { name: 'Moonshot Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    qwen: { name: 'Alibaba Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-turbo' },
    baichuan: { name: 'Baichuan', baseUrl: 'https://api.baichuan-ai.com/v1', model: 'Baichuan4' },
    minimax: { name: 'MiniMax', baseUrl: 'https://api.minimax.chat/v1', model: 'abab6.5s-chat' },
    stepfun: { name: 'StepFun Yi', baseUrl: 'https://api.stepfun.com/v1', model: 'step-1-8k' },
    spark: { name: 'iFlytek Spark', baseUrl: 'https://spark-api-open.xf-yun.com/v1', model: 'generalv3.5' },
    doubao: { name: 'ByteDance Doubao', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-pro-4k' },
    openai: { name: 'OpenAI ChatGPT', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
    anthropic: { name: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-20250514' },
    'google-gemini': { name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash' },
    'meta-llama': { name: 'Meta Llama', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
    'xai-grok': { name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1', model: 'grok-3' },
    mistral: { name: 'Mistral AI', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-large-latest' },
    cohere: { name: 'Cohere', baseUrl: 'https://api.cohere.com/v2', model: 'command-r-plus' },
    openrouter: { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o' },
    together: { name: 'Together AI', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
    fireworks: { name: 'Fireworks AI', baseUrl: 'https://api.fireworks.ai/inference/v1', model: 'accounts/fireworks/models/llama-v3p3-70b-instruct' },
    groq: { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
    anyscale: { name: 'Anyscale', baseUrl: 'https://api.endpoints.anyscale.com/v1', model: 'meta-llama/Llama-3.3-70B-Instruct' },
    replicate: { name: 'Replicate', baseUrl: 'https://api.replicate.com/v1', model: 'meta/llama-3.3-70b-instruct' },
  };

  // ============================================
  // DOM Cache
  // ============================================
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);
  const on = (el, ev, fn) => { if (el) el.addEventListener(ev, fn); };
  const els = {};

  function cacheElements() {
    const ids = [
      'splash', 'app', 'sidebar', 'sidebarToggle', 'newChatBtn', 'chatHistory', 'searchChats',
      'clearAllBtn', 'welcomeScreen', 'chatMessages', 'urlInput', 'goBtn', 'searchBtn',
      'messageInput', 'sendBtn', 'themeToggle', 'settingsBtn', 'settingsModal', 'closeSettings',
      'tempSlider', 'tempValue', 'maxTokens', 'apiBaseUrl', 'apiKeyInput', 'modelName',
      'saveApiConfig', 'apiStatus', 'previewToggle', 'codePreview', 'previewFrame', 'codeView',
      'codeContent', 'refreshPreview', 'openNewTab', 'copyCode', 'downloadCode', 'closePreview',
      'quickTemp', 'quickTempVal', 'quickMaxTokens', 'thinkingMode', 'thinkingModeSettings',
      'currentModelName', 'attachBtn', 'chatModeBtn', 'proModeBtn', 'chatModeContent',
      'proModeContent', 'chatInputArea', 'todoToggle', 'todoModal', 'closeTodoModal',
      'todoModalInput', 'addTodoModalBtn', 'todoModalList', 'clearTodoModalBtn',
      'fileExplorer', 'newFileBtn', 'newFolderBtn', 'refreshFilesBtn', 'undoDeleteBtn', 'codeEditor',
      'formatCodeBtn', 'saveFileBtn', 'historyFileBtn', 'runCodeBtn', 'editorTabList', 'editorFileInfo',
      'proPreviewFrame', 'proRefreshPreview', 'terminalOutput', 'terminalInput',
      'clearTerminalBtn', 'proMessageInput', 'proSendBtn', 'proChatMessages',
      'shellSelector', 'terminalCategory', 'terminalPromptIcon',
      'proQuickAction', 'proThinkingMode', 'proMaxTokens', 'todoInput', 'addTodoBtn',
      'todoList', 'clearTodoBtn', 'todoPanelToggle', 'todoPanel', 'proTerminal',
      'terminalSendBtn', 'chatSearchToggle', 'downloadZipBtn', 'sendEmailBtn',
      'emailModal', 'closeEmailModal', 'emailInput', 'emailEnabledToggle', 'saveEmailBtn', 'emailStatus',
      'sendProjectModal', 'closeSendProjectModal', 'sendProjectEmailInput', 'sendProjectMessage', 'confirmSendProjectBtn', 'sendProjectStatus',
      'settingsEmailInput', 'settingsEmailEnabled', 'saveEmailSettingsBtn', 'dontSaveChatEnabled',
      'workspaceSelect', 'newWorkspaceBtn', 'healthIndicator',
      'providerPreset', 'contextLimitEnabled', 'contextLimit', 'maxTokensPreset', 'autoAgentModeBtn', 'autoAgentModeContent', 'autoAgentSelect', 'autoTaskName', 'autoTaskGoal', 'autoTaskHours', 'autoTaskRequests', 'autoStartTaskBtn', 'customAgentName', 'customAgentRole', 'customAgentPrompt', 'autoAddAgentBtn', 'autoTasksList', 'autoTaskEmptyState', 'autoTaskDetailsPanel', 'autoTaskDetailName', 'autoTaskDetailAgent', 'autoStopTaskBtn', 'autoDeleteTaskBtn', 'autoTaskStatStatus', 'autoTaskStatTime', 'autoTaskStatRequests', 'autoTaskStatDir', 'autoTaskTree', 'autoTaskLogs', 'customAgentsList',
      'cleanupBtn',
    ];
    ids.forEach(id => { els[id] = document.getElementById(id); });
    els.quickActions = $$('.quick-action');
    els.previewTabs = $$('.preview-tab');
    els.editorLineNumbers = document.getElementById('editorLineNumbers');
    els.agentToggle = document.getElementById('agentToggle');
    els.autoApproveToggle = document.getElementById('autoApproveToggle');
    els.bgModeToggle = document.getElementById('bgModeToggle');
    els.bgReconnectBtn = document.getElementById('bgReconnectBtn');
    els.agentStatusBar = document.getElementById('agentStatusBar');
    els.agentStatus = document.getElementById('agentStatus');
    els.agentTurns = document.getElementById('agentTurns');
    els.bgSessionId = document.getElementById('bgSessionId');
    els.parallelDashboard = document.getElementById('parallelDashboard');
    els.parallelStatus = document.getElementById('parallelStatus');
    els.parallelTasksCompleted = document.getElementById('parallelTasksCompleted');
    els.parallelElapsed = document.getElementById('parallelElapsed');
    els.parallelBatch = document.getElementById('parallelBatch');
    els.parallelProgressFill = document.getElementById('parallelProgressFill');
    els.parallelFilesList = document.getElementById('parallelFilesList');
    els.agentStopBtn = document.getElementById('agentStopBtn');
  }

  // ============================================
  // Initialize
  // ============================================
  function init() {
    cacheElements();

    // ── CRITICAL: Attach ALL event listeners FIRST (before any risky init) ──
    // This ensures the UI is always interactive even if settings/loading fails.
    try {
      // Mode switcher
      els.chatModeBtn?.addEventListener('click', () => switchMode('chat'));
      els.proModeBtn?.addEventListener('click', () => switchMode('pro'));
      if (els.autoAgentModeBtn) els.autoAgentModeBtn.addEventListener('click', () => switchMode('auto'));

      // Sidebar
      els.sidebarToggle?.addEventListener('click', () => { if (els.sidebar) els.sidebar.classList.toggle('collapsed'); });
      els.newChatBtn?.addEventListener('click', createNewChat);
      els.clearAllBtn?.addEventListener('click', clearAllChats);
      els.searchChats?.addEventListener('input', filterChats);

      // Workspace
      els.workspaceSelect?.addEventListener('change', handleWorkspaceChange);
      els.newWorkspaceBtn?.addEventListener('click', createNewWorkspace);
      els.healthIndicator?.addEventListener('click', runDiagnostics);

      // Chat - CRITICAL for user interaction
      if (els.sendBtn) els.sendBtn.addEventListener('click', () => sendMessage());
      if (els.goBtn) els.goBtn.addEventListener('click', handleUrlGo);
      if (els.searchBtn) els.searchBtn.addEventListener('click', handleWebSearch);
      if (els.messageInput) {
        els.messageInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
        els.messageInput.addEventListener('input', () => autoResize(els.messageInput));
      }
      if (els.urlInput) els.urlInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleWebSearch(); });
      if (els.quickActions) els.quickActions.forEach(btn => btn.addEventListener('click', () => { els.messageInput.value = btn.dataset.prompt; sendMessage(); }));
    } catch (e) { console.error('Critical event listener error:', e); }

    // ── NON-CRITICAL: Settings, visual, data loading (wrapped individually) ──
    try { applyTheme(state.settings.theme); } catch (e) { console.error('Theme error:', e); }
    try { renderChatHistory(); } catch (e) { console.error('Chat history render error:', e); }
    try { loadSettingsToUI(); } catch (e) { console.error('Settings UI error:', e); }
    try { loadTodoList(); } catch (e) { /* async */ }
    try { loadWorkspaces(); } catch (e) { /* async */ }
    try { startHealthMonitoring(); } catch (e) { console.error('Health monitor error:', e); }

    // Check for active background agent sessions on load
    try { checkActiveBackgroundSession(); } catch (e) { /* async */ }
    
    // Load autonomous configurations on startup
    try { loadAutonomousAgents(); } catch (e) { /* async */ }
    try { loadAutonomousTasks(); } catch (e) { /* async */ }
    try { setupAutonomousHandlers(); } catch (e) { console.error('Autonomous handlers error:', e); }
    try { loadSession(); } catch (e) { /* async */ }

    // Splash
    setTimeout(() => {
      try {
        els.splash.classList.add('fade-out');
        setTimeout(() => { els.splash.classList.add('hidden'); els.app.classList.remove('hidden'); }, 600);
      } catch (e) { /* splash is cosmetic */ }
    }, 2200);

    // ── REMAINING EVENT LISTENERS (each wrapped so failures don't cascade) ──
    try {
      // Search toggle in chat input
      if (els.chatSearchToggle) {
        els.chatSearchToggle.addEventListener('click', () => {
          state.searchMode = !state.searchMode;
          els.chatSearchToggle.classList.toggle('active', state.searchMode);
          if (els.messageInput) els.messageInput.placeholder = state.searchMode ? 'Search the web...' : 'Ask fahad IDE anything...';
        });
      }

      // Theme & Settings
      if (els.themeToggle) els.themeToggle.addEventListener('click', toggleTheme);
      if (els.settingsBtn) els.settingsBtn.addEventListener('click', () => { syncEmailSettingsToUI(); els.settingsModal?.classList.remove('hidden'); });
      if (els.closeSettings) els.closeSettings.addEventListener('click', () => els.settingsModal?.classList.add('hidden'));
      if (els.settingsModal) els.settingsModal.querySelector('.modal-overlay')?.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
      if (els.saveApiConfig) els.saveApiConfig.addEventListener('click', saveApiConfig);
    } catch (e) { console.error('Settings/Theme listener error:', e); }

    // Provider preset
    on(els.providerPreset, 'change', () => {
      const preset = els.providerPreset.value;
      state.settings.providerPreset = preset;
      if (preset !== 'custom' && PROVIDER_PRESETS[preset]) {
        const p = PROVIDER_PRESETS[preset];
        els.apiBaseUrl.value = p.baseUrl;
        els.modelName.value = p.model;
        state.settings.baseUrl = p.baseUrl;
        state.settings.modelName = p.model;
      }
      saveSettings();
    });

    // Context limit toggle
    on(els.contextLimitEnabled, 'change', () => {
      state.settings.contextLimitEnabled = els.contextLimitEnabled.checked;
      const group = document.getElementById('contextLimitGroup');
      if (group) group.style.display = els.contextLimitEnabled.checked ? '' : 'none';
      saveSettings();
    });
    on(els.contextLimit, 'change', () => {
      state.settings.contextLimit = parseInt(els.contextLimit.value);
      saveSettings();
    });
    on(els.dontSaveChatEnabled, 'change', () => {
      state.settings.dontSaveChat = els.dontSaveChatEnabled.checked;
      saveSettings();
    });

    // Auto-save API/model fields so the user never has to click "Save Configuration".
    // (The button still works for explicit saves + status feedback.)
    let _apiSaveTimer = null;
    const autoSaveApiConfig = () => {
      clearTimeout(_apiSaveTimer);
      _apiSaveTimer = setTimeout(async () => {
        const baseUrl = els.apiBaseUrl.value.trim();
        const apiKey = els.apiKeyInput.value.trim();
        const model = els.modelName.value.trim();
        if (!baseUrl || !model) return;
        state.settings.baseUrl = baseUrl;
        state.settings.apiKey = apiKey;
        state.settings.modelName = model;
        if (els.providerPreset) state.settings.providerPreset = els.providerPreset.value;
        saveSettings();
        if (els.currentModelName) els.currentModelName.textContent = model;
        try { await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl, model }) }); } catch (e) { }
      }, 600);
    };
    ['apiBaseUrl', 'apiKeyInput', 'modelName'].forEach(id => { on(els[id], 'input', autoSaveApiConfig); });
    on(els.thinkingModeSettings, 'change', () => { state.settings.thinkingMode = els.thinkingModeSettings.value; saveSettings(); });

    // Settings inputs
    els.tempSlider.addEventListener('input', () => { state.settings.temperature = els.tempSlider.value / 100; els.tempValue.textContent = state.settings.temperature.toFixed(1); syncControls(); saveSettings(); });
    // Max tokens preset (dropdown + custom input)
    if (els.maxTokensPreset) {
      els.maxTokensPreset.addEventListener('change', () => {
        if (els.maxTokensPreset.value === 'custom') {
          els.maxTokens.style.display = '';
          els.maxTokens.focus();
        } else {
          els.maxTokens.style.display = 'none';
          els.maxTokens.value = els.maxTokensPreset.value;
          state.settings.maxTokens = parseInt(els.maxTokensPreset.value);
          syncControls(); saveSettings();
        }
      });
    }
    els.maxTokens.addEventListener('change', () => { state.settings.maxTokens = parseInt(els.maxTokens.value); syncControls(); saveSettings(); });
    els.thinkingModeSettings.addEventListener('change', () => { state.settings.thinkingMode = els.thinkingModeSettings.value; syncControls(); saveSettings(); });
    on(els.quickTemp, 'input', () => { state.settings.temperature = els.quickTemp.value / 100; if (els.quickTempVal) els.quickTempVal.textContent = state.settings.temperature.toFixed(1); syncSettings(); saveSettings(); });
    on(els.quickMaxTokens, 'change', () => { state.settings.maxTokens = parseInt(els.quickMaxTokens.value); syncSettings(); saveSettings(); });
    on(els.thinkingMode, 'change', () => { state.settings.thinkingMode = els.thinkingMode.value; syncSettings(); saveSettings(); });

    // Code preview
    on(els.previewToggle, 'click', togglePreview);
    on(els.closePreview, 'click', () => { els.codePreview.classList.add('hidden'); els.previewToggle.classList.remove('active'); state.previewVisible = false; });
    on(els.refreshPreview, 'click', refreshPreview);
    on(els.openNewTab, 'click', openPreviewInNewTab);
    on(els.copyCode, 'click', copyCurrentCode);
    on(els.downloadCode, 'click', downloadCurrentCode);
    els.previewTabs.forEach(tab => tab.addEventListener('click', () => {
      els.previewTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      if (tab.dataset.tab === 'preview') { els.previewFrame.classList.remove('hidden'); els.codeView.classList.add('hidden'); }
      else { els.previewFrame.classList.add('hidden'); els.codeView.classList.remove('hidden'); }
    }));

    // TODO
    els.todoToggle.addEventListener('click', () => els.todoModal.classList.remove('hidden'));
    els.closeTodoModal.addEventListener('click', () => els.todoModal.classList.add('hidden'));
    els.todoModal.querySelector('.modal-overlay')?.addEventListener('click', () => els.todoModal.classList.add('hidden'));
    els.addTodoModalBtn.addEventListener('click', () => addTodo(els.todoModalInput));
    els.todoModalInput.addEventListener('keydown', e => { if (e.key === 'Enter') addTodo(els.todoModalInput); });
    els.clearTodoModalBtn.addEventListener('click', clearTodo);
    els.addTodoBtn.addEventListener('click', () => addTodo(els.todoInput));
    els.todoInput.addEventListener('keydown', e => { if (e.key === 'Enter') addTodo(els.todoInput); });
    els.clearTodoBtn.addEventListener('click', clearTodo);
    els.todoPanelToggle.addEventListener('click', () => els.todoPanel.classList.toggle('hidden'));

    // Email Modal
    els.closeEmailModal?.addEventListener('click', () => els.emailModal.classList.add('hidden'));
    els.emailModal?.querySelector('.modal-overlay')?.addEventListener('click', () => els.emailModal.classList.add('hidden'));
    els.saveEmailBtn?.addEventListener('click', saveEmailConfig);

    // Send Project Modal
    els.closeSendProjectModal?.addEventListener('click', () => els.sendProjectModal.classList.add('hidden'));
    els.sendProjectModal?.querySelector('.modal-overlay')?.addEventListener('click', () => els.sendProjectModal.classList.add('hidden'));
    els.confirmSendProjectBtn?.addEventListener('click', sendProjectViaEmail);
    els.sendEmailBtn?.addEventListener('click', openSendProjectModal);

    // Email Settings in Settings Modal
    els.saveEmailSettingsBtn?.addEventListener('click', saveEmailSettings);

    // Pro Mode - File operations
    els.newFileBtn.addEventListener('click', createNewFile);
    els.newFolderBtn.addEventListener('click', createNewFolder);
    els.undoDeleteBtn?.addEventListener('click', undoLastDeletion);
    els.historyFileBtn?.addEventListener('click', showVersionsForActiveFile);

    // New buttons
    const newProjectBtn = document.getElementById('newProjectBtn');
    const downloadZipBtn = document.getElementById('downloadZipBtn');
    if (newProjectBtn) newProjectBtn.addEventListener('click', () => {
      if (typeof createNewProject === 'function') createNewProject();
    });
    if (downloadZipBtn) downloadZipBtn.addEventListener('click', () => {
      if (typeof downloadProjectZip === 'function') downloadProjectZip();
    });
    const genLocalRunBtn = document.getElementById('genLocalRunBtn');
    if (genLocalRunBtn) genLocalRunBtn.addEventListener('click', generateLocalRunScripts);
    els.refreshFilesBtn.addEventListener('click', () => loadFiles(state.currentDir));

    // Pro Mode - Editor
    els.codeEditor.addEventListener('keydown', e => {
      if (e.key === 'Tab') { e.preventDefault(); const s = els.codeEditor.selectionStart; els.codeEditor.value = els.codeEditor.value.substring(0, s) + '  ' + els.codeEditor.value.substring(els.codeEditor.selectionEnd); els.codeEditor.selectionStart = els.codeEditor.selectionEnd = s + 2; }
      if (e.ctrlKey && e.key === 's') { e.preventDefault(); saveCurrentFile(); }
    });
    els.codeEditor.addEventListener('input', () => {
      if (state.activeFileIndex >= 0) {
        state.openFiles[state.activeFileIndex].content = els.codeEditor.value;
        markTabModified(state.activeFileIndex);
      }
      updateLineNumbers();
    });
    // Sync scroll between editor and line numbers
    els.codeEditor.addEventListener('scroll', () => {
      if (els.editorLineNumbers) {
        els.editorLineNumbers.scrollTop = els.codeEditor.scrollTop;
      }
    });
    els.formatCodeBtn.addEventListener('click', () => {
      if (state.activeFileIndex < 0) { addTerminalLine('⚠ No file open. Open a file first from the explorer.', 'error'); return; }
      formatCurrentCode();
    });
    els.saveFileBtn.addEventListener('click', () => {
      if (state.activeFileIndex < 0) { addTerminalLine('⚠ No file open to save.', 'error'); return; }
      saveCurrentFile();
    });
    els.runCodeBtn.addEventListener('click', () => {
      if (state.activeFileIndex < 0) { addTerminalLine('⚠ No file open to run.', 'error'); return; }
      runCurrentCode();
    });
    els.proRefreshPreview.addEventListener('click', () => {
      const code = els.codeEditor.value;
      if (code) { const blob = new Blob([code], { type: 'text/html' }); els.proPreviewFrame.src = URL.createObjectURL(blob); }
    });

    // Pro Mode - Terminal
    els.terminalInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { executeTerminalCommand(els.terminalInput.value); els.terminalInput.value = ''; }
    });
    if (els.terminalSendBtn) {
      els.terminalSendBtn.addEventListener('click', () => {
        executeTerminalCommand(els.terminalInput.value);
        els.terminalInput.value = '';
      });
    }
    els.clearTerminalBtn.addEventListener('click', () => { els.terminalOutput.innerHTML = ''; });

    // Shell selector change - update prompt icon
    if (els.shellSelector) {
      els.shellSelector.addEventListener('change', () => {
        updateTerminalPrompt(els.shellSelector.value);
        // Clear category badge when switching shells
        if (els.terminalCategory) els.terminalCategory.style.display = 'none';
      });
    }

    // Pro Mode - Chat
    els.proSendBtn.addEventListener('click', () => sendProMessage());
    els.proMessageInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendProMessage(); } });
    els.proMessageInput.addEventListener('input', () => autoResize(els.proMessageInput));
    els.proQuickAction.addEventListener('change', () => {
      const action = els.proQuickAction.value;
      if (!action) return;
      // Quick actions only POPULATE the input box; the user edits / adds
      // detail and then presses Enter or Send. They do NOT auto-fire.
      const f = state.activeFileIndex >= 0 ? state.openFiles[state.activeFileIndex] : null;
      const target = f ? `\`${f.path}\`` : 'the current open file';
      const prompts = {
        review: `Review ${target} and list concrete improvements (bugs, perf, readability). Do NOT rewrite the whole file unless asked \u2014 use a [PATCH] for small edits.`,
        fix: `Find and fix any errors in ${target}. Keep the same file path. Prefer a [PATCH] over a full rewrite when possible.`,
        optimize: `Optimize ${target} for performance and clarity. Keep the SAME file path (do not create new index.* files). Use [PATCH] for small changes; if you must rewrite, prefix the code block with \`# File: ${f ? f.path : 'path/to/file.ext'}\`.`,
        explain: `Explain what ${target} does, step by step. No code changes.`,
        add: `Add new features to ${target}. Describe the change first, then either provide a [PATCH] or a full file (with the correct \`File:\` marker) keeping the same path.`,
        test: `Write unit tests for ${target}. Put tests in a NEW file with a clear \`File:\` marker (e.g. \`tests/test_${f ? (f.name.replace(/\.[^.]+$/, '') + '.py') : 'module.py'}\`).`,
      };
      els.proMessageInput.value = prompts[action] || '';
      autoResize(els.proMessageInput);
      els.proMessageInput.focus();
      // place caret at end so user can append context
      const v = els.proMessageInput.value;
      els.proMessageInput.setSelectionRange(v.length, v.length);
      els.proQuickAction.value = '';
    });

    // Agent Mode Controls
    on(els.agentToggle, 'click', () => {
      state.agentMode = !state.agentMode;
      els.agentToggle.classList.toggle('active', state.agentMode);
    });
    on(els.autoApproveToggle, 'click', () => {
      state.autoApprove = !state.autoApprove;
      els.autoApproveToggle.classList.toggle('active', state.autoApprove);
    });
    // Background Mode — DISABLED (button has disabled attribute, no click handler)
    // Reconnect still works for existing sessions
    on(els.bgReconnectBtn, 'click', () => {
      const sid = state.bgSessionId || localStorage.getItem('fahad_bg_session_id');
      if (sid) reconnectToBackgroundAgent(sid);
    });
    // Cleanup button — removes temp/test files and stops background servers
    on(els.cleanupBtn, 'click', async () => {
      if (!els.cleanupBtn || els.cleanupBtn.disabled) return;
      els.cleanupBtn.disabled = true;
      els.cleanupBtn.classList.remove('pulse');
      try {
        const r = await fetch('/api/cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ projectDir: state.currentDir || '' }) });
        const d = await r.json();
        if (d.success) {
          showToast(`Cleanup complete: ${d.details?.filesRemoved || 0} file(s) removed, ${d.details?.serversKilled || 0} server(s) stopped`, 'success');
          addTerminalLine(`Cleanup complete: ${d.details?.filesRemoved || 0} file(s) removed, ${d.details?.serversKilled || 0} server(s) stopped`, 'success');
          if (state.currentDir) loadFiles(state.currentDir);
        } else {
          showToast('Cleanup failed: ' + (d.error || 'Unknown error'), 'error');
        }
      } catch (e) {
        showToast('Cleanup error: ' + e.message, 'error');
      }
      els.cleanupBtn.disabled = false;
    });
    on(els.agentStopBtn, 'click', () => {
      if (state.agentAbort) state.agentAbort();
      state.agentRunning = false;
      els.agentStatusBar.classList.add('hidden');
      addTerminalLine('⏹ Agent stopped by user', 'error');
      // Stop background agent permanently — clear session so it does NOT auto-reconnect
      if (state.bgSessionId) {
        const sid = state.bgSessionId;
        fetch(`/api/agent/background/${sid}/stop`, { method: 'POST' })
          .then(() => addTerminalLine('🛑 Background agent stopped permanently', 'info'))
          .catch(() => {});
        // Clear polling
        if (state.bgPollInterval) { clearInterval(state.bgPollInterval); state.bgPollInterval = null; }
        // Clear session so it never auto-reconnects
        state.bgSessionId = null;
        localStorage.removeItem('fahad_bg_session_id');
        els.bgSessionId.classList.add('hidden');
        els.bgReconnectBtn.classList.add('hidden');
      }
      // Stop active autonomous task if running in Auto Agent Mode
      if (typeof activeAutoTaskId !== 'undefined' && activeAutoTaskId) {
        fetch(`/api/autonomous/tasks/${activeAutoTaskId}/stop`, { method: 'POST' })
          .then(() => {
            addTerminalLine('🛑 Autonomous task stop signal sent', 'info');
            if (typeof loadAutonomousTasks === 'function') loadAutonomousTasks();
          })
          .catch(() => {});
      }
    });

    // Migrate old chats - assign projectDir to chats without one
    let migrated = false;
    state.chats.forEach(c => {
      if (!c.projectDir) {
        c.projectDir = `project_${c.id}`;
        migrated = true;
      }
    });
    if (migrated) saveChats();

    // Load
    if (state.chats.length > 0) loadChat(state.chats[0].id);
    loadServerConfig();

    // Load files for current project
    const currentChat = state.chats.find(c => c.id === state.activeChatId);
    if (currentChat && currentChat.projectDir) {
      state.currentDir = currentChat.projectDir;
    }
    loadFiles(state.currentDir || '');

    // Authoritative restore: pull chats from the server and MERGE by richness
    // (never clobber a richer version). Run BEFORE any save to the server so a
    // stale/quota-pruned local copy can't overwrite the server's good data.
    state._serverLoaded = false;
    try { renderChatHistory(); } catch (e) { /* ignore */ }
    try { loadChatsFromServer(); } catch (e) { state._serverLoaded = true; }
  }

  // ============================================
  // Mode Switcher
  // ============================================
  function switchMode(mode) {
    state.mode = mode;
    if (els.chatModeBtn) els.chatModeBtn.classList.toggle('active', mode === 'chat');
    if (els.proModeBtn) els.proModeBtn.classList.toggle('active', mode === 'pro');
    if (els.autoAgentModeBtn) els.autoAgentModeBtn.classList.toggle('active', mode === 'auto');
    
    if (els.chatModeContent) els.chatModeContent.classList.toggle('hidden', mode !== 'chat');
    if (els.proModeContent) els.proModeContent.classList.toggle('hidden', mode !== 'pro');
    if (els.autoAgentModeContent) els.autoAgentModeContent.classList.toggle('hidden', mode !== 'auto');
    
    if (els.chatInputArea) els.chatInputArea.classList.toggle('hidden', mode !== 'chat');

    const chat = state.chats.find(c => c.id === state.activeChatId);
    if (chat) {
      const isPro = (mode === 'pro' || mode === 'auto');
      const newDir = isPro ? (chat.proProjectDir || `pro_project_${chat.id}`) : (chat.projectDir || `normal_project_${chat.id}`);
      if (state.currentDir !== newDir) {
        state.currentDir = newDir;
        loadFiles(state.currentDir);
        loadTodoList(); // Reload TODO for the new project directory
        addTerminalLine(`📁 Switch Mode (${mode}): Loaded project: ${state.currentDir}`, 'success');
      }
    }
  }

  // ============================================
  // Settings Sync
  // ============================================
  function syncControls() {
    if (els.quickTemp) els.quickTemp.value = els.tempSlider.value; if (els.quickTempVal) els.quickTempVal.textContent = state.settings.temperature.toFixed(1);
    // Sync maxTokens - use the input value (handles custom numbers)
    const currentTokenVal = parseInt(els.maxTokens.value) || state.settings.maxTokens;
    if (els.quickMaxTokens) els.quickMaxTokens.value = currentTokenVal.toString();
    if (els.thinkingMode) els.thinkingMode.value = els.thinkingModeSettings.value;
    if (els.proThinkingMode) els.proThinkingMode.value = els.thinkingModeSettings.value;
    if (els.proMaxTokens) els.proMaxTokens.value = els.maxTokens.value;
  }
  function syncSettings() {
    if (els.quickTemp) els.tempSlider.value = els.quickTemp.value; els.tempValue.textContent = state.settings.temperature.toFixed(1);
    if (els.quickMaxTokens) els.maxTokens.value = els.quickMaxTokens.value;
    if (els.thinkingMode) els.thinkingModeSettings.value = els.thinkingMode.value;
    if (els.proThinkingMode) els.proThinkingMode.value = els.thinkingMode.value;
    if (els.proMaxTokens) els.proMaxTokens.value = els.quickMaxTokens.value;
  }
  function loadSettingsToUI() {
    els.tempSlider.value = state.settings.temperature * 100;
    els.tempValue.textContent = state.settings.temperature.toFixed(1);
    if (els.quickTemp) els.quickTemp.value = state.settings.temperature * 100;
    if (els.quickTempVal) els.quickTempVal.textContent = state.settings.temperature.toFixed(1);
    // Handle maxTokens preset dropdown + custom input
    const tokenVal = state.settings.maxTokens;
    if (els.maxTokensPreset) {
      const presetOption = els.maxTokensPreset.querySelector(`option[value="${tokenVal}"]`);
      if (presetOption) {
        els.maxTokensPreset.value = tokenVal.toString();
        els.maxTokens.style.display = 'none';
      } else {
        els.maxTokensPreset.value = 'custom';
        els.maxTokens.style.display = '';
      }
    }
    els.maxTokens.value = tokenVal.toString();
    if (els.quickMaxTokens) els.quickMaxTokens.value = tokenVal.toString();
    if (els.thinkingMode) els.thinkingMode.value = state.settings.thinkingMode;
    els.thinkingModeSettings.value = state.settings.thinkingMode;
    syncEmailSettingsToUI();
    els.proThinkingMode.value = state.settings.thinkingMode;
    els.proMaxTokens.value = state.settings.maxTokens.toString();
    if (state.settings.baseUrl) els.apiBaseUrl.value = state.settings.baseUrl;
    if (state.settings.apiKey) els.apiKeyInput.value = state.settings.apiKey;
    if (state.settings.modelName) { els.modelName.value = state.settings.modelName; if (els.currentModelName) els.currentModelName.textContent = state.settings.modelName; }
    // Provider preset
    if (els.providerPreset) els.providerPreset.value = state.settings.providerPreset || 'custom';
    // Context limit
    if (els.contextLimitEnabled) els.contextLimitEnabled.checked = !!state.settings.contextLimitEnabled;
    const clGroup = document.getElementById('contextLimitGroup');
    if (clGroup) clGroup.style.display = state.settings.contextLimitEnabled ? '' : 'none';
    if (els.contextLimit && state.settings.contextLimit) els.contextLimit.value = state.settings.contextLimit.toString();
    if (els.dontSaveChatEnabled) els.dontSaveChatEnabled.checked = !!state.settings.dontSaveChat;
  }

  async function loadServerConfig() {
    try {
      const r = await fetch('/api/config'); const c = await r.json();
      if (!els.apiBaseUrl.value) els.apiBaseUrl.value = c.baseUrl || '';
      if (!els.modelName.value) { els.modelName.value = c.model || ''; if (els.currentModelName) els.currentModelName.textContent = c.model || 'Not Set'; }
    } catch (e) { }
  }

  async function saveApiConfig() {
    const baseUrl = els.apiBaseUrl.value.trim(), apiKey = els.apiKeyInput.value.trim(), model = els.modelName.value.trim();
    if (!baseUrl || !model) { showApiStatus('Fill Base URL and Model', 'error'); return; }
    // Store EVERYTHING in localStorage ONLY (API key never sent to server)
    state.settings.baseUrl = baseUrl;
    state.settings.apiKey = apiKey; // stored in localStorage, NOT sent to server
    state.settings.modelName = model;
    state.settings.providerPreset = els.providerPreset ? els.providerPreset.value : 'custom';
    state.settings.contextLimitEnabled = els.contextLimitEnabled ? els.contextLimitEnabled.checked : false;
    state.settings.contextLimit = els.contextLimit ? parseInt(els.contextLimit.value) : 393216;
    saveSettings();
    if (els.currentModelName) els.currentModelName.textContent = model;
    // Send only baseUrl + model to server (NO apiKey — security)
    try {
      const r = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl, model }) });
      const d = await r.json();
      if (d.success) { showApiStatus('✓ Saved! API key is stored locally in your browser only.', 'success'); }
      else showApiStatus('Server config failed', 'error');
    } catch (e) { showApiStatus('Error: ' + e.message, 'error'); }
  }

  function showApiStatus(m, t) { els.apiStatus.textContent = m; els.apiStatus.className = 'api-status ' + t; setTimeout(() => { els.apiStatus.textContent = ''; els.apiStatus.className = 'api-status'; }, 4000); }
  function applyTheme(t) { document.documentElement.setAttribute('data-theme', t); els.themeToggle.querySelector('i').className = t === 'dark' ? 'fas fa-sun' : 'fas fa-moon'; }
  function toggleTheme() { state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark'; applyTheme(state.settings.theme); saveSettings(); }

  // ============================================
  // Storage helpers (quota-safe)
  // ============================================
  // Prune chats in place (keeps the same array reference so persistJSON can
  // re-stringify the live object after pruning). Chats are newest-first.
  function pruneChats(maxChats, maxMsgs, stripThinking) {
    if (!Array.isArray(state.chats)) { state.chats = []; return; }
    if (state.chats.length > maxChats) state.chats.length = maxChats;
    state.chats.forEach(c => {
      if (Array.isArray(c.messages)) {
        if (c.messages.length > maxMsgs) c.messages.splice(0, c.messages.length - maxMsgs); // keep recent
        if (stripThinking) c.messages.forEach(m => { if (m && m.thinking) m.thinking = String(m.thinking).slice(0, 200); });
      }
      if (Array.isArray(c.proMessages) && c.proMessages.length > maxMsgs) c.proMessages.splice(0, c.proMessages.length - maxMsgs);
    });
  }

  // Persist JSON to localStorage WITHOUT ever throwing. On quota errors it runs
  // the supplied pruners in order and retries; as a last resort it saves a
  // metadata-only snapshot (or clears the key) so the app stays fully usable.
  // This fixes "exceeded quota" aborting sendMessage/handleWebSearch mid-flight.
  function persistJSON(key, obj, pruners) {
    let attempt = 0;
    while (true) {
      try {
        localStorage.setItem(key, JSON.stringify(obj));
        return true;
      } catch (e) {
        if (attempt < pruners.length) {
          try { pruners[attempt](); } catch (pe) { /* ignore prune error */ }
          attempt++;
          continue;
        }
        try {
          if (Array.isArray(obj)) {
            const lite = obj.map(c => ({ id: c.id, title: c.title, createdAt: c.createdAt, projectDir: c.projectDir, proProjectDir: c.proProjectDir, email: c.email, emailEnabled: c.emailEnabled, messages: [], proMessages: [] }));
            localStorage.setItem(key, JSON.stringify(lite));
            console.warn('[storage] Quota exceeded — persisted chat metadata only for', key);
          } else {
            localStorage.removeItem(key);
            try { localStorage.setItem(key, '{}'); } catch (e3) { /* ignore */ }
          }
        } catch (e2) {
          try { localStorage.removeItem(key); } catch (e3) { /* ignore */ }
          console.warn('[storage] Could not persist', key, '— cleared to recover.');
        }
        return false;
      }
    }
  }

  function saveSettings() { persistJSON('fahad-settings', state.settings, []); }

  // ============================================
  // Chat Management
  // ============================================
  async function createNewChat() {
    const chatId = Date.now().toString();
    const projectDir = `normal_project_${chatId}`;
    const proProjectDir = `pro_project_${chatId}`;

    const c = { id: chatId, title: 'New Chat', messages: [], proMessages: [], createdAt: new Date().toISOString(), projectDir, proProjectDir, email: '', emailEnabled: false };
    state.chats.unshift(c); saveChats(); renderChatHistory(); loadChat(c.id); if (els.messageInput) els.messageInput.focus();
    // Email delivery can be configured from Settings or the Email button — we no
    // longer pop up the email modal on every new chat (it made "New Chat" appear
    // to do nothing).

    // Create normal project on server in background
    fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name: `Normal Project ${chatId.slice(-4)}`, projectId: chatId + '_normal', dir: projectDir, chatId }),
    }).catch(e => console.error('Normal project creation error:', e));

    // Create pro project on server in background
    fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name: `Pro Project ${chatId.slice(-4)}`, projectId: chatId + '_pro', dir: proProjectDir, chatId }),
    }).catch(e => console.error('Pro project creation error:', e));
  }

  function loadChat(id) {
    state.activeChatId = id;
    const c = state.chats.find(x => x.id === id); if (!c) return;
    $$('.chat-item').forEach(el => el.classList.remove('active'));
    const a = $(`.chat-item[data-id="${id}"]`); if (a) a.classList.add('active');
    if (c.messages.length === 0) { if (els.welcomeScreen) els.welcomeScreen.classList.remove('hidden'); if (els.chatMessages) els.chatMessages.classList.add('hidden'); }
    else { if (els.welcomeScreen) els.welcomeScreen.classList.add('hidden'); if (els.chatMessages) els.chatMessages.classList.remove('hidden'); renderMessages(c.messages); }

    // Per-chat Pro mode history isolation: each chat keeps its own proMessages
    // so switching chats never leaks one project's conversation into another.
    if (!Array.isArray(c.proMessages)) c.proMessages = [];
    state.proChatMessages = c.proMessages;
    renderProMessages(state.proChatMessages);

    // If chat has a linked project, update currentDir depending on mode
    const isPro = (state.mode === 'pro' || state.mode === 'auto');
    state.currentDir = isPro ? (c.proProjectDir || `pro_project_${id}`) : (c.projectDir || `normal_project_${id}`);
    
    // Only load files if in pro mode
    if (state.mode === 'pro') {
      loadFiles(state.currentDir);
    }

    // Load email config and sync to UI
    loadEmailConfig(id);
    syncEmailSettingsToUI();
  }

  // Render pro mode chat history into the UI
  function renderProMessages(msgs) {
    if (!els.proChatMessages) return;
    els.proChatMessages.innerHTML = '';
    (msgs || []).forEach((m, index) => appendProMessage(m.role, m.content, index));
  }

  // Persist active chat's proMessages back to localStorage
  function persistProMessages() {
    const chat = state.chats.find(c => c.id === state.activeChatId);
    if (!chat) return;
    chat.proMessages = state.proChatMessages;
    saveChats();
  }

  function deleteChat(id) {
    const chat = state.chats.find(x => x.id === id);
    if (chat) {
      // Always delete project directories when chat is deleted
      if (chat.projectDir) {
        fetch('/api/files', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: chat.projectDir, reason: 'Chat deleted by user' }) }).catch(() => {});
      }
      if (chat.proProjectDir) {
        fetch('/api/files', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: chat.proProjectDir, reason: 'Chat deleted by user' }) }).catch(() => {});
      }
    }
    state.chats = state.chats.filter(x => x.id !== id); saveChats(); renderChatHistory();
    if (state.activeChatId === id) { if (state.chats.length > 0) loadChat(state.chats[0].id); else { state.activeChatId = null; if (els.welcomeScreen) els.welcomeScreen.classList.remove('hidden'); if (els.chatMessages) els.chatMessages.classList.add('hidden'); } }
  }
  function clearAllChats() { 
    if (!confirm('Delete all?')) return; 
    if (state.settings.dontSaveChat) {
      state.chats.forEach(chat => {
        if (chat.projectDir) {
          fetch('/api/files', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: chat.projectDir, reason: 'Clear all in non-saving mode' }) }).catch(() => {});
        }
        if (chat.proProjectDir) {
          fetch('/api/files', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: chat.proProjectDir, reason: 'Clear all in non-saving mode' }) }).catch(() => {});
        }
      });
    }
    state.chats = []; state.activeChatId = null; saveChats(); renderChatHistory(); if (els.welcomeScreen) els.welcomeScreen.classList.remove('hidden'); if (els.chatMessages) els.chatMessages.classList.add('hidden');
  }
  function saveChats() {
    persistJSON('fahad-chats', state.chats, [
      () => pruneChats(20, 60, false),
      () => pruneChats(10, 30, true),
      () => pruneChats(5, 15, true),
    ]);
    if (typeof autoSaveSession === 'function') { try { autoSaveSession(); } catch (e) { /* ignore */ } }
    scheduleServerSave();
  }

  // Debounced full-save of all chats to the SERVER (disk) — the authoritative
  // store that survives refresh even when localStorage hits its quota and prunes.
  let _serverSaveTimer = null;
  function scheduleServerSave() {
    if (state._serverLoaded === false) return; // don't push stale local data over the server during startup
    clearTimeout(_serverSaveTimer);
    _serverSaveTimer = setTimeout(() => {
      try { fetch('/api/chats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chats: state.chats }) }).catch(() => {}); } catch (e) { /* ignore */ }
    }, 1500);
  }

  // Load chats from the server (authoritative). MERGE BY RICHNESS: for each chat
  // id keep whichever copy (local or server) has more/longer messages, so a
  // stale or quota-pruned save can NEVER clobber a richer version — in either
  // direction. This is what made "everything disappear on refresh".
  async function loadChatsFromServer() {
    try {
      const r = await fetch('/api/chats');
      if (!r.ok) { state._serverLoaded = true; return; }
      const d = await r.json();
      const serverChats = Array.isArray(d.chats) ? d.chats : [];
      const richness = c => {
        if (!c) return 0;
        const msgs = (c.messages || []).concat(c.proMessages || []);
        return msgs.length + msgs.reduce((s, m) => s + (m && m.content ? String(m.content).length : 0), 0) / 1000;
      };
      const map = new Map();
      for (const c of state.chats) map.set(String(c.id), c);
      for (const sc of serverChats) {
        const id = String(sc.id);
        const local = map.get(id);
        if (!local || richness(sc) > richness(local)) map.set(id, sc);
      }
      if (map.size > 0 || serverChats.length > 0) {
        state.chats = Array.from(map.values());
        persistJSON('fahad-chats', state.chats, [() => pruneChats(20, 60, false)]); // refresh local cache
        renderChatHistory();
        if (state.chats.length > 0 && !state.chats.find(c => String(c.id) === String(state.activeChatId))) {
          loadChat(state.chats[0].id);
        }
      }
    } catch (e) { /* fall back to localStorage */ }
    state._serverLoaded = true;
  }

  function renderChatHistory() {
    els.chatHistory.innerHTML = '';
    state.chats.forEach(c => {
      const d = document.createElement('div');
      d.className = `chat-item ${c.id === state.activeChatId ? 'active' : ''}`; d.dataset.id = c.id;
      const projectLabel = c.projectDir ? `<span class="chat-project-badge"><i class="fas fa-folder"></i> ${esc(c.projectDir.split('_').pop())}</span>` : '';
      const runningBadge = (state.agentChatId === c.id) ? `<span class="chat-running-badge" title="Background agent running"><i class="fas fa-spinner fa-spin"></i></span>` : '';
      d.innerHTML = `<div class="chat-item-icon"><i class="fas fa-comment-dots"></i></div><div class="chat-item-text"><div class="chat-item-title">${esc(c.title)} ${runningBadge}</div><div class="chat-item-meta">${projectLabel}<span class="chat-item-time">${fmtTime(c.createdAt)}</span></div></div><button class="chat-item-delete" title="Delete"><i class="fas fa-trash"></i></button>`;
      d.addEventListener('click', e => { if (e.target.closest('.chat-item-delete')) { e.stopPropagation(); deleteChat(c.id); return; } loadChat(c.id); });
      els.chatHistory.appendChild(d);
    });
  }
  function filterChats() { const q = els.searchChats.value.toLowerCase(); $$('.chat-item').forEach(el => { el.style.display = el.querySelector('.chat-item-title').textContent.toLowerCase().includes(q) ? '' : 'none'; }); }

  // ============================================
  // Email Configuration & Delivery
  // ============================================
  function openEmailModal(chatId) {
    if (!els.emailModal) return;
    const chat = state.chats.find(c => c.id === chatId);
    if (chat) {
      els.emailInput.value = chat.email || '';
      els.emailEnabledToggle.checked = chat.emailEnabled || false;
    }
    els.emailModal.classList.remove('hidden');
    els.emailModal.dataset.chatId = chatId;
  }

  async function saveEmailConfig() {
    const chatId = els.emailModal?.dataset.chatId;
    if (!chatId) return;
    const email = els.emailInput?.value?.trim() || '';
    const enabled = els.emailEnabledToggle?.checked || false;

    const chat = state.chats.find(c => c.id === chatId);
    if (chat) {
      chat.email = email;
      chat.emailEnabled = enabled;
      saveChats();
    }

    try {
      await fetch('/api/email/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, email, enabled }),
      });
    } catch (e) { console.error('Email config save error:', e); }

    els.emailStatus.textContent = 'Settings saved';
    els.emailStatus.className = 'api-status success';
    setTimeout(() => { if (els.emailModal) els.emailModal.classList.add('hidden'); els.emailStatus.textContent = ''; }, 1200);
  }

  async function loadEmailConfig(chatId) {
    try {
      const r = await fetch(`/api/email/config?chatId=${encodeURIComponent(chatId)}`);
      const d = await r.json();
      if (d.success && d.config) {
        const chat = state.chats.find(c => c.id === chatId);
        if (chat) {
          chat.email = d.config.email || chat.email || '';
          chat.emailEnabled = d.config.enabled !== undefined ? d.config.enabled : chat.emailEnabled || false;
          saveChats();
        }
      }
    } catch (e) { console.error('Email config load error:', e); }
  }

  // Ask the server to write run_local.bat / .sh / .py inside the current
  // workspace project. AI never executes them - the user runs them locally.
  async function generateLocalRunScripts() {
    try {
      const r = await fetch('/api/scripts/generate-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir: state.currentDir || '', port: 8080 })
      });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`);
      const filesTxt = (d.files || []).join(', ');
      addTerminalLine(`✓ Local run scripts created (${d.kind}) in "${d.dir}": ${filesTxt}`, 'success');
      addTerminalLine(`Run run_local.bat on Windows or run_local.sh on Linux/Mac.`, 'output');
      if (typeof loadFiles === 'function') loadFiles(state.currentDir);
    } catch (e) {
      addTerminalLine('✗ Generate local scripts: ' + e.message, 'error');
    }
  }

  function openSendProjectModal() {
    if (!els.sendProjectModal) return;
    const chat = state.chats.find(c => c.id === state.activeChatId);
    els.sendProjectEmailInput.value = chat?.email || '';
    els.sendProjectMessage.value = '';
    els.sendProjectStatus.textContent = '';
    els.sendProjectModal.classList.remove('hidden');
  }

  async function sendProjectViaEmail() {
    const email = els.sendProjectEmailInput?.value?.trim();
    if (!email) { els.sendProjectStatus.textContent = 'Please enter an email address'; els.sendProjectStatus.className = 'api-status error'; return; }

    els.sendProjectStatus.textContent = 'Creating ZIP and sending email...';
    els.sendProjectStatus.className = 'api-status';

    const chat = state.chats.find(c => c.id === state.activeChatId);
    const projectDir = chat?.projectDir || `project_${state.activeChatId}`;

    try {
      const r = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: state.activeChatId, projectDir, customMessage: els.sendProjectMessage?.value || '' }),
      });
      const d = await r.json();
      if (d.success) {
        els.sendProjectStatus.textContent = `Project sent to ${d.to}`;
        els.sendProjectStatus.className = 'api-status success';
        setTimeout(() => { if (els.sendProjectModal) els.sendProjectModal.classList.add('hidden'); els.sendProjectStatus.textContent = ''; }, 2000);
      } else {
        els.sendProjectStatus.textContent = `Failed: ${d.error || 'Unknown error'}`;
        els.sendProjectStatus.className = 'api-status error';
      }
    } catch (e) {
      els.sendProjectStatus.textContent = `Failed: ${e.message}`;
      els.sendProjectStatus.className = 'api-status error';
    }
  }

  async function saveEmailSettings() {
    const email = els.settingsEmailInput?.value?.trim() || '';
    const enabled = els.settingsEmailEnabled?.checked || false;

    const chat = state.chats.find(c => c.id === state.activeChatId);
    if (chat) {
      chat.email = email;
      chat.emailEnabled = enabled;
      saveChats();
    }

    try {
      await fetch('/api/email/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: state.activeChatId, email, enabled }),
      });
    } catch (e) { console.error('Email settings save error:', e); }

    const status = els.settingsModal?.querySelector('#apiStatus');
    if (status) {
      status.textContent = 'Email settings saved';
      status.className = 'api-status success';
      setTimeout(() => { status.textContent = ''; }, 2000);
    }
  }

  function syncEmailSettingsToUI() {
    const chat = state.chats.find(c => c.id === state.activeChatId);
    if (els.settingsEmailInput) els.settingsEmailInput.value = chat?.email || '';
    if (els.settingsEmailEnabled) els.settingsEmailEnabled.checked = chat?.emailEnabled || false;
  }

  // ============================================
  // Message Rendering
  // ============================================
  function renderMessages(msgs) { if (!els.chatMessages) return; els.chatMessages.innerHTML = ''; msgs.forEach((m, index) => appendMessage(m.role, m.content, m.thinking, index)); scrollBottom(els.chatMessages); postRenderExtras(); }

  function appendMessage(role, content, thinking, index) {
    const d = document.createElement('div'); d.className = `message ${role}`;
    const icon = role === 'user' ? 'fa-user' : role === 'search' ? 'fa-search' : 'fa-robot';
    const avatarHtml = (role === 'user') 
      ? "<div class=\"message-avatar\"><i class=\"fas " + icon + "\"></i></div>" 
      : "<div class=\"message-avatar\"><img src=\"fahadide.png\" class=\"avatar-img\"></div>";
    const deleteBtn = typeof index === 'number' 
      ? `<button class="msg-delete-btn" onclick="deleteMessage(${index}, 'normal')" title="Delete message"><i class="fas fa-trash-alt"></i></button>` 
      : '';
    // Clean tool markers from assistant messages to hide raw tool text
    const cleanContent = role === 'user' ? content : cleanToolMarkers(content);
    const rendered = role === 'user' ? esc(cleanContent) : processCodeBlocks(cleanContent);
    let thtml = '';
    if (thinking) thtml = `<div class="thinking-block"><div class="thinking-header" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('show')"><i class="fas fa-chevron-right"></i><i class="fas fa-brain"></i> Thinking</div><div class="thinking-content">${safeMarkdown(thinking)}</div></div>`;
    // TTS button for assistant messages
    const ttsBtn = (role === 'assistant') ? `<button class="tts-btn" title="Read aloud" onclick="speakText(this)"><i class="fas fa-volume-up"></i></button>` : '';
    d.innerHTML = `${deleteBtn}${avatarHtml}<div class="message-content">${thtml}${rendered}${ttsBtn}</div>`;
    if (els.chatMessages) els.chatMessages.appendChild(d);
    addCodeListeners(d);
    if (els.chatMessages) scrollBottom(els.chatMessages);
    return d;
  }

  // Post-render extras: Mermaid, KaTeX, etc.
  function postRenderExtras() {
    // Mermaid diagrams
    if (typeof mermaid !== 'undefined') {
      try { mermaid.run({ querySelector: '.mermaid' }); } catch (e) { /* ignore mermaid errors */ }
    }
    // KaTeX math
    if (typeof renderMathInElement !== 'undefined') {
      try {
        renderMathInElement(els.chatMessages, {
          delimiters: [
            {left: '$$', right: '$$', display: true},
            {left: '$', right: '$', display: false},
            {left: '\\(', right: '\\)', display: false},
            {left: '\\[', right: '\\]', display: true}
          ],
          throwOnError: false
        });
      } catch (e) { /* ignore katex errors */ }
    }
  }

  function createStreamMsg(container) {
    if (!container) return document.createElement('div');
    const d = document.createElement('div'); d.className = 'message assistant';
    d.innerHTML = `<div class="message-avatar"><img src="fahadide.png" class="avatar-img"></div><div class="message-content cursor-blink"><div class="typing-indicator"><div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div></div></div>`;
    container.appendChild(d); scrollBottom(container);
    return d.querySelector('.message-content');
  }

  function processCodeBlocks(content) {
    // Replace fenced code blocks with safe placeholders so AI text between
    // blocks is sanitized through marked+DOMPurify and cannot inject markup.
    const blocks = [];
    const placeholder = (i) => `\u0000CODEBLOCK_${i}\u0000`;
    const stripped = String(content == null ? '' : content).replace(/```(\w*)\n([\s\S]*?)```/g, (m, lang, code) => {
      const l = (lang || 'text').replace(/[^a-zA-Z0-9_-]/g, '');
      // Mermaid diagram block (rendered as SVG, not code)
      if (l.toLowerCase() === 'mermaid') {
        const html = `<div class="mermaid-wrapper"><div class="code-block-header"><span>mermaid</span><div class="code-block-actions"><button class="code-block-btn mermaid-copy-btn" title="Copy"><i class="fas fa-copy"></i></button></div></div><div class="mermaid">${esc(code.trim())}</div></div>`;
        blocks.push(html);
        return placeholder(blocks.length - 1);
      }
      const isRunnable = ['html', 'htm', 'xml', 'svg', 'css', 'js', 'javascript', 'python', 'php', 'json', 'sql'].includes(l.toLowerCase());
      const ec = esc(code.trim());
      const runBtn = isRunnable ? `<button class="code-block-btn run-btn" title="Save & Run"><i class="fas fa-play"></i> Run</button>` : '';
      const saveBtn = `<button class="code-block-btn save-btn" title="Save File"><i class="fas fa-save"></i> Save</button>`;
      const html = `<div class="code-block-header"><span>${esc(l)}</span><div class="code-block-actions">${runBtn}${saveBtn}<button class="code-block-btn copy-btn" title="Copy"><i class="fas fa-copy"></i></button></div></div><pre><code class="language-${esc(l)}">${ec}</code></pre>`;
      blocks.push(html);
      return placeholder(blocks.length - 1);
    });
    // Split by placeholders BEFORE safeMarkdown to avoid DOMPurify stripping them
    const parts = stripped.split(/\u0000CODEBLOCK_(\d+)\u0000/);
    let rendered = '';
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        // Text part - sanitize through marked+DOMPurify
        rendered += safeMarkdown(parts[i]);
      } else {
        // Code block placeholder - insert raw HTML (already escaped)
        rendered += blocks[Number(parts[i])] || '';
      }
    }
    return rendered;
  }

  function addCodeListeners(el) {
    el.querySelectorAll('.code-block-btn.run-btn').forEach(b => b.addEventListener('click', () => {
      const c = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      showCodePreview(c);
    }));
    el.querySelectorAll('.code-block-btn.save-btn').forEach(b => b.addEventListener('click', async () => {
      const code = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      const lang = b.closest('.code-block-header').querySelector('span').textContent;
      const ext = { html: '.html', htm: '.html', css: '.css', js: '.js', javascript: '.js', python: '.py', php: '.php', json: '.json', sql: '.sql' }[lang.toLowerCase()] || '.txt';
      const fname = getCodeBlockFileName(b, code, ext);
      await saveFileOnly(fname, code, lang);
    }));
    el.querySelectorAll('.code-block-btn.copy-btn').forEach(b => b.addEventListener('click', () => {
      const c = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      navigator.clipboard.writeText(c).then(() => { b.innerHTML = '<i class="fas fa-check"></i>'; setTimeout(() => { b.innerHTML = '<i class="fas fa-copy"></i>'; }, 2000); });
    }));
  }

  // ============================================
  // Code Preview
  // ============================================
  function togglePreview() { state.previewVisible = !state.previewVisible; if (els.codePreview) els.codePreview.classList.toggle('hidden', !state.previewVisible); if (els.previewToggle) els.previewToggle.classList.toggle('active', state.previewVisible); }
  function showCodePreview(code) {
    state.currentCode = code;
    if (els.codeContent) els.codeContent.textContent = code;
    if (els.codeView) els.codeView.setAttribute('data-code', code);
    if (els.previewFrame) els.previewFrame.src = URL.createObjectURL(new Blob([code], { type: 'text/html' }));
    if (!state.previewVisible) { state.previewVisible = true; if (els.codePreview) els.codePreview.classList.remove('hidden'); if (els.previewToggle) els.previewToggle.classList.add('active'); }
    if (els.previewTabs && els.previewTabs.length) { els.previewTabs.forEach(t => t.classList.remove('active')); els.previewTabs[0].classList.add('active'); }
    if (els.previewFrame) els.previewFrame.classList.remove('hidden'); if (els.codeView) els.codeView.classList.add('hidden');
  }
  function refreshPreview() { if (state.currentCode && els.previewFrame) els.previewFrame.src = URL.createObjectURL(new Blob([state.currentCode], { type: 'text/html' })); }
  function openPreviewInNewTab() { if (state.currentCode) window.open(URL.createObjectURL(new Blob([state.currentCode], { type: 'text/html' })), '_blank'); }
  function copyCurrentCode() { if (state.currentCode) navigator.clipboard.writeText(state.currentCode); }
  function downloadCurrentCode() { if (state.currentCode) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([state.currentCode], { type: 'text/html' })); a.download = 'fahad-code.html'; a.click(); } }

  // ============================================
  // Stream Processing
  // ============================================
  async function processStream(response, streamEl) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let full = '', thinking = '', buffer = '';
    while (true) {
      let readResult;
      let inactivityTimer;
      try {
        // Inactivity watchdog: if the stream sends no bytes for 120s, treat it
        // as stalled so the caller can recover instead of hanging forever.
        readResult = await Promise.race([
          reader.read(),
          new Promise((_, reject) => { inactivityTimer = setTimeout(() => reject(new Error('STREAM_STALLED')), 120000); })
        ]);
      } catch (e) {
        clearTimeout(inactivityTimer);
        try { reader.cancel(); } catch (ce) { }
        throw e;
      }
      clearTimeout(inactivityTimer);
      const { done, value } = readResult; if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim(); if (!t || !t.startsWith('data: ')) continue;
        const d = t.slice(6); if (d === '[DONE]') break;
        try {
          const j = JSON.parse(d);
          if (j.type === 'cleanup_notification') { showToast(j.message, 'info'); addTerminalLine(j.message, 'success'); continue; }
          const th = j.choices?.[0]?.delta?.reasoning_content || j.choices?.[0]?.delta?.thinking;
          if (th) thinking += th;
          const ct = j.choices?.[0]?.delta?.content;
          if (ct) full += ct;
          let html = '';
          if (thinking) html += `<div class="thinking-block"><div class="thinking-header open" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('show')"><i class="fas fa-chevron-right"></i><i class="fas fa-brain"></i> Thinking...</div><div class="thinking-content show">${safeMarkdown(thinking)}</div></div>`;
          if (full) html += processCodeBlocks(cleanToolMarkers(full));
          else if (!thinking) html = '<div class="typing-indicator"><div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div></div>';
          streamEl.innerHTML = html;
          scrollBottom(streamEl.closest('.chat-messages') || streamEl.closest('.pro-chat-messages'));
        } catch (e) { }
      }
    }
    return { full, thinking };
  }

  // ============================================
  // Chat Send
  // ============================================
  async function sendMessage(custom) {
    const text = custom || (els.messageInput ? els.messageInput.value.trim() : '');
    if (!text || state.isStreaming) return;
    // If search mode is on, use web search instead
    if (state.searchMode && !custom) {
      els.urlInput.value = text;
      state.searchMode = false;
      if (els.chatSearchToggle) els.chatSearchToggle.classList.remove('active');
      if (els.messageInput) els.messageInput.placeholder = 'Ask fahad IDE anything...';
      if (els.messageInput) els.messageInput.value = '';
      handleWebSearch();
      return;
    }
    try { if (!state.activeChatId) await createNewChat(); } catch (e) { /* quota/other — chat is in memory, keep going */ }
    let chat = state.chats.find(c => c.id === state.activeChatId);
    if (!chat) {
      try { await createNewChat(); } catch (e) { /* ignore */ }
      chat = state.chats.find(c => c.id === state.activeChatId);
    }
    if (!chat) return;
    if (chat.messages.length === 0) { chat.title = text.substring(0, 50); renderChatHistory(); }
    chat.messages.push({ role: 'user', content: text }); saveChats();
    if (els.welcomeScreen) els.welcomeScreen.classList.add('hidden'); if (els.chatMessages) els.chatMessages.classList.remove('hidden');
    appendMessage('user', text);
    if (!custom && els.messageInput) { els.messageInput.value = ''; autoResize(els.messageInput); }
    state.isStreaming = true; if (els.sendBtn) els.sendBtn.disabled = true;
    let el = null;
    try {
      el = createStreamMsg(els.chatMessages);
      // Detect if user explicitly requests TASK.md inclusion
      const includeTaskMd = /task\.md|taskmd|task md|attach\s*(?:task\.?md|md)/i.test(text);
      const maxAttempts = 4;
      let attempt = 0;
      let succeeded = false;
      while (attempt < maxAttempts && !succeeded) {
        attempt++;
        let r;
        try {
          r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: chat.messages, currentUrl: state.currentUrl, includeProjectContext: includeTaskMd, settings: { temperature: state.settings.temperature, maxTokens: state.settings.maxTokens, thinkingEffort: state.settings.thinkingMode, apiKey: state.settings.apiKey || '', baseUrl: state.settings.baseUrl || '', modelName: state.settings.modelName || '' } }) });
        } catch (fetchErr) {
          el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(fetchErr.message || 'Network error')}<br><small>Check API settings (⚙️)</small></p>`;
          break;
        }
        if (!r.ok) {
          const e = await r.json().catch(() => ({}));
          if (r.status === 429 || (e.error && e.error.includes('already in progress'))) {
            // Keep the user's message visible — do NOT pop/reload. Retry shortly.
            if (attempt < maxAttempts) {
              showToast(`A request is in progress, retrying automatically (${attempt}/${maxAttempts - 1})...`, 'info');
              await new Promise(rs => setTimeout(rs, 2500 * attempt));
              continue;
            }
            showToast('A request is already in progress. Please wait and try again.', 'warning');
            el.innerHTML = `<p style="color:var(--warning)">⏳ ${esc('A request is currently in progress. The server will respond when ready — you can try again in a moment.')}</p>`;
            break;
          }
          el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(e.error || `HTTP ${r.status}`)}<br><small>Check API settings (⚙️)</small></p>`;
          break;
        }
        try {
          const { full, thinking } = await processStream(r, el);
          if (full) { chat.messages.push({ role: 'assistant', content: full, thinking }); saveChats(); el.innerHTML = processCodeBlocks(cleanToolMarkers(full)); addCodeListeners(el); postRenderExtras(); await autoSaveNormalChatAssets(chat, full); }
          succeeded = true;
        } catch (streamErr) {
          const stalled = streamErr && streamErr.message === 'STREAM_STALLED';
          el.innerHTML = stalled
            ? `<p style="color:var(--error)">⏳ ${esc('Response timed out (no data received). Check your connection and try again.')}</p>`
            : `<p style="color:var(--error)">⚠️ ${esc(streamErr.message)}<br><small>Check API settings (⚙️)</small></p>`;
          break;
        }
      }
    } catch (error) {
      if (el) el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(error.message)}<br><small>Check API settings (⚙️)</small></p>`;
      else appendMessage('assistant', `⚠️ ${error.message}`);
    } finally {
      if (el) el.classList.remove('cursor-blink');
      state.isStreaming = false; if (els.sendBtn) els.sendBtn.disabled = false; if (els.messageInput) els.messageInput.focus();
    }
  }

  // ============================================
  // Web Search
  // ============================================
  async function handleWebSearch() {
    const q = els.urlInput.value.trim(); if (!q || state.isStreaming) return;
    try { if (!state.activeChatId) await createNewChat(); } catch (e) { /* ignore */ }
    let chat = state.chats.find(c => c.id === state.activeChatId);
    if (!chat) {
      try { await createNewChat(); } catch (e) { /* ignore */ }
      chat = state.chats.find(c => c.id === state.activeChatId);
    }
    if (!chat) return;
    if (chat.messages.length === 0) { chat.title = `🔍 ${q.substring(0, 45)}`; renderChatHistory(); }
    chat.messages.push({ role: 'user', content: `🔍 ${q}` }); saveChats();
    if (els.welcomeScreen) els.welcomeScreen.classList.add('hidden'); if (els.chatMessages) els.chatMessages.classList.remove('hidden');
    appendMessage('user', `🔍 ${q}`); if (els.urlInput) els.urlInput.value = '';
    state.isStreaming = true; if (els.sendBtn) els.sendBtn.disabled = true;
    let el = null;
    try {
      el = createStreamMsg(els.chatMessages);
      const r = await fetch('/api/websearch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, settings: { maxTokens: state.settings.maxTokens, thinkingEffort: state.settings.thinkingMode, apiKey: state.settings.apiKey || '', baseUrl: state.settings.baseUrl || '', modelName: state.settings.modelName || '' } }) });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || `HTTP ${r.status}`); }
      const { full } = await processStream(r, el);
      if (full) { chat.messages.push({ role: 'search', content: full }); saveChats(); el.innerHTML = processCodeBlocks(full); addCodeListeners(el); }
    } catch (error) {
      if (el) el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(error.message)}</p>`;
      else appendMessage('assistant', `⚠️ ${error.message}`);
    } finally {
      if (el) el.classList.remove('cursor-blink');
      state.isStreaming = false; if (els.sendBtn) els.sendBtn.disabled = false;
    }
  }

  // ============================================
  // URL Handler
  // ============================================
  function handleUrlGo() {
    const v = els.urlInput.value.trim(); if (!v) return;
    if (/^(https?:\/\/)?([\w-]+\.)+[\w-]+/.test(v)) { state.currentUrl = v.startsWith('http') ? v : `https://${v}`; els.messageInput.value = `Analyze: ${state.currentUrl}`; }
    else els.messageInput.value = v;
    sendMessage(); els.urlInput.value = '';
  }

  // ============================================
  // TODO List
  // ============================================
  async function loadTodoList() {
    try { const r = await fetch('/api/todo', { headers: { 'x-project-dir': state.currentDir || '' } }); const d = await r.json(); state.todoList = d.items || []; renderTodoList(); } catch (e) { }
  }
  async function addTodo(input) {
    const text = input.value.trim(); if (!text) return;
    try { const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'add', item: text }) }); const d = await r.json(); state.todoList = d.items; input.value = ''; renderTodoList(); } catch (e) { }
  }
  async function toggleTodoItem(idx) {
    try { const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'toggle', index: idx }) }); const d = await r.json(); state.todoList = d.items; renderTodoList(); } catch (e) { }
  }
  async function deleteTodoItem(idx) {
    try { const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'delete', index: idx }) }); const d = await r.json(); state.todoList = d.items; renderTodoList(); } catch (e) { }
  }
  async function deleteTodoItemById(key) {
    try { const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'deleteById', key }) }); const d = await r.json(); if (d.items) { state.todoList = d.items; renderTodoList(); } } catch (e) { console.error('deleteTodoItemById error:', e); }
  }
  async function clearTodo() {
    try { const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'clear' }) }); const d = await r.json(); state.todoList = d.items; renderTodoList(); } catch (e) { }
  }
  function renderTodoList() {
    if (!state.todoDeleting) state.todoDeleting = new Set();
    [els.todoList, els.todoModalList].forEach(container => {
      if (!container) return;
      container.innerHTML = '';
      state.todoList.forEach((item, i) => {
        const d = document.createElement('div'); d.className = 'todo-item';
        // Auto-delete completed items after a brief fade-out (1.5s)
        const itemKey = item.createdAt || (item.text + ':' + i);
        if (item.done && !state.todoDeleting.has(itemKey)) {
          state.todoDeleting.add(itemKey);
          d.classList.add('todo-completing');
          setTimeout(() => {
            const currentIdx = state.todoList.findIndex(t => (t.createdAt || t.text) === itemKey);
            if (currentIdx !== -1 && state.todoList[currentIdx] && state.todoList[currentIdx].done) {
              deleteTodoItemById(itemKey).finally(() => state.todoDeleting.delete(itemKey));
            } else {
              state.todoDeleting.delete(itemKey);
            }
          }, 1500);
        } else if (item.done) {
          // Already queued for deletion — keep showing the fade-out
          d.classList.add('todo-completing');
        }
        d.innerHTML = `<div class="todo-checkbox ${item.done ? 'checked' : ''}"></div><span class="todo-text ${item.done ? 'done' : ''}">${esc(item.text)}</span><button class="todo-delete"><i class="fas fa-times"></i></button>`;
        const cb = d.querySelector('.todo-checkbox');
        if (cb) cb.addEventListener('click', () => toggleTodoItem(i));
        const del = d.querySelector('.todo-delete');
        if (del) del.addEventListener('click', () => deleteTodoItem(i));
        container.appendChild(d);
      });
    });
  }

  // ============================================
  // File System (Pro Mode)
  // ============================================
  async function loadFiles(dir) {
    state.currentDir = dir;
    try {
      const r = await fetch(`/api/files?path=${encodeURIComponent(dir)}`); const d = await r.json();
      state.projectFiles = (d.files || []).filter(f => !f.isDirectory);
      renderFileExplorer(d.files, dir);
    } catch (e) { console.error('Load files error:', e); }
  }

  function renderFileExplorer(files, currentPath) {
    els.fileExplorer.innerHTML = '';
    // Parent directory button
    if (currentPath) {
      const parent = currentPath.split('/').slice(0, -1).join('/');
      const pd = document.createElement('div'); pd.className = 'file-item';
      pd.innerHTML = '<i class="fas fa-arrow-up"></i><span class="file-item-name">..</span>';
      pd.addEventListener('click', () => loadFiles(parent));
      els.fileExplorer.appendChild(pd);
    }
    files.forEach(f => {
      const d = document.createElement('div'); d.className = 'file-item';
      const icon = f.isDirectory ? 'fa-folder' : getFileIcon(f.name);
      d.innerHTML = `<i class="fas ${icon}"></i><span class="file-item-name">${esc(f.name)}</span><button class="file-item-delete"><i class="fas fa-times"></i></button>`;
      d.addEventListener('click', (e) => {
        if (e.target.closest('.file-item-delete')) { e.stopPropagation(); deleteFile(f.path); return; }
        if (f.isDirectory) loadFiles(f.path);
        else openFile(f.path, f.name);
      });
      els.fileExplorer.appendChild(d);
    });
  }

  function getFileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    const map = { html: 'fa-html5', htm: 'fa-html5', css: 'fa-css3-alt', js: 'fa-js', json: 'fa-code', py: 'fa-python', md: 'fa-markdown', txt: 'fa-file-alt', png: 'fa-file-image', jpg: 'fa-file-image', svg: 'fa-file-code' };
    return map[ext] || 'fa-file-code';
  }

  function getLanguage(name) {
    const ext = name.split('.').pop().toLowerCase();
    const map = { html: 'html', htm: 'html', css: 'css', js: 'javascript', json: 'json', py: 'python', md: 'markdown', txt: 'text' };
    return map[ext] || 'text';
  }

  async function openFile(filePath, fileName) {
    // Check if already open
    const existIdx = state.openFiles.findIndex(f => f.path === filePath);
    if (existIdx >= 0) { setActiveTab(existIdx); return; }
    try {
      const r = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`); const d = await r.json();
      state.openFiles.push({ path: filePath, name: fileName, content: d.content, modified: false, language: getLanguage(fileName) });
      setActiveTab(state.openFiles.length - 1);
      renderTabs();
    } catch (e) { console.error('Open file error:', e); }
  }

  function setActiveTab(idx) {
    state.activeFileIndex = idx;
    const f = state.openFiles[idx];
    els.codeEditor.value = f.content;
    els.editorFileInfo.textContent = `${f.path} (${f.language})`;
    renderTabs();
    updateLineNumbers();
  }

  function updateLineNumbers() {
    if (!els.editorLineNumbers || !els.codeEditor) return;
    const lines = els.codeEditor.value.split('\n').length;
    els.editorLineNumbers.innerHTML = Array.from({ length: lines }, (_, i) => `<span>${i + 1}</span>`).join('');
  }

  function renderTabs() {
    els.editorTabList.innerHTML = '';
    state.openFiles.forEach((f, i) => {
      const d = document.createElement('div'); d.className = `editor-tab ${i === state.activeFileIndex ? 'active' : ''}`;
      const mod = f.modified ? ' •' : '';
      d.innerHTML = `<span>${esc(f.name)}${mod}</span><span class="editor-tab-close"><i class="fas fa-times"></i></span>`;
      d.addEventListener('click', (e) => { if (e.target.closest('.editor-tab-close')) { closeTab(i); return; } setActiveTab(i); });
      els.editorTabList.appendChild(d);
    });
  }

  function closeTab(idx) {
    state.openFiles.splice(idx, 1);
    if (state.activeFileIndex >= state.openFiles.length) state.activeFileIndex = state.openFiles.length - 1;
    if (state.activeFileIndex >= 0) setActiveTab(state.activeFileIndex);
    else { els.codeEditor.value = ''; els.editorFileInfo.textContent = ''; }
    renderTabs();
  }

  function markTabModified(idx) {
    if (state.openFiles[idx]) { state.openFiles[idx].modified = true; renderTabs(); }
  }

  async function saveCurrentFile() {
    if (state.activeFileIndex < 0) return;
    const f = state.openFiles[state.activeFileIndex];
    try {
      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: f.path, content: f.content }) });
      f.modified = false; renderTabs();
      addTerminalLine('✓ Saved: ' + f.path, 'success');
    } catch (e) { addTerminalLine('✗ Error saving: ' + e.message, 'error'); }
  }

  async function formatCurrentCode() {
    if (state.activeFileIndex < 0) return;
    const f = state.openFiles[state.activeFileIndex];
    try {
      const r = await fetch('/api/format', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: f.content, language: f.language }) });
      const d = await r.json();
      if (d.success) { f.content = d.formatted; els.codeEditor.value = d.formatted; f.modified = true; renderTabs(); addTerminalLine('✓ Code formatted', 'success'); }
    } catch (e) { addTerminalLine('✗ Format error: ' + e.message, 'error'); }
  }

  function runCurrentCode() {
    if (state.activeFileIndex < 0) return;
    const f = state.openFiles[state.activeFileIndex];
    if (['html', 'htm', 'xml', 'svg'].includes(f.language)) {
      els.proPreviewFrame.src = URL.createObjectURL(new Blob([f.content], { type: 'text/html' }));
      addTerminalLine('✓ Running: ' + f.name, 'success');
    } else {
      // Send to terminal
      const cmd = f.language === 'python' ? `python "${f.name}"` : f.language === 'javascript' ? `node "${f.name}"` : `cat "${f.name}"`;
      executeTerminalCommand(cmd);
    }
  }

  async function createNewFile() {
    const name = prompt('File name (e.g., index.html):');
    if (!name) return;
    const filePath = state.currentDir ? `${state.currentDir}/${name}` : name;
    try {
      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content: '' }) });
      loadFiles(state.currentDir);
      openFile(filePath, name);
    } catch (e) { console.error(e); }
  }

  async function createNewFolder() {
    const name = prompt('Folder name:');
    if (!name) return;
    const dirPath = state.currentDir ? `${state.currentDir}/${name}` : name;
    try {
      await fetch('/api/files/mkdir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: dirPath }) });
      loadFiles(state.currentDir);
    } catch (e) { console.error(e); }
  }

  async function deleteFile(filePath) {
    const reason = prompt(`Delete ${filePath}\nReason (optional):`, '');
    if (reason === null) return;
    try {
      const r = await fetch('/api/files', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, reason: reason.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Delete failed');
      const idx = state.openFiles.findIndex(f => f.path === filePath);
      if (idx >= 0) closeTab(idx);
      loadFiles(state.currentDir);
      const reasonTxt = reason.trim() ? ` — ${reason.trim()}` : '';
      addTerminalLine(`🗑 Deleted ${filePath}${reasonTxt} (Undo available)`, 'output');
    } catch (e) {
      addTerminalLine(`✗ Delete error: ${e.message}`, 'error');
    }
  }

  async function undoLastDeletion() {
    try {
      const lr = await fetch('/api/files/deleted');
      const ld = await lr.json();
      const entries = ld.entries || [];
      if (entries.length === 0) { addTerminalLine('No deletion history.', 'output'); return; }
      const latest = entries[0];
      if (!confirm(`Undo deletion of ${latest.path}?`)) return;
      const r = await fetch('/api/files/undo-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timestamp: latest.timestamp }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Restore failed');
      loadFiles(state.currentDir);
      addTerminalLine(`↩ Restored ${latest.path}`, 'success');
    } catch (e) {
      addTerminalLine(`✗ Undo error: ${e.message}`, 'error');
    }
  }

  async function showVersionsForActiveFile() {
    if (state.activeFileIndex < 0) {
      addTerminalLine('⚠ No file open. Open a file first.', 'error');
      return;
    }
    const f = state.openFiles[state.activeFileIndex];
    try {
      const r = await fetch(`/api/files/versions?path=${encodeURIComponent(f.path)}`);
      const d = await r.json();
      const versions = d.versions || [];
      if (versions.length === 0) {
        addTerminalLine(`No previous versions for ${f.path}`, 'output');
        return;
      }
      openVersionsModal(f, versions);
    } catch (e) {
      addTerminalLine(`✗ Versions error: ${e.message}`, 'error');
    }
  }

  function openVersionsModal(file, versions) {
    let modal = document.getElementById('versionsModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'versionsModal';
      modal.className = 'modal';
      modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content" style="max-width:560px">
          <div class="modal-header">
            <h3><i class="fas fa-history"></i> <span id="versionsModalTitle"></span></h3>
            <button class="modal-close" id="closeVersionsModal">&times;</button>
          </div>
          <div class="modal-body" id="versionsModalBody"></div>
        </div>`;
      document.body.appendChild(modal);
      modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
      modal.querySelector('#closeVersionsModal').addEventListener('click', () => modal.classList.add('hidden'));
    }
    modal.querySelector('#versionsModalTitle').textContent = `Versions: ${file.name}`;
    const body = modal.querySelector('#versionsModalBody');
    body.innerHTML = '';
    versions.forEach(v => {
      const row = document.createElement('div');
      row.className = 'version-row';
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:8px;border-bottom:1px solid var(--border)';
      const label = v.filename.replace('.bak', '').replace(/-/g, (m, i) => i === 13 || i === 16 ? ':' : m);
      row.innerHTML = `<span style="font-family:monospace;font-size:12px">${esc(label)}</span>
        <button class="btn btn-sm" data-vp="${esc(v.path)}"><i class="fas fa-undo"></i> Restore</button>`;
      row.querySelector('button').addEventListener('click', async () => {
        if (!confirm('Restoring this version will save the current as backup, then replace it. Continue?')) return;
        try {
          const r = await fetch('/api/files/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filePath: file.path, versionPath: v.path }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'Restore failed');
          file.content = d.content;
          file.modified = false;
          if (state.openFiles[state.activeFileIndex] === file) {
            els.codeEditor.value = d.content;
          }
          renderTabs();
          modal.classList.add('hidden');
          addTerminalLine(`↩ Restored ${file.path} from ${label}`, 'success');
        } catch (e) {
          addTerminalLine(`✗ Restore error: ${e.message}`, 'error');
        }
      });
      body.appendChild(row);
    });
    modal.classList.remove('hidden');
  }

  // ============================================
  // Terminal
  // ============================================
  async function executeTerminalCommand(cmd) {
    if (!cmd.trim()) return;
    addTerminalLine(`$ ${cmd}`, 'command');

    // Get selected shell type
    const shellType = els.shellSelector ? els.shellSelector.value : 'auto';

    // Update prompt icon based on shell
    updateTerminalPrompt(shellType);

    try {
      const r = await fetch('/api/terminal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd, cwd: state.currentDir, shell_type: shellType === 'auto' ? undefined : shellType })
      });
      const d = await r.json();

      // Display classification info
      if (d.classification && d.classification.primaryCategory) {
        const cat = d.classification.primaryCategory;
        updateTerminalCategory(cat.nameEn, cat.nameAr, d.shell);
      }

      addTerminalLine(d.output || 'No output', d.success ? 'output' : 'error');
    } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
  }

  function updateTerminalPrompt(shellType) {
    const prompts = { cmd: 'C:\\>', powershell: 'PS>', bash: '$', wsl: '~$', auto: '$' };
    if (els.terminalPromptIcon) {
      els.terminalPromptIcon.textContent = prompts[shellType] || '$';
    }
  }

  function updateTerminalCategory(nameEn, nameAr, shell) {
    if (els.terminalCategory) {
      els.terminalCategory.textContent = nameAr || nameEn || '';
      els.terminalCategory.title = `${nameEn} | ${nameAr} | Shell: ${shell || 'cmd'}`;
      els.terminalCategory.style.display = nameEn ? '' : 'none';
    }
  }

  // ============================================
  // Parallel Agents Dashboard
  // ============================================
  const AGENT_MAP = { 0: 'Orchestrator', 1: 'Frontend', 2: 'Backend', 3: 'Database', 4: 'API', 5: 'Security', 6: 'Testing', 7: 'DevOps' };
  const AGENT_EMOJI = { 0: '🧠', 1: '🎨', 2: '⚙️', 3: '🗄️', 4: '🔌', 5: '🔐', 6: '🧪', 7: '🔄' };
  let parallelStartTime = 0;
  let parallelTimer = null;
  let parallelTotalTasks = 0;
  let parallelCompletedTasks = 0;

  function showDashboard() {
    if (els.parallelDashboard) {
      els.parallelDashboard.classList.remove('hidden');
      resetDashboard();
    }
  }

  function hideDashboard() {
    if (els.parallelDashboard) {
      els.parallelDashboard.classList.add('hidden');
    }
    clearInterval(parallelTimer);
  }

  function resetDashboard() {
    parallelStartTime = Date.now();
    parallelTotalTasks = 0;
    parallelCompletedTasks = 0;
    clearInterval(parallelTimer);
    parallelTimer = setInterval(updateDashboardTimer, 1000);

    // Reset all agent cards
    for (let i = 0; i < 8; i++) {
      const card = document.querySelector(`.agent-card[data-agent-id="${i}"]`);
      if (card) {
        card.className = 'agent-card';
        const task = document.getElementById(`agentTask${i}`);
        if (task) task.textContent = 'Waiting...';
        const dot = card.querySelector('.agent-status-dot');
        if (dot) dot.className = 'agent-status-dot idle';
        const bar = document.getElementById(`agentBar${i}`);
        if (bar) bar.style.width = '0%';
      }
    }

    // Reset stats
    if (els.parallelStatus) { els.parallelStatus.textContent = 'Preparing...'; els.parallelStatus.className = 'parallel-status-badge'; }
    if (els.parallelTasksCompleted) els.parallelTasksCompleted.textContent = '✅ 0/0';
    if (els.parallelElapsed) els.parallelElapsed.textContent = '⏱️ 0s';
    if (els.parallelBatch) els.parallelBatch.textContent = '📦 Batch 0/0';
    if (els.parallelProgressFill) els.parallelProgressFill.style.width = '0%';
    if (els.parallelFilesList) els.parallelFilesList.innerHTML = '';
  }

  function updateDashboardTimer() {
    if (els.parallelElapsed && parallelStartTime) {
      const elapsed = Math.round((Date.now() - parallelStartTime) / 1000);
      els.parallelElapsed.textContent = `⏱️ ${elapsed}s`;
    }
  }

  function setAgentStatus(agentId, status, taskDesc) {
    const card = document.querySelector(`.agent-card[data-agent-id="${agentId}"]`);
    if (!card) return;

    card.className = `agent-card ${status}`;
    const dot = card.querySelector('.agent-status-dot');
    if (dot) dot.className = `agent-status-dot ${status}`;

    const task = document.getElementById(`agentTask${agentId}`);
    if (task && taskDesc) task.textContent = taskDesc;

    const bar = document.getElementById(`agentBar${agentId}`);
    if (bar) {
      if (status === 'running') {
        bar.style.width = '60%';
      } else if (status === 'completed') {
        bar.style.width = '100%';
      } else if (status === 'failed') {
        bar.style.width = '100%';
      }
    }
  }

  function updateDashboardStats(completed, total, batch) {
    parallelTotalTasks = total || parallelTotalTasks;
    parallelCompletedTasks = completed || parallelCompletedTasks;
    if (els.parallelTasksCompleted) els.parallelTasksCompleted.textContent = `✅ ${parallelCompletedTasks}/${parallelTotalTasks}`;
    if (els.parallelProgressFill && parallelTotalTasks > 0) {
      els.parallelProgressFill.style.width = `${Math.round((parallelCompletedTasks / parallelTotalTasks) * 100)}%`;
    }
    if (batch && els.parallelBatch) els.parallelBatch.textContent = `📦 Batch ${batch}`;
  }

  function setDashboardStatus(text, type) {
    if (els.parallelStatus) {
      els.parallelStatus.textContent = text;
      els.parallelStatus.className = `parallel-status-badge ${type || ''}`;
    }
  }

  function addDashboardFile(agentId, filename) {
    if (els.parallelFilesList) {
      const emoji = AGENT_EMOJI[agentId] || '📄';
      const name = AGENT_MAP[agentId] || 'Agent';
      const item = document.createElement('div');
      item.className = 'file-item';
      item.innerHTML = `<span class="file-agent">${emoji} ${name}</span> <span class="file-name">📄 ${filename}</span>`;
      els.parallelFilesList.appendChild(item);
      els.parallelFilesList.scrollTop = els.parallelFilesList.scrollHeight;
    }
  }

  // Pulse the cleanup button to draw user attention after a conversation
  function pulseCleanupBtn() {
    if (els.cleanupBtn) {
      els.cleanupBtn.classList.add('pulse');
      setTimeout(() => { if (els.cleanupBtn) els.cleanupBtn.classList.remove('pulse'); }, 5000);
    }
  }

  // Toast notification for critical events (port conflicts, errors)
  function showToast(message, type = 'info', duration = 5000) {
    const toast = document.createElement('div');
    toast.className = `fahad-toast toast-${type}`;
    toast.innerHTML = `<span>${message}</span><button onclick="this.parentElement.remove()">&times;</button>`;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, duration);
  }

  function addTerminalLine(text, type) {
    const d = document.createElement('div');
    d.style.color = type === 'error' ? 'var(--error)' : type === 'success' ? 'var(--success)' : type === 'command' ? 'var(--accent-light)' : 'var(--text-secondary)';
    d.style.marginBottom = '4px';
    d.textContent = text;
    els.terminalOutput.appendChild(d);
    els.terminalOutput.scrollTop = els.terminalOutput.scrollHeight;
  }

  // ============================================
  // Pro Mode Chat
  // ============================================
  async function sendProMessage(custom) {
    const text = custom || els.proMessageInput.value.trim();
    if (!text || state.isProStreaming || state.agentRunning) return;

    // Build context with workspace info. Pro mode now feeds the model:
    //   1. recursive project tree (depth 3, paths only)
    //   2. content of EVERY open editor tab (with path)
    //   3. last N pro-chat messages so the AI remembers the conversation
    //   4. TODO list
    let context = text;
    context += `\n\nWorkspace directory: ${state.currentDir || '(root)'}`;

    // Recursive tree
    try {
      const tRes = await fetch(`/api/files/tree?path=${encodeURIComponent(state.currentDir)}&maxDepth=3`);
      const tData = await tRes.json();
      if (tData.entries && tData.entries.length > 0) {
        const lines = tData.entries.map(e => `${e.isDirectory ? '[DIR] ' : '      '}${e.path}${e.isDirectory ? '' : ` (${e.size}b)`}`);
        context += `\n\nProject tree (max depth 3):\n${lines.join('\n')}`;
      }
    } catch (e) { }

    // Open editor files (all, not just active)
    if (state.openFiles && state.openFiles.length > 0) {
      const parts = [];
      for (let i = 0; i < state.openFiles.length; i++) {
        const f = state.openFiles[i];
        const tag = i === state.activeFileIndex ? ' (ACTIVE)' : '';
        parts.push(`File: ${f.path}${tag}\n\`\`\`${f.language || ''}\n${f.content}\n\`\`\``);
      }
      context += `\n\nOpen files:\n${parts.join('\n\n')}`;
    }

    // TODO
    if (state.todoList.length > 0) {
      context += `\n\nCurrent TODO list:\n${state.todoList.map((t, i) => `${i}. [${t.done ? 'DONE' : 'TODO'}] ${t.text}`).join('\n')}`;
    }

    state.proChatMessages.push({ role: 'user', content: text });
    persistProMessages();
    appendProMessage('user', text);
    if (!custom) { els.proMessageInput.value = ''; autoResize(els.proMessageInput); }

    // If Agent Mode is on, use the agent loop API
    if (state.agentMode) {
      await runAgentLoop(context);
      return;
    }

    // Normal mode \u2014 send recent chat history so the AI sees what was discussed
    state.isProStreaming = true; els.proSendBtn.disabled = true;
    const el = createStreamMsg(els.proChatMessages);

    // last 10 messages BEFORE the current one (already pushed above), with the
    // current user turn replaced by the enriched `context`
    const history = state.proChatMessages.slice(-11, -1).map(m => ({ role: m.role, content: m.content }));
    const messagesToSend = [...history, { role: 'user', content: context }];

    // Detect if user explicitly requests TASK.md inclusion (any language/form)
    const includeTaskMd = /task\.md|taskmd|task md|\u0627\u0631\u0641\u0642\s*(?:task\.?md|md|tasck)|attach\s*(?:task\.?md|md)/i.test(text);

    try {
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          messages: messagesToSend,
          includeProjectContext: includeTaskMd,
          settings: { temperature: state.settings.temperature, maxTokens: parseInt(els.proMaxTokens.value || state.settings.maxTokens), thinkingEffort: els.proThinkingMode.value || state.settings.thinkingMode, apiKey: state.settings.apiKey || '', baseUrl: state.settings.baseUrl || '', modelName: state.settings.modelName || '' }
        })
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        if (r.status === 429 || (e.error && e.error.includes('already in progress'))) {
          // Keep the user's message visible — only warn.
          showToast('A request is already in progress. Please wait and try again.', 'warning');
          el.innerHTML = `<p style="color:var(--warning)">⏳ ${esc('A request is currently in progress. Try again in a moment.')}</p>`;
        } else {
          el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(e.error || `HTTP ${r.status}`)}</p>`;
        }
      } else {
        const { full, thinking } = await processStream(r, el);
        if (full) {
          await executeAITools(full);
          await autoExtractFiles(full);
          const cleanContent = cleanToolMarkers(full);
          state.proChatMessages.push({ role: 'assistant', content: cleanContent, thinking });
          persistProMessages();
          el.innerHTML = processCodeBlocks(cleanContent);
          addProCodeListeners(el);
        }
      }
    } catch (error) { el.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(error.message)}</p>`; }
    el.classList.remove('cursor-blink');
    state.isProStreaming = false; els.proSendBtn.disabled = false; els.proMessageInput.focus();
    pulseCleanupBtn();
  }

  // ============================================
  // Agent Loop (Autonomous multi-turn)
  // ============================================
  async function runAgentLoop(initialContext, _resumeDepth = 0) {
    state.agentRunning = true;
    state.isProStreaming = true;
    els.proSendBtn.disabled = true;
    els.agentStatusBar.classList.remove('hidden');
    els.agentStatus.style.color = '';
    els.agentStatus.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Agent Working...';

    // Capture the ORIGINATING chat so the agent keeps writing to ITS conversation
    // even if the user switches to another chat mid-run. The run continues (data +
    // persistence) in the background; progress is saved every turn and shown when
    // the user returns to this chat. DOM updates only happen while this chat is
    // still the active one (otherwise they'd render into the wrong chat's view).
    const runChatId = state.activeChatId;
    const runChat = state.chats.find(c => c.id === runChatId);
    const runMsgs = (runChat && Array.isArray(runChat.proMessages)) ? runChat.proMessages : (state.proChatMessages || []);
    if (runChat) runChat.proMessages = runMsgs;
    const persistRun = () => { if (runChat) { runChat.proMessages = runMsgs; saveChats(); } };
    const isRunActive = () => state.activeChatId === runChatId;
    state.agentChatId = runChatId; renderChatHistory();

    // Track run outcome for smart auto-resume and guaranteed UI reset.
    let agentCompleted = false;   // set on [TASK_COMPLETE]
    let stalled = false;          // set if the stream sends nothing for 90s
    let userStopped = false;      // set when the user clicks Stop

    if (state.backgroundMode) {
      await runBackgroundAgent(initialContext);
      return;
    }

    const abortController = new AbortController();
    state.agentAbort = () => { userStopped = true; abortController.abort(); };

    let currentEl = isRunActive() ? createStreamMsg(els.proChatMessages) : null;
    let fullContent = '';
    let turnCount = 0;

    try {
      // Detect if user explicitly requests TASK.md context in agent mode
      const includeTaskMd = /task\.md|taskmd|task md|\u0627\u0631\u0641\u0642\s*(?:task\.?md|md|tasck)|attach\s*(?:task\.?md|md)/i.test(initialContext);
      let r = null;
      let agentAttempts = 0;
      const agentMaxAttempts = 3;
      while (agentAttempts < agentMaxAttempts) {
        agentAttempts++;
        r = await fetch('/api/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortController.signal,
          body: JSON.stringify({
            messages: [{ role: 'user', content: initialContext }],
            maxTurns: 100,
            autoApprove: state.autoApprove,
            includeProjectContext: includeTaskMd,
            keepHistory: !state.settings.dontSaveChat,
            settings: {
              temperature: state.settings.temperature,
              maxTokens: parseInt(els.proMaxTokens.value || state.settings.maxTokens),
              thinkingEffort: els.proThinkingMode.value || state.settings.thinkingMode,
              apiKey: state.settings.apiKey || '',
              baseUrl: state.settings.baseUrl || '',
              modelName: state.settings.modelName || '',
            },
          }),
        });
        if (r.ok) break;
        const e = await r.json().catch(() => ({}));
        if ((r.status === 429 || (e.error && e.error.includes('already in progress'))) && agentAttempts < agentMaxAttempts) {
          // Keep the user's message; the workspace lock is held by another run. Retry shortly.
          showToast(`A request is in progress, retrying (${agentAttempts}/${agentMaxAttempts - 1})...`, 'info');
          await new Promise(rs => setTimeout(rs, 3000 * agentAttempts));
          continue;
        }
        throw new Error(e.error || `HTTP ${r.status}`);
      }

      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6);
          if (data === '[DONE]') break;

          try {
            const json = JSON.parse(data);

            if (json.type === 'turn') {
              turnCount = json.turn;
              els.agentTurns.textContent = `Turn ${json.turn}/${json.maxTurns}`;
              // Start new message for each turn
              if (json.turn > 1) {
                if (currentEl) currentEl.classList.remove('cursor-blink');
                // Execute tools from previous turn
                if (fullContent) {
                  await executeAITools(fullContent);
                  await autoExtractFiles(fullContent);
                  const clean = cleanToolMarkers(fullContent);
                  if (currentEl) { currentEl.innerHTML = processCodeBlocks(clean); addProCodeListeners(currentEl); }
                  runMsgs.push({ role: 'assistant', content: clean });
                  persistRun();
                }
                fullContent = '';
                currentEl = isRunActive() ? createStreamMsg(els.proChatMessages) : null;
                if (currentEl) {
                  const turnBadge = document.createElement('div');
                  turnBadge.className = 'agent-turn-badge-container';
                  turnBadge.innerHTML = `<span class="agent-turn-indicator">Turn ${json.turn}</span><span class="agent-turn-tag" id="turn-tag-${json.turn}"></span>`;
                  els.proChatMessages.appendChild(turnBadge);
                }
              }
            } else if (json.type === 'turn_tag') {
              // Auto-tagging: show turn classification badge
              const tagEl = document.getElementById(`turn-tag-${json.turn}`);
              if (tagEl) {
                tagEl.textContent = json.tag;
                tagEl.className = `agent-turn-tag tag-${json.tag.toLowerCase()}`;
              }
              addTerminalLine(`🏷️ Turn ${json.turn} classified: [${json.tag}]`, 'info');
            } else if (json.type === 'extend') {
              // Dynamic turn extension: server auto-extended the limit
              els.agentTurns.textContent = `Turn ${json.turn}/${json.maxTurns}`;
              addTerminalLine(`🔄 ${json.message}`, 'info');
            } else if (json.type === 'content') {
              fullContent += json.content;
              if (currentEl) { currentEl.innerHTML = processCodeBlocks(fullContent); scrollBottom(els.proChatMessages); }
            } else if (json.type === 'tool_result') {
              if (json.tool === 'terminal') {
                addTerminalLine(`🤖 Agent: $ ${json.command}`, 'command');
                addTerminalLine(json.output, json.success ? 'output' : 'error');
              } else if (json.tool === 'memory') {
                addTerminalLine(`🧠 Memory: ${json.key} = ${json.value}`, 'success');
              } else if (json.tool === 'read_file') {
                addTerminalLine(`📖 Read: ${json.path} (${json.lines} lines)`, 'output');
              } else if (json.tool === 'port_blocked') {
                addTerminalLine(`⚠️ PORT BLOCKED: ${json.reason}`, 'error');
                showToast(`⚠️ Port conflict! ${json.reason} (Error: ${json.errorId || 'N/A'})`, 'error');
              } else if (json.tool === 'port_switched') {
                addTerminalLine(`🔄 Port switched: ${json.switchedTo.join(', ')}`, 'success');
                showToast(`🔄 Port auto-switched: ${json.switchedTo.join(', ')}`, 'success');
              }
              // Refresh file explorer
              loadFiles(state.currentDir);
            } else if (json.type === 'complete') {
              agentCompleted = true;
              els.agentStatus.innerHTML = '<i class="fas fa-check-circle"></i> Task Complete!';
              els.agentStatus.style.color = 'var(--success)';
              addTerminalLine('✅ Agent: Task completed!', 'success');
            } else if (json.type === 'approval_needed') {
              els.agentStatus.innerHTML = '<i class="fas fa-pause-circle"></i> Approval Needed';
              els.agentStatus.style.color = 'var(--warning)';
              addTerminalLine('⏸ Agent: Waiting for approval. Click Auto to approve all, or continue the conversation.', 'output');
            } else if (json.type === 'error') {
              addTerminalLine(`⚠️ Agent Warning: ${json.error}${json.errorId ? ` [ID:${json.errorId}]` : ''}`, 'warning');
              // Don't stop — agent may continue on next turn
            } else if (json.type === 'cleanup_notification') {
              showToast(json.message, 'info');
              addTerminalLine(json.message, 'success');
            } else if (json.type === 'done') {
              agentCompleted = agentCompleted || !!json.completed;
              if (!json.completed) {
                els.agentStatus.innerHTML = '<i class="fas fa-info-circle"></i> Agent paused';
                addTerminalLine(`ℹ️ Agent: Stopped after ${json.totalTurns} turns. Send another message to continue.`, 'output');
              }
            }
          } catch (e) { }
        }
      }

      // Final render of last turn
      if (currentEl) currentEl.classList.remove('cursor-blink');
      if (fullContent) {
        await executeAITools(fullContent);
        await autoExtractFiles(fullContent);
        const clean = cleanToolMarkers(fullContent);
        if (currentEl) { currentEl.innerHTML = processCodeBlocks(clean); addProCodeListeners(currentEl); }
        runMsgs.push({ role: 'assistant', content: clean });
        persistRun();
      }

    } catch (error) {
      if (error && error.name === 'AbortError') {
        addTerminalLine(userStopped ? '⏹ Agent stopped by user' : '⏹ Agent stopped', 'output');
      } else if (!error || error.message !== 'BLOCKED') {
        if (currentEl && error) currentEl.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(error.message)}</p>`;
      }
    } finally {
      // GUARANTEED reset: the status bar + Stop button ALWAYS hide when a run ends
      // (completed, errored, aborted, or recovered from a stall) so the UI never
      // looks stuck on "working" forever.
      if (currentEl) currentEl.classList.remove('cursor-blink');
      state.agentRunning = false;
      state.isProStreaming = false;
      els.proSendBtn.disabled = false;
      els.agentStatusBar.classList.add('hidden');
      els.agentStatus.style.color = '';
      els.agentAbort = null;
      state.agentChatId = null; renderChatHistory();
      if (isRunActive()) els.proMessageInput.focus();
      pulseCleanupBtn();
      loadTodoList();
    }

    // Auto-update TASK.md with agent session summary
    await updateTaskMdAfterAgent(turnCount, fullContent);

    // Smart auto-resume: if the project was NOT finished (ran out of turns /
    // paused / recovered from a stall) and the user did NOT manually stop,
    // re-prompt to continue from where it stopped — bounded so it can't loop.
    const MAX_RESUME = 15; // Increased from 5 to ensure ALL TODO items get completed
    if (!agentCompleted && !userStopped && _resumeDepth < MAX_RESUME) {
      // Check if there are still incomplete TODOs
      const hasIncompleteTodos = state.todoList.some(t => !t.done);
      const resumeIndicator = hasIncompleteTodos 
        ? `Auto-continue — ${state.todoList.filter(t => !t.done).length} TODOs remaining`
        : `Project not yet complete — auto-continue`;
      addTerminalLine(`${esc(resumeIndicator + ' (' + (_resumeDepth + 1) + '/' + MAX_RESUME + ')')}`, 'info');
      // Reload fresh TODO list from server for accurate status
      let freshTodoList = state.todoList;
      try {
        const todoRes = await fetch('/api/todo', { headers: { 'x-project-dir': state.currentDir || '' } });
        const todoData = await todoRes.json();
        freshTodoList = todoData.items || state.todoList;
        state.todoList = freshTodoList;
        renderTodoList();
      } catch (e) { /* use local copy */ }
      
      const todoStatus = freshTodoList.length > 0 
        ? `\n\n📋 CURRENT TODO STATUS (CHECK AND COMPLETE ALL REMAINING ITEMS):\n${freshTodoList.map((t, i) => `${i}. [${t.done ? 'DONE ✓' : 'TODO ⬜'}] ${t.text}`).join('\n')}\n`
        : '';
      
      const resumePrompt = `Continue and FINISH the project from exactly where you stopped — do NOT redo completed parts.${todoStatus}
MANDATORY RULES:
1. Review the TODO list above — every item marked "TODO ⬜" MUST be completed NOW
2. After completing each TODO item, mark it done: [TODO:toggle] N [/TODO]  
3. If the project needs a database, ensure the config file exists with placeholder values (YOUR_DB_NAME, YOUR_DB_PASSWORD) so it runs even without real credentials
4. Start the server and VERIFY it works: NO redirect loops, NO blank screens, NO crashes
5. If database connection fails, create a fallback (SQLite or file-based) so the app still runs
6. Test EVERY major feature works before declaring completion
7. Only output [TASK_COMPLETE] when ALL TODOs are done AND server runs at 100%`;
      runMsgs.push({ role: 'user', content: resumePrompt });
      persistRun();
      if (isRunActive()) appendProMessage('user', resumePrompt);
      await new Promise(rs => setTimeout(rs, 700));
      return runAgentLoop(resumePrompt, _resumeDepth + 1);
    }
    if (!agentCompleted && !userStopped) {
      addTerminalLine('Auto-continue limit reached — send a message to continue manually.', 'output');
    }
  }

  async function updateTaskMdAfterAgent(turns, lastResponse) {
    try {
      const timestamp = new Date().toLocaleString('en-GB');
      const progress = `\n- Agent session: ${turns} turns completed at ${timestamp}`;
      // Append to TASK.md Completed section
      await fetch('/api/project-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ append: true, section: 'Completed', content: progress })
      });
    } catch (e) { /* silent fail */ }
  }

  // ============================================
  // Background Agent Mode
  // ============================================
  async function runBackgroundAgent(initialContext) {
    els.agentStatus.innerHTML = '<i class="fas fa-cloud fa-spin"></i> Starting Background Agent...';
    let currentEl = createStreamMsg(els.proChatMessages);

    try {
      const includeTaskMd = /task\.md|taskmd|task md|\u0627\u0631\u0641\u0642\s*(?:task\.?md|md|tasck)|attach\s*(?:task\.?md|md)/i.test(initialContext);
      const r = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: initialContext }],
          maxTurns: 100,
          autoApprove: state.autoApprove,
          includeProjectContext: includeTaskMd,
          background: true,
          keepHistory: !state.settings.dontSaveChat,
          settings: {
            temperature: state.settings.temperature,
            maxTokens: parseInt(els.proMaxTokens.value || state.settings.maxTokens),
            thinkingEffort: els.proThinkingMode.value || state.settings.thinkingMode,
            apiKey: state.settings.apiKey || '',
            baseUrl: state.settings.baseUrl || '',
            modelName: state.settings.modelName || '',
          },
        }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        if (r.status === 429 || (e.error && e.error.includes('already in progress'))) {
          showToast('A request is already in progress. Please wait.', 'warning');
          currentEl.remove();
          throw new Error('BLOCKED');
        }
        throw new Error(e.error || `HTTP ${r.status}`);
      }

      // Server sends SSE stream with X-Session-Id header — read it from headers, NOT from body
      const sessionId = r.headers.get('X-Session-Id');
      if (!sessionId) throw new Error('No session ID returned from server');

      // Close the response body since we use polling instead
      try { r.body.cancel(); } catch (e) { }

      state.bgSessionId = sessionId;
      localStorage.setItem('fahad_bg_session_id', sessionId);
      els.bgSessionId.textContent = `Session: ${sessionId}`;
      els.bgSessionId.classList.remove('hidden');

      addTerminalLine(`🌐 Background agent started: ${sessionId}`, 'success');
      showToast(`Background agent started: ${sessionId}`, 'success');

      els.agentStatus.innerHTML = '<i class="fas fa-cloud"></i> Background Agent Running';
      els.agentTurns.textContent = 'Turn 0';

      // Start polling for events
      startBackgroundPolling(sessionId);

      // Do NOT show reconnect button — it only appears when connection is lost

    } catch (error) {
      if (error.message !== 'BLOCKED') {
        currentEl.innerHTML = `<p style="color:var(--error)">⚠️ ${esc(error.message)}</p>`;
      }
      state.agentRunning = false;
      state.isProStreaming = false;
      els.proSendBtn.disabled = false;
      els.agentStatusBar.classList.add('hidden');
    }
  }

  function startBackgroundPolling(sessionId) {
    if (state.bgPollInterval) clearInterval(state.bgPollInterval);

    let lastEventCount = 0;
    let currentEl = null;
    let fullContent = '';
    let consecutiveErrors = 0;
    const MAX_ERRORS_BEFORE_RECONNECT = 5;

    state.bgPollInterval = setInterval(async () => {
      try {
        const statusRes = await fetch(`/api/agent/background/${sessionId}/status`);
        if (!statusRes.ok) {
          consecutiveErrors++;
          if (consecutiveErrors >= MAX_ERRORS_BEFORE_RECONNECT) {
            // Connection lost — show reconnect button
            clearInterval(state.bgPollInterval);
            state.bgPollInterval = null;
            els.agentStatus.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Connection lost';
            els.bgReconnectBtn.classList.remove('hidden');
            addTerminalLine('⚠️ Lost connection to background agent. Click Reconnect to resume.', 'warning');
            return;
          }
          return;
        }
        consecutiveErrors = 0; // Reset on success
        const status = await statusRes.json();

        els.agentTurns.textContent = `Turn ${status.turn || 0}`;

        if (status.status === 'completed' || status.status === 'error' || status.status === 'stopped') {
          clearInterval(state.bgPollInterval);
          state.bgPollInterval = null;
          els.agentStatus.innerHTML = status.status === 'completed'
            ? '<i class="fas fa-check-circle"></i> Background Complete!'
            : `<i class="fas fa-exclamation-circle"></i> Background ${status.status}`;
          addTerminalLine(`🌐 Background agent ${status.status}: ${sessionId}`, status.status === 'completed' ? 'success' : 'error');
          state.agentRunning = false;
          state.isProStreaming = false;
          els.proSendBtn.disabled = false;
          els.bgSessionId.classList.add('hidden');
          localStorage.removeItem('fahad_bg_session_id');
          pulseCleanupBtn();
          return;
        }

        // Fetch new events
        const eventsRes = await fetch(`/api/agent/background/${sessionId}/events?after=${lastEventCount}`);
        const eventsData = await eventsRes.json();

        if (eventsData.events && eventsData.events.length > 0) {
          for (const event of eventsData.events) {
            if (event.type === 'turn') {
              if (currentEl && fullContent) {
                await executeAITools(fullContent);
                await autoExtractFiles(fullContent);
                const clean = cleanToolMarkers(fullContent);
                currentEl.innerHTML = processCodeBlocks(clean);
                addProCodeListeners(currentEl);
                state.proChatMessages.push({ role: 'assistant', content: clean });
                persistProMessages();
              }
              fullContent = '';
              currentEl = createStreamMsg(els.proChatMessages);
              const turnBadge = document.createElement('div');
              turnBadge.className = 'agent-turn-badge-container';
              turnBadge.innerHTML = `<span class="agent-turn-indicator">Turn ${event.turn}</span><span class="agent-turn-tag" id="turn-tag-${event.turn}"></span>`;
              els.proChatMessages.appendChild(turnBadge);
            } else if (event.type === 'content') {
              fullContent += event.content;
              if (currentEl) {
                currentEl.innerHTML = processCodeBlocks(fullContent);
                scrollBottom(els.proChatMessages);
              }
            } else if (event.type === 'tool_result') {
              if (event.tool === 'terminal') {
                addTerminalLine(`🤖 Agent: $ ${event.command}`, 'command');
                addTerminalLine(event.output, event.success ? 'output' : 'error');
              } else if (event.tool === 'memory') {
                addTerminalLine(`🧠 Memory: ${event.key} = ${event.value}`, 'success');
              } else if (event.tool === 'read_file') {
                addTerminalLine(`📖 Read: ${event.path} (${event.lines} lines)`, 'output');
              } else if (event.tool === 'port_blocked') {
                addTerminalLine(`⚠️ PORT BLOCKED: ${event.reason}`, 'error');
                showToast(`⚠️ Port conflict! ${event.reason}`, 'error');
              } else if (event.tool === 'port_switched') {
                addTerminalLine(`🔄 Port switched: ${(event.switchedTo || []).join(', ')}`, 'success');
                showToast(`🔄 Port auto-switched: ${(event.switchedTo || []).join(', ')}`, 'success');
              }
              loadFiles(state.currentDir);
            } else if (event.type === 'complete') {
              els.agentStatus.innerHTML = '<i class="fas fa-check-circle"></i> Task Complete!';
              addTerminalLine('✅ Agent: Task completed!', 'success');
            } else if (event.type === 'error') {
              addTerminalLine(`⚠️ Agent Warning: ${event.error}`, 'warning');
              // Don't stop polling — agent continues in background
            } else if (event.type === 'cleanup_notification') {
              showToast(event.message, 'info');
              addTerminalLine(event.message, 'success');
            } else if (event.type === 'extend') {
              addTerminalLine(`🔄 ${event.message}`, 'info');
            }
          }
          lastEventCount = eventsData.total;
        }
      } catch (e) {
        consecutiveErrors++;
        console.error(`Background poll error (${consecutiveErrors}/${MAX_ERRORS_BEFORE_RECONNECT}):`, e);
        if (consecutiveErrors >= MAX_ERRORS_BEFORE_RECONNECT) {
          clearInterval(state.bgPollInterval);
          state.bgPollInterval = null;
          els.agentStatus.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Connection lost';
          els.bgReconnectBtn.classList.remove('hidden');
          addTerminalLine('⚠️ Lost connection to background agent. Click Reconnect to resume.', 'warning');
        }
      }
    }, 3000);
  }

  async function reconnectToBackgroundAgent(sessionId) {
    els.agentStatusBar.classList.remove('hidden');
    els.agentStatus.innerHTML = '<i class="fas fa-plug"></i> Reconnecting...';
    els.bgSessionId.textContent = `Session: ${sessionId}`;
    els.bgSessionId.classList.remove('hidden');
    els.bgReconnectBtn.classList.add('hidden'); // Hide reconnect while reconnecting
    state.bgSessionId = sessionId;
    state.agentRunning = true;

    // First, fetch all historical events via polling
    await startBackgroundPolling(sessionId);

    // Then connect to live SSE stream for real-time updates
    try {
      const r = await fetch(`/api/agent/background/${sessionId}/stream`);
      if (!r.ok) {
        addTerminalLine('⚠️ Could not reconnect to live stream. Polling only.', 'warning');
        return;
      }

      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullContent = '';
      let currentEl = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6);
          if (data === '[DONE]') break;

          try {
            const json = JSON.parse(data);
            if (json.type === 'turn') {
              if (currentEl && fullContent) {
                await executeAITools(fullContent);
                await autoExtractFiles(fullContent);
                const clean = cleanToolMarkers(fullContent);
                currentEl.innerHTML = processCodeBlocks(clean);
                addProCodeListeners(currentEl);
                state.proChatMessages.push({ role: 'assistant', content: clean });
                persistProMessages();
              }
              fullContent = '';
              currentEl = createStreamMsg(els.proChatMessages);
              const turnBadge = document.createElement('div');
              turnBadge.className = 'agent-turn-badge-container';
              turnBadge.innerHTML = `<span class="agent-turn-indicator">Turn ${json.turn}</span><span class="agent-turn-tag" id="turn-tag-${json.turn}"></span>`;
              els.proChatMessages.appendChild(turnBadge);
            } else if (json.type === 'content') {
              fullContent += json.content;
              if (currentEl) {
                currentEl.innerHTML = processCodeBlocks(fullContent);
                scrollBottom(els.proChatMessages);
              }
            } else if (json.type === 'cleanup_notification') {
              showToast(json.message, 'info');
              addTerminalLine(json.message, 'success');
            } else if (json.type === 'done') {
              if (currentEl && fullContent) {
                await executeAITools(fullContent);
                await autoExtractFiles(fullContent);
                const clean = cleanToolMarkers(fullContent);
                currentEl.innerHTML = processCodeBlocks(clean);
                addProCodeListeners(currentEl);
                state.proChatMessages.push({ role: 'assistant', content: clean });
                persistProMessages();
              }
              els.agentStatus.innerHTML = json.completed
                ? '<i class="fas fa-check-circle"></i> Task Complete!'
                : `<i class="fas fa-info-circle"></i> Agent paused`;
              state.agentRunning = false;
              state.isProStreaming = false;
              els.proSendBtn.disabled = false;
              els.bgSessionId.classList.add('hidden');
              localStorage.removeItem('fahad_bg_session_id');
              pulseCleanupBtn();
            }
          } catch (e) { }
        }
      }
    } catch (err) {
      addTerminalLine(`⚠️ Reconnect stream error: ${err.message}`, 'error');
    }
  }

  async function checkActiveBackgroundSession() {
    const sid = localStorage.getItem('fahad_bg_session_id');
    if (!sid) return;
    try {
      const r = await fetch(`/api/agent/background/${sid}/status`);
      if (!r.ok) { localStorage.removeItem('fahad_bg_session_id'); return; }
      const status = await r.json();
      if (status.status === 'running') {
        // Session is still running — auto-reconnect silently (don't just show the button)
        addTerminalLine(`🌐 Active background session found: ${sid} (Turn ${status.turn || 0}). Auto-reconnecting...`, 'info');
        reconnectToBackgroundAgent(sid);
      } else {
        localStorage.removeItem('fahad_bg_session_id');
      }
    } catch (e) {
      localStorage.removeItem('fahad_bg_session_id');
    }
  }

  function appendProMessage(role, content, index) {
    const d = document.createElement('div'); d.className = `message ${role}`;
    const icon = role === 'user' ? 'fa-user' : 'fa-robot';
    const avatarHtml = (role === 'user') 
      ? `<div class="message-avatar"><i class="fas ${icon}"></i></div>` 
      : `<div class="message-avatar"><img src="fahadide.png" class="avatar-img"></div>`;
    const deleteBtn = typeof index === 'number' 
      ? `<button class="msg-delete-btn" onclick="deleteMessage(${index}, 'pro')" title="Delete message"><i class="fas fa-trash-alt"></i></button>` 
      : '';
    const rendered = role === 'user' ? esc(content) : processCodeBlocks(content);
    d.innerHTML = `${deleteBtn}${avatarHtml}<div class="message-content">${rendered}</div>`;
    els.proChatMessages.appendChild(d);
    addProCodeListeners(d);
    scrollBottom(els.proChatMessages);
  }

  function addProCodeListeners(el) {
    // Run button: Save & Run (always overwrites, no proposal)
    el.querySelectorAll('.code-block-btn.run-btn').forEach(b => b.addEventListener('click', async () => {
      const code = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      const lang = b.closest('.code-block-header').querySelector('span').textContent;
      const ext = { html: '.html', htm: '.html', css: '.css', js: '.js', javascript: '.js', python: '.py', php: '.php', json: '.json', sql: '.sql', bash: '.sh', sh: '.sh' }[lang.toLowerCase()] || '.txt';
      const fname = getCodeBlockFileName(b, code, ext);
      await saveAndRunFile(fname, code, lang);
    }));

    // Save button: Save only (no run/preview)
    el.querySelectorAll('.code-block-btn.save-btn').forEach(b => b.addEventListener('click', async () => {
      const code = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      const lang = b.closest('.code-block-header').querySelector('span').textContent;
      const ext = { html: '.html', htm: '.html', css: '.css', js: '.js', javascript: '.js', python: '.py', php: '.php', json: '.json', sql: '.sql', bash: '.sh', sh: '.sh' }[lang.toLowerCase()] || '.txt';
      const fname = getCodeBlockFileName(b, code, ext);
      await saveFileOnly(fname, code, lang);
    }));

    el.querySelectorAll('.code-block-btn.copy-btn').forEach(b => b.addEventListener('click', () => {
      const c = b.closest('.code-block-header').nextElementSibling.querySelector('code').textContent;
      navigator.clipboard.writeText(c).then(() => { b.innerHTML = '<i class="fas fa-check"></i>'; setTimeout(() => { b.innerHTML = '<i class="fas fa-copy"></i>'; }, 2000); });
    }));
  }

  // Extract or generate stable filename for a code block button
  function getCodeBlockFileName(btn, code, ext) {
    const header = btn.closest('.code-block-header');
    const prevEl = header.previousElementSibling;
    let fname = '';
    if (prevEl && prevEl.textContent.match(/(?:file|filename|File|Filename)[:\s]+(.+\.\w+)/i)) {
      fname = prevEl.textContent.match(/(?:file|filename|File|Filename)[:\s]+(.+\.\w+)/i)[1].trim();
    }
    // Reuse stored filename if this code block was already saved
    if (!fname && btn.dataset.fileName) {
      fname = btn.dataset.fileName;
    }
    if (!fname) {
      const hash = simpleHash(code);
      fname = `generated_${hash}${ext}`;
      btn.dataset.fileName = fname;
      // Also store on the sibling Save button so both share the same filename
      const siblingSave = header.querySelector('.save-btn');
      if (siblingSave) siblingSave.dataset.fileName = fname;
    }
    return fname;
  }

  // Save file only (no run/preview)
  async function saveFileOnly(name, content, lang) {
    const filePath = state.currentDir ? `${state.currentDir}/${name}` : name;
    try {
      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content }) });
      // Update open file if already open
      const existingIdx = state.openFiles.findIndex(f => f.path === filePath);
      if (existingIdx >= 0) {
        state.openFiles[existingIdx].content = content;
        if (state.activeFileIndex === existingIdx) {
          els.codeEditor.value = content;
        }
      }
      addTerminalLine(`✓ Saved: ${name}`, 'success');
      await loadFiles(state.currentDir);
      await openFile(filePath, name);
    } catch (e) { addTerminalLine('✗ Save error: ' + e.message, 'error'); }
  }

  // Simple string hash for stable filenames
  function simpleHash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h) + str.charCodeAt(i);
      h |= 0;
    }
    return Math.abs(h).toString(36).substring(0, 8);
  }

  // Save and run file directly (always overwrites, no proposal)
  async function saveAndRunFile(name, content, lang) {
    const filePath = state.currentDir ? `${state.currentDir}/${name}` : name;

    try {
      // Always write directly - no proposal, no check for existing content
      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content }) });

      // Update open file if already open
      const existingIdx = state.openFiles.findIndex(f => f.path === filePath);
      if (existingIdx >= 0) {
        state.openFiles[existingIdx].content = content;
        if (state.activeFileIndex === existingIdx) {
          els.codeEditor.value = content;
        }
      }

      addTerminalLine(`✓ Saved: ${name}`, 'success');
      await loadFiles(state.currentDir);
      await openFile(filePath, name);

      // Run/preview based on language
      if (['html', 'htm'].includes(lang.toLowerCase())) {
        const blob = new Blob([content], { type: 'text/html' });
        els.proPreviewFrame.src = URL.createObjectURL(blob);
        addTerminalLine(`✓ Preview: ${name}`, 'success');
      } else if (lang.toLowerCase() === 'css') {
        // Refresh preview of active HTML file if CSS changed
        const htmlFile = state.openFiles.find(f => ['html', 'htm'].includes(f.language));
        if (htmlFile) {
          const r = await fetch(`/api/files/read?path=${encodeURIComponent(htmlFile.path)}`);
          const d = await r.json();
          if (d.content) {
            const blob = new Blob([d.content], { type: 'text/html' });
            els.proPreviewFrame.src = URL.createObjectURL(blob);
          }
        }
      }
    } catch (e) { addTerminalLine('✗ Error: ' + e.message, 'error'); }
  }

  async function createAndRunFile(name, content, lang) {
    const filePath = state.currentDir ? `${state.currentDir}/${name}` : name;

    // Check if file already exists
    const existingIdx = state.openFiles.findIndex(f => f.path === filePath);
    if (existingIdx >= 0) {
      const existing = state.openFiles[existingIdx];
      if (existing.content.trim() !== content.trim()) {
        // Auto-save: always save updated files directly (the user asked to improve/develop)
        // Keep history for undo
        await autoSaveFile(filePath, name, existing.content, content, lang, existingIdx);
        return;
      }
      // Same content, just run it
      if (['html', 'htm'].includes(lang.toLowerCase())) {
        const blob = new Blob([content], { type: 'text/html' });
        els.proPreviewFrame.src = URL.createObjectURL(blob);
        addTerminalLine(`✓ Preview: ${name}`, 'success');
      }
      return;
    }

    // Check if file exists on server
    try {
      const checkRes = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`);
      if (checkRes.ok) {
        const existingData = await checkRes.json();
        if (existingData.content && existingData.content.trim() !== content.trim()) {
          // Auto-save: always save updated files directly
          await autoSaveFile(filePath, name, existingData.content, content, lang, -1);
          return;
        }
      }
    } catch (e) { }

    // New file or same content - create/update directly
    try {
      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content }) });
      addTerminalLine(`✓ Created: ${name}`, 'success');
      await loadFiles(state.currentDir);
      await openFile(filePath, name);
      if (['html', 'htm'].includes(lang.toLowerCase())) {
        const blob = new Blob([content], { type: 'text/html' });
        els.proPreviewFrame.src = URL.createObjectURL(blob);
        addTerminalLine(`✓ Preview: ${name}`, 'success');
      }
    } catch (e) { addTerminalLine('✗ Error: ' + e.message, 'error'); }
  }

  // Auto-save file when auto-approve is enabled
  async function autoSaveFile(filePath, name, oldContent, newContent, lang, existingIdx) {
    try {
      // SAFETY: Prevent destroying large files with tiny replacements
      const oldLines = oldContent.split('\n').length;
      const newLines = newContent.split('\n').length;
      if (oldLines > 50 && newLines < oldLines * 0.3) {
        addTerminalLine(`⚠ BLOCKED: Refusing to replace ${oldLines}-line file with ${newLines} lines (${name}). The AI may have provided incomplete code.`, 'error');
        addTerminalLine(`💡 Tip: Ask the AI to provide the COMPLETE file, or use [PATCH] for small changes.`, 'warning');
        return;
      }

      // Save history
      if (existingIdx >= 0) {
        const f = state.openFiles[existingIdx];
        if (!f.history) f.history = [];
        f.history.push({ content: f.content, timestamp: new Date().toISOString() });
      }

      await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content: newContent }) });
      await loadFiles(state.currentDir);
      await openFile(filePath, name);
      if (['html', 'htm'].includes(lang.toLowerCase())) {
        const blob = new Blob([newContent], { type: 'text/html' });
        els.proPreviewFrame.src = URL.createObjectURL(blob);
      }
      addTerminalLine(`✓ Auto-approved & saved: ${name} (${newLines} lines)`, 'success');
    } catch (e) { addTerminalLine('✗ Auto-save error: ' + e.message, 'error'); }
  }

  // Show code change proposal with Accept/Reject
  function showCodeProposal(filePath, name, oldContent, newContent, lang) {
    const container = els.proChatMessages;
    const div = document.createElement('div');
    div.className = 'message assistant proposal-message';

    const oldLines = oldContent.split('\n').length;
    const newLines = newContent.split('\n').length;
    const addedLines = Math.max(0, newLines - oldLines);

    div.innerHTML = `
      <div class="message-avatar"><i class="fas fa-code-branch"></i></div>
      <div class="message-content proposal-content">
        <div class="proposal-header">
          <span class="proposal-title">📋 Code Change Proposal</span>
          <span class="proposal-file">${esc(name)}</span>
        </div>
        <div class="proposal-stats">
          <span>${oldLines} → ${newLines} lines</span>
          <span class="proposal-added">+${addedLines} lines</span>
        </div>
        <div class="proposal-preview">
          <div class="proposal-old">
            <div class="proposal-label">CURRENT</div>
            <pre><code>${esc(oldContent.substring(0, 500))}${oldContent.length > 500 ? '\n...' : ''}</code></pre>
          </div>
          <div class="proposal-new">
            <div class="proposal-label">PROPOSED</div>
            <pre><code>${esc(newContent.substring(0, 500))}${newContent.length > 500 ? '\n...' : ''}</code></pre>
          </div>
        </div>
        <div class="proposal-actions">
          <button class="proposal-accept"><i class="fas fa-check"></i> Accept Changes</button>
          <button class="proposal-reject"><i class="fas fa-times"></i> Reject</button>
          <button class="proposal-view"><i class="fas fa-eye"></i> View Full Code</button>
        </div>
      </div>
    `;

    container.appendChild(div);
    scrollBottom(container);

    // Event listeners
    div.querySelector('.proposal-accept').addEventListener('click', async () => {
      try {
        // Save history
        const existingIdx = state.openFiles.findIndex(f => f.path === filePath);
        if (existingIdx >= 0) {
          const f = state.openFiles[existingIdx];
          if (!f.history) f.history = [];
          f.history.push({ content: f.content, timestamp: new Date().toISOString() });
        }

        await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content: newContent }) });
        await loadFiles(state.currentDir);
        await openFile(filePath, name);
        if (['html', 'htm'].includes(lang.toLowerCase())) {
          const blob = new Blob([newContent], { type: 'text/html' });
          els.proPreviewFrame.src = URL.createObjectURL(blob);
        }
        div.querySelector('.proposal-actions').innerHTML = '<span class="proposal-status accepted"><i class="fas fa-check-circle"></i> Changes Accepted & Applied</span>';
        addTerminalLine(`✓ Applied changes to: ${name}`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    });

    div.querySelector('.proposal-reject').addEventListener('click', () => {
      div.querySelector('.proposal-actions').innerHTML = '<span class="proposal-status rejected"><i class="fas fa-times-circle"></i> Changes Rejected</span>';
      addTerminalLine(`✗ Rejected changes to: ${name}`, 'output');
    });

    div.querySelector('.proposal-view').addEventListener('click', () => {
      // Show full code in a modal-like overlay
      showFullCodeModal(name, newContent, lang);
    });
  }

  // Show full code in overlay
  function showFullCodeModal(name, content, lang) {
    const overlay = document.createElement('div');
    overlay.className = 'code-modal-overlay';
    overlay.innerHTML = `
      <div class="code-modal">
        <div class="code-modal-header">
          <span><i class="fas fa-file-code"></i> ${esc(name)} (${content.split('\n').length} lines)</span>
          <div class="code-modal-actions">
            <button class="code-modal-copy"><i class="fas fa-copy"></i> Copy</button>
            <button class="code-modal-close"><i class="fas fa-times"></i></button>
          </div>
        </div>
        <div class="code-modal-body">
          <div class="code-line-numbers" id="codeLineNumbers"></div>
          <pre class="code-modal-pre"><code class="language-${lang}">${esc(content)}</code></pre>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    // Add line numbers
    const lineNums = overlay.querySelector('#codeLineNumbers');
    const lineCount = content.split('\n').length;
    lineNums.innerHTML = Array.from({ length: lineCount }, (_, i) => `<span>${i + 1}</span>`).join('');

    overlay.querySelector('.code-modal-close').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector('.code-modal-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(content);
      overlay.querySelector('.code-modal-copy').innerHTML = '<i class="fas fa-check"></i> Copied!';
      setTimeout(() => { overlay.querySelector('.code-modal-copy').innerHTML = '<i class="fas fa-copy"></i> Copy'; }, 2000);
    });
  }

  async function autoExtractFiles(content) {
    // Auto-detect and create files from AI response.
    // Handles 3 marker placements:
    //   (A) marker BEFORE the fence:    // File: x.js \n ```js ...
    //   (B) marker as FIRST LINE INSIDE the fence: ```html\n<!-- File: x.html -->\n...
    //   (C) markdown heading/bold before fence:    ### x.py \n ```python ...
    // Also normalizes paths: strips current project dir prefix to avoid
    // duplicating it (createAndRunFile prepends state.currentDir).
    const files = [];
    const seen = new Set();

    const NAME = '([A-Za-z0-9_./\\-]+\\.[A-Za-z0-9]{1,8})';
    const FILE_KW = '(?:File|file|filename|FILE|FILENAME|filepath|path)';

    // Strip the current project dir prefix (e.g. "project_123/foo/x.py" -> "foo/x.py")
    function normalizeName(raw) {
      let n = (raw || '').trim().replace(/^[\\/]+/, '').replace(/^\.[\\/]+/, '');
      const cur = (state.currentDir || '').replace(/[\\/]+$/, '');
      if (cur) {
        const lower = n.toLowerCase();
        const curLower = cur.toLowerCase();
        if (lower === curLower) return ''; // marker IS the dir, skip
        if (lower.startsWith(curLower + '/')) n = n.slice(cur.length + 1);
      }
      // Also strip a leading "project_NNNN/" if present (defensive)
      n = n.replace(/^project_\d+\//i, '');
      return n;
    }

    // (A) Marker before fence
    const beforeFence = new RegExp(`(?:^|\\n)\\s*(?://|#|<!--|/\\*)?\\s*(?:\\*\\*)?\\s*${FILE_KW}\\s*[:\\-]\\s*(?:\`)?${NAME}(?:\`)?\\s*(?:\\*\\*)?\\s*(?:-->|\\*/)?\\s*\\n+\`\`\`(\\w+)?\\n([\\s\\S]*?)\`\`\``, 'g');
    // (C) Heading/bold/inline-code with just filename before fence
    const headingFence = new RegExp(`(?:^|\\n)\\s*(?:#{1,6}\\s+|\\*\\*|\`)\\s*${NAME}\\s*(?:\\*\\*|\`)?\\s*\\n+\`\`\`(\\w+)?\\n([\\s\\S]*?)\`\`\``, 'g');
    const matchedRanges = [];

    for (const re of [beforeFence, headingFence]) {
      let m;
      while ((m = re.exec(content)) !== null) {
        const name = normalizeName(m[1]);
        if (!name) continue;
        matchedRanges.push([m.index, m.index + m[0].length]);
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        files.push({ name, lang: m[2] || 'text', code: m[3].trim() });
      }
    }

    // (B) Marker INSIDE the fence as the first comment line.
    // Scan all fenced blocks and check their first non-empty line.
    const insideMarker = new RegExp(`^\\s*(?://|#|<!--|/\\*|--|;)?\\s*${FILE_KW}\\s*[:\\-]\\s*${NAME}\\s*(?:-->|\\*/)?\\s*$`);
    const fence = /```(\w+)?\n([\s\S]*?)```/g;
    const extMap = { html: '.html', htm: '.html', css: '.css', js: '.js', mjs: '.js', javascript: '.js', ts: '.ts', tsx: '.tsx', typescript: '.ts', python: '.py', py: '.py', php: '.php', json: '.json', sh: '.sh', bash: '.sh', sql: '.sql', xml: '.xml', yaml: '.yml', yml: '.yml', md: '.md', markdown: '.md' };
    function isInsideMatched(idx) {
      return matchedRanges.some(([a, b]) => idx >= a && idx < b);
    }

    let fm;
    const langCounts = {};
    while ((fm = fence.exec(content)) !== null) {
      if (isInsideMatched(fm.index)) continue;
      const lang = (fm[1] || '').toLowerCase();
      let code = fm[2];
      if (code.trim().length < 30) continue;

      // SMART FILTER: Skip shell/bash code blocks that look like terminal
      // commands (not real script files). These should have used [TERMINAL].
      if (lang === 'sh' || lang === 'bash' || lang === 'shell' || lang === 'cmd' || lang === 'bat' || lang === 'batch') {
        const trimmed = code.trim();
        const lines = trimmed.split('\n').filter(l => l.trim());
        // Heuristics: it's a terminal command, NOT a file, if:
        //   - Single line (or very few lines)
        //   - No shebang (#!/...)
        //   - Looks like a one-off command (python, pip, dir, node, npm, etc.)
        const looksLikeCommand = lines.length <= 3 && !trimmed.startsWith('#!') &&
          /^(python|pip|node|npm|npx|dir|del|type|where|php|git|curl|wget|cd |mkdir|rmdir|echo |start |netstat|taskkill|set |export |source |\.\/|bash |sh |cat |ls |rm |cp |mv |chmod|apt|brew|docker|docker-compose|composer|java|javac|g\+\+|gcc|make|cmake|cargo|go |rustc)\b/i.test(trimmed);
        if (looksLikeCommand) {
          // Skip this block — it's a terminal command, not a file
          addTerminalLine(`⏭ Skipped shell block (use [TERMINAL] instead): ${trimmed.substring(0, 60)}${trimmed.length > 60 ? '...' : ''}`, 'warning');
          continue;
        }
      }

      // Try to find a filename marker as the first non-empty line inside.
      const lines = code.split('\n');
      let firstIdx = 0;
      while (firstIdx < lines.length && lines[firstIdx].trim() === '') firstIdx++;
      let name = null;
      if (firstIdx < lines.length) {
        const mm = lines[firstIdx].match(insideMarker);
        if (mm) {
          name = normalizeName(mm[1]);
          if (name) {
            // strip the marker line so the saved file is clean
            lines.splice(firstIdx, 1);
            code = lines.join('\n');
          }
        }
      }

      // Smart fallback: try to match existing project files before using generic names.
      if (!name) {
        const ext = extMap[lang];
        if (!ext) continue;
        // Try to find a file with this extension in the current project directory
        const projectFiles = (state.projectFiles || []).filter(f => f.name && f.name.toLowerCase().endsWith(ext));
        if (projectFiles.length === 1) {
          // Only one file with this extension — it's almost certainly the one being updated
          name = projectFiles[0].name;
          addTerminalLine(`📎 Auto-matched: ${name} (only .${ext} file in project)`, 'info');
        } else if (projectFiles.length > 1) {
          // Multiple files with same extension — try to match by content context
          // Look for clues in the code content (function names, class names, etc.)
          let bestMatch = null;
          const codePreview = code.substring(0, 500).toLowerCase();

          // Try to match by content keywords
          for (const pf of projectFiles) {
            const baseName = pf.name.replace(ext, '').toLowerCase();
            if (codePreview.includes(baseName) || codePreview.includes(baseName.replace(/_/g, ' '))) {
              bestMatch = pf.name;
              break;
            }
          }

          if (bestMatch) {
            name = bestMatch;
            addTerminalLine(`📎 Context-matched: ${name}`, 'info');
          } else {
            // Cannot determine which file — SKIP instead of creating wrong file
            // This prevents creating index_2.php, index_3.php etc.
            addTerminalLine(`⚠ Skipped unnamed ${lang} block (${projectFiles.length} ${ext} files exist - use File: marker to specify target)`, 'warning');
            continue;
          }
        } else {
          // No files with this extension — this is a NEW file, use descriptive name
          // Extract a meaningful name from the code content
          langCounts[lang] = (langCounts[lang] || 0) + 1;
          const idx = langCounts[lang];
          // Try to derive a meaningful name from the code content
          let derivedName = '';
          const codeLC = code.substring(0, 2000).toLowerCase();
          // PHP: look for class/function/database hints
          if (lang === 'php') {
            const classM = code.match(/class\s+(\w+)/i);
            const funcM = code.match(/function\s+(\w+)/i);
            const nsM = code.match(/namespace\s+([\w\\]+)/i);
            if (classM) derivedName = classM[1].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + ext;
            else if (funcM && funcM[1] !== 'main' && funcM[1] !== 'construct') derivedName = funcM[1].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + ext;
            else if (codeLC.includes('create table') || codeLC.includes('insert into')) derivedName = idx === 1 ? 'database' + ext : 'database_' + idx + ext;
            else if (codeLC.includes('<!doctype') || codeLC.includes('<html')) derivedName = idx === 1 ? 'page' + ext : 'page_' + idx + ext;
          }
          // JS/TS: class or main function
          if (!derivedName && (lang === 'js' || lang === 'javascript' || lang === 'ts' || lang === 'typescript')) {
            const classM = code.match(/class\s+(\w+)/i);
            const expM = code.match(/export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/i);
            if (classM) derivedName = classM[1].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + ext;
            else if (expM) derivedName = expM[1].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + ext;
          }
          // Python: class or def
          if (!derivedName && (lang === 'python' || lang === 'py')) {
            const classM = code.match(/class\s+(\w+)/i);
            const defM = code.match(/^def\s+(\w+)/mi);
            if (classM) derivedName = classM[1].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + ext;
            else if (defM) derivedName = defM[1] + ext;
          }
          // HTML: title or heading
          if (!derivedName && (lang === 'html' || lang === 'htm')) {
            const titleM = code.match(/<title>([^<]+)<\/title>/i);
            const h1M = code.match(/<h1[^>]*>([^<]+)<\/h1>/i);
            if (titleM) derivedName = titleM[1].trim().replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').substring(0, 30).toLowerCase() + ext;
            else if (h1M) derivedName = h1M[1].trim().replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').substring(0, 30).toLowerCase() + ext;
          }
          // SQL: table name
          if (!derivedName && lang === 'sql') {
            const tableM = code.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/i);
            if (tableM) derivedName = tableM[1].toLowerCase() + ext;
          }
          // CSS: first selector or @import
          if (!derivedName && lang === 'css') {
            const selM = code.match(/^([.#]?[a-zA-Z][\w-]*)\s*\{/m);
            if (selM) derivedName = selM[1].replace(/[^a-zA-Z0-9_-]/g, '').substring(0, 20).toLowerCase() + ext;
          }
          // Fallback: generic but descriptive
          if (!derivedName) {
            derivedName = idx === 1 ? `generated${ext}` : `generated_${idx}${ext}`;
          }
          name = derivedName;
          addTerminalLine(`⚠ No File: marker — named "${name}" from content analysis. Use File: markers for explicit naming.`, 'warning');
        }
      }

      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      files.push({ name, lang: lang || 'text', code: code.trim() });
    }

    // (D) Function-call style (closed-tag form), e.g.:
    //   <tool_call><function=write_file><parameter=path>dir/file.php</parameter><parameter=content><?php ...</parameter>
    // Some models emit this instead of "File:" + fenced blocks. Without handling
    // it, NONE of the project files were reaching disk (the project looked empty).
    const funcRe = /<(?:function=)?(?:write_file|create_file|save_file|edit_file|update_file|write|create)\b[^>]*>\s*<parameter=(?:path|file_path|filename|name)>\s*([^\n<]+?)\s*<\/parameter>\s*<parameter=content>([\s\S]*?)<\/parameter>/gi;
    let dfm;
    while ((dfm = funcRe.exec(content)) !== null) {
      const p = normalizeName(dfm[1]);
      if (!p) continue;
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const ext = (p.match(/\.([A-Za-z0-9]{1,8})$/) || [, ''])[1].toLowerCase();
      files.push({ name: p, lang: extMap[ext] || ext || 'text', code: dfm[2].trim() });
    }

    if (files.length > 0) {
      addTerminalLine(`📁 Detected ${files.length} file(s). Creating...`, 'success');
      for (const f of files) {
        await createAndRunFile(f.name, f.code, f.lang);
      }
    }
  }

  // ============================================
  // AI Tool Execution (Terminal + TODO + PATCH)
  // ============================================
  async function executeAITools(content) {
    // Execute [PATCH] hunks BEFORE autoExtractFiles runs so the AI never
    // has to rewrite a file just to change a few lines.
    //   [PATCH] path/to/file.ext
    //   <<<<<<< OLD
    //   exact existing text
    //   =======
    //   replacement text
    //   >>>>>>> NEW
    //   [/PATCH]
    // Multiple OLD/NEW hunks per [PATCH] block are supported.
    const patchPattern = /\[PATCH\]\s*([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]{1,8})\s*\n([\s\S]*?)\[\/PATCH\]/g;
    const hunkPattern = /<{3,}\s*OLD\s*\x0a([\s\S]*?)\x0a={3,}\s*\x0a([\s\S]*?)\x0a>{3,}\s*NEW/g;
    let pm;
    while ((pm = patchPattern.exec(content)) !== null) {
      let filePath = pm[1].trim().replace(/^[`'"]|[`'"]$/g, '');
      const body = pm[2];
      const hunks = [];
      let hm;
      hunkPattern.lastIndex = 0;
      while ((hm = hunkPattern.exec(body)) !== null) {
        hunks.push({ old: hm[1], new: hm[2] });
      }
      if (hunks.length === 0) {
        addTerminalLine(`\u26a0 PATCH ${filePath}: no OLD/NEW hunks parsed`, 'error');
        continue;
      }
      // FIX: Prevent double-prefix duplication
      let fullPath;
      if (state.currentDir) {
        const curDir = state.currentDir.replace(/[\\/]+$/, '');
        if (filePath.startsWith(curDir + '/') || filePath.startsWith(curDir + '\\')) {
          fullPath = filePath.replace(/\\/g, '/');
        } else {
          fullPath = `${curDir}/${filePath}`.replace(/\/+/g, '/');
        }
      } else {
        fullPath = filePath;
      }
      addTerminalLine(`\u270f PATCH ${fullPath} (${hunks.length} hunk${hunks.length > 1 ? 's' : ''})`, 'command');
      try {
        const r = await fetch('/api/files/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: fullPath, hunks }) });
        const d = await r.json();
        if (d.success) {
          addTerminalLine(`\u2713 PATCH applied to ${fullPath}`, 'success');
          // refresh open editor tab if it matches
          const idx = state.openFiles.findIndex(f => f.path === fullPath);
          if (idx >= 0) {
            try {
              const rr = await fetch(`/api/files/read?path=${encodeURIComponent(fullPath)}`);
              const dd = await rr.json();
              if (dd.content !== undefined) {
                state.openFiles[idx].content = dd.content;
                if (idx === state.activeFileIndex) els.codeEditor.value = dd.content;
              }
            } catch (_) { }
          }
          await loadFiles(state.currentDir);
        } else {
          const fail = (d.results || []).filter(x => !x.applied).map(x => `#${x.index}: ${x.reason}`).join('; ');
          addTerminalLine(`\u2717 PATCH failed on ${fullPath}: ${fail || d.error || 'unknown'}`, 'error');
        }
      } catch (e) {
        addTerminalLine(`PATCH error: ${e.message}`, 'error');
      }
    }

    // Execute terminal commands
    const termPattern = /\[TERMINAL\]\s*([\s\S]*?)\s*\[\/TERMINAL\]/g;
    let termMatch;
    const commands = [];
    while ((termMatch = termPattern.exec(content)) !== null) {
      commands.push(termMatch[1].trim());
    }

    for (const cmd of commands) {
      addTerminalLine(`🤖 AI: $ ${cmd}`, 'command');
      try {
        const r = await fetch('/api/terminal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: cmd, cwd: state.currentDir }) });
        const d = await r.json();
        const output = d.output || 'No output';
        addTerminalLine(output, d.success ? 'output' : 'error');
      } catch (e) {
        addTerminalLine('Error: ' + e.message, 'error');
      }
    }

    // Execute TODO commands
    const todoAddPattern = /\[TODO:add\]\s*([\s\S]*?)\s*\[\/TODO\]/g;
    let todoAddMatch;
    while ((todoAddMatch = todoAddPattern.exec(content)) !== null) {
      const taskText = todoAddMatch[1].trim();
      try {
        const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'add', item: taskText }) });
        const d = await r.json();
        state.todoList = d.items;
        renderTodoList();
        addTerminalLine(`📋 TODO Added: ${taskText}`, 'success');
      } catch (e) { addTerminalLine('TODO Error: ' + e.message, 'error'); }
    }

    const todoTogglePattern = /\[TODO:toggle\]\s*(\d+)\s*\[\/TODO\]/g;
    let todoToggleMatch;
    while ((todoToggleMatch = todoTogglePattern.exec(content)) !== null) {
      const idx = parseInt(todoToggleMatch[1]);
      try {
        const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'toggle', index: idx }) });
        const d = await r.json();
        state.todoList = d.items;
        renderTodoList();
        addTerminalLine(`📋 TODO Toggled: #${idx}`, 'success');
      } catch (e) { addTerminalLine('TODO Error: ' + e.message, 'error'); }
    }

    const todoDeletePattern = /\[TODO:delete\]\s*(\d+)\s*\[\/TODO\]/g;
    let todoDeleteMatch;
    while ((todoDeleteMatch = todoDeletePattern.exec(content)) !== null) {
      const idx = parseInt(todoDeleteMatch[1]);
      try {
        const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'delete', index: idx }) });
        const d = await r.json();
        state.todoList = d.items;
        renderTodoList();
        addTerminalLine(`📋 TODO Deleted: #${idx}`, 'success');
      } catch (e) { addTerminalLine('TODO Error: ' + e.message, 'error'); }
    }

    const todoClearPattern = /\[TODO:clear\]\s*all\s*\[\/TODO\]/g;
    if (todoClearPattern.test(content)) {
      try {
        const r = await fetch('/api/todo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-project-dir': state.currentDir || '' }, body: JSON.stringify({ action: 'clear' }) });
        const d = await r.json();
        state.todoList = d.items;
        renderTodoList();
        addTerminalLine('📋 TODO Cleared', 'success');
      } catch (e) { addTerminalLine('TODO Error: ' + e.message, 'error'); }
    }

    // Auto create files with [FILE:create] pattern
    const fileCreatePattern = /\[FILE:create\]\s*([\s\S]*?)\s*\[\/FILE:create\]/g;
    let fileCreateMatch;
    while ((fileCreateMatch = fileCreatePattern.exec(content)) !== null) {
      const filePath = fileCreateMatch[1].trim();
      try {
        await fetch('/api/files/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath, content: '' }) });
        await loadFiles(state.currentDir);
        addTerminalLine(`📄 Created: ${filePath}`, 'success');
      } catch (e) { addTerminalLine('File Error: ' + e.message, 'error'); }
    }

    // Execute MOVE commands: [MOVE] source -> destination [/MOVE]
    const movePattern = /\[MOVE\]\s*([\s\S]*?)\s*\[\/MOVE\]/g;
    let moveMatch;
    while ((moveMatch = movePattern.exec(content)) !== null) {
      const moveBody = moveMatch[1].trim();
      const arrowIdx = moveBody.indexOf('->');
      if (arrowIdx > 0) {
        const source = moveBody.substring(0, arrowIdx).trim();
        const destination = moveBody.substring(arrowIdx + 2).trim();
        addTerminalLine(`📦 Moving: ${source} -> ${destination}`, 'command');
        try {
          const r = await fetch('/api/files/move', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ source, destination }),
          });
          const d = await r.json();
          if (d.success) {
            addTerminalLine(`✓ Moved: ${source} -> ${destination}`, 'success');
            await loadFiles(state.currentDir);
          } else {
            addTerminalLine(`✗ Move failed: ${d.error}`, 'error');
          }
        } catch (e) {
          addTerminalLine(`✗ Move error: ${e.message}`, 'error');
        }
      }
    }

    // Execute VALIDATE commands
    const validatePattern = /\[VALIDATE\]\s*(\w+)\s*\[\/VALIDATE\]/g;
    let validateMatch;
    while ((validateMatch = validatePattern.exec(content)) !== null) {
      const lang = validateMatch[1].trim();
      addTerminalLine(`🔍 Validating ${lang} code...`, 'command');
      try {
        // Get current file content
        let code = '';
        if (state.activeFileIndex >= 0) {
          code = state.openFiles[state.activeFileIndex].content;
        }
        const r = await fetch('/api/validate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, language: lang }) });
        const d = await r.json();
        if (d.errors && d.errors.length > 0) {
          d.errors.forEach(e => addTerminalLine(`✗ ERROR: ${e}`, 'error'));
        }
        if (d.warnings && d.warnings.length > 0) {
          d.warnings.forEach(w => addTerminalLine(`⚠ WARNING: ${w}`, 'output'));
        }
        if (d.errors.length === 0 && d.warnings.length === 0) {
          addTerminalLine(`✓ ${d.summary}`, 'success');
        }
      } catch (e) { addTerminalLine('Validate Error: ' + e.message, 'error'); }
    }

    // Execute PREVIEW commands
    const previewPattern = /\[PREVIEW\]\s*(.+?)\s*\[\/PREVIEW\]/g;
    let previewMatch;
    while ((previewMatch = previewPattern.exec(content)) !== null) {
      const filename = previewMatch[1].trim();
      addTerminalLine(`👁 Opening preview: ${filename}`, 'success');
      try {
        const r = await fetch(`/api/files/read?path=${encodeURIComponent(state.currentDir ? state.currentDir + '/' + filename : filename)}`);
        const d = await r.json();
        if (d.content) {
          const blob = new Blob([d.content], { type: 'text/html' });
          els.proPreviewFrame.src = URL.createObjectURL(blob);
        }
      } catch (e) { addTerminalLine('Preview Error: ' + e.message, 'error'); }
    }

    // Execute GENERATE_TASK commands (updates in-place)
    const genTaskPattern = /\[GENERATE_TASK\]\s*([\s\S]*?)\s*\[\/GENERATE_TASK\]/g;
    let genTaskMatch;
    while ((genTaskMatch = genTaskPattern.exec(content)) !== null) {
      const parts = genTaskMatch[1].trim().split('|').map(p => p.trim());
      const projDir = parts[0] || state.currentDir;
      const tasks = (parts[1] || '').split(',').map(t => ({ text: t.trim(), done: false }));
      addTerminalLine(`Update TASK.md: ${projDir}`, 'command');
      try {
        const r = await fetch('/api/generate-task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir, projectName: projDir, tasks }) });
        const d = await r.json();
        await loadFiles(state.currentDir);
        if (d.updated) addTerminalLine(`TASK.md updated`, 'success');
        else addTerminalLine(`TASK.md created`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute GENERATE_PLAN commands (updates in-place)
    const genPlanPattern = /\[GENERATE_PLAN\]\s*([\s\S]*?)\s*\[\/GENERATE_PLAN\]/g;
    let genPlanMatch;
    while ((genPlanMatch = genPlanPattern.exec(content)) !== null) {
      const parts = genPlanMatch[1].trim().split('|').map(p => p.trim());
      const projDir = parts[0] || state.currentDir;
      const projName = parts[1] || projDir;
      const phases = (parts[2] || '').split(',').map(p => ({ name: p.trim(), description: p.trim(), status: 'In Progress' }));
      addTerminalLine(`Update PLAN.md: ${projDir}`, 'command');
      try {
        const r = await fetch('/api/generate-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir, projectName: projName, planItems: phases }) });
        const d = await r.json();
        await loadFiles(state.currentDir);
        if (d.updated) addTerminalLine(`PLAN.md updated`, 'success');
        else addTerminalLine(`PLAN.md created`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute GENERATE_SKILLS commands (updates in-place)
    const genSkillsPattern = /\[GENERATE_SKILLS\]\s*([\s\S]*?)\s*\[\/GENERATE_SKILLS\]/g;
    let genSkillsMatch;
    while ((genSkillsMatch = genSkillsPattern.exec(content)) !== null) {
      const parts = genSkillsMatch[1].trim().split('|').map(p => p.trim());
      const projDir = parts[0] || state.currentDir;
      const projType = parts[1] || 'html';
      const desc = parts[2] || '';
      addTerminalLine(`Update SKILLS.md: ${projType}`, 'command');
      try {
        const r = await fetch('/api/generate-skills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir, projectType: projType, description: desc }) });
        const d = await r.json();
        await loadFiles(state.currentDir);
        if (d.skills) d.skills.forEach(s => addTerminalLine(`  ${s.name}: ${s.install}`, 'output'));
        if (d.updated) addTerminalLine(`SKILLS.md updated`, 'success');
        else addTerminalLine(`SKILLS.md created`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute CLEANUP commands (remove test files)
    const cleanupPattern = /\[CLEANUP\]\s*([\s\S]*?)\s*\[\/CLEANUP\]/g;
    let cleanupMatch;
    while ((cleanupMatch = cleanupPattern.exec(content)) !== null) {
      const projDir = cleanupMatch[1].trim() || state.currentDir;
      addTerminalLine(`Cleanup test files: ${projDir}`, 'command');
      try {
        const r = await fetch('/api/cleanup-test-files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir }) });
        const d = await r.json();
        await loadFiles(state.currentDir);
        addTerminalLine(`Deleted ${d.cleaned || 0} test files`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute VALIDATE_PROJECT commands (check project completeness)
    const validateProjectPattern = /\[VALIDATE_PROJECT\]\s*([\s\S]*?)\s*\[\/VALIDATE_PROJECT\]/g;
    let validateProjectMatch;
    while ((validateProjectMatch = validateProjectPattern.exec(content)) !== null) {
      const projDir = validateProjectMatch[1].trim() || state.currentDir;
      addTerminalLine(`Checking project completeness: ${projDir}`, 'command');
      try {
        const r = await fetch('/api/validate-project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir }) });
        const d = await r.json();
        if (d.valid) {
          addTerminalLine(`Project complete! Score: ${d.score}/100`, 'success');
          addTerminalLine(`  ${d.stats.totalFiles} files | ${d.stats.totalDirs} dirs`, 'output');
        } else {
          addTerminalLine(`Project incomplete! Score: ${d.score}/100`, 'error');
          if (d.errors) d.errors.forEach(e => addTerminalLine(`  ${e}`, 'error'));
          if (d.warnings) d.warnings.forEach(w => addTerminalLine(`  ${w}`, 'output'));
        }
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute INSTALL commands
    const installPattern = /\[INSTALL\]\s*([\s\S]*?)\s*\[\/INSTALL\]/g;
    let installMatch;
    while ((installMatch = installPattern.exec(content)) !== null) {
      const cmd = installMatch[1].trim();
      addTerminalLine(`Installing: ${cmd}`, 'command');
      try {
        const r = await fetch('/api/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: cmd, cwd: state.currentDir }) });
        const d = await r.json();
        if (d.success) {
          // Poll for completion
          const pollInstall = async () => {
            for (let i = 0; i < 30; i++) {
              await new Promise(r => setTimeout(r, 2000));
              try {
                const sr = await fetch(`/api/install/${d.installId}`);
                const sd = await sr.json();
                if (sd.status === 'completed') {
                  addTerminalLine(`Install completed: ${cmd}`, 'success');
                  return;
                } else if (sd.status === 'failed') {
                  addTerminalLine(`Install failed`, 'error');
                  return;
                }
              } catch (e) { }
            }
          };
          pollInstall();
        }
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute GENERATE_REQ commands
    const genReqPattern = /\[GENERATE_REQ\]\s*([\s\S]*?)\s*\[\/GENERATE_REQ\]/g;
    let genReqMatch;
    while ((genReqMatch = genReqPattern.exec(content)) !== null) {
      const parts = genReqMatch[1].trim().split('|').map(p => p.trim());
      const projDir = parts[0] || state.currentDir;
      const projType = parts[1] || 'python';
      const deps = (parts[2] || '').split(',').map(d => d.trim()).filter(Boolean);
      addTerminalLine(`Creating requirements file: ${projType}`, 'command');
      try {
        await fetch('/api/generate-requirements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectDir: projDir, projectType: projType, dependencies: deps }) });
        await loadFiles(state.currentDir);
        addTerminalLine(`Requirements file created`, 'success');
      } catch (e) { addTerminalLine('Error: ' + e.message, 'error'); }
    }

    // Execute SERVER:start commands
    const serverStartPattern = /\[SERVER:start\]\s*([\s\S]*?)\s*\[\/SERVER:start\]/g;
    let serverStartMatch;
    while ((serverStartMatch = serverStartPattern.exec(content)) !== null) {
      const parts = serverStartMatch[1].trim().split('|').map(p => p.trim());
      const cmd = parts[0];
      const port = parts[1] || '';
      const name = parts[2] || `server_${Date.now()}`;
      addTerminalLine(`🚀 Starting server: ${name} (${cmd})`, 'command');
      try {
        const r = await fetch('/api/servers/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: cmd, name, port, cwd: state.currentDir }) });
        const d = await r.json();
        if (d.success) {
          addTerminalLine(`✓ Server "${name}" started (PID: ${d.server.pid})`, 'success');
          if (port) addTerminalLine(`🌐 URL: http://localhost:${port}`, 'success');
        } else {
          addTerminalLine(`✗ Server failed to start`, 'error');
          if (d.server && d.server.logs) {
            d.server.logs.slice(-5).forEach(l => addTerminalLine(l.text, l.type === 'stderr' ? 'error' : 'output'));
          }
        }
      } catch (e) { addTerminalLine('Server Error: ' + e.message, 'error'); }
    }

    // Execute SERVER:stop commands
    const serverStopPattern = /\[SERVER:stop\]\s*([\s\S]*?)\s*\[\/SERVER:stop\]/g;
    let serverStopMatch;
    while ((serverStopMatch = serverStopPattern.exec(content)) !== null) {
      const serverName = serverStopMatch[1].trim();
      addTerminalLine(`🛑 Stopping server: ${serverName}`, 'command');
      try {
        const r = await fetch('/api/servers/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverId: serverName }) });
        const d = await r.json();
        if (d.success) addTerminalLine(`✓ Server "${serverName}" stopped`, 'success');
        else addTerminalLine(`✗ Could not stop server`, 'error');
      } catch (e) { addTerminalLine('Server Error: ' + e.message, 'error'); }
    }

    // Execute SERVER:check commands
    const serverCheckPattern = /\[SERVER:check\]\s*([\s\S]*?)\s*\[\/SERVER:check\]/g;
    let serverCheckMatch;
    while ((serverCheckMatch = serverCheckPattern.exec(content)) !== null) {
      const serverName = serverCheckMatch[1].trim();
      try {
        const r = await fetch('/api/servers/logs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverId: serverName, limit: 10 }) });
        const d = await r.json();
        addTerminalLine(`📊 Server "${serverName}" status: ${d.status}`, d.status === 'running' ? 'success' : 'error');
        if (d.errors && d.errors.length > 0) {
          d.errors.forEach(e => addTerminalLine(`⚠ ${e.text.trim()}`, 'error'));
        }
        if (d.logs) {
          d.logs.slice(-5).forEach(l => addTerminalLine(`  ${l.text.trim()}`, l.type === 'stderr' ? 'error' : 'output'));
        }
      } catch (e) { addTerminalLine('Server Check Error: ' + e.message, 'error'); }
    }


    // Execute MCP commands
    const mcpPattern = /\[MCP:([^\]]+)\]\s*([\s\S]*?)\s*\[\/MCP\]/g;
    let mcpMatch;
    while ((mcpMatch = mcpPattern.exec(content)) !== null) {
      const tool = mcpMatch[1].trim();
      const parts = mcpMatch[2].trim().split('|').map(p => p.trim());
      addTerminalLine(`🔧 MCP: ${tool}`, 'command');
      try {
        let params = {};
        if (tool === 'file_search') {
          params = { pattern: parts[0] || '', content: parts[1] || undefined };
        } else if (tool === 'read_file_lines') {
          params = { path: parts[0] || '', start: parseInt(parts[1]) || 1, end: parseInt(parts[2]) || 50 };
        } else if (tool === 'web_fetch') {
          params = { url: parts[0] || '', maxLength: parseInt(parts[1]) || 5000 };
        } else if (tool === 'npm_search') {
          params = { query: parts[0] || '', limit: parseInt(parts[1]) || 5 };
        } else if (tool === 'db_query') {
          params = { sql: parts[0] || '' };
        }
        const r = await fetch('/api/mcp/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, params }) });
        const d = await r.json();
        if (d.success && d.result) {
          addTerminalLine(`✓ MCP ${tool}: ${JSON.stringify(d.result).substring(0, 300)}`, 'success');
        } else {
          addTerminalLine(`⚠ MCP ${tool}: ${JSON.stringify(d.error || d)}`, 'error');
        }
      } catch (e) { addTerminalLine('MCP Error: ' + e.message, 'error'); }
    }

    // Execute GIT commands
    const gitPattern = /\[GIT:([^\]]+)\]\s*([\s\S]*?)\s*\[\/GIT\]/g;
    let gitMatch;
    while ((gitMatch = gitPattern.exec(content)) !== null) {
      const action = gitMatch[1].trim();
      const parts = gitMatch[2].trim().split('|').map(p => p.trim());
      addTerminalLine(`🌿 GIT: ${action}`, 'command');
      try {
        let endpoint = `/api/git/${action}`;
        let body = {};
        if (action === 'commit') {
          body = { message: parts[0] || 'Auto commit', files: parts[1] ? parts[1].split(',').map(f => f.trim()) : [] };
        } else if (action === 'diff') {
          body = { file: parts[0] || '', staged: parts[1] === 'true' };
        }
        const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const d = await r.json();
        if (d.success) {
          if (d.output) addTerminalLine(`📄 ${d.output.substring(0, 300)}`, 'output');
          if (d.branches) addTerminalLine(`🌿 Branches: ${d.branches.join(', ')}`, 'output');
          if (d.diff) addTerminalLine(`📊 Diff: ${d.diff.substring(0, 300)}`, 'output');
          addTerminalLine(`✓ GIT ${action} completed`, 'success');
        } else {
          addTerminalLine(`⚠ GIT ${action}: ${d.output || 'unknown error'}`, 'error');
        }
      } catch (e) { addTerminalLine('GIT Error: ' + e.message, 'error'); }
    }

    // Execute DEBUG commands
    const debugPattern = /\[DEBUG:run\]\s*([\s\S]*?)\s*\[\/DEBUG\]/g;
    let debugMatch;
    while ((debugMatch = debugPattern.exec(content)) !== null) {
      const parts = debugMatch[1].trim().split('|').map(p => p.trim());
      const code = parts[0] || '';
      const language = parts[1] || 'javascript';
      const filePath = parts[2] || '';
      addTerminalLine(`🐛 DEBUG: testing ${filePath || language}`, 'command');
      try {
        const r = await fetch('/api/agent/debug', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, language, filePath }) });
        const d = await r.json();
        if (d.success) {
          if (d.testOutput) addTerminalLine(`📝 Test:\n${d.testOutput.substring(0, 500)}`, 'output');
          addTerminalLine(`✓ DEBUG passed (${d.attempts} attempts)`, 'success');
        } else {
          addTerminalLine(`✗ DEBUG failed (${d.attempts} attempts): ${d.error || d.testOutput || ''}`, 'error');
        }
      } catch (e) { addTerminalLine('DEBUG Error: ' + e.message, 'error'); }
    }

    // Execute PLAN commands
    const planPattern = /\[PLAN:start\]\s*([\s\S]*?)\s*\[\/PLAN\]/g;
    let planMatch;
    while ((planMatch = planPattern.exec(content)) !== null) {
      const task = planMatch[1].trim();
      addTerminalLine(`📋 PLAN: ${task.substring(0, 80)}`, 'command');
      try {
        const es = new EventSource(`/api/agent/plan?task=${encodeURIComponent(task)}`);
        es.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'phase') addTerminalLine(`📊 Phase: ${data.phase}`, 'output');
            if (data.type === 'task') addTerminalLine(`  ${data.status === 'completed' ? '✓' : data.status === 'failed' ? '✗' : '○'} ${data.task}`, data.status === 'failed' ? 'error' : 'output');
            if (data.type === 'complete') { addTerminalLine(`✓ Plan completed`, 'success'); es.close(); }
            if (data.type === 'error') { addTerminalLine(`✗ Plan error: ${data.error}`, 'error'); es.close(); }
          } catch (e) { }
        };
        es.onerror = () => { addTerminalLine(`⚠ Plan stream closed`, 'error'); es.close(); };
      } catch (e) { addTerminalLine('PLAN Error: ' + e.message, 'error'); }
    }

    // Execute PARALLEL commands — 8 Agent Parallel Execution
    const parallelPattern = /\[PARALLEL\]\s*([\s\S]*?)\s*\[\/PARALLEL\]/g;
    let parallelMatch;
    while ((parallelMatch = parallelPattern.exec(content)) !== null) {
      const task = parallelMatch[1].trim();
      addTerminalLine(`⚡ PARALLEL AGENTS: ${task.substring(0, 80)}`, 'command');
      showDashboard();
      setDashboardStatus('Analyzing...', '');
      try {
        const response = await fetch('/api/agent/parallel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task, settings: { baseUrl: state.settings.baseUrl, apiKey: state.settings.apiKey, model: state.settings.modelName } })
        });

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let batchNum = 0, totalBatches = 0, totalTasks = 0;

      while (true) {
        let readResult;
        let stallTimer;
        try {
          // Inactivity watchdog: if the server sends nothing for 90s the run is
          // treated as stalled so the UI can recover (instead of hanging forever
          // with the Stop button stuck on "working").
          readResult = await Promise.race([
            reader.read(),
            new Promise((_, reject) => { stallTimer = setTimeout(() => reject(new Error('AGENT_STALL')), 90000); })
          ]);
        } catch (e) {
          clearTimeout(stallTimer);
          try { reader.cancel(); } catch (ce) { }
          if (e && e.message === 'AGENT_STALL') {
            stalled = true;
            addTerminalLine('Agent: No response from server for 90 seconds — control restored.', 'error');
            if (currentEl) currentEl.innerHTML += `<p style="color:var(--warning)">Response stalled — continuing automatically.</p>`;
          } else if (!(e && e.name === 'AbortError')) {
            throw e;
          }
          break;
        }
        clearTimeout(stallTimer);
        const { done, value } = readResult;
        if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6);
            if (jsonStr === '[DONE]') break;

            try {
              const data = JSON.parse(jsonStr);

              if (data.type === 'phase') {
                setDashboardStatus(data.phase, '');
                addTerminalLine(`📊 ${data.phase}: ${data.message}`, 'output');
              } else if (data.type === 'decomposed') {
                totalTasks = data.totalSubtasks || 0;
                addTerminalLine(`📋 Decomposed into ${totalTasks} subtasks:`, 'output');
                (data.subtasks || []).forEach(t => {
                  addTerminalLine(`  ${t.id}. [${t.type}] ${t.description?.substring(0, 60)}`, 'output');
                });
              } else if (data.type === 'plan') {
                totalBatches = data.stats?.totalBatches || 0;
                addTerminalLine(`📊 Execution plan: ${totalBatches} batches, max ${data.stats?.maxParallelism} parallel`, 'output');
                setDashboardStatus(`${totalBatches} batches planned`, '');
              } else if (data.type === 'agent_started') {
                const agentId = data.agentId;
                setAgentStatus(agentId, 'running', data.taskDescription?.substring(0, 40) || 'Working...');
                setDashboardStatus('Executing...', '');
                addTerminalLine(`🚀 ${data.agentEmoji} ${data.agentName}: Started — ${data.taskDescription}`, 'command');
              } else if (data.type === 'agent_completed') {
                const agentId = data.agentId;
                setAgentStatus(agentId, 'completed', `Done (${(data.elapsed / 1000).toFixed(1)}s)`);
                parallelCompletedTasks++;
                updateDashboardStats(parallelCompletedTasks, totalTasks, `Batch ${batchNum}/${totalBatches}`);
                addTerminalLine(`✅ ${data.agentEmoji} ${data.agentName}: Completed (${(data.elapsed / 1000).toFixed(1)}s)`, 'success');
              } else if (data.type === 'agent_failed') {
                const agentId = data.agentId;
                setAgentStatus(agentId, 'failed', `Failed: ${data.error?.substring(0, 30)}`);
                addTerminalLine(`❌ ${data.agentEmoji} ${data.agentName}: Failed — ${data.error}`, 'error');
              } else if (data.type === 'batch_started') {
                batchNum = data.batch || batchNum;
                updateDashboardStats(parallelCompletedTasks, totalTasks, `Batch ${batchNum}/${totalBatches}`);
                addTerminalLine(`⚡ Batch ${batchNum}: ${data.tasks.length} tasks running in parallel`, 'output');
              } else if (data.type === 'file_created') {
                addDashboardFile(data.agentId, data.filename);
                addTerminalLine(`📄 ${data.agentEmoji} ${data.agentName}: Created ${data.filename} (${data.size} bytes)`, 'success');
                loadFiles(state.currentDir);
              } else if (data.type === 'review') {
                addTerminalLine(`🔍 Review: ${data.summary}`, 'success');
                addTerminalLine(`📁 Total files created: ${data.totalFiles}`, 'output');
              } else if (data.type === 'execution_completed') {
                const success = data.success;
                setDashboardStatus(success ? '✅ Complete!' : '⚠️ Finished', success ? 'completed' : 'error');
                clearInterval(parallelTimer);
                updateDashboardStats(data.completedTasks, data.totalTasks);
                addTerminalLine(`\n${success ? '✅' : '⚠️'} Execution ${success ? 'COMPLETED' : 'FINISHED WITH ERRORS'}:`, success ? 'success' : 'error');
                addTerminalLine(`  📊 Tasks: ${data.completedTasks}/${data.totalTasks} completed in ${(data.totalTime / 1000).toFixed(1)}s`, 'output');
                addTerminalLine(`  📊 Batches: ${data.batches} | Agents used: ${(data.agents || []).filter(a => a.completedTasks > 0).length}`, 'output');
                if (data.failedTasks > 0) addTerminalLine(`  ❌ Failed: ${data.failedTasks} tasks`, 'error');
              } else if (data.type === 'done') {
                addTerminalLine(`✓ Parallel execution complete`, 'success');
                loadFiles(state.currentDir);
              } else if (data.type === 'error') {
                setDashboardStatus('❌ Error', 'error');
                addTerminalLine(`❌ Error: ${data.error}`, 'error');
              }
            } catch (e) { }
          }
        }
      } catch (e) {
        setDashboardStatus('❌ Error', 'error');
        addTerminalLine('PARALLEL Error: ' + e.message, 'error');
      }
    }

    // Execute SUMMARIZE commands
    const summarizePattern = /\[SUMMARIZE\]\s*([\s\S]*?)\s*\[\/SUMMARIZE\]/g;
    let summarizeMatch;
    while ((summarizeMatch = summarizePattern.exec(content)) !== null) {
      const filePath = summarizeMatch[1].trim();
      addTerminalLine(`📖 Summarizing: ${filePath}`, 'command');
      try {
        const r = await fetch('/api/summarize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filePath, maxLength: 500 }) });
        const d = await r.json();
        if (d.summary && !d.summary.includes('failed')) {
          addTerminalLine(`📝 ${d.summary.substring(0, 200)}...`, 'success');
        } else {
          addTerminalLine(`📄 File too small or summarization skipped (${d.lines} lines)`, 'output');
        }
      } catch (e) { addTerminalLine('Summarize Error: ' + e.message, 'error'); }
    }

    return commands.length > 0;
  }

  // Clean tool markers from displayed content
  function cleanToolMarkers(content) {
    return content
      .replace(/\[TERMINAL\][\s\S]*?\[\/TERMINAL\]/g, '')
      .replace(/\[TODO:[^\]]*\][\s\S]*?\[\/TODO\]/g, '')
      .replace(/\[FILE:create\][\s\S]*?\[\/FILE:create\]/g, '')
      .replace(/\[VALIDATE\][\s\S]*?\[\/VALIDATE\]/g, '')
      .replace(/\[PREVIEW\][\s\S]*?\[\/PREVIEW\]/g, '')
      .replace(/\[SERVER:start\][\s\S]*?\[\/SERVER:start\]/g, '')
      .replace(/\[SERVER:stop\][\s\S]*?\[\/SERVER:stop\]/g, '')
      .replace(/\[SERVER:check\][\s\S]*?\[\/SERVER:check\]/g, '')
      .replace(/\[READ_FILE\][\s\S]*?\[\/READ_FILE\]/g, '')
      .replace(/\[FILE\][\s\S]*?\[\/FILE\]/g, '')
      .replace(/\[MEMORY\][\s\S]*?\[\/MEMORY\]/g, '')
      .replace(/\[MOVE\][\s\S]*?\[\/MOVE\]/g, '')
      .replace(/\[GENERATE_TASK\][\s\S]*?\[\/GENERATE_TASK\]/g, '')
      .replace(/\[GENERATE_PLAN\][\s\S]*?\[\/GENERATE_PLAN\]/g, '')
      .replace(/\[GENERATE_SKILLS\][\s\S]*?\[\/GENERATE_SKILLS\]/g, '')
      .replace(/\[CLEANUP\][\s\S]*?\[\/CLEANUP\]/g, '')
      .replace(/\[VALIDATE_PROJECT\][\s\S]*?\[\/VALIDATE_PROJECT\]/g, '')
      .replace(/\[INSTALL\][\s\S]*?\[\/INSTALL\]/g, '')
      .replace(/\[GENERATE_REQ\][\s\S]*?\[\/GENERATE_REQ\]/g, '')
      .replace(/\[MCP:[^\]]*\][\s\S]*?\[\/MCP\]/g, '')
      .replace(/\[GIT:[^\]]*\][\s\S]*?\[\/GIT\]/g, '')
      .replace(/\[DEBUG:run\][\s\S]*?\[\/DEBUG\]/g, '')
      .replace(/\[PLAN:start\][\s\S]*?\[\/PLAN\]/g, '')
      .replace(/\[SUMMARIZE\][\s\S]*?\[\/SUMMARIZE\]/g, '')
      .replace(/\[PATCH\][\s\S]*?\[\/PATCH\]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // ============================================
  // Utilities
  // ============================================
  function scrollBottom(el) { if (!el) return; requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; }); }
  function autoResize(el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 150) + 'px'; }
  function esc(t) { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }

  // ============================================
  // XSS / Injection Hardening
  // AI output can never inject scripts, iframes, styles or event handlers
  // into the main UI. Anything HTML-ish from the model is sanitized here.
  // ============================================
  const SAFE_HTML_CFG = {
    ALLOWED_TAGS: ['p', 'br', 'hr', 'b', 'i', 'em', 'strong', 'u', 's', 'del', 'ins', 'sub', 'sup', 'small', 'mark',
      'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img'],
    ALLOWED_ATTR: ['class', 'title', 'href', 'target', 'rel', 'alt', 'src'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|data:image\/[a-z]+|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'style', 'link', 'meta', 'base'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'onchange', 'onsubmit', 'onkeydown', 'onkeyup', 'onkeypress', 'formaction', 'xlink:href', 'srcdoc'],
    KEEP_CONTENT: true,
    RETURN_TRUSTED_TYPE: false,
  };
  function safeHTML(html) {
    if (typeof DOMPurify === 'undefined') return esc(html || '');
    return DOMPurify.sanitize(html == null ? '' : String(html), SAFE_HTML_CFG);
  }
  function safeMarkdown(text) {
    try { return safeHTML(marked.parse(text == null ? '' : String(text))); }
    catch (e) { return esc(text || ''); }
  }

  // Text-to-Speech (Arabic supported)
  window.speakText = function(btn) {
    if (!('speechSynthesis' in window)) { alert('Your browser does not support speech synthesis.'); return; }
    const container = btn.closest('.message-content');
    // Gather visible text only (strip code blocks)
    let text = '';
    container.querySelectorAll('p, li, h1, h2, h3, h4, td, th, .thinking-content').forEach(el => {
      if (!el.closest('.code-block-wrapper, .mermaid-wrapper, pre, code')) text += el.textContent + ' ';
    });
    if (!text.trim()) text = container.innerText || '';
    const utter = new SpeechSynthesisUtterance(text.trim());
    utter.lang = 'ar-SA';
    utter.rate = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  };

  // Voice Input: record speech, place into input box (user must press send)
  window.startVoiceInput = function() {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Your browser does not support voice input. Try Chrome/Edge.'); return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    rec.lang = 'ar-SA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    const textarea = els.messageInput;
    rec.onresult = (e) => {
      const transcript = e.results[0][0].transcript;
      textarea.value = (textarea.value ? textarea.value + ' ' : '') + transcript;
      textarea.dispatchEvent(new Event('input'));
      // auto-resize
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
    };
    rec.onerror = (e) => { console.warn('Voice input error:', e.error); };
    rec.start();
  };

  function fmtTime(iso) {
    const d = new Date(iso), now = new Date(), diff = now - d, m = Math.floor(diff / 60000), h = Math.floor(diff / 3600000), dy = Math.floor(diff / 86400000);
    if (m < 1) return 'Now'; if (m < 60) return `${m}m`; if (h < 24) return `${h}h`; if (dy < 7) return `${dy}d`; return d.toLocaleDateString();
  }

  // ============================================
  // Rich Tooltip System
  // ============================================
  const TOOLTIPS = {
    '#newChatBtn': {
      title: 'New Chat',
      desc: 'Start a fresh conversation.'
    },
    '#sidebarToggle': {
      title: 'Toggle Sidebar',
      desc: 'Show or hide sidebar.'
    },
    '#searchBtn': {
      title: 'Web Search',
      desc: 'Search the web with AI.'
    },
    '#goBtn': {
      title: 'Navigate / Send',
      desc: 'Go to URL or send.'
    },
    '#themeToggle': {
      title: 'Toggle Theme',
      desc: 'Switch dark/light mode.'
    },
    '#settingsBtn': {
      title: 'Settings',
      desc: 'Configure API and model.'
    },
    '#chatModeBtn': {
      title: 'Chat Mode',
      desc: 'Standard chat interface.'
    },
    '#proModeBtn': {
      title: 'Pro Mode / Agent',
      desc: 'Interactive agent: works step-by-step with your direct supervision in the browser. Does not execute changes or deletions without your interactive approval while the page is open.'
    },
    '#autoAgentModeBtn': {
      title: 'Auto Agent (24/7)',
      desc: 'Autonomous agent: runs automatically in the background on the server even if you close the browser. Performs continuous self-correction and iteration to complete your goal fully without requiring your presence.'
    },
    '#agentToggle': {
      title: 'Agent Mode',
      desc: 'Enable the smart coding agent to analyze and modify code step-by-step in collaboration with you.'
    },
    '#autoApproveToggle': {
      title: 'Auto-Approve',
      desc: 'Allow the agent to execute all modifications, write files, and run terminal commands automatically without requesting manual approval for each step.'
    },
    '#bgModeToggle': {
      title: 'Background Agent (Disabled)',
      desc: 'Run the agent in the background on the server even if you close the browser. Currently disabled.'
    },
    '#bgReconnectBtn': {
      title: 'Reconnect to Background Agent',
      desc: 'Reconnect to a background agent session that was running to continue receiving results and steps after page reload.'
    },
    '#chatSearchToggle': {
      title: 'Search Mode',
      desc: 'Toggle web search mode.'
    },
    '#todoToggle': {
      title: 'TODO List',
      desc: 'Manage your task list.'
    },
    '#previewToggle': {
      title: 'Preview Panel',
      desc: 'Preview HTML code live.'
    },
    '#attachBtn': {
      title: 'Attach Content',
      desc: 'Attach text or code.'
    },
    '#sendBtn': {
      title: 'Send Message',
      desc: 'Send your message.'
    },
    '#newFileBtn': {
      title: 'New File',
      desc: 'Create a new file.'
    },
    '#newFolderBtn': {
      title: 'New Folder',
      desc: 'Create a new folder.'
    },
    '#refreshFilesBtn': {
      title: 'Refresh Files',
      desc: 'Reload file explorer.'
    },
    '#formatCodeBtn': {
      title: 'Format Code',
      desc: 'Auto-format current file.'
    },
    '#saveFileBtn': {
      title: 'Save File',
      desc: 'Save current file.'
    },
    '#runCodeBtn': {
      title: 'Run Code',
      desc: 'Run current file.'
    },
    '#proRefreshPreview': {
      title: 'Refresh Preview',
      desc: 'Reload preview iframe.'
    },
    '#clearTerminalBtn': {
      title: 'Clear Terminal',
      desc: 'Clear terminal output.'
    },
    '#proSendBtn': {
      title: 'Send to AI',
      desc: 'Send with file context.'
    },
    '#proQuickAction': {
      title: 'Quick Actions',
      desc: 'Pre-built AI prompts.'
    },
    '#proThinkingMode': {
      title: 'Thinking Mode',
      desc: 'AI reasoning depth.'
    },
    '#proMaxTokens': {
      title: 'Max Tokens',
      desc: 'AI response length limit.'
    },
    '#quickTemp': {
      title: 'Temperature',
      desc: 'Randomness control.'
    },
    '#quickMaxTokens': {
      title: 'Max Tokens',
      desc: 'Response length limit.'
    },
    '#thinkingMode': {
      title: 'Thinking Mode',
      desc: 'AI reasoning depth.'
    },
    '.code-block-btn.run-btn': {
      title: 'Run Code',
      desc: 'Execute in preview.'
    },
    '.code-block-btn.copy-btn': {
      title: 'Copy Code',
      desc: 'Copy to clipboard.'
    },
    '#addTodoBtn': {
      title: 'Add Task',
      desc: 'Add new TODO task.'
    },
    '#clearTodoBtn': {
      title: 'Clear All',
      desc: 'Remove all tasks.'
    },
    '#terminalInput': {
      title: 'Terminal',
      desc: 'Execute commands here.'
    },
  };

  let tooltipEl = null;

  function createTooltip() {
    if (tooltipEl) return tooltipEl;
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'fahad-tooltip';
    tooltipEl.id = 'fahadTooltip';
    document.body.appendChild(tooltipEl);
    return tooltipEl;
  }

  function showTooltip(target, data) {
    const tip = createTooltip();
    let html = `<div class="fahad-tooltip-title"><i class="fas fa-info-circle"></i> ${data.title}</div>`;
    html += `<div class="fahad-tooltip-desc">${data.desc}</div>`;
    if (data.example) html += `<div class="fahad-tooltip-example">${data.example}</div>`;
    if (data.shortcut) html += `<div class="fahad-tooltip-shortcut">${data.shortcut}</div>`;
    tip.innerHTML = html;
    tip.classList.add('show');

    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    let top = rect.top - tip.offsetHeight - 10;
    let left = rect.left + (rect.width / 2) - (tip.offsetWidth / 2);

    if (top < 10) top = rect.bottom + 10;
    if (left < 10) left = 10;
    if (left + tip.offsetWidth > window.innerWidth - 10) left = window.innerWidth - tip.offsetWidth - 10;

    tip.style.top = top + 'px';
    tip.style.left = left + 'px';
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.remove('show');
  }

  function initTooltips() {
    Object.entries(TOOLTIPS).forEach(([selector, data]) => {
      document.querySelectorAll(selector).forEach(el => {
        el.addEventListener('mouseenter', () => showTooltip(el, data));
        el.addEventListener('mouseleave', hideTooltip);
      });
    });
  }

  // Initialize tooltips after DOM load
  const origInit = init;
  function enhancedInit() {
    try { origInit(); } catch (e) { console.error('Init error (non-fatal):', e); }
    // Tooltips must initialize regardless of whether init() threw, so the rich
    // "special feature" tooltips for Agent/Auto/BG/Reconnect always work.
    setTimeout(initTooltips, 2500);
  }

  // ============================================
  // Resizable Panels
  // ============================================
  function initResizeHandles() {
    // Chat-Editor horizontal resize
    const chatEditor = document.getElementById('resizeChatEditor');
    const chatPanel = document.querySelector('.pro-chat-panel');
    const proMain = document.querySelector('.pro-main');

    if (chatEditor && chatPanel && proMain) {
      initResize(chatEditor, 'horizontal', (delta) => {
        const newWidth = Math.max(200, Math.min(600, chatPanel.offsetWidth - delta));
        chatPanel.style.width = newWidth + 'px';
        chatPanel.style.flexShrink = '0';
      });
    }

    // Editor-Preview horizontal resize
    const editorPreview = document.getElementById('resizeEditorPreview');
    const editorPane = document.querySelector('.pro-editor-pane');
    const previewPane = document.querySelector('.pro-preview-pane');

    if (editorPreview && editorPane && previewPane) {
      initResize(editorPreview, 'horizontal', (delta) => {
        const newWidth = Math.max(200, editorPane.offsetWidth - delta);
        editorPane.style.flex = 'none';
        editorPane.style.width = newWidth + 'px';
      });
    }

    // Preview-Terminal vertical resize
    const previewTerminal = document.getElementById('resizePreviewTerminal');
    const terminal = document.getElementById('proTerminal');

    if (previewTerminal && terminal) {
      initResize(previewTerminal, 'vertical', (delta) => {
        const newHeight = Math.max(100, Math.min(600, terminal.offsetHeight - delta));
        terminal.style.height = newHeight + 'px';
        terminal.style.flex = 'none';
      });
    }
  }

  function initResize(handle, direction, onResize) {
    let startPos = 0;
    let active = false;

    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      active = true;
      handle.classList.add('active');
      startPos = direction === 'horizontal' ? e.clientX : e.clientY;
      document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';
    });

    document.addEventListener('mousemove', (e) => {
      if (!active) return;
      const currentPos = direction === 'horizontal' ? e.clientX : e.clientY;
      const delta = startPos - currentPos;
      startPos = currentPos;
      onResize(delta);
    });

    document.addEventListener('mouseup', () => {
      if (!active) return;
      active = false;
      handle.classList.remove('active');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    });
  }

  // Add resize init to the enhanced init
  const origInitResize = init;
  function initWithResize() {
    origInitResize();
    setTimeout(initResizeHandles, 2600);
  }

  // ============================================
  // Persistent Session System
  // ============================================
  let sessionId = localStorage.getItem('fahad-session-id') || Date.now().toString();
  localStorage.setItem('fahad-session-id', sessionId);

  // Auto-save session every 30 seconds
  setInterval(() => {
    autoSaveSession();
  }, 30000);

  // Save on page unload
  window.addEventListener('beforeunload', () => {
    autoSaveSession();
  });

  async function autoSaveSession() {
    try {
      await fetch('/api/session/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          data: {
            chatMessages: state.chats,
            proChatMessages: state.proChatMessages,
            currentDir: state.currentDir,
            settings: state.settings,
          },
        }),
      });
    } catch (e) { /* silent fail */ }
  }

  // Load session on startup
  async function loadSession() {
    try {
      const r = await fetch(`/api/session/${sessionId}`);
      if (!r.ok) return;
      const d = await r.json();
      if (d.session) {
        // NOTE: chats are now loaded authoritatively from /api/chats (disk) via
        // loadChatsFromServer(). Do NOT restore chats from the session store here —
        // that used to clobber/replace the user's conversations.
        if (d.session.currentDir) {
          state.currentDir = d.session.currentDir;
          loadFiles(state.currentDir);
        }
      }
    } catch (e) { /* silent fail */ }
  }

  // Delete session (chat/memory only, files untouched)
  async function deleteSession() {
    try {
      await fetch(`/api/session/${sessionId}`, { method: 'DELETE' });
      // Clear local data
      state.chats = [];
      state.proChatMessages = [];
      state.activeChatId = null;
      saveChats();
      renderChatHistory();
      if (els.welcomeScreen) els.welcomeScreen.classList.remove('hidden');
      if (els.chatMessages) els.chatMessages.classList.add('hidden');
      if (els.proChatMessages) els.proChatMessages.innerHTML = '';
      // New session ID
      sessionId = Date.now().toString();
      localStorage.setItem('fahad-session-id', sessionId);
    } catch (e) { console.error('Delete session error:', e); }
  }

  // ============================================
  // Workspace Management
  // ============================================
  state.currentWorkspace = localStorage.getItem('fahad-workspace') || 'workspace';

  // Monkey-patch fetch to include workspace header automatically
  const originalFetch = window.fetch;
  window.fetch = function (url, options = {}) {
    if (typeof url === 'string' && url.startsWith('/api/')) {
      options = options || {};
      if (!options.headers) options.headers = {};
      if (typeof options.headers === 'object' && !(options.headers instanceof Headers)) {
        options.headers['X-Workspace'] = state.currentWorkspace;
        if (state.currentDir) options.headers['X-Project-Dir'] = state.currentDir;
      } else if (options.headers instanceof Headers) {
        options.headers.set('X-Workspace', state.currentWorkspace);
        if (state.currentDir) options.headers.set('X-Project-Dir', state.currentDir);
      }
    }
    return originalFetch(url, options);
  };

  async function loadWorkspaces() {
    try {
      const r = await originalFetch('/api/workspaces');
      const d = await r.json();
      const select = els.workspaceSelect;
      if (select && d.workspaces) {
        select.innerHTML = '';
        d.workspaces.forEach(ws => {
          const opt = document.createElement('option');
          opt.value = ws.id;
          opt.textContent = ws.name;
          if (ws.id === state.currentWorkspace) opt.selected = true;
          select.appendChild(opt);
        });
      }
    } catch (e) { console.error('Load workspaces error:', e); }
  }

  async function handleWorkspaceChange() {
    const newWs = els.workspaceSelect?.value;
    if (!newWs || newWs === state.currentWorkspace) return;
    state.currentWorkspace = newWs;
    localStorage.setItem('fahad-workspace', newWs);
    addTerminalLine(`🔄 Switched to workspace: ${newWs}`, 'success');
    // Reload files and projects for new workspace
    loadFiles('');
    loadTodoList();
  }

  async function createNewWorkspace() {
    const name = prompt('New workspace name (e.g. workspace2):');
    if (!name) return;
    try {
      const r = await originalFetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const d = await r.json();
      if (d.success) {
        addTerminalLine(`✅ Created workspace: ${d.workspace.name}`, 'success');
        await loadWorkspaces();
        state.currentWorkspace = d.workspace.id;
        localStorage.setItem('fahad-workspace', d.workspace.id);
        els.workspaceSelect.value = d.workspace.id;
      }
    } catch (e) { addTerminalLine('❌ Error creating workspace: ' + e.message, 'error'); }
  }

  // ============================================
  // Health Monitoring
  // ============================================
  let healthInterval = null;

  async function checkHealth() {
    try {
      const r = await originalFetch('/api/health');
      const d = await r.json();
      const indicator = els.healthIndicator;
      if (!indicator) return;

      indicator.className = 'health-indicator';
      if (d.overall === 'error') indicator.classList.add('error');
      else if (d.overall === 'warning') indicator.classList.add('warning');
      else indicator.classList.add('healthy');

      indicator.title = `Health: ${d.overall}\nWorkspace: ${d.workspace}\nDisk: ${d.checks.disk?.free || '?'}`;
    } catch (e) {
      if (els.healthIndicator) {
        els.healthIndicator.className = 'health-indicator error';
        els.healthIndicator.title = 'Health check failed - server may be down';
      }
    }
  }

  function startHealthMonitoring() {
    checkHealth();
    healthInterval = setInterval(checkHealth, 30000); // Check every 30 seconds
  }

  async function runDiagnostics() {
    addTerminalLine('🔍 Running auto-diagnosis...', 'command');
    try {
      const r = await originalFetch('/api/health/diagnose', { method: 'POST' });
      const d = await r.json();
      if (d.fixes && d.fixes.length > 0) {
        d.fixes.forEach(f => addTerminalLine(`🔧 ${f}`, 'success'));
        addTerminalLine('✅ Auto-fixes applied', 'success');
      } else {
        addTerminalLine('✅ No issues found - system is healthy', 'success');
      }
      await checkHealth();
    } catch (e) {
      addTerminalLine('❌ Diagnostics failed: ' + e.message, 'error');
    }
  }

  // API Tester panel toggle
  window.toggleApiTester = function() {
    const p = document.getElementById('apiTesterPanel');
    if (p) p.classList.toggle('hidden');
  };

  // Send API test request (runs inside browser, no server exposure)
  window.sendApiTest = async function() {
    const method = document.getElementById('apiMethod')?.value || 'GET';
    const url = document.getElementById('apiUrl')?.value.trim();
    const bodyStr = document.getElementById('apiBody')?.value.trim();
    const headersStr = document.getElementById('apiHeaders')?.value.trim();
    const out = document.getElementById('apiResponse');
    if (!url) { if (out) out.textContent = 'Error: URL is required'; return; }
    try {
      const hdrs = { 'Accept': 'application/json' };
      if (headersStr) {
        headersStr.split(/\n/).forEach(line => {
          const idx = line.indexOf(':');
          if (idx > 0) hdrs[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        });
      }
      const opts = { method, headers: hdrs };
      if (['POST', 'PUT', 'PATCH'].includes(method) && bodyStr) {
        if (!hdrs['Content-Type']) hdrs['Content-Type'] = 'application/json';
        opts.body = bodyStr;
      }
      const res = await fetch(url, opts);
      const text = await res.text();
      let formatted = text;
      try { formatted = JSON.stringify(JSON.parse(text), null, 2); } catch (_) { /* not json */ }
      if (out) out.textContent = `Status: ${res.status} ${res.statusText}\n---\n${formatted}`;
    } catch (e) {
      if (out) out.textContent = 'Error: ' + e.message;
    }
  };

  // Generate ER diagram from database schema
  window.generateER = async function() {
    try {
      addTerminalLine('[ER] Analyzing workspace database schema...', 'info');
      // Try to read db.php to guess tables, or use generic heuristic
      const ws = state.currentWorkspace;
      let tables = [];
      // Heuristic: scan workspace files for CREATE TABLE statements
      try {
        const treeRes = await originalFetch(`/api/files/tree?maxDepth=2`);
        const tree = await treeRes.json();
        const phpFiles = (tree.entries || []).filter(e => !e.isDirectory && e.path.endsWith('.php'));
        for (const f of phpFiles.slice(0, 8)) {
          try {
            const fr = await originalFetch(`/api/files/read?path=${encodeURIComponent(f.path)}`);
            const fd = await fr.json();
            const content = fd.content || '';
            const matches = content.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/gi) || [];
            matches.forEach(m => {
              const t = m.replace(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?/i, '').replace(/`?$/, '');
              if (!tables.includes(t)) tables.push(t);
            });
          } catch (_) { /* ignore */ }
        }
      } catch (_) { /* ignore */ }

      if (tables.length === 0) {
        tables = ['users', 'orders', 'products', 'courses']; // fallback demo tables
      }

      // Build simple ER mermaid
      let mermaidCode = 'erDiagram\n';
      tables.forEach(t => {
        mermaidCode += `    ${t} {\n        int id PK\n        string name\n        datetime created_at\n    }\n`;
      });
      if (tables.length >= 2) {
        mermaidCode += `    ${tables[0]} ||--o{ ${tables[1]} : "relates to"\n`;
      }

      // Insert into pro chat as assistant message with diagram
      const diagramMsg = `\`\`\`mermaid\n${mermaidCode}\`\`\`\n\n*Auto-generated ER diagram from workspace schema. Edit \`db.php\` and regenerate for accuracy.*`;
      appendProMessage('assistant', diagramMsg);
      // Render mermaid
      requestAnimationFrame(() => {
        if (typeof mermaid !== 'undefined') {
          try { mermaid.run({ querySelector: '.mermaid' }); } catch (e) { /* ignore */ }
        }
      });
      addTerminalLine('[ER] Diagram generated. Tables found: ' + tables.join(', '), 'success');
    } catch (e) {
      addTerminalLine('[ER] Error: ' + e.message, 'error');
    }
  };

  // ============================================
  // Kanban Board: Load from plan.md
  // ============================================
  window.toggleKanban = function() {
    const p = document.getElementById('kanbanPanel');
    const fe = document.getElementById('fileExplorer');
    if (!p) return;
    p.classList.toggle('hidden');
    if (!p.classList.contains('hidden')) {
      if (fe) fe.classList.add('hidden');
      loadKanban();
    } else {
      if (fe) fe.classList.remove('hidden');
    }
  };

  window.loadKanban = async function() {
    try {
      const res = await fetch('/api/project-context?workspace=' + encodeURIComponent(state.currentDir));
      const data = await res.json();
      const plan = data.content || '';
      const done = (plan.match(/^\s*-\s*\[x\]\s*(.+)$/gm) || []).map(l => l.replace(/^\s*-\s*\[x\]\s*/, ''));
      const progress = (plan.match(/^\s*##\s*\ud83d\udd04\s*Current[^\n]*\n([\s\S]*?)(?=\n##\s|$)/) || [])[1];
      const next = (plan.match(/^\s*##\s*\u23f3\s*Next[^\n]*\n([\s\S]*?)(?=\n##\s|$)/) || [])[1];
      const issues = (plan.match(/^\s*##\s*\ud83d\udc1b\s*Issues[^\n]*\n([\s\S]*?)(?=\n##\s|$)/) || [])[1];

      document.getElementById('kanbanDone').innerHTML = done.length ? done.map(s => `<div style="padding:2px 0;border-bottom:1px solid rgba(132,148,149,0.1);">${s}</div>`).join('') : '<div style="opacity:0.5;">No completed tasks</div>';
      document.getElementById('kanbanProgress').innerHTML = progress ? progress.split('\n').filter(l => l.trim()).map(s => `<div style="padding:2px 0;border-bottom:1px solid rgba(132,148,149,0.1);">${s}</div>`).join('') : '<div style="opacity:0.5;">No current task</div>';
      document.getElementById('kanbanNext').innerHTML = next ? next.split('\n').filter(l => l.trim()).map(s => `<div style="padding:2px 0;border-bottom:1px solid rgba(132,148,149,0.1);">${s}</div>`).join('') : '<div style="opacity:0.5;">No pending tasks</div>';
      document.getElementById('kanbanIssues').innerHTML = issues ? issues.split('\n').filter(l => l.trim()).map(s => `<div style="padding:2px 0;border-bottom:1px solid rgba(132,148,149,0.1);">${s}</div>`).join('') : '<div style="opacity:0.5;">No issues</div>';
    } catch (e) {
      addTerminalLine('[Kanban] Error loading: ' + e.message, 'error');
    }
  };

  // ============================================
  // Self-Review: Trigger AI review of recent turns
  // ============================================
  window.runSelfReview = async function() {
    try {
      addTerminalLine('[Review] Requesting self-review of recent turns...', 'info');
      const settings = getApiSettings();
      const res = await fetch('/api/agent/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceDir: state.currentDir, turns: 5, settings })
      });
      const data = await res.json();
      if (data.success) {
        appendProMessage('assistant', `## \ud83d\udd0d Self-Review (${data.turns} turns)\n\n${data.review}\n\n---\n*Saved to: ${data.savedTo}*`);
        addTerminalLine('[Review] Review saved: ' + data.savedTo, 'success');
      } else {
        addTerminalLine('[Review] ' + data.error, 'error');
      }
    } catch (e) {
      addTerminalLine('[Review] Error: ' + e.message, 'error');
    }
  };

  // ============================================
  // Smart Rollback: Restore to a specific turn
  // ============================================
  window.runRollback = async function() {
    const target = prompt('Rollback to which turn? (e.g., 5):');
    if (!target || isNaN(target)) return;
    try {
      addTerminalLine('[Rollback] Restoring to Turn ' + target + '...', 'info');
      const res = await fetch('/api/agent/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceDir: state.currentDir, targetTurn: parseInt(target) })
      });
      const data = await res.json();
      if (data.success) {
        addTerminalLine(`[Rollback] Restored ${data.count} files from Turn ${data.targetTurn}: ${data.restored.join(', ')}`, 'success');
        loadFiles(state.currentDir);
      } else {
        addTerminalLine('[Rollback] ' + data.error, 'error');
      }
    } catch (e) {
      addTerminalLine('[Rollback] Error: ' + e.message, 'error');
    }
  };

  // ============================================
  // Auto-Documentation: Generate README.md
  // ============================================
  window.runAutoDocs = async function() {
    try {
      addTerminalLine('[Docs] Generating README.md from project...', 'info');
      const settings = getApiSettings();
      const res = await fetch('/api/agent/docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceDir: state.currentDir, settings })
      });
      const data = await res.json();
      if (data.success) {
        addTerminalLine(`[Docs] README.md generated (${data.chars} chars): ${data.readmePath}`, 'success');
        loadFiles(state.currentDir);
      } else {
        addTerminalLine('[Docs] ' + data.error, 'error');
      }
    } catch (e) {
      addTerminalLine('[Docs] Error: ' + e.message, 'error');
    }
  };


  
  // ============================================
  // Autonomous 24/7 Agent Controller logic
  // ============================================
  let activeAutoTaskId = null;
  let autoRefreshInterval = null;

  async function loadAutonomousAgents() {
    try {
      const r = await fetch('/api/autonomous/config');
      const d = await r.json();
      if (d.success) {
        // Populate agents dropdown
        els.autoAgentSelect.innerHTML = d.agents.map(a => `<option value="${a.id}">${a.name} (&rlm;${a.role})</option>`).join('');
        
        // Populate custom agents list
        const customAgents = d.agents.filter(a => !['agent-1', 'agent-2', 'agent-3'].includes(a.id));
        if (els.customAgentsList) {
          if (customAgents.length === 0) {
            els.customAgentsList.innerHTML = '<div class="text-[10px] text-outline/50 text-center py-2">No custom agents yet</div>';
          } else {
            els.customAgentsList.innerHTML = customAgents.map(a => `
              <div class="flex items-center justify-between bg-surface-container-lowest border border-outline-variant/20 rounded p-1.5 text-xs">
                <div class="truncate flex-1">
                  <span class="font-bold text-on-surface block text-[11px]">${a.name}</span>
                  <span class="text-[9px] text-outline block">${a.role}</span>
                </div>
                <button class="text-error hover:text-error/80 px-2" onclick="deleteCustomAgent('${a.id}')" data-tip="Delete agent">
                  <i class="fas fa-trash-alt text-[10px]"></i>
                </button>
              </div>
            `).join('');
          }
        }
      }
    } catch (e) { console.error('Failed to load agents', e); }
  }

  async function deleteCustomAgent(id) {
    if (!confirm('Are you sure you want to delete this custom agent?')) return;
    try {
      const r = await fetch(`/api/autonomous/agents/${id}`, { method: 'DELETE' });
      const d = await r.json();
      if (d.success) {
        loadAutonomousAgents();
      }
    } catch (e) { console.error('Failed to delete agent', e); }
  }

  async function loadAutonomousTasks() {
    try {
      const r = await fetch('/api/autonomous/config');
      const d = await r.json();
      if (d.success) {
        if (!activeAutoTaskId && d.tasks && d.tasks.length > 0) {
          const runningTask = d.tasks.find(t => t.status === 'running');
          if (runningTask) {
            activeAutoTaskId = runningTask.id;
            if (autoRefreshInterval) clearInterval(autoRefreshInterval);
            autoRefreshInterval = setInterval(loadAutonomousTasks, 2000);
          } else {
            activeAutoTaskId = d.tasks[0].id;
          }
        }
        renderAutoTasks(d.tasks);
        if (activeAutoTaskId) {
          const activeTask = d.tasks.find(t => t.id === activeAutoTaskId);
          if (activeTask) {
            renderTaskDetails(activeTask);
            els.autoTaskEmptyState.classList.add('hidden');
            els.autoTaskDetailsPanel.classList.remove('hidden');
          }
        }
      }
    } catch (e) { console.error('Failed to load tasks', e); }
  }

  function renderAutoTasks(tasks) {
    if (tasks.length === 0) {
      els.autoTasksList.innerHTML = '<div class="text-xs text-outline/50 text-center py-4">No active tasks</div>';
      return;
    }
    els.autoTasksList.innerHTML = tasks.map(t => {
      const isAct = t.id === activeAutoTaskId;
      let statusHtml = '';
      if (t.status === 'running') statusHtml = '<span class="text-primary-fixed text-[10px]">Running</span>';
      else if (t.status === 'completed') statusHtml = '<span class="text-success text-[10px]">Completed</span>';
      else if (t.status === 'stopped') statusHtml = '<span class="text-outline text-[10px]">Stopped</span>';
      else statusHtml = `<span class="text-error text-[10px]">Error</span>`;

      return `
        <div class="auto-task-card ${isAct ? 'active' : ''}" onclick="selectAutoTask('${t.id}')">
          <div class="flex justify-between items-center mb-1">
            <span class="text-xs font-bold text-on-surface truncate max-w-[180px]">${t.name}</span>
            ${statusHtml}
          </div>
          <div class="flex justify-between items-center text-[10px] text-outline">
            <span>Agent: ${t.agentName}</span>
            <span>Requests: ${t.requestCount}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  window.selectAutoTask = async function(id) {
    activeAutoTaskId = id;
    els.autoTaskEmptyState.classList.add('hidden');
    els.autoTaskDetailsPanel.classList.remove('hidden');
    
    // Highlight selected card
    const cards = els.autoTasksList.querySelectorAll('.auto-task-card');
    cards.forEach(c => c.classList.remove('active'));
    
    // Poll updates immediately
    await loadAutonomousTasks();
    
    // Start interval if not already running
    if (autoRefreshInterval) clearInterval(autoRefreshInterval);
    autoRefreshInterval = setInterval(loadAutonomousTasks, 2000);
  };

  function renderTaskDetails(task) {
    els.autoTaskDetailName.textContent = task.name;
    els.autoTaskDetailAgent.textContent = task.agentName;
    
    els.autoTaskStatStatus.textContent = task.status === 'running' ? 'Running' : 
                                         task.status === 'completed' ? 'Completed' : 
                                         task.status === 'stopped' ? 'Stopped' : 'Error/Limit reached';
    els.autoTaskStatStatus.className = 'text-xs font-bold mt-1 ' + 
      (task.status === 'running' ? 'text-primary-fixed' : 
       task.status === 'completed' ? 'text-success' : 
       task.status === 'stopped' ? 'text-outline' : 'text-error');
    
    const secs = Math.floor(task.elapsedTime / 1000);
    const hrs = Math.floor(secs / 3600).toString().padStart(2, '0');
    const mins = Math.floor((secs % 3600) / 60).toString().padStart(2, '0');
    const scs = (secs % 60).toString().padStart(2, '0');
    els.autoTaskStatTime.textContent = `${hrs}:${mins}:${scs}`;
    
    const reqLimit = task.maxRequests > 0 ? task.maxRequests : '∞';
    els.autoTaskStatRequests.textContent = `${task.requestCount} / ${reqLimit}`;
    
    els.autoTaskStatDir.textContent = task.projectDir.split(/[\\/]/).pop();
    
    els.autoStopTaskBtn.disabled = task.status !== 'running';
    els.autoStopTaskBtn.style.opacity = task.status === 'running' ? '1' : '0.5';

    renderExecutionTree(task.tree);

    els.autoTaskLogs.innerHTML = task.logs.map(l => {
      let color = 'text-outline';
      if (l.type === 'success') color = 'text-success';
      if (l.type === 'warn') color = 'text-warning-dim';
      if (l.type === 'error') color = 'text-error';
      return `<div class="${color} py-0.5 border-b border-outline-variant/5">[${new Date(l.time).toLocaleTimeString()}] ${l.text}</div>`;
    }).join('');
    els.autoTaskLogs.scrollTop = els.autoTaskLogs.scrollHeight;
  }

  function renderExecutionTree(treeNodes) {
    if (!treeNodes || treeNodes.length === 0) {
      els.autoTaskTree.innerHTML = '<div class="text-xs text-outline/50 text-center py-4">No execution steps recorded</div>';
      return;
    }
    
    els.autoTaskTree.innerHTML = treeNodes.map(n => {
      let icon = '<i class="fas fa-info-circle text-outline"></i>';
      if (n.status === 'success') icon = '<i class="fas fa-check-circle text-success"></i>';
      else if (n.status === 'running') icon = '<i class="fas fa-spinner fa-spin text-primary-fixed"></i>';
      else if (n.status === 'error') icon = '<i class="fas fa-exclamation-circle text-error"></i>';

      const detailsHtml = n.details ? `<pre class="mt-1 text-[10px] text-outline/70 bg-surface-container-high/40 p-1.5 rounded overflow-x-auto">${n.details}</pre>` : '';

      return `
        <div class="tree-node-item ${n.status || 'success'}" style="margin-right: ${n.parentId === 'root' ? '25px' : '5px'};">
          <div class="flex items-center gap-2 flex-1">
            ${icon}
            <span class="font-semibold text-on-surface">${n.label}</span>
          </div>
          ${detailsHtml}
        </div>
      `;
    }).join('');
  }

  function setupAutonomousHandlers() {
    if (els.autoStartTaskBtn) {
      els.autoStartTaskBtn.addEventListener('click', async () => {
        const name = els.autoTaskName.value.trim();
        const agentId = els.autoAgentSelect.value;
        const goal = els.autoTaskGoal.value.trim();
        const maxHours = parseFloat(els.autoTaskHours.value) || 0;
        const maxRequests = parseInt(els.autoTaskRequests.value) || 0;
        
        if (!goal) {
          alert('Please enter a goal or task instructions!');
          return;
        }

        try {
          const r = await fetch('/api/autonomous/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, agentId, goal, maxHours, maxRequests, projectDir: state.currentDir }),
          });
          const d = await r.json();
          if (d.success) {
            els.autoTaskName.value = '';
            els.autoTaskGoal.value = '';
            els.autoTaskHours.value = '0';
            els.autoTaskRequests.value = '0';
            selectAutoTask(d.task.id);
          } else {
            alert('Failed to start task: ' + d.error);
          }
        } catch (err) {
          alert('Error launching task: ' + err.message);
        }
      });
    }

    if (els.autoStopTaskBtn) {
      els.autoStopTaskBtn.addEventListener('click', async () => {
        if (!activeAutoTaskId) return;
        try {
          const r = await fetch(`/api/autonomous/tasks/${activeAutoTaskId}/stop`, { method: 'POST' });
          const d = await r.json();
          if (d.success) {
            loadAutonomousTasks();
          }
        } catch (e) { console.error('Failed to stop task', e); }
      });
    }

    if (els.autoDeleteTaskBtn) {
      els.autoDeleteTaskBtn.addEventListener('click', async () => {
        if (!activeAutoTaskId) return;
        if (!confirm('Are you sure you want to delete this task archive completely?')) return;
        try {
          const r = await fetch(`/api/autonomous/tasks/${activeAutoTaskId}`, { method: 'DELETE' });
          const d = await r.json();
          if (d.success) {
            if (autoRefreshInterval) clearInterval(autoRefreshInterval);
            activeAutoTaskId = null;
            els.autoTaskEmptyState.classList.remove('hidden');
            els.autoTaskDetailsPanel.classList.add('hidden');
            loadAutonomousTasks();
          }
        } catch (e) { console.error('Failed to delete task', e); }
      });
    }

    if (els.autoAddAgentBtn) {
      els.autoAddAgentBtn.addEventListener('click', async () => {
        const name = els.customAgentName.value.trim();
        const role = els.customAgentRole.value.trim();
        const systemPrompt = els.customAgentPrompt.value.trim();
        
        if (!name || !role || !systemPrompt) {
          alert('Please fill in all fields to add a custom agent!');
          return;
        }

        try {
          const r = await fetch('/api/autonomous/agents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agent: { name, role, systemPrompt, model: 'mimo-v2.5-pro', provider: 'default' } })
          });
          const d = await r.json();
          if (d.success) {
            els.customAgentName.value = '';
            els.customAgentRole.value = '';
            els.customAgentPrompt.value = '';
            alert('Agent saved successfully!');
            loadAutonomousAgents();
          }
        } catch (e) { alert('Error saving agent: ' + e.message); }
      });
    }
  }

  
  async function autoSaveNormalChatAssets(chat, fullContent) {
    const wsDir = chat.projectDir || `normal_project_${chat.id}`;
    
    if (fullContent) {
      const blocks = [];
      const regex = /```(\w*)\n([\s\S]*?)```/g;
      let match;
      while ((match = regex.exec(fullContent)) !== null) {
        const lang = match[1] || 'text';
        const code = match[2];
        blocks.push({ lang, code });
      }

      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        const code = block.code.trim();
        const lang = block.lang.trim().toLowerCase();
        const ext = { html: '.html', htm: '.html', css: '.css', js: '.js', javascript: '.js', python: '.py', php: '.php', json: '.json', sql: '.sql', bash: '.sh', sh: '.sh' }[lang] || '.txt';

        let fname = '';
        const blockIndex = fullContent.indexOf(block.code);
        if (blockIndex !== -1) {
          const beforeText = fullContent.substring(Math.max(0, blockIndex - 150), blockIndex);
          const fileMatch = beforeText.match(/(?:file|filename|File|Filename|save as)[:\s]+([a-zA-Z0-9_\-\.]+\.[a-zA-Z0-9]+)/i);
          if (fileMatch) {
            fname = fileMatch[1].trim();
          }
        }

        if (!fname) {
          const hash = simpleHash(code);
          fname = `generated_${hash}${ext}`;
        }

        const filePath = `${wsDir}/${fname}`;
        try {
          await fetch('/api/files/write', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: filePath, content: code })
          });
          addTerminalLine(`✓ Auto-saved code block: ${fname}`, 'success');
        } catch (e) {
          console.error('Auto-save block error:', e);
        }
      }
    }

    // Save all conversations (chat history) inside chat_history.md
    let historyMd = `# Chat History - ${chat.title || 'Normal Chat'}\n\n`;
    chat.messages.forEach(msg => {
      const roleName = msg.role === 'user' ? 'USER' : 'AI';
      historyMd += `## ${roleName}\n\n${msg.content}\n\n`;
      if (msg.thinking) {
        historyMd += `### Thinking\n\n${msg.thinking}\n\n`;
      }
      historyMd += `---\n\n`;
    });

    const historyFilePath = `${wsDir}/chat_history.md`;
    try {
      await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: historyFilePath, content: historyMd })
      });
      addTerminalLine(`✓ Saved chat history to ${historyFilePath}`, 'success');
    } catch (e) {
      console.error('Auto-save history error:', e);
    }

    if (state.mode === 'chat' && state.activeChatId === chat.id) {
      loadFiles(state.currentDir);
    }
  }

  // Global delete message handler
  window.deleteMessage = function (index, type) {
    if (!confirm('Delete this message?')) return;
    const chat = state.chats.find(c => c.id === state.activeChatId);
    if (!chat) return;
    if (type === 'pro') {
      if (Array.isArray(chat.proMessages)) {
        chat.proMessages.splice(index, 1);
        state.proChatMessages = chat.proMessages;
        saveChats();
        renderProMessages(state.proChatMessages);
      }
    } else {
      if (Array.isArray(chat.messages)) {
        chat.messages.splice(index, 1);
        saveChats();
        renderMessages(chat.messages);
        autoSaveNormalChatAssets(chat, '');
      }
    }
  };

  marked.setOptions({ breaks: true, gfm: true, headerIds: false, mangle: false });
  document.addEventListener('DOMContentLoaded', enhancedInit);
})();
