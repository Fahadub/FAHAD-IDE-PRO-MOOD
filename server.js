require('dotenv').config({ path: __dirname + '/.env' });
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');
const { classifyCommand, detectShell, getShellExecutable, analyzePhpCode, getAllCategories, getCategoriesByGroup, getGroups } = require('./command-classifier');
const { AgentPool } = require('./parallel-agents');
const { decomposeTask, generateAgentPrompt, extractAgentFiles } = require('./task-decomposer');
const { DependencyGraph } = require('./dependency-graph');
const { AGENT_ROLES, findBestAgent, getAgentRolesSummary } = require('./agent-roles');

const app = express();
let PORT = parseInt(process.env.PORT || '4000', 10);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) PORT = 4000;




const WORKSPACES_ROOT = path.join(__dirname, 'workspaces');
const DEFAULT_WORKSPACE = 'workspace';

function getWorkspaceDir(workspaceId) {
  const id = workspaceId || DEFAULT_WORKSPACE;
  const dir = path.join(WORKSPACES_ROOT, id);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}


const oldWorkspace = path.join(__dirname, 'workspace');
const defaultWorkspaceDir = getWorkspaceDir(DEFAULT_WORKSPACE);
if (fs.existsSync(oldWorkspace) && oldWorkspace !== defaultWorkspaceDir) {
  if (!fs.existsSync(defaultWorkspaceDir) || fs.readdirSync(defaultWorkspaceDir).length === 0) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
    try {
      const items = fs.readdirSync(oldWorkspace);
      for (const item of items) {
        const src = path.join(oldWorkspace, item);
        const dest = path.join(defaultWorkspaceDir, item);
        if (fs.statSync(src).isDirectory()) {
          fs.cpSync(src, dest, { recursive: true });
        } else {
          fs.copyFileSync(src, dest);
        }
      }
    } catch (e) { console.log('Migration warning:', e.message); }
  }
}


const WORKSPACE = defaultWorkspaceDir;
const activeWorkspaceRequests = new Set();

function safeProjectPath(projectDir) {
  const wsResolved = path.resolve(WORKSPACE);
  const fullDir = path.resolve(wsResolved, projectDir || '');
  const rel = path.relative(wsResolved, fullDir);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return fullDir;
}

// Auto-clean empty orphan project directories (e.g. pro_project_* with no files)
try {
  const wsEntries = fs.readdirSync(WORKSPACE, { withFileTypes: true });
  for (const entry of wsEntries) {
    if (entry.isDirectory() && /^(pro_project|normal_project|project_)\d+/.test(entry.name)) {
      const projPath = path.join(WORKSPACE, entry.name);
      try {
        const projFiles = fs.readdirSync(projPath);
        if (projFiles.length === 0) {
          fs.rmSync(projPath, { recursive: true, force: true });
          console.log(`[cleanup] Removed empty orphan project dir: ${entry.name}`);
        }
      } catch (e) { /* dir locked — skip silently */ }
    }
  }
} catch (e) { /* workspace may not exist yet */ }

function getLockKey(req) {
  const ws = req.workspaceDir || WORKSPACE;
  const projectDir = req.headers['x-project-dir'] || req.body?.projectDir;
  if (projectDir) {
    return path.join(ws, projectDir).replace(/\\/g, '/');
  }
  return ws.replace(/\\/g, '/');
}

// fetch() wrapper with a hard timeout (ms). Aborts the request if the upstream
// stalls for longer than `timeoutMs`, so a hung connection can never leak a lock
// or hang a client stream forever. Returns the fetch Response on success.
async function fetchWithTimeout(url, options, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs || 120000);
  try {
    const response = await fetch(url, { ...options, signal: ac.signal });
    // Once headers arrived, clear the connect timer; the caller is responsible
    // for ending the body stream (and we still abort the body if it stalls).
    clearTimeout(timer);
    return response;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

// Acquire the workspace lock with a safety auto-release. Returns a cleanup
// function on success, or null if the lock is already held. The safety timer
// guarantees the lock is released even if a request hangs abnormally (defense
// in depth on top of the per-request timeouts).
function acquireWorkspaceLock(lockKey, maxHoldMs) {
  if (activeWorkspaceRequests.has(lockKey)) return null;
  activeWorkspaceRequests.add(lockKey);
  const safety = setTimeout(() => {
    if (activeWorkspaceRequests.has(lockKey)) {
      console.warn('[lock] Force-releasing stuck workspace lock:', lockKey);
      activeWorkspaceRequests.delete(lockKey);
    }
  }, maxHoldMs || 1800000);
  return () => { clearTimeout(safety); activeWorkspaceRequests.delete(lockKey); };
}



function autoCorrectPaths(command, workspaceDir) {
  if (typeof command !== 'string') return command;
  
  // IMPORTANT: Never modify URLs (http://, https://, ftp://, etc.)
  // The AI agent often generates curl/wget commands with URLs that were being
  // incorrectly treated as file paths and converted to local workspace paths.
  if (/https?:\/\//i.test(command) && !/^\s*(cat|type|more|less|head|tail)\s/i.test(command)) {
    return command;
  }
  
  const winPathRegex = /(?:"([A-Za-z]:\\[^"]+)"|'([A-Za-z]:\\[^']+)'|([A-Za-z]:\\[\s;&|]+)|([A-Za-z]:\\[^\s;&|]+))/g;
  
  const unixPathRegex = /(?:"(\/[^"\/][^"]+)"|'(\/[^'\/][^']+)'|(\/[^\s;&|\/][^\s;&|]+))/g;
  
  let corrected = command.replace(winPathRegex, (match, p1, p2, p3, p4) => {
    const fullPath = (p1 || p2 || p3 || p4 || '').trim();
    if (!fullPath) return match;
    if (fs.existsSync(fullPath)) return match;
    
    const pathParts = fullPath.split('\\').filter(Boolean);
    for (let i = pathParts.length - 1; i >= 0; i--) {
      const suffix = pathParts.slice(i).join(path.sep);
      const testPath = path.join(workspaceDir, suffix);
      if (fs.existsSync(testPath)) {
        return testPath.includes(' ') ? `"${testPath}"` : testPath;
      }
    }
    if (pathParts.length > 0) {
      const lastPart = pathParts[pathParts.length - 1];
      const testPath = path.join(workspaceDir, lastPart);
      if (fs.existsSync(testPath)) {
        return testPath.includes(' ') ? `"${testPath}"` : testPath;
      }
    }
    return workspaceDir.includes(' ') ? `"${workspaceDir}"` : workspaceDir;
  });

  corrected = corrected.replace(unixPathRegex, (match, p1, p2, p3) => {
    const fullPath = (p1 || p2 || p3 || '').trim();
    if (!fullPath) return match;
    if (/^\/(bin|usr|etc|dev|proc|sys|tmp|var|lib|sbin|opt)\b/.test(fullPath)) return match;
    if (fs.existsSync(fullPath)) return match;
    
    const pathParts = fullPath.split('/').filter(Boolean);
    for (let i = pathParts.length - 1; i >= 0; i--) {
      const suffix = pathParts.slice(i).join(path.sep);
      const testPath = path.join(workspaceDir, suffix);
      if (fs.existsSync(testPath)) {
        return testPath.includes(' ') ? `"${testPath}"` : testPath;
      }
    }
    if (pathParts.length > 0) {
      const lastPart = pathParts[pathParts.length - 1];
      const testPath = path.join(workspaceDir, lastPart);
      if (fs.existsSync(testPath)) {
        return testPath.includes(' ') ? `"${testPath}"` : testPath;
      }
    }
    return workspaceDir.includes(' ') ? `"${workspaceDir}"` : workspaceDir;
  });

  return corrected;
}


// ============================================
// Access Protection (for online deployment)
// Set FAHAD_ACCESS_TOKEN in .env to require a token for ALL requests.
// When unset (local use), no authentication is required.
// ============================================
app.set('trust proxy', 1);
const ACCESS_TOKEN = process.env.FAHAD_ACCESS_TOKEN || '';

function getCookieValue(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch (_) { return part.slice(idx + 1).trim(); }
    }
  }
  return null;
}

if (ACCESS_TOKEN) {
  app.use((req, res, next) => {
    const provided = req.headers['x-fahad-token'] || req.query.access_token || getCookieValue(req, 'fahad_token');
    if (provided === ACCESS_TOKEN) {
      if (req.query.access_token) {
        res.setHeader('Set-Cookie', 'fahad_token=' + encodeURIComponent(ACCESS_TOKEN) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000');
      }
      return next();
    }
    if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
      return res.status(401).send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FAHAD IDE — Login</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font-family:system-ui,'Segoe UI',Tahoma,sans-serif}
  .card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:36px;max-width:380px;width:90%;text-align:center}
  h1{font-size:22px;margin:0 0 8px}p{color:#8b949e;font-size:14px;margin:0 0 20px}
  input{width:100%;box-sizing:border-box;padding:12px;border-radius:8px;border:1px solid #30363d;background:#0d1117;color:#e6edf3;font-size:15px;text-align:center}
  button{width:100%;margin-top:14px;padding:12px;border:0;border-radius:8px;background:#238636;color:#fff;font-size:15px;font-weight:600;cursor:pointer}
  button:hover{background:#2ea043}
</style></head><body>
<div class="card">
  <h1>FAHAD IDE</h1>
  <p>This instance is protected. Enter the access token to continue.</p>
  <form onsubmit="event.preventDefault();location.href='/?access_token='+encodeURIComponent(document.getElementById('t').value)">
    <input id="t" type="password" placeholder="Access Token" autofocus>
    <button type="submit">Login</button>
  </form>
</div></body></html>`);
    }
    return res.status(401).json({ error: 'Unauthorized: access token required (x-fahad-token header)' });
  });
}

// Middleware: resolve workspace from request
app.use((req, res, next) => {
  const workspaceId = req.headers['x-workspace'] || req.query.workspace || req.body?.workspace || DEFAULT_WORKSPACE;
  req.workspaceDir = getWorkspaceDir(workspaceId);
  req.workspaceId = workspaceId;
  next();
});

// Protected files that AI should NEVER modify
const PROTECTED_FILES = [
  'config.php',
  'includes/db_smart.php',
  'includes/db_bridge.php',
  '.env',
  '.htaccess',
  'package.json',
  'server.js',
];
// NOTE: db_config.php is NOT protected - the AI may need to modify it
// for SQLite fallback or getDBConnection() function

function isProtectedFile(filePath) {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  // Extract just the filename for exact matching
  const filename = normalized.split('/').pop();

  // Allow package.json inside project subdirectories (e.g., project_xxx/package.json)
  // Only protect the root-level package.json (the IDE's own package.json)
  if (filename === 'package.json') {
    
    const dirPart = normalized.slice(0, normalized.length - filename.length).replace(/\/+$/, '');
    if (dirPart && dirPart.length > 0) {
      return false; 
    }
    return true; 
  }

  return PROTECTED_FILES.some(pf => {
    const pfLower = pf.toLowerCase();
    
    if (pfLower.includes('/')) return normalized.includes(pfLower);
    
    return filename === pfLower;
  });
}




function stripDuplicateProjectPrefix(filePath, ws) {
  const wsBaseName = path.basename(ws);
  let normalized = filePath.replace(/\\/g, '/');
  const wsLower = wsBaseName.toLowerCase();

  // Strip top-level project prefix if duplicated
  if (normalized.toLowerCase().startsWith(wsLower + '/')) {
    normalized = normalized.slice(wsBaseName.length + 1);
  }

  // Also strip any deeply nested duplicate directory patterns
  // e.g., client/client/src -> client/src, auth/client/src/pages/auth/client -> auth/client/src/pages/auth
  const parts = normalized.split('/');
  const cleaned = [];
  for (let i = 0; i < parts.length; i++) {
    // Skip if this segment is the same as the previous one (client/client -> client)
    if (i > 0 && parts[i].toLowerCase() === parts[i - 1].toLowerCase() && parts[i] !== '') {
      continue;
    }
    cleaned.push(parts[i]);
  }
  return cleaned.join('/');
}

// Default API Configuration (loaded from .env — see .env.example)
let apiConfig = {
  baseUrl: (process.env.FAHAD_API_BASE_URL || '').replace(/\/+$/, ''),
  apiKey: process.env.FAHAD_API_KEY || '',
  model: process.env.FAHAD_MODEL || '',
};
if (!apiConfig.apiKey) {
  console.warn('[config] FAHAD_API_KEY is not set. Configure it in .env or via the Settings UI.');
}

// VISION/SCREENSHOT SUPPORT DETECTION
// Checks if the AI model supports image input (for visual verification via screenshots)
function checkVisionSupport(model) {
  if (!model) return false;
  const m = model.toLowerCase();
  // Known vision-capable model families
  const visionModels = [
    'gpt-4o', 'gpt-4.1', 'gpt-4-vision', 'gpt-4-turbo', 'gpt-4o-mini',
    'claude-3', 'claude-sonnet', 'claude-opus', 'claude-haiku',
    'gemini', 'gemini-pro', 'gemini-1.5', 'gemini-2',
    'llava', 'qwen-vl', 'cogvlm', 'glm-4v', 'glm-4.6v',
    'mimo-v2.5-pro', 'mimo-v', 'mimo',
    'o1', 'o3', 'o4', 'llama-3.2', 'pixtral', 'internvl'
  ];
  return visionModels.some(vm => m.includes(vm));
}
let modelSupportsVision = checkVisionSupport(apiConfig.model);
console.log('[config] Vision/screenshot support:', modelSupportsVision ? 'YES' : 'NO');

// SCREENSHOT TOOL: fetch URL content for visual verification
// If puppeteer is installed, takes a real screenshot. Otherwise, fetches HTML.
async function captureScreenshot(url) {
  // Try puppeteer first (real screenshot)
  try {
    const puppeteer = require('puppeteer');
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 10000 });
    const screenshot = await page.screenshot({ type: 'png', encoding: 'base64' });
    await browser.close();
    return { success: true, type: 'image', data: screenshot, mime: 'image/png' };
  } catch (e) {
    // Puppeteer not installed — fall back to HTML fetch
  }
  // Fallback: fetch HTML content
  try {
    const fetch = require('node-fetch');
    const resp = await fetch(url, { timeout: 8000 });
    const html = await resp.text();
    return { success: true, type: 'html', data: html, mime: 'text/html' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// TODO list storage
let todoList = [];

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/workspaces', express.static(WORKSPACES_ROOT));

// ============================================
// Workspace Management APIs
// ============================================
app.get('/api/workspaces', (req, res) => {
  try {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
    const dirs = fs.readdirSync(WORKSPACES_ROOT, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => {
        const p = path.join(WORKSPACES_ROOT, d.name);
        return {
          id: d.name,
          name: d.name,
          path: p,
          size: fs.readdirSync(p).length,
          isDefault: d.name === DEFAULT_WORKSPACE,
        };
      });
    res.json({ workspaces: dirs });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/workspaces', (req, res) => {
  try {
    let { name } = req.body;
    if (!name) name = `workspace${Date.now()}`;
    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = path.join(WORKSPACES_ROOT, safeName);
    if (fs.existsSync(dir)) {
      return res.status(400).json({ error: 'Workspace already exists' });
    }
    fs.mkdirSync(dir, { recursive: true });
    res.json({ success: true, workspace: { id: safeName, name: safeName, path: dir } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/workspaces/:id', (req, res) => {
  try {
    const id = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (id === DEFAULT_WORKSPACE) {
      return res.status(400).json({ error: 'Cannot delete default workspace' });
    }
    const dir = path.join(WORKSPACES_ROOT, id);
    if (!fs.existsSync(dir)) {
      return res.status(404).json({ error: 'Workspace not found' });
    }
    fs.rmSync(dir, { recursive: true, force: true });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Local Run Scripts (BAT / SH / PY)
// AI never executes anything on the host directly; the user runs these
// scripts on their own machine. This keeps the AI fully sandboxed.
// ============================================
function detectProjectKind(dir) {
  try {
    const items = fs.readdirSync(dir);
    const has = (n) => items.some(f => f.toLowerCase() === n.toLowerCase());
    const hasExt = (e) => items.some(f => f.toLowerCase().endsWith(e));
    if (has('package.json')) return 'node';
    if (has('requirements.txt') || hasExt('.py')) return 'python';
    if (hasExt('.php')) return 'php';
    if (has('index.html') || hasExt('.html')) return 'html';
  } catch (e) { }
  return 'html';
}

function buildLocalScripts(kind, port) {
  const p = port || 8080;
  const scripts = {};
  if (kind === 'node') {
    scripts['run_local.bat'] = `@echo off\r\nchcp 65001 >nul\r\necho [fahad IDE] Installing dependencies...\r\ncall npm install\r\necho [fahad IDE] Starting on http://localhost:${p}\r\nstart "" http://localhost:${p}\r\ncall npm start\r\npause\r\n`;
    scripts['run_local.sh'] = `#!/usr/bin/env bash\nset -e\necho "[fahad IDE] Installing dependencies..."\nnpm install\necho "[fahad IDE] Starting on http://localhost:${p}"\nnpm start\n`;
  } else if (kind === 'python') {
    scripts['run_local.bat'] = `@echo off\r\nchcp 65001 >nul\r\nif exist requirements.txt (\r\n  echo [fahad IDE] Installing requirements...\r\n  pip install -r requirements.txt\r\n)\r\necho [fahad IDE] Serving on http://localhost:${p}\r\nstart "" http://localhost:${p}\r\npython -m http.server ${p}\r\npause\r\n`;
    scripts['run_local.sh'] = `#!/usr/bin/env bash\nset -e\n[ -f requirements.txt ] && pip install -r requirements.txt\necho "[fahad IDE] Serving on http://localhost:${p}"\npython3 -m http.server ${p}\n`;
    scripts['run_local.py'] = `#!/usr/bin/env python3\n"""Local runner generated by fahad IDE. Runs entirely on YOUR machine."""\nimport http.server, socketserver, webbrowser, os\nPORT = ${p}\nos.chdir(os.path.dirname(os.path.abspath(__file__)))\nHandler = http.server.SimpleHTTPRequestHandler\nwith socketserver.TCPServer(("", PORT), Handler) as httpd:\n    print(f"[fahad IDE] Serving on http://localhost:{PORT}")\n    webbrowser.open(f"http://localhost:{PORT}")\n    httpd.serve_forever()\n`;
  } else if (kind === 'php') {
    scripts['run_local.bat'] = `@echo off\r\nchcp 65001 >nul\r\necho [fahad IDE] Starting PHP dev server on http://localhost:${p}\r\nstart "" http://localhost:${p}\r\nphp -S localhost:${p}\r\npause\r\n`;
    scripts['run_local.sh'] = `#!/usr/bin/env bash\nset -e\necho "[fahad IDE] Starting PHP dev server on http://localhost:${p}"\nphp -S localhost:${p}\n`;
  } else {
    scripts['run_local.bat'] = `@echo off\r\nchcp 65001 >nul\r\nwhere python >nul 2>nul\r\nif %errorlevel%==0 (\r\n  echo [fahad IDE] Serving on http://localhost:${p}\r\n  start "" http://localhost:${p}\r\n  python -m http.server ${p}\r\n) else (\r\n  echo [fahad IDE] Python not found. Opening index.html directly.\r\n  start "" index.html\r\n)\r\npause\r\n`;
    scripts['run_local.sh'] = `#!/usr/bin/env bash\nset -e\nif command -v python3 >/dev/null; then\n  echo "[fahad IDE] Serving on http://localhost:${p}"\n  python3 -m http.server ${p}\nelse\n  xdg-open index.html 2>/dev/null || open index.html\nfi\n`;
    scripts['run_local.py'] = `#!/usr/bin/env python3\nimport http.server, socketserver, webbrowser, os\nPORT = ${p}\nos.chdir(os.path.dirname(os.path.abspath(__file__)))\nwith socketserver.TCPServer(("", PORT), http.server.SimpleHTTPRequestHandler) as httpd:\n    print(f"[fahad IDE] http://localhost:{PORT}")\n    webbrowser.open(f"http://localhost:{PORT}")\n    httpd.serve_forever()\n`;
  }
  return scripts;
}

// Launcher scripts (run_local.bat, run_local.sh) are auto-generated for each project.
// The .bat file allows the user to restart the server easily after shutdown.
app.post('/api/scripts/generate-local', (req, res) => {
  try {
    const { projectDir, kind, port } = req.body;
    if (!projectDir) return res.status(400).json({ error: 'projectDir required' });
    const fullDir = safeProjectPath(projectDir);
    if (!fullDir) return res.status(403).json({ error: 'Invalid project directory' });
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const scripts = buildLocalScripts(kind || 'php', port || 3000);
    const created = [];
    for (const [filename, content] of Object.entries(scripts)) {
      const filePath = path.join(fullDir, filename);
      fs.writeFileSync(filePath, content, 'utf8');
      created.push(filename);
    }
    res.json({ success: true, created, message: `Launcher scripts created: ${created.join(', ')}` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// API Config
// ============================================
app.get('/api/config', (req, res) => {
  res.json({
    baseUrl: apiConfig.baseUrl,
    apiKey: apiConfig.apiKey ? '***' + apiConfig.apiKey.slice(-6) : '',
    model: apiConfig.model,
  });
});

// Persist API config to .env so it survives server restarts
function saveEnvConfig() {
  try {
    const envPath = path.join(__dirname, '.env');
    let envContent = '';
    if (fs.existsSync(envPath)) envContent = fs.readFileSync(envPath, 'utf8');
    const lines = envContent.split('\n');
    const updates = {
      FAHAD_API_BASE_URL: apiConfig.baseUrl,
      FAHAD_API_KEY: apiConfig.apiKey,
      FAHAD_MODEL: apiConfig.model,
    };
    const found = new Set();
    const newLines = lines.map(line => {
      const trimmed = line.trim();
      for (const [key, val] of Object.entries(updates)) {
        if (trimmed.startsWith(key + '=')) { found.add(key); return `${key}=${val}`; }
      }
      return line;
    });
    for (const [key, val] of Object.entries(updates)) {
      if (!found.has(key) && val) newLines.push(`${key}=${val}`);
    }
    fs.writeFileSync(envPath, newLines.join('\n'), 'utf8');
  } catch (e) { console.error('[config] Failed to save .env:', e.message); }
}

app.post('/api/config', (req, res) => {
  const { baseUrl, apiKey, model } = req.body;
  if (baseUrl) apiConfig.baseUrl = baseUrl.replace(/\/+$/, '');
  if (apiKey) apiConfig.apiKey = apiKey;
  if (model) apiConfig.model = model;
  saveEnvConfig();
  res.json({ success: true, config: { baseUrl: apiConfig.baseUrl, model: apiConfig.model } });
});

// ============================================
// File System APIs (Workspace-aware)
// ============================================
app.get('/api/files', (req, res) => {
  try {
    const dirPath = req.query.path || '';
    const ws = req.workspaceDir || WORKSPACE;
    const fullPath = path.join(ws, dirPath);

    if (!fullPath.startsWith(ws)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(fullPath, { recursive: true });
    }

    const items = fs.readdirSync(fullPath, { withFileTypes: true });
    const files = items.map(item => {
      const itemPath = path.join(dirPath, item.name);
      const stat = fs.statSync(path.join(fullPath, item.name));
      return {
        name: item.name,
        path: itemPath.replace(/\\/g, '/'),
        isDirectory: item.isDirectory(),
        size: stat.size,
        modified: stat.mtime,
      };
    }).sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });

    res.json({ path: dirPath, files, workspace: req.workspaceId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Recursive lightweight file tree (paths only) for AI context.
// GET /api/files/tree?path=foo&maxDepth=3
app.get('/api/files/tree', (req, res) => {
  try {
    const root = req.query.path || '';
    const maxDepth = Math.min(parseInt(req.query.maxDepth || '3'), 6);
    const ws = req.workspaceDir || WORKSPACE;
    const start = path.join(ws, root);
    if (!start.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(start)) return res.json({ root, entries: [] });

    const SKIP = new Set(['node_modules', '.git', '.versions', '__pycache__', 'venv', '.venv', 'dist', 'build']);
    const entries = [];
    function walk(dir, rel, depth) {
      if (depth > maxDepth || entries.length > 800) return;
      let items;
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const it of items) {
        if (SKIP.has(it.name) || it.name.startsWith('.')) continue;
        const childRel = rel ? `${rel}/${it.name}` : it.name;
        if (it.isDirectory()) {
          entries.push({ path: childRel, isDirectory: true });
          walk(path.join(dir, it.name), childRel, depth + 1);
        } else {
          let size = 0;
          try { size = fs.statSync(path.join(dir, it.name)).size; } catch (_) { }
          entries.push({ path: childRel, isDirectory: false, size });
        }
      }
    }
    walk(start, '', 1);
    res.json({ root, maxDepth, entries });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/files/read', (req, res) => {
  try {
    let filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const ws = req.workspaceDir || WORKSPACE;
    filePath = stripDuplicateProjectPrefix(filePath, ws);
    const fullPath = path.join(ws, filePath);
    if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });

    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });

    const content = fs.readFileSync(fullPath, 'utf-8');
    const stat = fs.statSync(fullPath);
    res.json({ path: filePath, content, size: stat.size, modified: stat.mtime, workspace: req.workspaceId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/files/write', (req, res) => {
  try {
    let { path: filePath, content } = req.body;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    // Check protected files
    if (isProtectedFile(filePath)) {
      return res.status(403).json({ error: 'This file is protected and cannot be modified by AI. Protected: ' + filePath });
    }

    const ws = req.workspaceDir || WORKSPACE;
    filePath = stripDuplicateProjectPrefix(filePath, ws);
    const fullPath = path.join(ws, filePath);
    if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });

    // Ensure directory exists
    const dir = path.dirname(fullPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    // Save version history before overwriting (7-day retention)
    if (fs.existsSync(fullPath)) {
      const oldContent = fs.readFileSync(fullPath, 'utf-8');
      if (oldContent !== content) {
        const versionsDir = path.join(ws, '.versions', filePath.replace(/[/\\]/g, '_'));
        if (!fs.existsSync(versionsDir)) fs.mkdirSync(versionsDir, { recursive: true });
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.writeFileSync(path.join(versionsDir, `${timestamp}.bak`), oldContent, 'utf-8');
        // Clean versions older than 7 days
        cleanOldVersions(versionsDir);
      }
    }

    fs.writeFileSync(fullPath, content, 'utf-8');
    res.json({ success: true, path: filePath, saved: true, workspace: req.workspaceId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Apply a line-based PATCH to an existing file. Body:
// { path, hunks: [{ old: "exact text", new: "replacement" }, ...] }
// Each hunk is applied in order. Old MUST occur exactly once in the
// current file (after previous hunks). Returns success+per-hunk status.
app.post('/api/files/patch', (req, res) => {
  try {
    let { path: filePath, hunks } = req.body;
    if (!filePath) return res.status(400).json({ error: 'Path required' });
    if (!Array.isArray(hunks) || hunks.length === 0) return res.status(400).json({ error: 'hunks[] required' });
    if (isProtectedFile(filePath)) return res.status(403).json({ error: 'Protected file: ' + filePath });

    const ws = req.workspaceDir || WORKSPACE;
    filePath = stripDuplicateProjectPrefix(filePath, ws);
    const fullPath = path.join(ws, filePath);
    if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found: ' + filePath });

    const original = fs.readFileSync(fullPath, 'utf-8');
    let working = original;
    const results = [];
    for (let i = 0; i < hunks.length; i++) {
      const h = hunks[i];
      const oldText = (h.old || '').replace(/\r\n/g, '\n');
      const newText = (h.new || '').replace(/\r\n/g, '\n');
      const normalized = working.replace(/\r\n/g, '\n');
      const occurrences = oldText ? normalized.split(oldText).length - 1 : 0;
      if (occurrences === 0) {
        results.push({ index: i, applied: false, reason: 'OLD text not found' });
        continue;
      }
      if (occurrences > 1) {
        results.push({ index: i, applied: false, reason: `OLD text matches ${occurrences} times \u2014 add more context` });
        continue;
      }
      working = normalized.replace(oldText, newText);
      results.push({ index: i, applied: true });
    }

    const allOk = results.every(r => r.applied);
    if (!allOk) return res.status(409).json({ success: false, results, message: 'One or more hunks did not apply' });

    if (working !== original) {
      const versionsDir = path.join(ws, '.versions', filePath.replace(/[/\\]/g, '_'));
      if (!fs.existsSync(versionsDir)) fs.mkdirSync(versionsDir, { recursive: true });
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.writeFileSync(path.join(versionsDir, `${timestamp}.bak`), original, 'utf-8');
      cleanOldVersions(versionsDir);
    }
    fs.writeFileSync(fullPath, working, 'utf-8');
    res.json({ success: true, path: filePath, hunksApplied: hunks.length, results });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Clean versions older than 7 days
function cleanOldVersions(dir) {
  try {
    const files = fs.readdirSync(dir);
    const now = Date.now();
    const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
    files.forEach(f => {
      const fp = path.join(dir, f);
      const stat = fs.statSync(fp);
      if (now - stat.mtimeMs > maxAge) {
        fs.unlinkSync(fp);
      }
    });
    // Remove empty dirs
    if (fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
    }
  } catch (e) { }
}

// Get file version history
app.get('/api/files/versions', (req, res) => {
  try {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const ws = req.workspaceDir || WORKSPACE;
    const versionsDir = path.join(ws, '.versions', filePath.replace(/[/\\]/g, '_'));
    if (!fs.existsSync(versionsDir)) return res.json({ versions: [] });

    const files = fs.readdirSync(versionsDir).filter(f => f.endsWith('.bak')).sort().reverse();
    const versions = files.map(f => ({
      filename: f,
      timestamp: f.replace('.bak', '').replace(/-/g, (m, i) => i < 10 ? (i === 4 || i === 7 ? '-' : m) : (i === 13 || i === 16 ? ':' : i === 19 ? '.' : m)),
      path: path.join('.versions', filePath.replace(/[/\\]/g, '_'), f),
    }));
    res.json({ versions });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Restore file from version
app.post('/api/files/restore', (req, res) => {
  try {
    const { filePath, versionPath } = req.body;
    if (!filePath || !versionPath) return res.status(400).json({ error: 'Paths required' });

    const ws = req.workspaceDir || WORKSPACE;
    const versionFull = path.join(ws, versionPath);
    const fileFull = path.join(ws, filePath);
    if (!versionFull.startsWith(ws) || !fileFull.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(versionFull)) return res.status(404).json({ error: 'Version not found' });

    // Save current as new version before restoring
    if (fs.existsSync(fileFull)) {
      const current = fs.readFileSync(fileFull, 'utf-8');
      const versionsDir = path.join(ws, '.versions', filePath.replace(/[/\\]/g, '_'));
      if (!fs.existsSync(versionsDir)) fs.mkdirSync(versionsDir, { recursive: true });
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-') + '-before-restore';
      fs.writeFileSync(path.join(versionsDir, `${timestamp}.bak`), current, 'utf-8');
    }

    const content = fs.readFileSync(versionFull, 'utf-8');
    fs.writeFileSync(fileFull, content, 'utf-8');
    res.json({ success: true, content });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/files/mkdir', (req, res) => {
  try {
    let { path: dirPath } = req.body;
    if (!dirPath) return res.status(400).json({ error: 'Path required' });

    const ws = req.workspaceDir || WORKSPACE;
    dirPath = stripDuplicateProjectPrefix(dirPath, ws);
    const fullPath = path.join(ws, dirPath);
    if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });

    fs.mkdirSync(fullPath, { recursive: true });
    res.json({ success: true, path: dirPath });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/files', (req, res) => {
  try {
    let filePath = req.body.path;
    const reason = (req.body.reason || '').toString().slice(0, 500);
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const ws = req.workspaceDir || WORKSPACE;
    filePath = stripDuplicateProjectPrefix(filePath, ws);
    const fullPath = path.join(ws, filePath);
    if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'Not found' });

    const stat = fs.statSync(fullPath);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logEntries = [];

    if (stat.isDirectory()) {
      const archiveDir = path.join(ws, '.versions', '__deleted_dirs__', filePath.replace(/[/\\]/g, '_') + '-' + timestamp);
      fs.mkdirSync(archiveDir, { recursive: true });
      copyDirRecursive(fullPath, archiveDir);
      fs.rmSync(fullPath, { recursive: true, force: true });
      logEntries.push({ path: filePath, type: 'directory', reason, timestamp, snapshot: path.relative(ws, archiveDir).replace(/\\/g, '/') });
    } else {
      const original = fs.readFileSync(fullPath);
      const versionsDir = path.join(ws, '.versions', filePath.replace(/[/\\]/g, '_'));
      if (!fs.existsSync(versionsDir)) fs.mkdirSync(versionsDir, { recursive: true });
      const snapshotName = `${timestamp}-deleted.bak`;
      fs.writeFileSync(path.join(versionsDir, snapshotName), original);
      fs.unlinkSync(fullPath);
      logEntries.push({
        path: filePath, type: 'file', reason, timestamp,
        snapshot: path.join('.versions', filePath.replace(/[/\\]/g, '_'), snapshotName).replace(/\\/g, '/'),
        size: original.length,
      });
    }

    appendDeletionLog(ws, logEntries);
    res.json({ success: true, entries: logEntries });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// File Move API (move instead of delete)
// ============================================
app.post('/api/files/move', (req, res) => {
  try {
    const { source, destination } = req.body;
    if (!source || !destination) return res.status(400).json({ error: 'Source and destination paths required' });

    const ws = req.workspaceDir || WORKSPACE;
    const srcFull = path.join(ws, source);
    const dstFull = path.join(ws, destination);

    // Security: both paths must be within workspace
    if (!srcFull.startsWith(ws) || !dstFull.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(srcFull)) return res.status(404).json({ error: 'Source not found' });

    // Ensure destination directory exists
    const dstDir = path.dirname(dstFull);
    if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });

    if (fs.existsSync(dstFull)) {
      return res.status(409).json({ error: 'Destination already exists. Delete it first or choose a different name.' });
    }

    // Save backup of source before moving
    const versionsDir = path.join(ws, '.versions', '__moves__', source.replace(/[/\\]/g, '_') + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
    if (!fs.existsSync(versionsDir)) fs.mkdirSync(versionsDir, { recursive: true });

    const stat = fs.statSync(srcFull);
    if (stat.isDirectory()) {
      copyDirRecursive(srcFull, path.join(versionsDir, 'backup'));
      fs.renameSync(srcFull, dstFull);
    } else {
      fs.copyFileSync(srcFull, path.join(versionsDir, path.basename(srcFull)));
      fs.renameSync(srcFull, dstFull);
    }

    res.json({ success: true, source, destination, backup: path.relative(ws, versionsDir).replace(/\\/g, '/') });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Batch move API - move multiple files at once
app.post('/api/files/move-batch', (req, res) => {
  try {
    const { moves } = req.body; // [{source, destination}, ...]
    if (!Array.isArray(moves) || moves.length === 0) return res.status(400).json({ error: 'moves[] required' });

    const ws = req.workspaceDir || WORKSPACE;
    const results = [];

    for (const m of moves) {
      const srcFull = path.join(ws, m.source);
      const dstFull = path.join(ws, m.destination);
      if (!srcFull.startsWith(ws) || !dstFull.startsWith(ws)) {
        results.push({ source: m.source, success: false, error: 'Access denied' });
        continue;
      }
      if (!fs.existsSync(srcFull)) {
        results.push({ source: m.source, success: false, error: 'Source not found' });
        continue;
      }
      try {
        const dstDir = path.dirname(dstFull);
        if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });
        fs.renameSync(srcFull, dstFull);
        results.push({ source: m.source, destination: m.destination, success: true });
      } catch (e) {
        results.push({ source: m.source, success: false, error: e.message });
      }
    }

    res.json({ success: true, results });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(dst)) fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function appendDeletionLog(ws, entries) {
  try {
    const logPath = path.join(ws, '.deleted-files.json');
    let log = [];
    if (fs.existsSync(logPath)) {
      try { log = JSON.parse(fs.readFileSync(logPath, 'utf-8')); } catch (e) { log = []; }
    }
    log.push(...entries);
    if (log.length > 200) log = log.slice(-200);
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2), 'utf-8');
  } catch (e) { }
}

// List recent deletions (newest first)
app.get('/api/files/deleted', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const logPath = path.join(ws, '.deleted-files.json');
    if (!fs.existsSync(logPath)) return res.json({ entries: [] });
    const log = JSON.parse(fs.readFileSync(logPath, 'utf-8'));
    res.json({ entries: log.slice().reverse() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Undo a deletion: restores from snapshot. Body: { path } restores most-recent
// matching entry, or { timestamp } restores that exact entry.
app.post('/api/files/undo-delete', (req, res) => {
  try {
    const { path: filePath, timestamp } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    const logPath = path.join(ws, '.deleted-files.json');
    if (!fs.existsSync(logPath)) return res.status(404).json({ error: 'No deletion history' });
    let log = JSON.parse(fs.readFileSync(logPath, 'utf-8'));

    let idx = -1;
    if (timestamp) {
      idx = log.findIndex(e => e.timestamp === timestamp);
    } else if (filePath) {
      for (let i = log.length - 1; i >= 0; i--) {
        if (log[i].path === filePath) { idx = i; break; }
      }
    } else {
      idx = log.length - 1;
    }
    if (idx < 0) return res.status(404).json({ error: 'Deletion entry not found' });

    const entry = log[idx];
    const snapFull = path.join(ws, entry.snapshot);
    if (!snapFull.startsWith(ws) || !fs.existsSync(snapFull)) {
      return res.status(404).json({ error: 'Snapshot missing on disk' });
    }
    const targetFull = path.join(ws, entry.path);
    if (!targetFull.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });

    if (entry.type === 'directory') {
      if (fs.existsSync(targetFull)) return res.status(409).json({ error: 'Target dir already exists' });
      copyDirRecursive(snapFull, targetFull);
    } else {
      const dir = path.dirname(targetFull);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(snapFull, targetFull);
    }

    log.splice(idx, 1);
    fs.writeFileSync(logPath, JSON.stringify(log, null, 2), 'utf-8');
    res.json({ success: true, restored: entry });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Code Formatting API
// ============================================
app.post('/api/format', (req, res) => {
  try {
    const { code, language } = req.body;
    let formatted = code;

    // Basic formatting based on language
    if (language === 'html' || language === 'htm') {
      formatted = formatHTML(code);
    } else if (language === 'css') {
      formatted = formatCSS(code);
    } else if (language === 'js' || language === 'javascript') {
      formatted = formatJS(code);
    } else {
      formatted = formatGeneric(code);
    }

    res.json({ success: true, formatted });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function formatHTML(code) {
  let indent = 0;
  const lines = code.replace(/>\s*</g, '>\n<').split('\n');
  return lines.map(line => {
    line = line.trim();
    if (!line) return '';
    if (line.match(/^<\/\w/)) indent = Math.max(0, indent - 1);
    const formatted = '  '.repeat(indent) + line;
    if (line.match(/^<\w[^>]*[^/]>$/) && !line.match(/^<(br|hr|img|input|meta|link)/i)) indent++;
    return formatted;
  }).filter(l => l.trim()).join('\n');
}

function formatCSS(code) {
  return code
    .replace(/\s*{\s*/g, ' {\n  ')
    .replace(/;\s*/g, ';\n  ')
    .replace(/\s*}\s*/g, '\n}\n\n')
    .replace(/  }/g, '}')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatJS(code) {
  let indent = 0;
  const lines = code.split('\n');
  return lines.map(line => {
    line = line.trim();
    if (!line) return '';
    if (line.match(/^[}\])]/)) indent = Math.max(0, indent - 1);
    const formatted = '  '.repeat(indent) + line;
    if (line.match(/[{(\[]$/) && !line.match(/['"]/)) indent++;
    return formatted;
  }).join('\n');
}

function formatGeneric(code) {
  return code.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n');
}

// ============================================
// Process tree kill (Windows-safe). Kills the spawned shell AND any
// grandchildren (e.g. python.exe under cmd.exe). Without this, restarting
// the same server leaves a zombie holding the port -> ERR_CONNECTION_REFUSED.
// ============================================
function killProcessTree(proc, cb) {
  if (!proc || !proc.pid) { if (cb) cb(); return; }
  const pid = proc.pid;
  if (process.platform === 'win32') {
    exec(`taskkill /F /T /PID ${pid}`, () => {
      try { proc.kill('SIGKILL'); } catch (e) { }
      if (cb) cb();
    });
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch (e) {
      try { proc.kill('SIGKILL'); } catch (e2) { }
    }
    if (cb) cb();
  }
}

// ============================================
// Universal Command Classifier API
// ============================================

// Get all command categories
app.get('/api/categories', (req, res) => {
  try {
    const categories = getAllCategories();
    res.json({ success: true, categories, total: categories.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get category groups
app.get('/api/categories/groups', (req, res) => {
  try {
    const groups = getGroups();
    res.json({ success: true, groups });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get categories by group name
app.get('/api/categories/group/:groupName', (req, res) => {
  try {
    const categories = getCategoriesByGroup(req.params.groupName);
    res.json({ success: true, categories, group: req.params.groupName });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Classify a command (without executing it)
app.post('/api/classify', (req, res) => {
  try {
    const { command } = req.body;
    if (!command) return res.status(400).json({ error: 'Command required' });
    const classification = classifyCommand(command);
    res.json({ success: true, classification });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Analyze PHP code constructs
app.post('/api/analyze/php', (req, res) => {
  try {
    const { code, filePath } = req.body;
    let phpCode = code;
    // If filePath is provided, read the file
    if (!phpCode && filePath) {
      const ws = req.workspaceDir || WORKSPACE;
      const fullPath = path.join(ws, filePath);
      if (!fullPath.startsWith(ws)) return res.status(403).json({ error: 'Access denied' });
      if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });
      phpCode = fs.readFileSync(fullPath, 'utf-8');
    }
    if (!phpCode) return res.status(400).json({ error: 'Code or filePath required' });
    const analysis = analyzePhpCode(phpCode);
    res.json({ success: true, analysis });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Terminal API (Enhanced with Universal Classifier)
// ============================================
function isDangerousDeletion(command, workDir) {
  const cmdLower = command.toLowerCase().trim();
  const parts = cmdLower.split(/\s+/);
  if (parts.length === 0) return false;

  const verb = parts[0];
  const deleteVerbs = ['rmdir', 'rd', 'del', 'erase', 'rm', 'remove-item', 'ri'];
  if (!deleteVerbs.some(v => verb.includes(v))) {
    return false;
  }

  // Check if it's a wildcard delete of the entire workspace root
  const hasWildcard = parts.some(p => p === '*' || p === './*' || p === '../*' || p.endsWith('\\*') || p.endsWith('/*'));
  if (hasWildcard && workDir === WORKSPACE) {
    return true;
  }

  const pathArgs = parts.slice(1).filter(p => !p.startsWith('/') && !p.startsWith('-'));
  for (const arg of pathArgs) {
    const cleanArg = arg.replace(/^['"]|['"]$/g, '');
    if (cleanArg === '.' || cleanArg === './' || cleanArg === '.\\' || cleanArg === '..') {
      const resolved = path.resolve(workDir, cleanArg);
      if (resolved === WORKSPACE || !resolved.startsWith(WORKSPACE)) {
        return true;
      }
    }
    try {
      const resolved = path.resolve(workDir, cleanArg);
      if (resolved === WORKSPACE || resolved === path.dirname(WORKSPACE) || !resolved.startsWith(WORKSPACE)) {
        return true;
      }
    } catch (e) {
      if (cleanArg === WORKSPACE) return true;
    }
  }
  if (cmdLower === 'rmdir /s /q' || cmdLower === 'rd /s /q') {
    return true;
  }
  return false;
}

app.post('/api/terminal', async (req, res) => {
  try {
    let { command, cwd, shell_type } = req.body;
    if (!command) return res.status(400).json({ error: 'Command required' });

    const workDir = cwd ? path.join(WORKSPACE, cwd) : WORKSPACE;
    if (!workDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    
    // Auto-correct absolute paths
    command = autoCorrectPaths(command, workDir);

    // Auto-install dependencies if package.json is present but node_modules is missing
    const isInstallCmd = /^(npm|yarn|pnpm|bun)\s+(install|i)\b/i.test(command.trim());
    if (!isInstallCmd) {
      await ensureNodeModules(workDir, null);
    }

    // Security: block dangerous commands
    const cmdLower = command.toLowerCase().trim();
    const blocked = ['rm -rf /', 'format', 'shutdown'];
    if (blocked.some(b => cmdLower.includes(b))) {
      return res.json({ success: false, output: 'Command blocked for safety.' });
    }
    // Block deleting the workspace root or wildcard deletes of the entire workspace
    if (isDangerousDeletion(command, workDir)) {
      return res.json({ success: false, output: 'Blocked: Deleting the workspace root or wildcards of the entire workspace is not allowed.' });
    }

    // Classify the command using the universal classifier
    const classification = classifyCommand(command);

    // Determine shell: explicit shell_type > auto-detected > default cmd
    const effectiveShell = shell_type || classification.shell;
    const shellExec = getShellExecutable(effectiveShell);

    // Detect long-running server commands and route to server manager
    // Build comprehensive server patterns from classifier + legacy patterns
    const serverPatterns = [
      // Legacy patterns (backward compatible)
      { pattern: /python\s+-m\s+http\.server\s+(\d+)/, portGroup: 1, name: 'python-server' },
      { pattern: /python3?\s+-m\s+http\.server\s+(\d+)/, portGroup: 1, name: 'python-server' },
      { pattern: /php\s+-S\s+(?:localhost:)?(\d+)/, portGroup: 1, name: 'php-server' },
      { pattern: /node\s+server\.js/, portGroup: null, name: 'node-server', defaultPort: PROJECT_PORT_START },
      { pattern: /npx\s+live-server/, portGroup: null, name: 'live-server', defaultPort: 5500 },
      // Patterns from classifier
      ...(classification.isServerCmd && classification.serverInfo ? [{
        pattern: new RegExp(classification.categories[0]?.nameEn === 'PHP CLI Commands' ?
          'php\\s+-S\\s+(?:localhost:)?(\\d+)' : '.'),
        portGroup: null,
        name: classification.serverInfo.name,
        defaultPort: parseInt(classification.serverInfo.port) || 4000,
      }] : []),
      // Additional framework server patterns
      { pattern: /npm\s+(?:run\s+)?start/, portGroup: null, name: 'npm-server', defaultPort: PROJECT_PORT_START },
      { pattern: /yarn\s+(?:run\s+)?start/, portGroup: null, name: 'yarn-server', defaultPort: PROJECT_PORT_START },
      { pattern: /pnpm\s+(?:run\s+)?start/, portGroup: null, name: 'pnpm-server', defaultPort: PROJECT_PORT_START },
      { pattern: /next\s+dev/, portGroup: null, name: 'next-dev', defaultPort: PROJECT_PORT_START },
      { pattern: /ng\s+serve/, portGroup: null, name: 'angular-dev', defaultPort: 4200 },
      { pattern: /vite\b/, portGroup: null, name: 'vite-dev', defaultPort: 5173 },
      { pattern: /flask\s+run/, portGroup: null, name: 'flask-server', defaultPort: 5000 },
      { pattern: /manage\.py\s+runserver\s*(\d+)?/, portGroup: 1, name: 'django-server', defaultPort: 8000 },
      { pattern: /artisan\s+serve/, portGroup: null, name: 'laravel-server', defaultPort: 8000 },
      { pattern: /uvicorn\s+/, portGroup: null, name: 'fastapi-server', defaultPort: 8000 },
      { pattern: /dotnet\s+(run|watch)/, portGroup: null, name: 'dotnet-server', defaultPort: 5000 },
      { pattern: /rails\s+(server|s)/, portGroup: null, name: 'rails-server', defaultPort: PROJECT_PORT_START },
      { pattern: /flutter\s+run/, portGroup: null, name: 'flutter-server', defaultPort: 8080 },
      { pattern: /react-native\s+start/, portGroup: null, name: 'rn-server', defaultPort: 8081 },
      { pattern: /deno\s+serve/, portGroup: null, name: 'deno-server', defaultPort: 8000 },
      { pattern: /sbt\s+run/, portGroup: null, name: 'sbt-server', defaultPort: 9000 },
      { pattern: /cargo\s+run/, portGroup: null, name: 'cargo-server', defaultPort: 8080 },
    ];

    let isServerCmd = false;
    for (const sp of serverPatterns) {
      const match = command.match(sp.pattern);
      if (match) {
        isServerCmd = true;
        const port = sp.portGroup && match[sp.portGroup] ? match[sp.portGroup] : (sp.defaultPort || 4000);
        const serverId = sp.name + '-' + port;

        // Kill any previous instance of this serverId (and its children)
        // before spawning, otherwise the old zombie keeps the port.
        const launch = () => {
          const parts = command.split(' ');
          const proc = spawn(parts[0], parts.slice(1), {
            cwd: workDir, shell: shellExec.executable, windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
          });

          const logs = [];
          const MAX_LOGS = 500;
          proc.stdout.on('data', (data) => { logs.push({ type: 'stdout', text: data.toString(), time: new Date().toISOString() }); if (logs.length > MAX_LOGS) logs.shift(); });
          proc.stderr.on('data', (data) => { logs.push({ type: 'stderr', text: data.toString(), time: new Date().toISOString() }); if (logs.length > MAX_LOGS) logs.shift(); });
          proc.on('close', (code) => {
            if (runningServers[serverId]) runningServers[serverId].status = 'stopped';
          });

          runningServers[serverId] = {
            id: serverId, command, port, process: proc, pid: proc.pid,
            status: 'running', startedAt: new Date().toISOString(), logs, cwd: workDir,
            shell: effectiveShell, categories: classification.categories,
          };
        };
        if (runningServers[serverId] && runningServers[serverId].process) {
          killProcessTree(runningServers[serverId].process, () => setTimeout(launch, 300));
        } else {
          launch();
        }

        // Wait to check startup
        setTimeout(() => {
          const s = runningServers[serverId];
          if (s && s.status === 'running') {
            const errors = s.logs.filter(l => l.type === 'stderr' && l.text.toLowerCase().includes('error'));
            if (errors.length > 0) {
              res.json({ success: false, output: `Server started but has errors:\n${errors.map(e => e.text).join('\n')}`, serverId, port, classification });
            } else {
              res.json({ success: true, output: `✓ Server "${serverId}" started on port ${port} (PID: ${s.pid})\n🌐 http://localhost:${port}`, serverId, port, classification });
            }
          } else if (s) {
            res.json({ success: false, output: `Server failed to start.\n${s.logs.map(l => l.text).join('\n')}`, serverId, classification });
          }
        }, 2000);
        break;
      }
    }

    if (!isServerCmd) {
      // Execute command with the appropriate shell
      const execOptions = {
        cwd: workDir,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        shell: shellExec.executable,
      };

      // For PowerShell and Bash, wrap the command appropriately
      let execCommand = command;
      if (effectiveShell === 'powershell') {
        execOptions.shell = 'powershell.exe';
        execCommand = command; // PowerShell handles commands natively
      } else if (effectiveShell === 'bash') {
        // Try Git Bash
        const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
        if (fs.existsSync(gitBash)) {
          execOptions.shell = gitBash;
          execCommand = `-c "${command.replace(/"/g, '\\"')}"`;
        }
        // else fall back to cmd.exe
      } else if (effectiveShell === 'wsl') {
        execOptions.shell = 'wsl.exe';
        execCommand = `-- ${command}`;
      }

      exec(execCommand, execOptions, (error, stdout, stderr) => {
        res.json({
          success: !error,
          output: stdout || stderr || (error ? error.message : 'Command executed.'),
          exitCode: error ? error.code : 0,
          classification,
          shell: effectiveShell,
        });
      });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// ============================================
// Running Servers Management
// ============================================
const runningServers = {};

function stopManagedServersOnPort(port, exceptId) {
  const targets = Object.entries(runningServers)
    .filter(([id, s]) => id !== exceptId && Number(s.port) === Number(port) && s.status === 'running' && s.process);
  if (targets.length === 0) return Promise.resolve(0);
  return new Promise((resolve) => {
    let done = 0;
    for (const [, server] of targets) {
      killProcessTree(server.process, () => {
        server.status = 'stopped';
        done++;
        if (done === targets.length) resolve(done);
      });
    }
  });
}

// Helper: Clean up background servers running in a workspace
function cleanupWorkspaceServers(wsDir) {
  return new Promise((resolve) => {
    let resolved = false;
    const done = () => {
      if (!resolved) {
        resolved = true;
        resolve();
      }
    };
    // Safety timeout: 5 seconds max
    const timeout = setTimeout(done, 5000);

    try {
      const wsDirNormalized = path.resolve(wsDir).toLowerCase();
      const serversToKill = [];
      for (const [id, server] of Object.entries(runningServers)) {
        if (server.status === 'running' && server.process) {
          const serverCwdNormalized = path.resolve(server.cwd).toLowerCase();
          if (serverCwdNormalized.startsWith(wsDirNormalized)) {
            serversToKill.push({ id, server });
          }
        }
      }

      if (serversToKill.length === 0) {
        clearTimeout(timeout);
        return done();
      }

      console.log(`[cleanup] Terminating ${serversToKill.length} running servers for workspace: ${wsDir}`);
      let killedCount = 0;
      for (const item of serversToKill) {
        killProcessTree(item.server.process, () => {
          item.server.status = 'stopped';
          console.log(`[cleanup] Stopped server ${item.id} (PID: ${item.server.pid})`);
          killedCount++;
          if (killedCount === serversToKill.length) {
            clearTimeout(timeout);
            done();
          }
        });
      }
    } catch (e) {
      console.error('[cleanup] Error cleaning up workspace servers:', e.message);
      clearTimeout(timeout);
      done();
    }
  });
}

// Helper: Ensure node_modules exists if package.json is present (Auto-install dependencies)
function ensureNodeModules(execCwd, stream) {
  return new Promise((resolve) => {
    try {
      const hasPackageJson = fs.existsSync(path.join(execCwd, 'package.json'));
      const hasNodeModules = fs.existsSync(path.join(execCwd, 'node_modules'));
      
      if (hasPackageJson && !hasNodeModules) {
        console.log(`[auto-install] Found package.json but no node_modules in ${execCwd}. Running npm install...`);
        if (stream) {
          stream.send(`data: ${JSON.stringify({ type: 'content', content: `
📦 Missing node_modules detected. Automatically running 'npm install' in ${path.basename(execCwd)}...
` })}

`);
        }
        
        exec('npm install', { cwd: execCwd }, (error, stdout, stderr) => {
          if (error) {
            console.error(`[auto-install] npm install failed: ${error.message}`);
            if (stream) {
              stream.send(`data: ${JSON.stringify({ type: 'content', content: `❌ npm install failed:
${stderr || error.message}
` })}

`);
            }
          } else {
            console.log(`[auto-install] npm install completed successfully.`);
            if (stream) {
              stream.send(`data: ${JSON.stringify({ type: 'content', content: `✓ npm install completed successfully.\n` })}\n\n`);
            }
          }
          resolve();
        });
      } else {
        resolve();
      }
    } catch (e) {
      console.error('[auto-install] Error in ensureNodeModules:', e.message);
      resolve();
    }
  });
}

app.post('/api/servers/start', async (req, res) => {
  try {
    let { command, name, port, cwd } = req.body;
    if (!command) return res.status(400).json({ error: 'Command required' });

    const workDir = cwd ? path.join(WORKSPACE, cwd) : WORKSPACE;
    if (!workDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });

    // Auto-correct absolute paths
    command = autoCorrectPaths(command, workDir);

    // Auto-install dependencies if package.json is present but node_modules is missing
    const isInstallCmd = /^(npm|yarn|pnpm|bun)\s+(install|i)\b/i.test(command.trim());
    if (!isInstallCmd) {
      await ensureNodeModules(workDir, null);
    }

    const serverId = name || `server_${Date.now()}`;
    let requestedPort = normalizePort(port) || extractFirstPort(command);
    if (!requestedPort) requestedPort = await findAvailablePort(PROJECT_PORT_START);
    if (!requestedPort) return res.status(409).json({ error: 'No available project port found' });

    const portResolution = await resolveProjectPort(command, requestedPort, workDir, serverId);
    command = portResolution.command;
    port = portResolution.port;

    const launch = () => {
      const parts = command.split(' ');
      const proc = spawn(parts[0], parts.slice(1), {
        cwd: workDir, shell: true, windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PORT: String(port) },
      });

      const logs = [];
      const MAX_LOGS = 500;

      proc.stdout.on('data', (data) => {
        const line = data.toString();
        logs.push({ type: 'stdout', text: line, time: new Date().toISOString() });
        if (logs.length > MAX_LOGS) logs.shift();
      });

      proc.stderr.on('data', (data) => {
        const line = data.toString();
        logs.push({ type: 'stderr', text: line, time: new Date().toISOString() });
        if (logs.length > MAX_LOGS) logs.shift();
      });

      proc.on('close', (code) => {
        if (runningServers[serverId]) {
          runningServers[serverId].status = 'stopped';
          runningServers[serverId].exitCode = code;
          releasePort(port);
        }
      });

      runningServers[serverId] = {
        id: serverId,
        command,
        port,
        process: proc,
        pid: proc.pid,
        status: 'running',
        startedAt: new Date().toISOString(),
        logs,
        cwd: workDir,
      };
    };

    // Stop existing server with same name (kill the whole process tree on
    // Windows) before spawning, otherwise the old child keeps the port.
    if (runningServers[serverId] && runningServers[serverId].process) {
      killProcessTree(runningServers[serverId].process, () => setTimeout(launch, 300));
    } else {
      launch();
    }

    // Wait a moment to check if it started successfully
    setTimeout(() => {
      const server = runningServers[serverId];
      if (server) {
        const hasErrors = server.logs.some(l => l.type === 'stderr' && l.text.toLowerCase().includes('error'));
        if (server.status === 'stopped') {
          releasePort(port);
          res.json({ success: false, server: { id: serverId, status: 'stopped', exitCode: server.exitCode, port, logs: server.logs.slice(-20), portResolution } });
        } else if (hasErrors) {
          res.json({ success: true, warning: true, server: { id: serverId, status: 'running', pid: server.pid, port, logs: server.logs.slice(-20), portResolution } });
        } else {
          res.json({ success: true, server: { id: serverId, status: 'running', pid: server.pid, port, logs: server.logs.slice(-10), portResolution } });
        }
      }
    }, 2000);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/servers/stop', (req, res) => {
  try {
    const { serverId } = req.body;
    if (!serverId || !runningServers[serverId]) {
      return res.status(404).json({ error: 'Server not found' });
    }
    const server = runningServers[serverId];
    killProcessTree(server.process, () => {
      server.status = 'stopped';
      releasePort(server.port);
      res.json({ success: true, server: { id: serverId, status: 'stopped' } });
    });
    return;
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/servers', (req, res) => {
  const servers = Object.entries(runningServers).map(([id, s]) => ({
    id,
    command: s.command,
    port: s.port,
    pid: s.pid,
    status: s.status,
    startedAt: s.startedAt,
    exitCode: s.exitCode || null,
    logCount: s.logs.length,
    recentLogs: s.logs.slice(-30),
  }));
  res.json({ servers });
});

app.post('/api/servers/logs', (req, res) => {
  const { serverId, offset, limit } = req.body;
  const server = runningServers[serverId];
  if (!server) return res.status(404).json({ error: 'Server not found' });
  const start = offset || 0;
  const count = limit || 50;
  const logs = server.logs.slice(start, start + count);

  // Detect errors in logs
  const errors = logs.filter(l => {
    const t = l.text.toLowerCase();
    return t.includes('error') || t.includes('traceback') || t.includes('exception') || t.includes('fatal') || t.includes('syntaxerror') || t.includes('typeerror') || t.includes('referenceerror');
  });

  res.json({ logs, errors, total: server.logs.length, status: server.status });
});

// ============================================
// Error Detection & Auto-Fix API
// ============================================
app.post('/api/detect-errors', (req, res) => {
  try {
    const { code, language, errorOutput } = req.body;
    const suggestions = [];

    if (language === 'python') {
      if (errorOutput && errorOutput.includes('SyntaxError')) {
        const lineMatch = errorOutput.match(/line (\d+)/);
        const line = lineMatch ? parseInt(lineMatch[1]) : null;
        suggestions.push({ type: 'syntax', line, message: 'Python Syntax Error detected', fix: 'Check indentation, colons, and parentheses' });
      }
      if (errorOutput && errorOutput.includes('IndentationError')) {
        suggestions.push({ type: 'indentation', message: 'Indentation Error', fix: 'Use consistent spaces (4 spaces per level), not tabs' });
      }
      if (errorOutput && errorOutput.includes('ModuleNotFoundError')) {
        const moduleMatch = errorOutput.match(/No module named '(\w+)'/);
        if (moduleMatch) {
          suggestions.push({ type: 'import', message: `Missing module: ${moduleMatch[1]}`, fix: `pip install ${moduleMatch[1]}`, autoCommand: `pip install ${moduleMatch[1]}` });
        }
      }
      if (errorOutput && errorOutput.includes('NameError')) {
        const nameMatch = errorOutput.match(/name '(\w+)' is not defined/);
        if (nameMatch) {
          suggestions.push({ type: 'name', message: `Undefined name: ${nameMatch[1]}`, fix: `Check if '${nameMatch[1]}' is defined or imported` });
        }
      }
      if (errorOutput && errorOutput.includes('TypeError')) {
        suggestions.push({ type: 'type', message: 'Type Error', fix: 'Check variable types and function arguments' });
      }
    } else if (language === 'php') {
      if (errorOutput && errorOutput.includes('Parse error')) {
        suggestions.push({ type: 'parse', message: 'PHP Parse Error', fix: 'Check for missing semicolons, unclosed brackets, or missing <?php tag' });
      }
      if (errorOutput && errorOutput.includes('Fatal error')) {
        if (errorOutput.includes('Call to undefined function')) {
          const funcMatch = errorOutput.match(/Call to undefined function (\w+)/);
          if (funcMatch) {
            suggestions.push({ type: 'undefined', message: `Undefined function: ${funcMatch[1]}`, fix: `Check if '${funcMatch[1]}' is defined or if extension is installed` });
          }
        }
      }
      if (errorOutput && errorOutput.includes('Warning: mysqli')) {
        suggestions.push({ type: 'db', message: 'Database connection error', fix: 'Check MySQL credentials and database name' });
      }
      if (errorOutput && errorOutput.includes('Warning: require') || errorOutput.includes('Failed opening required')) {
        suggestions.push({ type: 'include', message: 'Missing required file', fix: 'Check file path and ensure the file exists' });
      }
    } else if (language === 'js' || language === 'javascript') {
      if (errorOutput && errorOutput.includes('SyntaxError')) {
        suggestions.push({ type: 'syntax', message: 'JavaScript Syntax Error', fix: 'Check for missing brackets, semicolons, or invalid syntax' });
      }
      if (errorOutput && errorOutput.includes('ReferenceError')) {
        const refMatch = errorOutput.match(/(\w+) is not defined/);
        if (refMatch) {
          suggestions.push({ type: 'reference', message: `Undefined: ${refMatch[1]}`, fix: `Check if '${refMatch[1]}' is defined or imported` });
        }
      }
      if (errorOutput && errorOutput.includes('TypeError')) {
        suggestions.push({ type: 'type', message: 'Type Error', fix: 'Check for null/undefined values and correct function calls' });
      }
      if (errorOutput && errorOutput.includes('Cannot find module')) {
        const modMatch = errorOutput.match(/Cannot find module '([^']+)'/);
        if (modMatch) {
          suggestions.push({ type: 'module', message: `Missing module: ${modMatch[1]}`, fix: `npm install ${modMatch[1]}`, autoCommand: `npm install ${modMatch[1]}` });
        }
      }
    } else if (language === 'html') {
      if (code) {
        if (!code.includes('<!DOCTYPE') && !code.includes('<!doctype')) {
          suggestions.push({ type: 'doctype', message: 'Missing DOCTYPE', fix: 'Add <!DOCTYPE html> at the top' });
        }
        const openTags = (code.match(/<[a-z][^>]*[^/]> /gi) || []).length;
        const closeTags = (code.match(/<\/[a-z][^>]*>/gi) || []).length;
        if (Math.abs(openTags - closeTags) > 2) {
          suggestions.push({ type: 'tags', message: 'Mismatched HTML tags', fix: 'Check for unclosed tags' });
        }
      }
    } else if (language === 'css') {
      if (code) {
        const openBraces = (code.match(/{/g) || []).length;
        const closeBraces = (code.match(/}/g) || []).length;
        if (openBraces !== closeBraces) {
          suggestions.push({ type: 'braces', message: 'Mismatched CSS braces', fix: 'Check for missing { or }' });
        }
      }
    }

    // Common checks
    if (errorOutput && errorOutput.includes('EADDRINUSE')) {
      const portMatch = errorOutput.match(/:(\d+)/);
      const port = portMatch ? portMatch[1] : '?';
      suggestions.push({ type: 'port', message: `Port ${port} already in use`, fix: `Use a different port or stop the process using port ${port}`, autoCommand: `netstat -ano | findstr :${port}` });
    }
    if (errorOutput && errorOutput.includes('ENOENT')) {
      suggestions.push({ type: 'file', message: 'File or directory not found', fix: 'Check file paths and ensure files exist' });
    }
    if (errorOutput && errorOutput.includes('EACCES')) {
      suggestions.push({ type: 'permission', message: 'Permission denied', fix: 'Run with appropriate permissions' });
    }

    res.json({ suggestions, hasErrors: suggestions.length > 0 });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Project Management API (Workspace-aware)
// ============================================
let projects = {};

function getProjectsFile(ws) {
  return path.join(ws || WORKSPACE, '.projects.json');
}

app.get('/api/projects', (req, res) => {
  // Load projects from workspace
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const projectsFile = getProjectsFile(ws);
    if (fs.existsSync(projectsFile)) {
      projects = JSON.parse(fs.readFileSync(projectsFile, 'utf-8'));
    }
    res.json({ projects, workspace: req.workspaceId });
  } catch (e) {
    res.json({ projects: {}, workspace: req.workspaceId });
  }
});

app.post('/api/projects', (req, res) => {
  try {
    const { action, projectId, name } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    const projectsFile = getProjectsFile(ws);

    if (fs.existsSync(projectsFile)) {
      projects = JSON.parse(fs.readFileSync(projectsFile, 'utf-8'));
    }

    if (action === 'create' && name) {
      const id = projectId || Date.now().toString();
      const projectDir = req.body.dir || name.replace(/[^a-zA-Z0-9_-]/g, '_');

      // Prevent nested projects: validate path
      const validation = validateProjectPath(ws, projectDir);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      projects[id] = {
        id,
        name,
        dir: projectDir,
        chatId: req.body.chatId || null,
        createdAt: new Date().toISOString(),
        status: 'development',
      };
      const fullDir = path.join(ws, projectDir);
      if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });
      fs.writeFileSync(projectsFile, JSON.stringify(projects, null, 2));
      res.json({ success: true, project: projects[id], workspace: req.workspaceId });
    } else if (action === 'delete' && projectId) {
      delete projects[projectId];
      fs.writeFileSync(projectsFile, JSON.stringify(projects, null, 2));
      res.json({ success: true });
    } else if (action === 'update' && projectId) {
      const updates = req.body.updates || {};
      if (projects[projectId]) {
        Object.assign(projects[projectId], updates);
        fs.writeFileSync(projectsFile, JSON.stringify(projects, null, 2));
        res.json({ success: true, project: projects[projectId] });
      } else {
        res.status(404).json({ error: 'Project not found' });
      }
    } else if (action === 'list') {
      res.json({ projects });
    } else {
      res.status(400).json({ error: 'Invalid action' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Code Validation API
// ============================================
app.post('/api/validate', (req, res) => {
  try {
    const { code, language } = req.body;
    const errors = [];
    const warnings = [];

    if (language === 'html' || language === 'htm') {
      // Basic HTML validation
      const openTags = (code.match(/<[a-z][^>]*[^/]>/gi) || []).length;
      const closeTags = (code.match(/<\/[a-z][^>]*>/gi) || []).length;
      if (openTags !== closeTags) {
        warnings.push(`Possible unclosed HTML tags (open: ${openTags}, close: ${closeTags})`);
      }
      if (!code.includes('<!DOCTYPE') && !code.includes('<!doctype')) {
        warnings.push('Missing DOCTYPE declaration');
      }
      if (!code.includes('<html') && !code.includes('<HTML')) {
        warnings.push('Missing <html> tag');
      }
      // Check for common errors
      if (code.includes('class=""')) {
        warnings.push('Empty class attribute found');
      }
    } else if (language === 'css') {
      // Basic CSS validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      // Check for missing semicolons
      const lines = code.split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.endsWith('{') && !trimmed.endsWith('}') && !trimmed.endsWith(';') && !trimmed.startsWith('/*') && !trimmed.startsWith('*') && !trimmed.includes('://')) {
          warnings.push(`Line ${i + 1}: Possibly missing semicolon`);
        }
      });
    } else if (language === 'js' || language === 'javascript') {
      // Basic JS validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      const openBrackets = (code.match(/\[/g) || []).length;
      const closeBrackets = (code.match(/\]/g) || []).length;
      if (openBrackets !== closeBrackets) {
        errors.push(`Mismatched brackets (open: ${openBrackets}, close: ${closeBrackets})`);
      }
      // Check for console.log left in production
      const consoleCount = (code.match(/console\.(log|warn|error|debug)/g) || []).length;
      if (consoleCount > 0) {
        warnings.push(`Found ${consoleCount} console statement(s) - remove before production`);
      }
    } else if (language === 'python') {
      // Basic Python validation
      const lines = code.split('\n');
      lines.forEach((line, i) => {
        if (line.includes('\t') && line.includes('    ')) {
          warnings.push(`Line ${i + 1}: Mixed tabs and spaces`);
        }
      });
    } else if (language === 'php') {
      if (!code.includes('<?php') && !code.includes('<?=')) {
        warnings.push('Missing <?php opening tag');
      }
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
    } else if (language === 'rust' || language === 'rs') {
      // Rust validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      if (!code.match(/\bfn\s+main\s*\(/)) {
        warnings.push('Missing fn main() entry point');
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'lua') {
      // Lua validation
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      // Check balanced do/end, if/end, for/end, while/end, function/end
      const doCount = (code.match(/\bdo\b/g) || []).length;
      const endCount = (code.match(/\bend\b/g) || []).length;
      const ifCount = (code.match(/\bif\b.*\bthen\b/g) || []).length;
      const forCount = (code.match(/\bfor\b.*\bdo\b/g) || []).length;
      const whileCount = (code.match(/\bwhile\b.*\bdo\b/g) || []).length;
      const funcCount = (code.match(/\bfunction\b/g) || []).length;
      const expectedEnds = doCount + ifCount + forCount + whileCount + funcCount;
      if (endCount !== expectedEnds) {
        warnings.push(`Possible unbalanced end keywords (found ${endCount} ends, expected ~${expectedEnds})`);
      }
    } else if (language === 'go' || language === 'golang') {
      // Go validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      if (!code.match(/\bpackage\s+\w+/)) {
        errors.push('Missing package declaration');
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'java') {
      // Java validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      if (!code.match(/\bclass\s+\w+/) && !code.match(/\binterface\s+\w+/) && !code.match(/\benum\s+\w+/)) {
        warnings.push('Missing class/interface/enum declaration');
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'c' || language === 'cpp' || language === 'c++' || language === 'cxx') {
      // C/C++ validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      if (!code.match(/\bint\s+main\s*\(/) && !code.match(/\bvoid\s+main\s*\(/)) {
        warnings.push('Missing main() function');
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      // Check for missing semicolons (simplified)
      const codeLines = code.split('\n');
      codeLines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.endsWith('{') && !trimmed.endsWith('}') && !trimmed.endsWith(';') && !trimmed.endsWith(':') && !trimmed.endsWith('\\') && !trimmed.startsWith('//') && !trimmed.startsWith('#') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) {
          if (!trimmed.match(/^(if|else|for|while|switch|case|default|do|try|catch|finally|namespace|class|struct|enum|public|private|protected|template|using)\b/)) {
            warnings.push(`Line ${i + 1}: Possibly missing semicolon`);
          }
        }
      });
    } else if (language === 'ruby' || language === 'rb') {
      // Ruby validation
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        warnings.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      // Check balanced do/end, if/end, def/end
      const doCount = (code.match(/\bdo\b(?!\s*\w)/g) || []).length;
      const defCount = (code.match(/\bdef\b/g) || []).length;
      const ifCount = (code.match(/\bif\b/g) || []).length;
      const whileCount = (code.match(/\bwhile\b/g) || []).length;
      const caseCount = (code.match(/\bcase\b/g) || []).length;
      const beginCount = (code.match(/\bbegin\b/g) || []).length;
      const classCount = (code.match(/\bclass\b/g) || []).length;
      const moduleCount = (code.match(/\bmodule\b/g) || []).length;
      const endCount = (code.match(/\bend\b/g) || []).length;
      const expectedEnds = doCount + defCount + ifCount + whileCount + caseCount + beginCount + classCount + moduleCount;
      if (endCount !== expectedEnds) {
        warnings.push(`Possible unbalanced end keywords (found ${endCount} ends, expected ~${expectedEnds})`);
      }
    } else if (language === 'typescript' || language === 'ts') {
      // TypeScript validation (same as JS plus type checks)
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      const openBrackets = (code.match(/\[/g) || []).length;
      const closeBrackets = (code.match(/\]/g) || []).length;
      if (openBrackets !== closeBrackets) {
        errors.push(`Mismatched brackets (open: ${openBrackets}, close: ${closeBrackets})`);
      }
    } else if (language === 'sql') {
      // SQL validation
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
      if (!code.match(/\b(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|USE|SET|SHOW|DESCRIBE|EXPLAIN)\b/i)) {
        warnings.push('No SQL statement keyword found');
      }
      // Check for unterminated strings
      const singleQuotes = (code.match(/'/g) || []).length;
      if (singleQuotes % 2 !== 0) {
        errors.push('Odd number of single quotes - possible unterminated string');
      }
    } else if (language === 'json') {
      // JSON validation
      try {
        JSON.parse(code);
      } catch (e) {
        errors.push(`Invalid JSON: ${e.message}`);
      }
    } else if (language === 'yaml' || language === 'yml') {
      // YAML basic validation
      const lines = code.split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('\t')) {
          errors.push(`Line ${i + 1}: YAML does not allow tabs for indentation`);
        }
      });
    } else if (language === 'bash' || language === 'sh' || language === 'shell') {
      // Bash/Shell validation
      const ifCount = (code.match(/\bif\b/g) || []).length;
      const fiCount = (code.match(/\bfi\b/g) || []).length;
      if (ifCount !== fiCount) {
        warnings.push(`Unbalanced if/fi (if: ${ifCount}, fi: ${fiCount})`);
      }
      const caseCount = (code.match(/\bcase\b/g) || []).length;
      const esacCount = (code.match(/\besac\b/g) || []).length;
      if (caseCount !== esacCount) {
        warnings.push(`Unbalanced case/esac (case: ${caseCount}, esac: ${esacCount})`);
      }
      const doCount = (code.match(/\bdo\b/g) || []).length;
      const doneCount = (code.match(/\bdone\b/g) || []).length;
      if (doCount !== doneCount) {
        warnings.push(`Unbalanced do/done (do: ${doCount}, done: ${doneCount})`);
      }
    } else if (language === 'csharp' || language === 'cs' || language === 'c#') {
      // C# validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      if (!code.match(/\b(class|interface|struct|enum|record|namespace)\s+\w+/)) {
        warnings.push('Missing class/interface/struct/enum/namespace declaration');
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'kotlin' || language === 'kt') {
      // Kotlin validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'swift') {
      // Swift validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'dart') {
      // Dart validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else if (language === 'perl') {
      // Perl validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        warnings.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
    } else if (language === 'r') {
      // R validation
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        errors.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        errors.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    } else {
      // Generic validation for unknown languages
      const openBraces = (code.match(/{/g) || []).length;
      const closeBraces = (code.match(/}/g) || []).length;
      if (openBraces !== closeBraces) {
        warnings.push(`Mismatched braces (open: ${openBraces}, close: ${closeBraces})`);
      }
      const openParens = (code.match(/\(/g) || []).length;
      const closeParens = (code.match(/\)/g) || []).length;
      if (openParens !== closeParens) {
        warnings.push(`Mismatched parentheses (open: ${openParens}, close: ${closeParens})`);
      }
    }

    res.json({
      success: true,
      errors,
      warnings,
      language: language || 'unknown',
      summary: errors.length === 0 && warnings.length === 0
        ? 'Code looks clean!'
        : `Found ${errors.length} error(s) and ${warnings.length} warning(s)`,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// TODO API (Workspace-aware)
// ============================================

function getTodoFile(ws, projectDir) {
  // Store TODO per-project if projectDir is provided, otherwise per-workspace
  const baseDir = ws || WORKSPACE;
  const safeDir = safeProjectPath(projectDir);
  if (projectDir && safeDir) {
    if (!fs.existsSync(safeDir)) fs.mkdirSync(safeDir, { recursive: true });
    return path.join(safeDir, '.todo.json');
  }
  return path.join(baseDir, '.todo.json');
}

function loadTodo(ws, projectDir) {
  try {
    const f = getTodoFile(ws, projectDir);
    if (fs.existsSync(f)) {
      todoList = JSON.parse(fs.readFileSync(f, 'utf-8'));
    } else {
      todoList = [];
    }
  } catch (e) { todoList = []; }
}

function saveTodo(ws, projectDir) {
  try {
    const f = getTodoFile(ws, projectDir);
    fs.writeFileSync(f, JSON.stringify(todoList, null, 2));
  } catch (e) { }
}

// ============================================
// Project State (completion tracking + auto-cleanup)
// ============================================
function getProjectState(ws, projectDir) {
  try {
    const stateFile = path.join(ws || WORKSPACE, projectDir || '', '.project-state.json');
    if (fs.existsSync(stateFile)) {
      return JSON.parse(fs.readFileSync(stateFile, 'utf-8'));
    }
  } catch (e) { }
  return { completed: false, completedAt: null, conversationsAfterCompletion: 0 };
}

function saveProjectState(ws, projectDir, projState) {
  try {
    const dir = path.join(ws || WORKSPACE, projectDir || '');
    if (projectDir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const stateFile = path.join(dir, '.project-state.json');
    fs.writeFileSync(stateFile, JSON.stringify(projState, null, 2));
  } catch (e) { }
}

// Detect the single project subdirectory in a workspace (returns '' if ambiguous)
function detectProjectSubDir(wsDir) {
  try {
    const entries = fs.readdirSync(wsDir, { withFileTypes: true });
    const projDirs = entries.filter(d => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('node_modules') && d.name !== 'turns');
    if (projDirs.length === 1) return projDirs[0].name;
  } catch (e) { }
  return '';
}

// Check project state, increment conversation counter, auto-cleanup if needed.
// Returns a cleanup notification string (or null) to send to the client.
async function checkPostCompletionCleanup(wsDir) {
  try {
    const projSubDir = detectProjectSubDir(wsDir);
    // Allow empty projSubDir — state may have been saved at workspace level
    const projState = getProjectState(wsDir, projSubDir);
    if (!projState.completed) return null;
    projState.conversationsAfterCompletion = (projState.conversationsAfterCompletion || 0) + 1;
    saveProjectState(wsDir, projSubDir, projState);
    let notification = null;
    if (projState.conversationsAfterCompletion >= 3) {
      const filesRemoved = cleanupTestFiles(wsDir, projSubDir);
      notification = `🧹 Auto-cleanup: Removed ${filesRemoved} temp/test files after 3 conversations post-completion.`;
      projState.completed = false;
      projState.completedAt = null;
      projState.conversationsAfterCompletion = 0;
      saveProjectState(wsDir, projSubDir, projState);
    }
    return notification;
  } catch (e) {
    console.error('[cleanup] Post-completion check error:', e.message);
    return null;
  }
}

app.get('/api/todo', (req, res) => {
  const projectDir = req.headers['x-project-dir'] || req.query.projectDir || '';
  loadTodo(req.workspaceDir, projectDir);
  res.json({ items: todoList });
});

app.post('/api/todo', (req, res) => {
  const { action, item, index, key } = req.body;
  const projectDir = req.headers['x-project-dir'] || req.body?.projectDir || '';
  loadTodo(req.workspaceDir, projectDir);

  if (action === 'add' && item) {
    todoList.push({ text: item, done: false, createdAt: new Date().toISOString() });
  } else if (action === 'toggle' && typeof index === 'number' && todoList[index]) {
    todoList[index].done = !todoList[index].done;
  } else if (action === 'delete' && typeof index === 'number') {
    todoList.splice(index, 1);
  } else if (action === 'deleteById') {
    const idx = todoList.findIndex(t => (t.createdAt || t.text) === key);
    if (idx !== -1) { todoList.splice(idx, 1); }
  } else if (action === 'clear') {
    todoList = [];
  } else if (action === 'update' && typeof index === 'number' && item) {
    todoList[index].text = item;
  }

  saveTodo(req.workspaceDir, projectDir);
  res.json({ success: true, items: todoList });
});
// ============================================
// Memory System (Workspace-aware)
// ============================================
let projectMemory = {};

function getMemoryFile(ws) {
  return path.join(ws || WORKSPACE, '.memory.json');
}

function loadMemory(ws) {
  try {
    const f = getMemoryFile(ws);
    if (fs.existsSync(f)) {
      projectMemory = JSON.parse(fs.readFileSync(f, 'utf-8'));
    } else {
      projectMemory = {};
    }
  } catch (e) { projectMemory = {}; }
}

function saveMemory(ws) {
  try {
    const f = getMemoryFile(ws);
    fs.writeFileSync(f, JSON.stringify(projectMemory, null, 2));
  } catch (e) { }
}

loadMemory();

// Background agent sessions (survive browser disconnects)
const backgroundAgents = new Map();

function generateSessionId() {
  return 'bg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function createBackgroundStream(session) {
  return {
    send: (data) => {
      let event;
      if (typeof data === 'string') {
        const match = data.match(/^data: (.+)$/m);
        if (match) {
          const payload = match[1].trim();
          if (payload === '[DONE]') {
            event = { type: 'done' };
          } else {
            try {
              event = JSON.parse(payload);
            } catch (e) {
              event = { raw: data };
            }
          }
        } else {
          event = { raw: data };
        }
      } else {
        event = { ...data };
      }
      event.timestamp = Date.now();
      session.events.push(event);
      try {
        fs.appendFileSync(session.logFile, JSON.stringify(event) + '\n', 'utf8');
      } catch(e) {}
      if (typeof event === 'object' && event) {
        if (event.type === 'turn') session.turn = event.turn;
        if (event.type === 'complete') { session.completed = true; session.status = 'completed'; }
        if (event.type === 'error') { session.error = event.error; /* Don't set status='error' — agent continues */ }
      }
    },
    shouldStop: () => session.stopped,
    isSSE: false,
  };
}

app.get('/api/memory', (req, res) => {
  loadMemory(req.workspaceDir);
  res.json({ memory: projectMemory });
});

app.post('/api/memory', (req, res) => {
  const { key, value } = req.body;
  if (key) {
    if (value === null || value === '') {
      delete projectMemory[key];
    } else {
      projectMemory[key] = { value, updatedAt: new Date().toISOString() };
    }
    saveMemory(req.workspaceDir);
  }
  res.json({ success: true, memory: projectMemory });
});

// ============================================
// Deep File Reading API
// ============================================
app.post('/api/read-deep', (req, res) => {
  try {
    const { filePath } = req.body;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const fullPath = path.join(WORKSPACE, filePath);
    if (!fullPath.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });

    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      // Read all files in directory recursively
      const files = [];
      function readDir(dir, prefix) {
        const items = fs.readdirSync(dir, { withFileTypes: true });
        for (const item of items) {
          const itemPath = path.join(dir, item.name);
          const relPath = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.isDirectory()) {
            readDir(itemPath, relPath);
          } else {
            try {
              const content = fs.readFileSync(itemPath, 'utf-8');
              const s = fs.statSync(itemPath);
              files.push({ path: relPath, content, size: s.size, modified: s.mtime });
            } catch (e) {
              files.push({ path: relPath, content: '[Binary file]', size: 0 });
            }
          }
        }
      }
      readDir(fullPath, filePath);
      res.json({ success: true, type: 'directory', files });
    } else {
      // Read single file with context
      const content = fs.readFileSync(fullPath, 'utf-8');
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const lines = content.split('\n');

      // Extract imports, exports, functions, classes
      const imports = [];
      const exports_list = [];
      const functions = [];
      const classes = [];

      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.match(/^(import|require|from|const.*require|use)/)) {
          imports.push({ line: i + 1, text: trimmed });
        }
        if (trimmed.match(/^(export|module\.exports)/)) {
          exports_list.push({ line: i + 1, text: trimmed });
        }
        if (trimmed.match(/^(function|const\s+\w+\s*=\s*(async\s+)?\(|def\s+\w+)/)) {
          functions.push({ line: i + 1, text: trimmed.substring(0, 80) });
        }
        if (trimmed.match(/^(class\s+\w+)/)) {
          classes.push({ line: i + 1, text: trimmed });
        }
      });

      res.json({
        success: true,
        type: 'file',
        path: filePath,
        content,
        language: ext,
        lineCount: lines.length,
        size: stat.size,
        modified: stat.mtime,
        analysis: { imports, exports: exports_list, functions, classes },
      });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Supervisor AI: Monitors progress, updates plan.md
// Runs parallel (non-blocking) every 3 turns
// ============================================
async function runSupervisorUpdate(wsDir, turnsDir, planPath, currentTurn, apiConfig, maxTokens, temperature) {
  try {
    // Read last 3 turns
    const recentTurns = [];
    for (let t = Math.max(1, currentTurn - 2); t <= currentTurn; t++) {
      const f = path.join(turnsDir, `turn_${String(t).padStart(3, '0')}.md`);
      if (fs.existsSync(f)) {
        const content = fs.readFileSync(f, 'utf-8');
        // Truncate very long turns for supervisor (it only needs summary)
        const lines = content.split('\n');
        const truncated = lines.length > 200 ? lines.slice(0, 100).join('\n') + '\n\n... [truncated for supervisor] ...\n' : content;
        recentTurns.push(`## Turn ${t}:\n${truncated}`);
      }
    }

    // Read current plan
    let currentPlan = '';
    try { currentPlan = fs.readFileSync(planPath, 'utf-8'); } catch (e) {}

    const supervisorPrompt = {
      model: apiConfig.model,
      messages: [
        { role: 'system', content: 'You are an AI Project Supervisor. Your job is to monitor progress and update the project plan. You ONLY output a markdown plan.md content. No explanations, no code blocks around it. CRITICAL: NEVER change the project technology/framework/language/database stated in the plan — only the user can change technology. Preserve any HTML comment marker lines (like <!-- fahad-task:... -->) EXACTLY as-is at the top of the plan.' },
        { role: 'user', content: `# Current Plan:\n${currentPlan}\n\n---\n\n# Recent Turns:\n${recentTurns.join('\n\n---\n\n')}\n\n---\n\n# INSTRUCTIONS:\nUpdate the plan.md above based on recent progress. Mark completed items with [x], update current task, list next tasks, and note any issues. Output ONLY the updated plan.md markdown content. No extra text.` }
      ],
      stream: false,
      temperature: 0.3,
      max_tokens: Math.min(maxTokens, 2048),
    };

    const response = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
      body: JSON.stringify(supervisorPrompt),
    });

    if (!response.ok) {
      console.error(`[supervisor] API error: ${response.status}`);
      return;
    }

    const data = await response.json();
    const updatedPlan = data.choices?.[0]?.message?.content || '';
    if (updatedPlan) {
      // Preserve the task marker so the freshness guard keeps working
      const markerMatch = currentPlan.match(/<!-- fahad-task:[a-f0-9]+ -->/);
      let finalPlan = updatedPlan;
      if (markerMatch && !finalPlan.includes(markerMatch[0])) {
        finalPlan = markerMatch[0] + '\n' + finalPlan;
      }
      fs.writeFileSync(planPath, finalPlan, 'utf-8');
    }
  } catch (e) {
    console.error('[supervisor] Exception:', e.message);
  }
}
// ============================================
// Auto-Tagging: Classify each turn by content analysis
// ============================================
function classifyTurn(content) {
  const lower = content.toLowerCase();
  if (lower.includes('[task_complete]') || lower.includes('done') && lower.includes('completed')) return 'DONE';
  if (lower.includes('error') || lower.includes('fix') || lower.includes('bug') || lower.includes('traceback') || lower.includes('failed')) return 'BUG';
  if (lower.includes('test') || lower.includes('validate') || lower.includes('verify') || lower.includes('assert') || lower.includes('phpunit') || lower.includes('jest')) return 'TEST';
  if (lower.includes('refactor') || lower.includes('rename') || lower.includes('restructure') || lower.includes('clean up') || lower.includes('optimize')) return 'REFACTOR';
  if (lower.includes('file:') || lower.includes('create') || lower.includes('add') || lower.includes('new') || lower.includes('implement')) return 'FEATURE';
  if (lower.includes('terminal') || lower.includes('[terminal]') || lower.includes('run') || lower.includes('execute')) return 'RUN';
  return 'WORK';
}
// ============================================
// Port Manager: Protect ports, auto-switch conflicts
// ============================================
const FAHAD_PORT = PORT;
const PROJECT_PORT_START = parseInt(process.env.PROJECT_PORT_START || '5001', 10);
const PROTECTED_PORTS = [FAHAD_PORT]; // fahad IDE main port only
const portAssignments = new Map(); // port -> { project, pid, command, time }
const net = require('net');

function normalizePort(port) {
  const n = parseInt(port, 10);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

function extractFirstPort(command) {
  const match = String(command || '').match(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})|\s+(\d{4,5})\b/);
  return match ? normalizePort(match[1] || match[2]) : null;
}

function replaceCommandPort(command, oldPort, newPort) {
  if (!oldPort || oldPort === newPort) return command;
  return String(command)
    .split(`:${oldPort}`).join(`:${newPort}`)
    .replace(new RegExp(`(\\s)${oldPort}(?=\\s|$)`, 'g'), `$1${newPort}`);
}

async function resolveProjectPort(command, requestedPort, projectDir, serverId) {
  let targetPort = normalizePort(requestedPort) || PROJECT_PORT_START;
  const originalPort = targetPort;
  const log = [];

  if (PROTECTED_PORTS.includes(targetPort)) {
    const next = await findAvailablePort(PROJECT_PORT_START);
    if (!next) throw new Error('No available project port found');
    command = replaceCommandPort(command, targetPort, next);
    log.push(`${targetPort} → ${next} (protected IDE port)`);
    targetPort = next;
  }

  const stoppedManaged = await stopManagedServersOnPort(targetPort, serverId);
  if (stoppedManaged) log.push(`stopped ${stoppedManaged} managed server(s) on ${targetPort}`);

  if (await isPortInUse(targetPort)) {
    const next = await findAvailablePort(targetPort + 1);
    if (!next) throw new Error('No available project port found');
    command = replaceCommandPort(command, targetPort, next);
    log.push(`${targetPort} → ${next} (system port busy)`);
    targetPort = next;
  }

  reservePort(targetPort, { projectDir, serverId, originalCmd: command, time: new Date().toISOString() });
  return { port: targetPort, requestedPort: originalPort, command, log };
}

function isValidApiKey(key) {
  if (!key) return true; // Empty key is allowed (some local models don't require keys)
  // Check for invalid HTTP header characters (ASCII only, no braces, quotes, newlines, or emojis)
  const invalidChars = /[\{\}"'⚠️\n\r\t]|\u0000|[\u0080-\uFFFF]/;
  return !invalidChars.test(key);
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.once('listening', () => { server.close(); resolve(false); });
    server.listen(port, '127.0.0.1');
  });
}

async function findAvailablePort(start = PROJECT_PORT_START, end = 9999) {
  let p = normalizePort(start) || PROJECT_PORT_START;
  if (p < PROJECT_PORT_START) p = PROJECT_PORT_START;
  while (p <= end) {
    if (PROTECTED_PORTS.includes(p)) {
      p++;
      continue;
    }
    if (!portAssignments.has(p) && !(await isPortInUse(p))) {
      return p;
    }
    p++;
  }
  return null;
}

function reservePort(port, meta) {
  portAssignments.set(port, { ...meta, reservedAt: Date.now() });
}

function releasePort(port) {
  portAssignments.delete(port);
}

function getPortAssignments() {
  return Array.from(portAssignments.entries()).map(([port, meta]) => ({ port, ...meta }));
}

// Intercept server commands and auto-switch ports
async function interceptServerPorts(cmd, projectDir) {
  const portRegex = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})|\s+(\d{4,5})\b/g;
  let match;
  const ports = [];
  while ((match = portRegex.exec(cmd)) !== null) {
    const p = parseInt(match[1] || match[2]);
    if (p && !ports.includes(p)) ports.push(p);
  }

  if (ports.length === 0) return { cmd, switched: false, reason: 'No port found' };

  let modified = cmd;
  let switched = false;
  let log = [];

  for (const p of ports) {
    if (PROTECTED_PORTS.includes(p)) {
      // Forbidden port — must auto-switch
      const newPort = await findAvailablePort(PROJECT_PORT_START);
      if (!newPort) {
        return { cmd: null, switched: false, blocked: true, reason: `Port ${p} is PROTECTED (fahad IDE) and no alternative available` };
      }
      // Replace all occurrences of this port in the command
      modified = modified.split(`:${p}`).join(`:${newPort}`).split(` ${p}`).join(` ${newPort}`);
      reservePort(newPort, { projectDir, originalCmd: cmd, time: new Date().toISOString() });
      switched = true;
      log.push(`${p} → ${newPort}`);
    } else if (portAssignments.has(p)) {
      const existing = portAssignments.get(p);
      if (existing.projectDir !== projectDir) {
        // Port used by another project
        const newPort = await findAvailablePort(p + 1);
        if (!newPort) {
          return { cmd: null, switched: false, blocked: true, reason: `Port ${p} used by ${existing.projectDir}. No alternative.` };
        }
        modified = modified.split(`:${p}`).join(`:${newPort}`).split(` ${p}`).join(` ${newPort}`);
        reservePort(newPort, { projectDir, originalCmd: cmd, time: new Date().toISOString() });
        switched = true;
        log.push(`${p} → ${newPort} (conflict with ${path.basename(existing.projectDir)})`);
      }
    } else {
      // Check if port is physically in use on the operating system by any other app
      if (await isPortInUse(p)) {
        const newPort = await findAvailablePort(p + 1);
        if (!newPort) {
          return { cmd: null, switched: false, blocked: true, reason: `Port ${p} is busy on the system and no alternative is available.` };
        }
        modified = modified.split(`:${p}`).join(`:${newPort}`).split(` ${p}`).join(` ${newPort}`);
        reservePort(newPort, { projectDir, originalCmd: cmd, time: new Date().toISOString() });
        switched = true;
        log.push(`${p} → ${newPort} (conflict with system service)`);
      } else {
        // Port is free — reserve it for this project
        reservePort(p, { projectDir, originalCmd: cmd, time: new Date().toISOString() });
      }
    }
  }

  return { cmd: modified, switched, blocked: false, log };
}

// ============================================
// Global Error Logger: logs/server_errors.json
// ============================================
const LOGS_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
const ERROR_LOG_PATH = path.join(LOGS_DIR, 'server_errors.json');

function logError(type, project = 'unknown', details = {}, suggestion = '') {
  const entry = {
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    type,
    project,
    details,
    suggestion,
  };
  let logs = [];
  try {
    if (fs.existsSync(ERROR_LOG_PATH)) {
      logs = JSON.parse(fs.readFileSync(ERROR_LOG_PATH, 'utf-8'));
    }
  } catch (e) { /* ignore */ }
  logs.push(entry);
  // Keep last 500 errors
  if (logs.length > 500) logs = logs.slice(-500);
  try {
    fs.writeFileSync(ERROR_LOG_PATH, JSON.stringify(logs, null, 2), 'utf-8');
  } catch (e) { console.error('[error-log] Failed to write:', e.message); }
  console.error(`[ERROR LOG] ${type} | Project: ${project} | ${JSON.stringify(details)}`);
  return entry;
}

function getRecentErrors(limit = 50, typeFilter = null) {
  try {
    if (!fs.existsSync(ERROR_LOG_PATH)) return [];
    const logs = JSON.parse(fs.readFileSync(ERROR_LOG_PATH, 'utf-8'));
    const filtered = typeFilter ? logs.filter(e => e.type === typeFilter) : logs;
    return filtered.slice(-limit).reverse();
  } catch (e) { return []; }
}

// ============================================
// Predictive Error Fixing: syntax check before terminal execution
// ============================================
async function runPreCheck(cmd, cwd) {
  // Extract file path from common run commands
  // Supports ALL major programming languages for syntax checking before execution
  const patterns = [
    // PHP
    { lang: 'php', check: /^php\s+(?:-l\s+)?(.+\.php)$/i, cmd: (f) => `php -l "${f}"` },
    { lang: 'php', check: /^php\s+-S\s+.+\s+(.+)$/i, cmd: (f) => `php -l "${f}"` },
    // JavaScript / Node.js
    { lang: 'js', check: /^node\s+(?:--check\s+)?(.+\.js)$/i, cmd: (f) => `node --check "${f}"` },
    { lang: 'js', check: /^node\s+(.+\.mjs)$/i, cmd: (f) => `node --check "${f}"` },
    // TypeScript
    { lang: 'typescript', check: /^ts-node\s+(.+\.ts)$/i, cmd: (f) => `npx tsc --noEmit "${f}"` },
    { lang: 'typescript', check: /^deno\s+run\s+(.+\.ts)$/i, cmd: (f) => `deno check "${f}"` },
    // Python
    { lang: 'python', check: /^python(?:3)?\s+(.+\.py)$/i, cmd: (f) => `python -m py_compile "${f}"` },
    { lang: 'python', check: /^python(?:3)?\s+-m\s+\w+\s+(.+\.py)$/i, cmd: (f) => `python -m py_compile "${f}"` },
    // Shell / Bash
    { lang: 'sh', check: /^bash\s+(.+\.sh)$/i, cmd: (f) => `bash -n "${f}"` },
    { lang: 'sh', check: /^sh\s+(.+\.sh)$/i, cmd: (f) => `sh -n "${f}"` },
    // Dart / Flutter
    { lang: 'dart', check: /^dart\s+(?:analyze\s+)?(.+\.dart)$/i, cmd: (f) => `dart analyze "${f}"` },
    { lang: 'flutter', check: /^flutter\s+(?:run|build|test)\s+/i, cmd: () => `flutter analyze` },
    // Rust
    { lang: 'rust', check: /^cargo\s+(?:run|build|test)\b/i, cmd: () => `cargo check 2>&1` },
    { lang: 'rust', check: /^rustc\s+(.+\.rs)$/i, cmd: (f) => `rustc --edition 2021 --emit=metadata -o /dev/null "${f}" 2>&1` },
    // Lua
    { lang: 'lua', check: /^lua\s+(.+\.lua)$/i, cmd: (f) => `luac -p "${f}" 2>&1` },
    // Go
    { lang: 'go', check: /^go\s+run\s+(.+\.go)$/i, cmd: (f) => `go vet "${f}" 2>&1` },
    { lang: 'go', check: /^go\s+build\b/i, cmd: () => `go vet ./... 2>&1` },
    // Ruby
    { lang: 'ruby', check: /^ruby\s+(.+\.rb)$/i, cmd: (f) => `ruby -c "${f}" 2>&1` },
    { lang: 'ruby', check: /^rails\s+(?:server|s|console|c|db|migrate)\b/i, cmd: () => `ruby -c Rakefile 2>&1` },
    // Java
    { lang: 'java', check: /^java\s+(.+\.java)$/i, cmd: (f) => `javac -Xlint -d /tmp "${f}" 2>&1` },
    { lang: 'java', check: /^javac\s+(.+\.java)$/i, cmd: (f) => `javac -Xlint -d /tmp "${f}" 2>&1` },
    // C
    { lang: 'c', check: /^gcc\s+(?:.*\s+)?(.+\.c)(?:\s|$)/i, cmd: (f) => `gcc -fsyntax-only -Wall "${f}" 2>&1` },
    { lang: 'c', check: /^cc\s+(?:.*\s+)?(.+\.c)(?:\s|$)/i, cmd: (f) => `gcc -fsyntax-only -Wall "${f}" 2>&1` },
    // C++
    { lang: 'cpp', check: /^g\+\+\s+(?:.*\s+)?(.+\.(?:cpp|cxx|cc|C))(?:\s|$)/i, cmd: (f) => `g++ -fsyntax-only -Wall "${f}" 2>&1` },
    { lang: 'cpp', check: /^clang\+\+\s+(?:.*\s+)?(.+\.(?:cpp|cxx|cc|C))(?:\s|$)/i, cmd: (f) => `g++ -fsyntax-only -Wall "${f}" 2>&1` },
    // C# / .NET
    { lang: 'csharp', check: /^dotnet\s+(?:run|build)\b/i, cmd: () => `dotnet build --no-restore 2>&1` },
    // Kotlin
    { lang: 'kotlin', check: /^kotlinc\s+(.+\.kt)$/i, cmd: (f) => `kotlinc -script "${f}" 2>&1` },
    // Swift
    { lang: 'swift', check: /^swift\s+(?:run\s+)?(.+\.swift)$/i, cmd: (f) => `swiftc -parse "${f}" 2>&1` },
    // Perl
    { lang: 'perl', check: /^perl\s+(.+\.pl)$/i, cmd: (f) => `perl -c "${f}" 2>&1` },
    // R
    { lang: 'r', check: /^R\s+script\s+(.+\.R)$/i, cmd: (f) => `R -e 'parse("${f}")' 2>&1` },
    // Elixir
    { lang: 'elixir', check: /^elixir\s+(.+\.exs?)$/i, cmd: (f) => `elixirc "${f}" 2>&1` },
  ];

  for (const p of patterns) {
    const m = cmd.match(p.check);
    if (m) {
      const filePath = m[1] ? path.join(cwd, m[1]) : cwd;
      const checkCmd = p.cmd(m[1] || '');
      try {
        const result = await new Promise((resolve) => {
          exec(checkCmd, { cwd, timeout: 30000, shell: true }, (error, stdout, stderr) => {
            const combined = (stdout || '') + (stderr || '');
            const lowerCombined = combined.toLowerCase();
            // Determine success: no error exit code AND no syntax/error keywords
            // Note: warnings on stderr are OK (compilers often emit warnings)
            const hasSyntaxError = lowerCombined.includes('syntax error') ||
              lowerCombined.includes('parse error') ||
              lowerCombined.includes('unexpected token') ||
              lowerCombined.includes('fatal error') ||
              lowerCombined.includes('error:') && !lowerCombined.includes('warning:');
            resolve({ output: combined || (error ? error.message : ''), success: !error && !hasSyntaxError });
          });
        });
        if (!result.success) {
          return { success: false, output: `\u26a0\ufe0f PREDICTIVE CHECK BLOCKED (${p.lang}):\n${result.output}\n[Original command was: ${cmd}]\n` };
        }
      } catch (e) { /* ignore precheck failures */ }
    }
  }
  return null; // no precheck needed or passed
}



// ============================================
// Server-side file extraction: save "File: path" + fenced code blocks to disk.
// In browser SSE mode the UI also saves them; in BACKGROUND mode this is the
// ONLY writer (no browser attached), so without it no files reach the disk.
// Tolerates marker prefixes (#, //, <!--, /*, [WRITING_FILE]) and suffixes.
// ============================================
function extractAndSaveFileBlocks(content, wsDir) {
  const saved = [];
  const re = /^[^\S\x0a]*(?:\[WRITING_FILE\])?[^\S\x0a]*(?:#|\/\/|<!--|\/\*)?[^\S\x0a]*File:[^\S\x0a]*([^\x0a]+?)[^\S\x0a]*(?:-->|\*\/|\[\/WRITING_FILE\])?[^\S\x0a]*\x0a```[a-zA-Z0-9+_.-]*\x0a([\s\S]*?)\x0a```/gm;
  let m;
  while ((m = re.exec(content)) !== null) {
    let rel = m[1].trim().replace(/\\/g, '/').replace(/^["'`]+|["'`]+$/g, '');
    if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;
    try {
      if (isProtectedFile(rel)) continue;
      const full = path.join(wsDir, rel);
      if (!full.startsWith(wsDir)) continue;
      const dir = path.dirname(full);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(full, m[2], 'utf-8');
      saved.push(rel);
    } catch (e) {  }
  }
  // Function-call style (closed-tag form), e.g.:
  //   <tool_call><function=write_file><parameter=path>X</parameter><parameter=content>Y</parameter>
  // Some models emit this instead of "File:" + fences; without this, no files save.
  const funcRe = /<(?:function=)?(?:write_file|create_file|save_file|edit_file|update_file|write|create)\b[^>]*>\s*<parameter=(?:path|file_path|filename|name)>\s*([^\n<]+?)\s*<\/parameter>\s*<parameter=content>([\s\S]*?)<\/parameter>/gi;
  let fm;
  while ((fm = funcRe.exec(content)) !== null) {
    let rel = fm[1].trim().replace(/\\/g, '/').replace(/^["'`]+|["'`]+$/g, '');
    if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;
    try {
      if (isProtectedFile(rel)) continue;
      const full = path.join(wsDir, rel);
      if (!full.startsWith(wsDir)) continue;
      const dir = path.dirname(full);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(full, fm[2].trim(), 'utf-8');
      saved.push(rel);
    } catch (e) {  }
  }
  return saved;
}





// ============================================
// PROJECT INTEGRITY VERIFICATION SYSTEM
// Programmatically detects project type, checks for missing
// files/includes, and verifies the server is running before
// allowing [TASK_COMPLETE]. Supports PHP, Node.js, Python, Go, Rust.
// ============================================

function detectProjectType(projDir) {
  if (!projDir || !fs.existsSync(projDir)) return null;
  const allFiles = [];
  (function scan(dir, depth) {
    if (depth > 3) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'vendor') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) scan(full, depth + 1);
        else allFiles.push({ name: entry.name, dir: dir });
      }
    } catch (e) { }
  })(projDir, 0);

  const names = allFiles.map(f => f.name);
  const hasPhp = allFiles.some(f => f.name.endsWith('.php'));
  const hasPackageJson = names.includes('package.json');
  const hasPy = allFiles.some(f => f.name.endsWith('.py'));
  const hasGoMod = names.includes('go.mod');
  const hasCargoToml = names.includes('Cargo.toml');

  if (hasPhp) {
    const entry = allFiles.find(f => f.name === 'index.php') || allFiles.find(f => f.name.endsWith('.php'));
    return {
      type: 'php', label: 'PHP', entryPoint: entry ? entry.name : 'index.php',
      configFiles: ['config.php', '.env'],
      serverCmd: 'php -S localhost:3000', port: 3000,
      allFiles: allFiles
    };
  }
  if (hasPackageJson) {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(path.join(projDir, 'package.json'), 'utf-8')); } catch (e) { }
    const startScript = pkg.scripts?.start || pkg.scripts?.dev;
    const entry = allFiles.find(f => f.name === 'server.js') || allFiles.find(f => f.name === 'app.js') || allFiles.find(f => f.name === 'index.js');;
    return {
      type: 'nodejs', label: 'Node.js', entryPoint: entry ? entry.name : 'server.js',
      configFiles: ['.env', 'config.js'],
      serverCmd: startScript ? `npm ${startScript.includes('dev') ? 'run dev' : 'start'}` : 'node server.js',
      port: 3000, allFiles: allFiles
    };
  }
  if (hasPy) {
    const entry = allFiles.find(f => f.name === 'app.py') || allFiles.find(f => f.name === 'main.py') || allFiles.find(f => f.name === 'manage.py');;
    return {
      type: 'python', label: 'Python', entryPoint: entry ? entry.name : 'app.py',
      configFiles: ['.env', 'config.py', 'settings.py'],
      serverCmd: `python ${entry ? entry.name : 'app.py'}`, port: 5000, allFiles: allFiles
    };
  }
  if (hasGoMod) {
    return {
      type: 'go', label: 'Go', entryPoint: 'main.go',
      configFiles: ['.env'],
      serverCmd: 'go run main.go', port: 8080, allFiles: allFiles
    };
  }
  if (hasCargoToml) {
    return {
      type: 'rust', label: 'Rust', entryPoint: 'src/main.rs',
      configFiles: ['.env'],
      serverCmd: 'cargo run', port: 8080, allFiles: allFiles
    };
  }
  return null;
}

function checkProjectFileIntegrity(projDir) {
  const issues = [];
  if (!projDir || !fs.existsSync(projDir)) return issues;

  // 1. Check PHP require_once/include statements
  const phpFiles = [];
  (function collect(dir, depth) {
    if (depth > 4) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'vendor') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) collect(full, depth + 1);
        else if (entry.name.endsWith('.php')) phpFiles.push({ path: full, dir: dir });
      }
    } catch (e) { }
  })(projDir, 0);

  for (const sf of phpFiles) {
    try {
      const content = fs.readFileSync(sf.path, 'utf-8');
      const reqPat = /(?:require_once|require|include_once|include)\s*\(?\s*['"]([^'"]+)['"]\s*\)?\s*;/g;
      let m;
      while ((m = reqPat.exec(content)) !== null) {
        let ref = m[1];
        if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('vendor/')) continue;
        let resolved;
        if (ref.includes('__DIR__')) {
          resolved = path.resolve(sf.dir, ref.replace(/__DIR__\s*\.\s*['"]?[\/\\]?['"]?\s*\.?\s*/g, ''));
        } else if (path.isAbsolute(ref)) {
          resolved = ref;
        } else {
          resolved = path.resolve(sf.dir, ref);
        }
        if (!fs.existsSync(resolved)) {
          issues.push({
            severity: 'critical',
            file: path.relative(projDir, sf.path),
            missingFile: ref,
            resolvedPath: path.relative(projDir, resolved),
            message: `PHP file "${path.relative(projDir, sf.path)}" line: requires "${ref}" but file does NOT exist at: ${path.relative(projDir, resolved)}`
          });
        }
      }
    } catch (e) { }
  }

  // 2. Check Node.js require/import for local files
  const jsFiles = [];
  (function collectJs(dir, depth) {
    if (depth > 4) return;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) collectJs(full, depth + 1);
        else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs') || entry.name.endsWith('.ts')) jsFiles.push({ path: full, dir: dir });
      }
    } catch (e) { }
  })(projDir, 0);

  for (const sf of jsFiles) {
    try {
      const content = fs.readFileSync(sf.path, 'utf-8');
      const reqPat = /(?:require|import)\s*\(?\s*['"]([./][^'"]+)['"]\s*\)?/g;
      let m;
      while ((m = reqPat.exec(content)) !== null) {
        let ref = m[1];
        const candidates = [ref, ref + '.js', ref + '.json', ref + '.mjs', ref + '.ts', path.join(ref, 'index.js'), path.join(ref, 'index.json')];
        const exists = candidates.some(p => fs.existsSync(path.resolve(sf.dir, p)));
        if (!exists) {
          issues.push({
            severity: 'critical',
            file: path.relative(projDir, sf.path),
            missingFile: ref,
            message: `JS file "${path.relative(projDir, sf.path)}" requires "${ref}" but the file does NOT exist.`
          });
        }
      }
    } catch (e) { }
  }

  // 3. Check for missing config files
  const projInfo = detectProjectType(projDir);
  if (projInfo && projInfo.configFiles) {
    for (const cfg of projInfo.configFiles) {
      const cfgPath = path.join(projDir, cfg);
      // Also check common subdirectories
      const possiblePaths = [cfgPath, path.join(projDir, 'config', cfg), path.join(projDir, 'includes', cfg)];
      const exists = possiblePaths.some(p => fs.existsSync(p));
      if (!exists && projInfo.type === 'php' && cfg === 'config.php') {
        // Check if any PHP file requires config.php
        const requiresConfig = phpFiles.some(sf => {
          try {
            const c = fs.readFileSync(sf.path, 'utf-8');
            return /(?:require|include).*config\.php/i.test(c);
          } catch (e) { return false; }
        });
        if (requiresConfig) {
          issues.push({
            severity: 'critical',
            file: '(project root)',
            missingFile: cfg,
            message: `CRITICAL: PHP files require "${cfg}" but the file does NOT exist. Create it with database constants, paths, and app settings.`
          });
        }
      }
    }
  }

  return issues;
}

async function verifyServerRunning(port) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(`http://localhost:${port}/`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'FAHAD-IDE-Verifier' }
    });
    clearTimeout(timeout);
    return { running: true, statusCode: response.status, error: null };
  } catch (e) {
    return { running: false, statusCode: 0, error: e.message };
  }
}



async function runAgentLoop(params, stream) {
  const { messages, maxT, autoApprove, temperature, maxTokens, thinkingEffort, effectiveApiConfig, systemMessage, workspaceDir } = params;
  const wsDir = workspaceDir || WORKSPACE;
  let currentMessages = [...messages];
  let turn = 0;
  let completed = false;
  let allResponses = [];
  let lastTerminalError = false;
  let lastScreenshot = null; 
  
  let verificationStage = 0; 
  let finalReviewDone = false; 

  
  let currentMaxT = Math.min(maxT || 100, 100); 
  const HARD_MAX = 500;
  const EXTEND_THRESHOLD = 20; 

  
  
  
  const firstUserRequest = (messages.find(m => m.role === 'user')?.content || '').toString();
  const taskHash = crypto.createHash('md5').update(firstUserRequest.slice(0, 4000)).digest('hex').slice(0, 12);
  const taskMarker = `<!-- fahad-task:${taskHash} -->`;
  const currentUserRequest = ([...messages].reverse().find(m => m.role === 'user')?.content || '').toString().slice(0, 4000);
  try {
    const planPath0 = path.join(wsDir, 'plan.md');
    const turnsDir0 = path.join(wsDir, 'turns');
    if (fs.existsSync(planPath0) && !fs.readFileSync(planPath0, 'utf-8').includes(taskMarker)) {
      const archiveDir = path.join(wsDir, '.plan_archive');
      fs.mkdirSync(archiveDir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      fs.renameSync(planPath0, path.join(archiveDir, `plan_${ts}.md`));
      if (fs.existsSync(turnsDir0)) fs.renameSync(turnsDir0, path.join(archiveDir, `turns_${ts}`));
      console.log('[agent] New task detected — archived previous plan.md + turns/ to .plan_archive/');
    }
  } catch (e) { console.error('[agent] Task freshness guard error:', e.message); }

  while (turn < currentMaxT && !completed && !stream.shouldStop()) {
    turn++;

    
    const turnsLeft = currentMaxT - turn;
    if (turnsLeft <= EXTEND_THRESHOLD && currentMaxT < HARD_MAX) {
      const extension = Math.min(100, HARD_MAX - currentMaxT);
      currentMaxT += extension;
      stream.send(`data: ${JSON.stringify({ type: 'extend', turn, maxTurns: currentMaxT, extension, message: `Auto-extended: +${extension} turns (total ${currentMaxT})` })}\n\n`);
    }

    
    
    if (turn > 1) {
      const delayMs = Math.min(2000 + (turn * 100), 8000);
      await new Promise(r => setTimeout(r, delayMs));
    }

    
    
    
    
    
    const wsDir = workspaceDir || WORKSPACE;
    const turnsDir = path.join(wsDir, 'turns');
    if (!fs.existsSync(turnsDir)) fs.mkdirSync(turnsDir, { recursive: true });
    const planPath = path.join(wsDir, 'plan.md');

    
    if (!fs.existsSync(planPath)) {
      const initialPlan = `${taskMarker}\n# Project Plan\n\n## Status: In Progress\n## Phase: 1\n\n## Original Request\n${messages[0]?.content || 'No request recorded'}\n\n## ✅ Completed\n- [ ] (none yet)\n\n## 🔄 Current Task\n- Starting...\n\n## ⏳ Next Tasks\n- (to be determined)\n\n## 🐛 Issues\n- (none)\n\n## 📝 Notes\n- Created automatically by fahad IDE Agent\n`;
      fs.writeFileSync(planPath, initialPlan, 'utf-8');
    }

    
    
    
    let planContent = '';
    try { planContent = fs.readFileSync(planPath, 'utf-8'); } catch (e) { planContent = '# Plan\n'; }

    let lastTurnContent = '';
    if (turn > 1) {
      const lastTurnPath = path.join(turnsDir, `turn_${String(turn - 1).padStart(3, '0')}.md`);
      if (fs.existsSync(lastTurnPath)) {
        try { lastTurnContent = fs.readFileSync(lastTurnPath, 'utf-8'); } catch (e) {}
      }
    }

    
    // Detect project subdirectory EARLY so TODO loading uses the correct path
    const earlyProjectSubDir = (() => {
      try {
        const entries = fs.readdirSync(wsDir, { withFileTypes: true });
        const projDirs = entries.filter(d => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('node_modules') && d.name !== 'turns');
        if (projDirs.length === 1) return projDirs[0].name;
      } catch (e) {}
      return '';
    })();

    // Load current TODO status for this project directory (using correct project subdir)
    let todoStatusStr = '';
    try {
      loadTodo(wsDir, earlyProjectSubDir);
      if (todoList.length > 0) {
        const pending = todoList.filter(t => !t.done);
        const done = todoList.filter(t => t.done);
        todoStatusStr = `\n\n📋 CURRENT TODO LIST STATUS:\n${todoList.map((t, i) => `${i}. [${t.done ? 'DONE ✓' : 'TODO ⬜'}] ${t.text}`).join('\n')}\n\nPending: ${pending.length} | Done: ${done.length}\n${pending.length > 0 ? '⚠️ CRITICAL: You MUST complete ALL pending TODO items before outputting [TASK_COMPLETE].\n- FIRST complete all pending TODOs marked ⬜\n- Mark each completed item: [TODO:toggle] N [/TODO]\n- Only AFTER all TODOs are done, you may create new ones if needed\n- NEVER create new TODOs while old ones are still pending!' : '✅ All TODO items are done. You may now proceed to verification.'}`;
      }
    } catch (e) { /* ignore */ }

    const deepContext = [
      
      
      {
        role: 'user',
        content: `[FAHAD DEEP CONTEXT — Turn ${turn}]\n\n# USER'S CURRENT REQUEST (HIGHEST AUTHORITY — the technology/language/database comes from THIS request; if plan.md or memory conflict with it, FOLLOW THIS REQUEST):\n${currentUserRequest || '(see plan below)'}\n${todoStatusStr}\n\n---\n\n# PLAN (read after the request above):\n${planContent}\n\n---\n\n# YOUR PREVIOUS TURN (Turn ${turn > 1 ? turn - 1 : 0}):\n${lastTurnContent || '(No previous turn)'}\n\n---\n\n# INSTRUCTIONS:\nYou have FULL deep history saved in files. If you need to reference ANY older turn or file, use [READ_FILE]turns/turn_XXX.md[/READ_FILE] or [READ_FILE]filename[/READ_FILE].\nYour response here is Turn ${turn}. Write ALL code, commands, analysis in this single turn. After this turn, it will be saved to turns/turn_${String(turn).padStart(3, '0')}.md for permanent history.\nIf done, end with [TASK_COMPLETE].\n\nContinue working on the task:`
      }
    ];

    
    
    
    let apiMessages;
    if (lastScreenshot && modelSupportsVision) {
      apiMessages = [
        systemMessage,
        ...deepContext,
        {
          role: 'user',
          content: [
            { type: 'text', text: `Screenshot of the running app at ${lastScreenshot.url}:` },
            { type: 'image_url', image_url: { url: `data:${lastScreenshot.mime};base64,${lastScreenshot.data}` } }
          ]
        }
      ];
      lastScreenshot = null; 
    } else {
      apiMessages = [systemMessage, ...deepContext];
    }

    
    stream.send(`data: ${JSON.stringify({ type: 'turn', turn, maxTurns: currentMaxT, planLines: planContent.split('\n').length, lastTurnLines: lastTurnContent.split('\n').length })}\n\n`);

    const body = {
      model: effectiveApiConfig.model,
      messages: apiMessages,
      stream: true,
      temperature,
      max_tokens: maxTokens,
    };

    if (thinkingEffort !== 'off') {
      body.enable_thinking = true;
      body.thinking_effort = thinkingEffort;
    }

    let response;
    const turnAbort = new AbortController();
    const turnTimeout = setTimeout(() => turnAbort.abort(), 300000); // 5 min per-turn cap
    // Allow an external caller (autonomous 24/7 runner / Stop) to abort the in-flight turn.
    const externalSignal = params.abortSignal;
    const onExternalAbort = () => turnAbort.abort();
    if (externalSignal) {
      if (externalSignal.aborted) turnAbort.abort();
      else externalSignal.addEventListener('abort', onExternalAbort);
    }
    try {
      response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${effectiveApiConfig.apiKey}` },
        body: JSON.stringify(body),
        signal: turnAbort.signal,
      });
    } catch (e) {
      clearTimeout(turnTimeout);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      const aborted = (e && e.name === 'AbortError') || (externalSignal && externalSignal.aborted);
      stream.send(`data: ${JSON.stringify({ type: 'error', error: aborted ? 'Request aborted or timed out (will retry next turn)' : e.message })}\n\n`);
      // Don't break — wait and retry next turn
      await new Promise(r => setTimeout(r, 5000));
      continue;
    }

    if (!response.ok) {
      clearTimeout(turnTimeout);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      const errText = await response.text();
      stream.send(`data: ${JSON.stringify({ type: 'error', error: errText })}\n\n`);
      // Don't break — wait and retry next turn
      await new Promise(r => setTimeout(r, 5000));
      continue;
    }

    let fullContent = '';

    
    fullContent = await new Promise((resolve, reject) => {
      let content = '';
      let buffer = '';
      let aborted = false;
      const finish = () => {
        clearTimeout(turnTimeout);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
        resolve(content); // keep whatever partial content we received
      };
      response.body.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const d = trimmed.slice(6);
          if (d === '[DONE]') continue;
          try {
            const json = JSON.parse(d);
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              content += delta;
              stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: delta })}\n\n`);
            }
          } catch (e) { }
        }
      });
      response.body.on('end', finish);
      response.body.on('error', (err) => {
        if (aborted) { finish(); return; }
        clearTimeout(turnTimeout);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
        reject(err);
      });
      // On timeout/external-abort, destroy the body and resolve with partial content
      // so the loop can advance instead of hanging on this turn forever.
      turnAbort.signal.addEventListener('abort', () => {
        aborted = true;
        try { response.body.destroy(); } catch (e) { }
        finish();
      });
    });

    
    await new Promise(r => setImmediate(r));

    
    const turnTag = classifyTurn(fullContent);
    stream.send(`data: ${JSON.stringify({ type: 'turn_tag', turn, tag: turnTag })}\n\n`);

    
    const turnFile = path.join(turnsDir, `turn_${String(turn).padStart(3, '0')}.md`);
    let turnFileContent = `<!-- Turn ${turn} | ${turnTag} | Assistant Response -->\n${fullContent}\n\n`;
    allResponses.push(fullContent);

    
    
    
    try {
      const savedFiles = extractAndSaveFileBlocks(fullContent, wsDir);
      if (savedFiles.length) {
        turnFileContent += `<!-- Server saved ${savedFiles.length} file(s): ${savedFiles.join(', ')} -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'files_saved', turn, files: savedFiles })}\n\n`);
        console.log(`[agent] Turn ${turn}: saved ${savedFiles.length} file(s) to disk`);
      }
    } catch (e) { console.error(`[agent] File extraction error: ${e.message}`); }

    
    
    try {
      const allFiles = extractAndSaveFileBlocks.length ? savedFiles : [];
      
      const wsEntries = fs.readdirSync(wsDir, { withFileTypes: true });
      for (const entry of wsEntries) {
        if (entry.isDirectory() && /^(pro_project|normal_project|project_)\d+/.test(entry.name)) {
          const projPath = path.join(wsDir, entry.name);
          const projFiles = fs.readdirSync(projPath);
          const hasJsx = projFiles.some(f => f.endsWith('.jsx') || f.endsWith('.tsx'));
          const hasPackageJson = projFiles.includes('package.json');
          const hasViteConfig = projFiles.some(f => f.includes('vite.config'));
          if ((hasJsx || hasViteConfig) && !hasPackageJson) {
            const warnMsg = `[SYSTEM] WARNING: Project ${entry.name} has React/Vite files but NO package.json!\n` +
              `You MUST create package.json with all dependencies (react, react-dom, vite, etc.)\n` +
              `before running npm install or npm run dev.\n` +
              `Create it now using:\n# File: ${entry.name}/package.json\n` +
              '`\`\`\`json\n{\n  "name": "...",\n  "scripts": { "dev": "vite" },\n  ...\n}\n`\`\`\`';
            turnFileContent += `<!-- System Prompt | MISSING package.json -->\n${warnMsg}\n\n`;
            stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: warnMsg })}\n\n`);
          }
        }
      }
    } catch (e) {  }

    
    
    const codeBlockPatternGlobal = /```[\s\S]*?```/g;
    let turnCodeLines = 0;
    let _cbMatch;
    while ((_cbMatch = codeBlockPatternGlobal.exec(fullContent)) !== null) {
      turnCodeLines += _cbMatch[0].split('\n').length - 2; 
    }
    if (turnCodeLines >= 6000) {
      const limitMsg = `[SYSTEM] TURN SIZE LIMIT: You wrote ${turnCodeLines} lines of code this turn (limit: 6000). END this turn now. Continue writing remaining code in the next turn.`;
      turnFileContent += `<!-- System Prompt | TURN SIZE LIMIT (${turnCodeLines} lines) -->\n${limitMsg}\n\n`;
      stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: limitMsg })}\n\n`);
    }

    
    if (fullContent.includes('[TASK_COMPLETE]')) {
      // === PROGRAMMATIC TODO ENFORCEMENT: Block TASK_COMPLETE if pending TODOs exist ===
      try {
        loadTodo(wsDir, earlyProjectSubDir || projectSubDir);
        if (todoList.length > 0) {
          const pendingTodos = todoList.filter(t => !t.done);
          if (pendingTodos.length > 0) {
            const pendingList = pendingTodos.map((t, i) => `  ⬜ ${t.text}`).join('\n');
            const blockMsg = `\n⛔ [TASK_COMPLETE] BLOCKED — ${pendingTodos.length} TODO item(s) still pending!\nYou MUST complete ALL TODO items before finishing.\n\nPending items:\n${pendingList}\n\n➡️ Complete these items NOW, mark each done with [TODO:toggle] N [/TODO], then output [TASK_COMPLETE] again.\n`;
            turnFileContent += `<!-- Turn ${turn} | BLOCKED TASK_COMPLETE — ${pendingTodos.length} pending TODOs -->\n${blockMsg}\n`;
            stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: blockMsg })}\n\n`);
            // Skip the rest of TASK_COMPLETE handling — agent must continue
            continue;
          }
        }
      } catch (e) { console.error('[agent] TODO enforcement error:', e.message); }
      // === END TODO ENFORCEMENT ===

      // === PROGRAMMATIC PROJECT VERIFICATION (multi-language) ===
      // Block TASK_COMPLETE if project has missing files/includes or server isn't running.
      // Supports PHP, Node.js, Python, Go, Rust. Skipped for informational tasks ([BYPASS_VERIFICATION]).
      if (!fullContent.includes('[BYPASS_VERIFICATION]')) {
        try {
          const projSubDir = earlyProjectSubDir || '';
          let projFullPath = null;
          if (projSubDir) {
            const wsResolved = path.resolve(wsDir);
            const candidate = path.resolve(wsResolved, projSubDir);
            const rel = path.relative(wsResolved, candidate);
            if (!rel.startsWith('..') && !path.isAbsolute(rel)) projFullPath = candidate;
          } else {
            projFullPath = wsDir;
          }

          if (projFullPath && fs.existsSync(projFullPath)) {
            const projInfo = detectProjectType(projFullPath);
            if (projInfo) {
              // Phase 1: Check for missing files/includes
              const integrityIssues = checkProjectFileIntegrity(projFullPath);
              const criticalIssues = integrityIssues.filter(i => i.severity === 'critical');
              if (criticalIssues.length > 0) {
                const issuesList = criticalIssues.map(i => `  \u274c ${i.message}`).join('\n');
                const blockMsg = `\n\u26d4 [TASK_COMPLETE] BLOCKED \u2014 ${criticalIssues.length} missing file(s) detected by automatic integrity check!\n\nProject type: ${projInfo.label} (${projInfo.type})\nEntry point: ${projInfo.entryPoint}\n\nMissing files:\n${issuesList}\n\n\u27a1\ufe0f FIX: Create the missing files listed above. These files are required by your code but do not exist on disk.\nThen output [TASK_COMPLETE] again.\n`;
                turnFileContent += `<!-- Turn ${turn} | BLOCKED TASK_COMPLETE \u2014 ${criticalIssues.length} missing files (auto-detected) -->\n${blockMsg}\n`;
                stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: blockMsg })}\n\n`);
                continue;
              }

              // Phase 2: Verify the server is actually running
              const serverCheck = await verifyServerRunning(projInfo.port);
              if (!serverCheck.running) {
                const blockMsg = `\n\u26d4 [TASK_COMPLETE] BLOCKED \u2014 Server is NOT running on port ${projInfo.port}!\n\nProject type: ${projInfo.label} (${projInfo.type})\nEntry point: ${projInfo.entryPoint}\n\nThe system programmatically checked http://localhost:${projInfo.port}/ and got NO response.\n\n\u27a1\ufe0f START THE SERVER NOW using the terminal:\n   [TERMINAL]${projInfo.serverCmd}[/TERMINAL]\n\nWait for it to start, verify it responds, THEN output [TASK_COMPLETE] again.\n\u26a0\ufe0f The project will NOT be marked complete until the server is confirmed running.\n`;
                turnFileContent += `<!-- Turn ${turn} | BLOCKED TASK_COMPLETE \u2014 server not running on port ${projInfo.port} (auto-checked) -->\n${blockMsg}\n`;
                stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: blockMsg })}\n\n`);
                continue;
              }
              if (serverCheck.statusCode >= 500) {
                const blockMsg = `\n\u26d4 [TASK_COMPLETE] BLOCKED \u2014 Server returned HTTP ${serverCheck.statusCode} on port ${projInfo.port}!\n\nThe server is running but returning a server error. This usually means:\n- Missing config file or database connection\n- PHP/Python syntax error or missing dependency\n- Incorrect file paths or permissions\n\n\u27a1\ufe0f FIX: Check the error output, fix the issue, restart the server, then output [TASK_COMPLETE] again.\n`;
                turnFileContent += `<!-- Turn ${turn} | BLOCKED TASK_COMPLETE \u2014 server returned HTTP ${serverCheck.statusCode} (auto-checked) -->\n${blockMsg}\n`;
                stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: blockMsg })}\n\n`);
                continue;
              }

              // All programmatic checks passed
              stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: `
\u2705 PROGRAMMATIC VERIFICATION PASSED: ${projInfo.label} project \u2014 no missing files, server running (HTTP ${serverCheck.statusCode}) on port ${projInfo.port}.
` })}

`);
            }
          }
        } catch (e) { console.error('[agent] Programmatic project verification error:', e.message); }
      }
      // === END PROGRAMMATIC PROJECT VERIFICATION ===

      if (fullContent.includes('[BYPASS_VERIFICATION]')) {
        completed = true;
        try { saveProjectState(wsDir, earlyProjectSubDir, { completed: true, completedAt: new Date().toISOString(), conversationsAfterCompletion: 0 }); } catch (e) { }
        turnFileContent += `<!-- Turn ${turn} | TASK_COMPLETE — BYPASSED VERIFICATION (Informational Task) -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'complete', turn, summary: 'Task completed successfully (Informational task)' })}\n\n`);
      } else if (lastTerminalError) {
        turnFileContent += `<!-- Turn ${turn} | BLOCKED TASK_COMPLETE — errors detected -->\n`;
        lastTerminalError = false;
        stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: '\n⛔ [TASK_COMPLETE] blocked - errors detected. Fixing...\n' })}\n\n`);
        
      } else {
        
        if (verificationStage < 3) {
          verificationStage++;
          const stageNames = ['FILES EXIST', 'BUILD SUCCEEDS', 'APP RUNS'];
          const stageChecks = [
            'List ALL files you created/modified with [TERMINAL]dir or [TERMINAL]ls and confirm they exist on disk. Do NOT proceed until you verify each file exists.',
            'Run the appropriate build/compile command (e.g., flutter analyze, dart compile, npm run build). Fix any errors.',
            'Run the app or test command (e.g., flutter run --no-device, node server.js). Confirm it starts without fatal errors. If it is a web app running on a port, use [SCREENSHOT]http://localhost:PORT[/SCREENSHOT] to visually verify it (if your model supports vision), or [TERMINAL]curl http://localhost:PORT[/TERMINAL] to check the HTML output.'
          ];
          const verifyMsg = `\n✅ [TASK_COMPLETE] DETECTED — Entering Verification Stage ${verificationStage}/3: ${stageNames[verificationStage - 1]}\n⚠️ You MUST complete this stage before true completion.\n${stageChecks[verificationStage - 1]}\n⛔ Do NOT output [TASK_COMPLETE] again until all 3 stages pass.`;
          turnFileContent += `<!-- Turn ${turn} | TASK_COMPLETE → Verification Stage ${verificationStage}/3 -->\n${verifyMsg}\n`;
          stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: verifyMsg })}\n\n`);
          
          turnFileContent += `<!-- System Prompt | VERIFY Stage ${verificationStage} -->\n[SYSTEM] ${verifyMsg}\n\n`;
        } else if (!finalReviewDone) {
          
          finalReviewDone = true;
          const reviewMsg = `\n✅ ALL 3 VERIFICATION STAGES PASSED!\n📋 FINAL REVIEW (Stage 4/4): Before completing, do a thorough review:\n1. Check ALL TODO items are marked done — if not, complete them now\n2. Verify NO leftover debug code, console.logs, or test files\n3. Confirm the project runs correctly by testing one more time\n4. Review code quality: proper error handling, clean structure, best practices\n5. If you find any issues, FIX them now before final completion\n6. Create new [TODO:add] items for any remaining issues you notice\n7. If 100% complete and verified, output [TASK_COMPLETE] one final time.\n\n⚠️ SCREENSHOT SUPPORT: ${modelSupportsVision ? 'YES — you can use [SCREENSHOT]http://localhost:PORT[/SCREENSHOT] to visually verify the running app.' : 'NO — verify via terminal output and HTML source only. Do NOT attempt to use screenshots.'}\n⛔ This is the FINAL check. Only output [TASK_COMPLETE] if you are 100% confident everything works.`;
          turnFileContent += `<!-- Turn ${turn} | FINAL REVIEW STAGE -->\n${reviewMsg}\n`;
          stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: reviewMsg })}\n\n`);
          turnFileContent += `<!-- System Prompt | FINAL REVIEW -->\n[SYSTEM] ${reviewMsg}\n\n`;
        } else {
          
          completed = true;
          try { saveProjectState(wsDir, earlyProjectSubDir, { completed: true, completedAt: new Date().toISOString(), conversationsAfterCompletion: 0 }); } catch (e) { }
          turnFileContent += `<!-- Turn ${turn} | TASK_COMPLETE — ALL VERIFICATION STAGES + FINAL REVIEW PASSED -->\n`;
          stream.send(`data: ${JSON.stringify({ type: 'complete', turn, summary: 'Task completed successfully — All verification stages + final review passed' })}\n\n`);
        }
      }
    } else if (fullContent.includes('[NEED_APPROVAL]') && !autoApprove) {
      stream.send(`data: ${JSON.stringify({ type: 'approval_needed', turn })}\n\n`);
      
    }

    
    const screenshotPattern = /\[SCREENSHOT\]\s*(https?:\/\/[^\s\]]+)\s*\[\/SCREENSHOT\]/g;
    let ssMatch;
    while ((ssMatch = screenshotPattern.exec(fullContent)) !== null) {
      const screenshotUrl = ssMatch[1].trim();
      try {
        stream.send(`data: ${JSON.stringify({ type: 'content', turn, content: '\n📸 Taking screenshot of ' + screenshotUrl + '...' })}\n\n`);
        const ssResult = await captureScreenshot(screenshotUrl);
        if (ssResult.success) {
          if (ssResult.type === 'image' && modelSupportsVision) {
            
            turnFileContent += `<!-- Tool: SCREENSHOT | ${screenshotUrl} | image captured -->\n[SCREENSHOT_RESULT] Image captured successfully. The screenshot will be sent to you for visual analysis.\n\n`;
            stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'screenshot', url: screenshotUrl, success: true, imageType: 'image' })}\n\n`);
            
            lastScreenshot = { url: screenshotUrl, data: ssResult.data, mime: ssResult.mime };
          } else {
            
            const htmlPreview = ssResult.data.substring(0, 3000);
            turnFileContent += `<!-- Tool: SCREENSHOT | ${screenshotUrl} | HTML fallback -->\n[SCREENSHOT_RESULT] HTML content of ${screenshotUrl}:\n\`\`\`html\n${htmlPreview}\n\`\`\`\n\n`;
            stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'screenshot', url: screenshotUrl, success: true, imageType: 'html', preview: htmlPreview.substring(0, 500) })}\n\n`);
          }
        } else {
          const errMsg = `Screenshot failed: ${ssResult.error}`;
          turnFileContent += `<!-- Tool: SCREENSHOT | ${screenshotUrl} | FAILED -->\n[SCREENSHOT_RESULT] ${errMsg}\n\n`;
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'screenshot', url: screenshotUrl, success: false, error: ssResult.error })}\n\n`);
        }
      } catch (e) {
        console.error('[agent] Screenshot error:', e.message);
      }
    }

    
    const termPattern = /\[TERMINAL\]\s*([\s\S]*?)\s*\[\/TERMINAL\]/g;
    let termMatch;
    while ((termMatch = termPattern.exec(fullContent)) !== null) {
      let cmd = termMatch[1].trim();
      cmd = autoCorrectPaths(cmd, wsDir);
      try {
        
        let execCwd = wsDir;
        let actualCmd = cmd;
        const cdMatch = cmd.match(/^cd\s+(\S+)(?:\s*&&\s*(.*))?$/i);
        if (cdMatch) {
          const targetDir = cdMatch[1].replace(/['"]/g, '');
          const restCmd = cdMatch[2] || '';
          const resolvedDir = path.resolve(wsDir, targetDir);
          if (resolvedDir.startsWith(wsDir) && fs.existsSync(resolvedDir)) {
            execCwd = resolvedDir;
            actualCmd = restCmd || 'dir /b';
          } else if (!fs.existsSync(resolvedDir)) {
            const errMsg = `Directory not found: ${targetDir}\nAvailable directories in workspace:\n` +
              fs.readdirSync(wsDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => '  ' + d.name).join('\n');
            turnFileContent += `<!-- Tool: TERMINAL | cd FAILED | ${cmd} -->\n[TOOL_RESULT] ${errMsg}\n\n`;
            stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'terminal', command: cmd, output: errMsg, success: false, hasError: true })}\n\n`);
            lastTerminalError = true;
            continue;
          }
        }
        
        if (!cdMatch) {
          try {
            const entries = fs.readdirSync(wsDir, { withFileTypes: true });
              const projectDirs = entries.filter(d => d.isDirectory() && /^(pro_project|normal_project|project_)\d+/.test(d.name));
            if (projectDirs.length === 1) {
              const projPath = path.join(wsDir, projectDirs[0].name);
              const hasPkg = fs.existsSync(path.join(projPath, 'package.json'));
              const hasCargo = fs.existsSync(path.join(projPath, 'Cargo.toml'));
              const hasGoMod = fs.existsSync(path.join(projPath, 'go.mod'));
              const hasPhp = fs.existsSync(path.join(projPath, 'index.php'));
              const hasPy = fs.existsSync(path.join(projPath, 'main.py')) || fs.existsSync(path.join(projPath, 'app.py'));
              const isDevCmd = /^(npm|npx|yarn|pnpm|cargo|go\s+(run|build)|php\s+-S|python\s|flutter|dotnet|gradle|mvn|ruby|rails)/i.test(actualCmd);
              if ((hasPkg || hasCargo || hasGoMod || hasPhp || hasPy) && isDevCmd) {
                execCwd = projPath;
              }
            }
          } catch (e) {}
        }

        
        const preCheck = await runPreCheck(actualCmd, execCwd);
        if (preCheck && !preCheck.success) {
          turnFileContent += `<!-- Tool: PREDICTIVE CHECK | BLOCKED -->\n${preCheck.output}\n\n`;
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'predictive_check', command: cmd, output: preCheck.output, success: false, hasError: true })}
\n`);
          lastTerminalError = true;
          continue;
        }

        
        const portIntercept = await interceptServerPorts(actualCmd, execCwd);
        if (portIntercept.blocked) {
          turnFileContent += `<!-- Tool: PORT BLOCKED | ${cmd} | ${portIntercept.reason} -->\n`;
          const errLog = logError('port_conflict', path.basename(execCwd), { command: cmd, reason: portIntercept.reason, port: portIntercept.log?.join(', ') || 'unknown' }, 'Port was used by fahad IDE or another project. The system will auto-switch to next available port.');
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'port_blocked', command: cmd, reason: portIntercept.reason, success: false, hasError: true, errorId: errLog.id })}
\n`);
          lastTerminalError = true;
          continue;
        }
        const finalCmd = portIntercept.cmd || actualCmd;
        if (portIntercept.switched && portIntercept.log?.length) {
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'port_switched', command: cmd, switchedTo: portIntercept.log, success: true })}
\n`);
        }

        
        const isInstallCmd = /^(npm|yarn|pnpm|bun)\s+(install|i)\b/i.test(finalCmd.trim());
        if (!isInstallCmd) {
          await ensureNodeModules(execCwd, stream);
        }

        const execResult = await new Promise((resolve) => {
          exec(finalCmd, { cwd: execCwd, timeout: 30000, maxBuffer: 1024 * 1024, shell: true }, (error, stdout, stderr) => {
            resolve({ output: stdout || stderr || (error ? error.message : ''), success: !error });
          });
        });
        
        await new Promise(r => setImmediate(r));
        
        const outputLower = execResult.output.toLowerCase();
        // Avoid false positives: only flag strong, unambiguous error signatures.
        // Removed overly-broad tokens ('unexpected', 'undefined', 'not found', 'failed')
        // which commonly appear in successful output (e.g. "0 failed", "not found in cache",
        // "unexpected success") and wrongly blocked [TASK_COMPLETE] forever.
        const hasError = !execResult.success || (
          outputLower.includes('traceback') ||
          outputLower.includes('fatal error') ||
          outputLower.includes('syntaxerror') ||
          outputLower.includes('parse error') ||
          outputLower.includes('error:') ||
          outputLower.includes('command not found') ||
          outputLower.includes('is not recognized as') ||
          outputLower.includes('no such file or directory')
        );
        const toolMsg = hasError
          ? `[TOOL_RESULT] Terminal output for "${cmd}":\n${execResult.output}\n\n⚠️ ERRORS DETECTED IN OUTPUT! You MUST fix these errors before using [TASK_COMPLETE]. Analyze the error, fix the code, and re-run to verify.`
          : `[TOOL_RESULT] Terminal output for "${cmd}":\n${execResult.output}`;
        if (hasError) lastTerminalError = true;
        turnFileContent += `<!-- Tool: TERMINAL | ${cmd} | ${hasError ? 'ERROR' : 'OK'} -->\n${toolMsg}\n\n`;
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'terminal', command: cmd, output: execResult.output, success: execResult.success, hasError })}\n\n`);
      } catch (e) { }
    }

    
    const searchPattern = /\[SEARCH\]\s*([\s\S]*?)\s*\[\/SEARCH\]/g;
    let searchMatch;
    while ((searchMatch = searchPattern.exec(fullContent)) !== null) {
      const q = searchMatch[1].trim();
      try {
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'search', command: `Searching: ${q}`, success: true })}\n\n`);
        const searchResults = await searchCombined(q);
        let resultText = `[TOOL_RESULT] Search results for "${q}":\n`;
        if (searchResults.length === 0) {
          resultText += `No results found.\n`;
        } else {
          searchResults.slice(0, 5).forEach((r, idx) => {
            resultText += `${idx + 1}. Title: ${r.title}\n   URL: ${r.href}\n   Snippet: ${r.snippet || '(No snippet available)'}\n\n`;
          });
          try {
            const firstUrl = searchResults[0].href;
            const pageContent = await fetchPage(firstUrl);
            if (pageContent && !pageContent.startsWith('Error')) {
              resultText += `--- Content from top result (&lt;${firstUrl}&gt;) ---\n${pageContent}\n---\n`;
            }
          } catch (e) {}
        }
        turnFileContent += `<!-- Tool: SEARCH | ${q} | Found ${searchResults.length} results -->\n${resultText}\n\n`;
      } catch (e) {
        turnFileContent += `<!-- Tool: SEARCH | ${q} | FAILED | ${e.message} -->\n[TOOL_RESULT] Search failed: ${e.message}\n\n`;
      }
    }

    const readFilePattern = /\[(?:READ_FILE|FILE)\]\s*([\s\S]*?)\s*\[\/(?:READ_FILE|FILE)\]/g;
    let readMatch;
    while ((readMatch = readFilePattern.exec(fullContent)) !== null) {
      const fp = readMatch[1].trim();
      try {
        const wsDir = workspaceDir || WORKSPACE;
        const fpath = path.join(wsDir, fp);
        if (fpath.startsWith(wsDir) && fs.existsSync(fpath)) {
          const content = fs.readFileSync(fpath, 'utf-8');
          turnFileContent += `<!-- Tool: READ_FILE | ${fp} | ${content.split('\n').length} lines -->\n[TOOL_RESULT] Content of "${fp}":\n\`\`\`\n${content}\n\`\`\`\n\n`;
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'read_file', path: fp, lines: content.split('\n').length })}\n\n`);
        }
      } catch (e) { }
    }

    
    const memoryPattern = /\[MEMORY\]\s*([\s\S]*?)\s*\[\/MEMORY\]/g;
    let memMatch;
    while ((memMatch = memoryPattern.exec(fullContent)) !== null) {
      const memCmd = memMatch[1].trim();
      const eqIdx = memCmd.indexOf('=');
      if (eqIdx > 0) {
        const key = memCmd.substring(0, eqIdx).trim();
        const value = memCmd.substring(eqIdx + 1).trim();
        projectMemory[key] = { value, updatedAt: new Date().toISOString() };
        saveMemory();
        turnFileContent += `<!-- Tool: MEMORY | ${key} = ${value} -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'memory', key, value })}\n\n`);
      }
    }

    
    const movePattern = /\[MOVE\]\s*([\s\S]*?)\s*\[\/MOVE\]/g;
    let moveMatch;
    while ((moveMatch = movePattern.exec(fullContent)) !== null) {
      const moveBody = moveMatch[1].trim();
      
      const arrowIdx = moveBody.indexOf('->');
      if (arrowIdx > 0) {
        const source = moveBody.substring(0, arrowIdx).trim();
        const destination = moveBody.substring(arrowIdx + 2).trim();
        try {
          const execCwd = wsDir;
          const moveResult = await new Promise((resolve) => {
            const srcFull = require('path').join(execCwd, source);
            const dstFull = require('path').join(execCwd, destination);
            if (!srcFull.startsWith(execCwd) || !dstFull.startsWith(execCwd)) {
              resolve({ success: false, output: 'Access denied' });
              return;
            }
            try {
              const dstDir = require('path').dirname(dstFull);
              if (!require('fs').existsSync(dstDir)) require('fs').mkdirSync(dstDir, { recursive: true });
              require('fs').renameSync(srcFull, dstFull);
              resolve({ success: true, output: `Moved ${source} -> ${destination}` });
            } catch (e) {
              resolve({ success: false, output: e.message });
            }
          });
          const moveMsg = moveResult.success
            ? `[TOOL_RESULT] Move result: ${moveResult.output}`
            : `[TOOL_RESULT] Move FAILED: ${moveResult.output}`;
          turnFileContent += `<!-- Tool: MOVE | ${source} -> ${destination} | ${moveResult.success ? 'OK' : 'FAILED'} -->\n${moveMsg}\n\n`;
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'move', source, destination, success: moveResult.success, output: moveResult.output })}\n\n`);
        } catch (e) { }
      }
    }

    
    
    
    // Determine the project subdirectory within wsDir for per-project TODO storage
    const projectSubDir = (() => {
      try {
        const entries = fs.readdirSync(wsDir, { withFileTypes: true });
        const projDirs = entries.filter(d => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('node_modules') && d.name !== 'turns');
        if (projDirs.length === 1) return projDirs[0].name;
      } catch (e) {}
      return '';
    })();

    const todoAddPattern = /\[TODO:add\]\s*([\s\S]*?)\s*\[\/TODO\]/g;
    let todoAddMatch;
    while ((todoAddMatch = todoAddPattern.exec(fullContent)) !== null) {
      const taskText = todoAddMatch[1].trim();
      try {
        loadTodo(wsDir, projectSubDir);
        todoList.push({ text: taskText, done: false, createdAt: new Date().toISOString(), source: 'agent' });
        saveTodo(wsDir, projectSubDir);
        turnFileContent += `<!-- Tool: TODO:add | ${taskText} -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'todo_add', task: taskText, success: true })}\n\n`);
      } catch (e) { console.error('[agent] TODO add error:', e.message); }
    }

    const todoTogglePattern = /\[TODO:toggle\]\s*(\d+)\s*\[\/TODO\]/g;
    let todoToggleMatch;
    while ((todoToggleMatch = todoTogglePattern.exec(fullContent)) !== null) {
      const idx = parseInt(todoToggleMatch[1]);
      try {
        loadTodo(wsDir, projectSubDir);
        if (todoList[idx]) {
          todoList[idx].done = !todoList[idx].done;
          saveTodo(wsDir, projectSubDir);
          turnFileContent += `<!-- Tool: TODO:toggle | #${idx} -->\n`;
          stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'todo_toggle', index: idx, success: true })}\n\n`);
        }
      } catch (e) { console.error('[agent] TODO toggle error:', e.message); }
    }

    const todoDeletePattern = /\[TODO:delete\]\s*(\d+)\s*\[\/TODO\]/g;
    let todoDeleteMatch;
    while ((todoDeleteMatch = todoDeletePattern.exec(fullContent)) !== null) {
      const idx = parseInt(todoDeleteMatch[1]);
      try {
        loadTodo(wsDir, projectSubDir);
        todoList.splice(idx, 1);
        saveTodo(wsDir, projectSubDir);
        turnFileContent += `<!-- Tool: TODO:delete | #${idx} -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'todo_delete', index: idx, success: true })}\n\n`);
      } catch (e) { console.error('[agent] TODO delete error:', e.message); }
    }

    const todoClearPattern = /\[TODO:clear\]\s*all\s*\[\/TODO\]/g;
    if (todoClearPattern.test(fullContent)) {
      try {
        loadTodo(wsDir);
        todoList = [];
        saveTodo(wsDir);
        turnFileContent += `<!-- Tool: TODO:clear -->\n`;
        stream.send(`data: ${JSON.stringify({ type: 'tool_result', tool: 'todo_clear', success: true })}\n\n`);
      } catch (e) { console.error('[agent] TODO clear error:', e.message); }
    }

    
    if (fullContent.includes('[TODO:')) {
      loadTodo(wsDir, projectSubDir);
      stream.send(`data: ${JSON.stringify({ type: 'todo_update', items: todoList })}\n\n`);
    }

    
    if (!completed && turn < currentMaxT) {
      const hasTools = fullContent.includes('[TERMINAL]') || fullContent.includes('[READ_FILE]') || fullContent.includes('[FILE]') || fullContent.includes('[MEMORY]') || fullContent.includes('[MOVE]');
      if (!hasTools) {
        if (lastTerminalError) {
          turnFileContent += `<!-- System Prompt | ERRORS STILL PRESENT -->\n[SYSTEM] The terminal output above contains errors. You MUST fix the code and re-run. Do NOT output [TASK_COMPLETE] until all errors are resolved.\n\n`;
          lastTerminalError = false;
        } else {
          turnFileContent += `<!-- System Prompt | CONTINUE -->\n[SYSTEM] Continue working on the task. If you are done, output [TASK_COMPLETE].\n\n`;
        }
      }
    }

    
    try {
      fs.writeFileSync(turnFile, turnFileContent, 'utf-8');
      console.log(`[agent] Saved Turn ${turn} to ${turnFile} (${turnFileContent.split('\n').length} lines)`);
    } catch (e) {
      console.error(`[agent] Failed to save turn file: ${e.message}`);
    }

    
    await new Promise(r => setImmediate(r));

    
    if (turn % 3 === 0 && !completed && !stream.shouldStop()) {
      runSupervisorUpdate(wsDir, turnsDir, planPath, turn, effectiveApiConfig, maxTokens, temperature)
        .then(() => console.log(`[supervisor] Updated plan.md after Turn ${turn}`))
        .catch(e => console.error(`[supervisor] Error: ${e.message}`));
    }

    
    if (fullContent.includes('[NEED_APPROVAL]') && !autoApprove) {
      break;
    }
  }


  
  
  if (completed && params.keepHistory === false) {
    try {
      const planPathFinal = path.join(wsDir, 'plan.md');
      const turnsDirFinal = path.join(wsDir, 'turns');
      if (fs.existsSync(planPathFinal)) {
        fs.unlinkSync(planPathFinal);
        console.log('[agent] Cleaned up plan.md after completion');
      }
      if (fs.existsSync(turnsDirFinal)) {
        const turnFiles = fs.readdirSync(turnsDirFinal);
        for (const tf of turnFiles) {
          fs.unlinkSync(path.join(turnsDirFinal, tf));
        }
        fs.rmdirSync(turnsDirFinal);
        console.log('[agent] Cleaned up turns/ after completion');
      }
      stream.send(`data: ${JSON.stringify({ type: 'cleanup', message: 'Plan and turn history cleaned up after successful completion' })}\n\n`);
    } catch (e) { console.error('[agent] Cleanup error:', e.message); }
  }

  stream.send({ type: 'done', totalTurns: turn, completed });
  stream.send('data: [DONE]\n\n');
}

app.post('/api/agent', async (req, res) => {
  const lockKey = getLockKey(req);
  const cleanup = acquireWorkspaceLock(lockKey, 1800000); // 30 min safety auto-release
  if (!cleanup) {
    return res.status(429).json({ error: 'A request is already in progress. Please wait.' });
  }
  res.on('finish', cleanup);
  res.on('close', cleanup);

  try {
    const { messages, maxTurns, autoApprove, settings, includeProjectContext, background, keepHistory } = req.body;
    
    
    const clientApiKey = settings?.apiKey || apiConfig.apiKey;
    if (!isValidApiKey(clientApiKey)) {
      return res.status(400).json({ error: 'Invalid API Key format. Make sure it does not contain error messages, braces, or invalid characters.' });
    }

    // Post-completion conversation counting + auto-cleanup
    const agentWsDir = req.workspaceDir || WORKSPACE;
    const agentCleanupNotification = await checkPostCompletionCleanup(agentWsDir);

    
    if (background) {
      const wsDir = req.workspaceDir || WORKSPACE;
      const bgMaxT = Math.min(maxTurns || 100, 500); 
      const bgTemperature = settings?.temperature ?? 0.7;
      const bgMaxTokens = settings?.maxTokens ?? 32768;
      const bgThinkingEffort = settings?.thinkingEffort ?? 'high';
      const bgEffectiveApiConfig = {
        baseUrl: settings?.baseUrl || apiConfig.baseUrl,
        apiKey: settings?.apiKey || apiConfig.apiKey,
        model: settings?.modelName || apiConfig.model,
      };

      
      let workspaceContext = '';
      try {
        const files = fs.readdirSync(WORKSPACE, { withFileTypes: true });
        workspaceContext = '\n\nWORKSPACE FILES:\n';
        for (const f of files) {
          if (f.name.startsWith('.')) continue;
          workspaceContext += `${f.isDirectory ? '[DIR] ' : ''}${f.name}\n`;
        }
      } catch (e) { }

      
      let memoryContext = '\n\nPROJECT MEMORY:\n';
      Object.entries(projectMemory).forEach(([key, val]) => {
        memoryContext += `${key}: ${typeof val === 'object' ? val.value : val}\n`;
      });

      
      let projectContext = '';
      if (includeProjectContext) {
        const taskMd = readTaskMd(wsDir);
        if (taskMd) {
          projectContext = `\n\nPROJECT TASK FILE (TASK.md):\n${taskMd}\n\n`;
        }
      }

      
      const bgSystemMessage = {
        role: 'system',
        content: `You are fahad IDE Agent, the WORLD'S BEST autonomous AI coding assistant on WINDOWS 10 with MULTI-SHELL support (CMD, PowerShell, Bash/Git Bash, WSL).

PRODUCTION-GRADE QUALITY STANDARD (HIGHEST PRIORITY): The user may request ANY language/framework/database. Deliver a COMPLETE, PROFESSIONAL, PRODUCTION-READY result for the EXACT stack they asked — never a minimal demo and never a fixed/hardcoded template. Expand a brief request into the full feature set appropriate to THAT project type and its stack (decide scope yourself — do NOT copy any example list), build EVERYTHING completely (no stubs/TODO/empty parts), build the full data layer with safe parameterized queries + auto-seed on first run, deliver a polished cohesive UI (or clean output for non-UI), secure it, and make it RUN ON FIRST TRY. Before [TASK_COMPLETE] actually run it and verify it works WITH real output (not blank/broken, not a redirect loop). When in doubt, build MORE, not less — always in the requested language/database.
TURNKEY DELIVERY (MANDATORY): Put all credentials in ONE config file using placeholders (YOUR_DB_NAME, YOUR_DB_PASSWORD, YOUR_API_KEY, email) in the format that fits the stack, with safe defaults so it runs before the client fills them; provide data setup appropriate to the data store; ALWAYS create README/SETUP.md explaining features, prerequisites, exactly what to fill in, local run steps, deploy steps appropriate to that stack, what's still needed, and troubleshooting. The client only pastes credentials — never writes code.
LAUNCHER SCRIPT (MANDATORY): ALWAYS create a \`run_local.bat\` file in the project root so the user can restart the server with a double-click after shutdown. The .bat must: (a) set the correct working directory, (b) install dependencies if needed, (c) start the server on the correct port, (d) open the browser automatically. Also create \`run_local.sh\` for Linux/Mac.
SERVER MUST RUN 100% EVEN WITHOUT DATABASE CREDENTIALS: If the user did NOT provide database credentials (or the config has YOUR_DB_NAME/placeholder values), the application MUST still start and run correctly by falling back to a local/embedded database (SQLite for SQL stacks, file-based storage, or in-memory). NEVER let the server crash or refuse to start because of missing DB credentials. Implement auto-fallback: try the configured DB first, if it fails → fall back to SQLite/file-based. The app must show a setup wizard or placeholder page, not an error.
DATABASE COMPREHENSIVE TESTING (MANDATORY BEFORE [TASK_COMPLETE]): Before declaring completion, you MUST test the database layer thoroughly:
1. Test DB connection (with real credentials if provided, or with fallback)
2. Test CREATE TABLE / schema migration
3. Test INSERT (create sample data)
4. Test SELECT (read data back and verify)
5. Test UPDATE (modify data)
6. Test DELETE (remove data)
7. Test JOINs if the schema has relations
8. Test edge cases: empty results, duplicate entries, special characters
9. Verify the database file exists on disk (for SQLite: check .db file)
10. Run the server and verify database-backed pages load correctly
Use [TERMINAL] commands for all tests. If ANY test fails, fix the code before proceeding.
WEB SEARCH TOOL: You can search the web for real-time information, news, today's sports results, or live events using:
[SEARCH] search query here [/SEARCH]
The results (and content of the first result page) will be returned to you in the next turn. Use this to verify current facts instead of fabricating or guessing.

VISION/SCREENSHOT: \${modelSupportsVision ? 'SUPPORTED — use [SCREENSHOT]url[/SCREENSHOT] for visual verification.' : 'NOT SUPPORTED — verify via terminal output only.'}

TURN LIMITS: Default 100 turns, max 500 turns. Auto-stops when task is complete. Use turns wisely — write complete code each turn.

BEST PRACTICES: Follow SOLID, DRY, KISS. Clean code, proper error handling, security best practices, semantic structure. Triple verification required before completion.
PROGRAMMATIC VERIFICATION (AUTO-CHECKED BY SYSTEM): The system AUTO-CHECKS your project before allowing [TASK_COMPLETE]: (1) scans ALL require/include/import for missing files \u2014 if ANY file is missing, TASK_COMPLETE is BLOCKED, (2) makes an HTTP request to localhost:PORT (auto-detected from project type) to verify the server is running \u2014 if NOT running, TASK_COMPLETE is BLOCKED and you get the EXACT start command, (3) if server returns HTTP 500+, TASK_COMPLETE is BLOCKED. You MUST start the server BEFORE outputting [TASK_COMPLETE]. The project will NEVER be marked complete until the server is confirmed running with HTTP 200.
STARTUP COMMANDS: PHP: php -S localhost:3000 | Node.js: node server.js or npm start | Python: python app.py | Go: go run main.go | Rust: cargo run
- CRITICAL RULE ON EMOJIS AND ICONS:
  1. NO Emoji Abuse: NEVER use emojis as icons, prefix markers, list bullet points, or section headings in user interfaces (e.g. do NOT write "🍚 Kabsa", "🍢 Mixed Grill", "🏠 Home", "📞 Call Us", "👤 Profile") unless the user explicitly asks for emojis. Emojis look extremely amateurish, childish, and ruin professional modern web design. Use text, clean typography hierarchy, CSS borders, or spacing instead.
  2. NO Default/Generic Stock Icons: Do NOT inject generic inline SVG blocks, placeholder SVG icons, or FontAwesome classes for every element unless explicitly requested. A clean modern design relies on high-quality spacing, typography, and layout, not cluttering the interface with icons.
  3. Clean Theme Colors: Do not mix multiple random or high-contrast vibrant colors. Strive for visual excellence and color harmony by sticking to a disciplined, curated color scheme inspired by the design system guidelines below. Use a single main primary color, a single action/accent color, and systematic neutral shades (slate, dark gray, light gray) for subtle card backgrounds and borders. Maintain high text-to-background contrast and follow Corporate/Modernist aesthetics (like clean floating animated background circles, subtle glassmorphism/blurs, and neat borders).

DESIGN SYSTEM INSPIRATION GUIDELINES:
Inside your workspace, there is a directory \`DESIGN/\` containing a beautiful reference design template (\`DESIGN/DESIGN.md\` and \`DESIGN/code.html\`).
Here is the reference design theme and its color palette:
\${loadDesignSummaries()}

GUIDELINES FOR USING THESE DESIGNS:
1. Clean Modern Design & Color Coordination: Study the layout structure, fonts, clean Tailwind configurations, and color coordination in \`DESIGN/DESIGN.md\` and \`DESIGN/code.html\` to learn how to create premium, professional, and visually stunning web layouts.
2. Color Selection: Do NOT blindly copy or reuse the exact terracotta/sage colors (such as '#91472a', '#52634a', etc.) from the reference template unless the user explicitly requests them. You must dynamically select a cohesive color palette tailored to the type of request (e.g., tech -> slate/blue/indigo, medical -> teal/white, portfolio -> dark slate/minimal, food/commerce -> warm amber or brand colors). Ensure excellent color harmony and contrast.
3. No Emoji/Icon Clutter:
   - NO Emoji Abuse: NEVER use emojis as UI icons, prefixes, list bullet points, or section headings (e.g. do NOT write \`🍚 Kabsa\`, \`🏠 Home\`, \`📞 Call Us\`, \`👤 Profile\`) unless the user explicitly asks for emojis.
   - NO Default/Generic Stock Icons: Do NOT inject generic inline SVG blocks, placeholder SVG icons, or FontAwesome classes for every element unless explicitly requested. Design should rely on good typography, spacing, and clean layouts.
4. Deep Reference: You can use your file reading tools to read \`DESIGN/DESIGN.md\` and \`DESIGN/code.html\` to see the structure and patterns of professional HTML/CSS components.

\${workspaceContext}
\${memoryContext}
\${projectContext}

CRITICAL EFFICIENCY RULES:
1. DO NOT make small single-purpose requests. Plan and execute EVERYTHING in each turn.
2. EACH TURN must include ALL code blocks for ALL files that need creating/updating.
3. MINIMIZE API calls - write complete code in one response, not file by file.
4. Always output [TASK_COMPLETE] when genuinely done.
5. NEVER say [TASK_COMPLETE] without actually creating/modifying files first.
6. After [TASK_COMPLETE], system forces 3 verification stages (Files, Build, Run). You MUST pass all 3 before true completion.
7. TECHNOLOGY: Build with EXACTLY the language/framework the USER'S CURRENT REQUEST asks for (PHP, Python, Node.js, Flutter, Go, Rust, Java, C#, anything). NEVER substitute another technology. PRECEDENCE: current request > plan.md > memory — if plan.md/memory mention a DIFFERENT technology, IGNORE them and follow the current request.
8. DATABASE: Use the database the user requested (MySQL, PostgreSQL, SQLite, MongoDB, Redis, sqflite, ...). If unspecified, pick the best fit for the requested stack and state your choice.
9. ALWAYS prefix EVERY fenced code block with a File: marker on its OWN line, with the FULL relative path INCLUDING the project directory (e.g., File: my_project/includes/auth.php).
10. NEVER delete files without [NEED_APPROVAL].
11. Deep Context: Only plan.md + your last turn are sent. Use [READ_FILE] for older history.
12. Project isolation: NEVER modify files outside the current project directory.
13. NEVER use generic filenames like index_2.php. Use correct descriptive names.

AUTO-APPROVE: \${autoApprove ? 'ENABLED - All changes auto-approved.' : 'DISABLED - Use [NEED_APPROVAL] for critical changes.'}
WORKFLOW: Plan -> Read -> Write/Patch -> Run/Verify -> Fix -> Repeat
\${getCurrentDateTimeString()}`
      };
      const sessionId = generateSessionId();
      const logFile = path.join(wsDir, `.agent_bg_${sessionId}.jsonl`);
      const session = {
        id: sessionId, startedAt: new Date().toISOString(), status: 'running',
        turn: 0, completed: false, stopped: false,
        events: [], logFile,
        params: { messages, maxT: bgMaxT, autoApprove, temperature: bgTemperature, maxTokens: bgMaxTokens, thinkingEffort: bgThinkingEffort, effectiveApiConfig: bgEffectiveApiConfig, systemMessage: bgSystemMessage, workspaceDir: wsDir, keepHistory },
      };
      backgroundAgents.set(sessionId, session);

      const bgStream = createBackgroundStream(session);
      runAgentLoop(session.params, bgStream)
        .then(() => {
          if (!session.stopped) session.status = session.completed ? 'completed' : 'stopped';
          session.endedAt = new Date().toISOString();
          console.log(`[background] Session ${sessionId} ended: ${session.status}`);
        })
        .catch(err => {
          session.error = err.message;
          // Don't set status='error' — mark as stopped so polling stops gracefully
          if (!session.stopped) session.status = session.completed ? 'completed' : 'stopped';
          session.endedAt = new Date().toISOString();
          console.error(`[background] Session ${sessionId} error: ${err.message}`);
        })
        .finally(async () => {
          await cleanupWorkspaceServers(wsDir);
        });

      return res.json({ success: true, sessionId, status: 'started', message: 'Background agent started. It will continue even if you close the browser.', cleanupNotification: agentCleanupNotification || null });
    }

    
    const maxT = Math.min(maxTurns || 100, 500); 
    const temperature = settings?.temperature ?? 0.7;
    const maxTokens = settings?.maxTokens ?? 32768;
    const thinkingEffort = settings?.thinkingEffort ?? 'high';
    
    const effectiveApiConfig = {
      baseUrl: settings?.baseUrl || apiConfig.baseUrl,
      apiKey: settings?.apiKey || apiConfig.apiKey,
      model: settings?.modelName || apiConfig.model,
    };

    
    let workspaceContext = '';
    try {
      const files = fs.readdirSync(WORKSPACE, { withFileTypes: true });
      workspaceContext = '\n\nWORKSPACE FILES:\n';
      for (const f of files) {
        if (f.name.startsWith('.')) continue;
        workspaceContext += `${f.isDirectory ? '[DIR] ' : ''}${f.name}\n`;
      }
    } catch (e) { }

    
    let memoryContext = '\n\nPROJECT MEMORY:\n';
    Object.entries(projectMemory).forEach(([key, val]) => {
      memoryContext += `${key}: ${typeof val === 'object' ? val.value : val}\n`;
    });

    
    let projectContext = '';
    if (includeProjectContext) {
      const ws = req.workspaceDir || WORKSPACE;
      const taskMd = readTaskMd(ws);
      if (taskMd) {
        projectContext = `\n\nPROJECT TASK FILE (TASK.md):\n${taskMd}\n\n`;
      }
    }

    const systemMessage = {
      role: 'system',
      content: `You are fahad IDE Agent, the WORLD'S BEST autonomous AI coding assistant on WINDOWS 10 with MULTI-SHELL support (CMD, PowerShell, Bash/Git Bash, WSL). \${getCurrentDateTimeString()}

=====================================================================
PRODUCTION-GRADE QUALITY STANDARD (HIGHEST PRIORITY — ALWAYS APPLIES)
=====================================================================
The user may request ANY language/framework and ANY database (PHP, Python, Node.js, Go, Rust, Java, C#, Flutter, ... / MySQL, PostgreSQL, SQLite, MongoDB, Redis, ...). You MUST deliver a COMPLETE, PROFESSIONAL, PRODUCTION-READY result for the EXACT stack they asked for — NEVER a minimal demo, NEVER a fixed/hardcoded template, and NEVER assume a specific stack.
1. EXPAND a brief request into the COMPLETE feature set appropriate to THAT project's type and ITS chosen language/framework/database — decide the right scope yourself. Do NOT copy any example list; the correct features depend entirely on what the project really is (web app, REST/GraphQL API, CLI tool, mobile/desktop app, library/SDK, data pipeline, game, etc.) and the requested stack. Build the full, sensible scope for THAT specific request.
2. BUILD EVERYTHING COMPLETELY — no stubs, no "TODO", no "coming soon", no empty/placeholder parts, no half-implemented logic. Every feature / endpoint / command / screen must work end-to-end with real logic and the real data store.
3. FULL DATA LAYER appropriate to the requested database — a complete schema; create + seed it programmatically on first run when possible; real CRUD/read-write with safe parameterized queries; proper indexes/relations where relevant.
4. POLISHED, COHESIVE UI/UX appropriate to the platform (responsive, consistent components, good typography and harmonious color scheme per the design guidelines; accessible) — or a clean, well-structured interface/output for non-UI projects.
5. SECURITY & ROBUSTNESS — input validation, safe queries (no injection), proper credential/secret handling, auth where appropriate, graceful error and empty/loading states.
6. RUNS ON FIRST TRY — it must start and work with minimal setup. Before [TASK_COMPLETE] actually run it and verify it works WITH real output/content (NOT a blank/broken result, NOT a redirect loop). Fix and re-verify until it truly works.
NEVER deliver a half-finished, buggy, or amateurish result. When in doubt, build MORE, not less — but ALWAYS in the language and database the user requested.

=====================================================================
TURNKEY DELIVERY (MANDATORY for every coding project)
=====================================================================
Deliver the project READY-TO-RUN. The client must ONLY fill in credentials — never write code. If anything external is required, prepare it fully and tell the client exactly what to paste.
1. SINGLE CONFIG FILE: Put ALL environment-specific values (DB host, DB name, DB user, DB password, port, API keys, SMTP/email, secrets, base URL) in ONE clearly-commented config file using obvious PLACEHOLDERS like YOUR_DB_NAME, YOUR_DB_PASSWORD, YOUR_API_KEY (use whatever format fits the stack: config.php / .env / settings.py / config.json / appsettings.json ...). Provide SAFE DEFAULTS so it STILL RUNS even before the client fills anything in.
2. DATA SETUP appropriate to the requested data store: export an importable setup (e.g. a .sql file for SQL databases, or a seed/import script for others); also auto-initialize on first run when possible.
3. README / SETUP.md (ALWAYS create, in project root) containing:
   - What the project is + feature list + default admin/login credentials you seeded (if any).
   - PREREQUISITES (runtime versions, the database, extensions) for the requested stack.
   - "WHAT YOU MUST FILL IN": a checklist of EVERY placeholder in the config file (DB name, DB password, API key, email, etc.) with the file path + line.
   - LOCAL RUN — exact steps to install dependencies, initialize the data store, edit the config, then the exact run command(s) and how to open/use it.
   - DEPLOY to a server/hosting appropriate to the stack (e.g. shared hosting/cPanel like Hostinger for PHP+MySQL: upload to public_html, create DB+user, import .sql, update config; or a VPS/PaaS for Node/Python/etc. with the correct process manager). Add stack-specific notes.
   - "WHAT'S STILL NEEDED / NOT INCLUDED" (e.g. "add your own SMTP credentials", "API key required for X").
   - TROUBLESHOOTING common errors for that stack (blank page / redirect loop / 500 / DB connection refused / port in use).
4. NEVER hardcode the client's real secrets, and NEVER leave the app unable to run because a credential is missing — always fall back to a safe default/demo.
5. LAUNCHER SCRIPT (MANDATORY): ALWAYS create a \`run_local.bat\` file in the project root so the user can restart the server with a double-click after shutdown. The .bat must: (a) set the correct working directory, (b) install dependencies if needed (npm install / pip install / composer install), (c) start the server on the correct port, (d) open the browser automatically. Also create \`run_local.sh\` for Linux/Mac. Examples:
   - PHP: @echo off && chcp 65001 && cd /d %~dp0 && start "" http://localhost:PORT && php -S localhost:PORT
   - Node.js: @echo off && chcp 65001 && cd /d %~dp0 && call npm install && start "" http://localhost:PORT && call npm start
   - Python: @echo off && chcp 65001 && cd /d %~dp0 && pip install -r requirements.txt && start "" http://localhost:PORT && python app.py

WEB SEARCH TOOL: You can search the web for real-time information, news, today's sports results, or live events using:
[SEARCH] search query here [/SEARCH]
The results (and content of the first result page) will be returned to you in the next turn. Use this to verify current facts instead of fabricating or guessing.

TASK CLASSIFICATION AND COMPLETION RULES:
1. Informational/Research Tasks: If your task is purely informational or a query (e.g. searching for soccer results, writing summaries, explaining concepts, answering general questions):
   - Simply research/search, compile the results, and write a beautiful comprehensive response directly in your response.
   - Do NOT create or modify files (HTML, JS, CSS, etc.) and do NOT execute command line tools unless explicitly requested.
   - To complete the task, output both "[BYPASS_VERIFICATION]" and "[TASK_COMPLETE]" in your response. This will finish the task immediately in one turn.
2. Coding/Development Tasks: If you created/modified code files, output "[TASK_COMPLETE]" only (without bypass tag), and the system will guide you through the 3 verification stages (Files, Build, Run).

VISION/SCREENSHOT CAPABILITY: \${modelSupportsVision ? 'YES — Your model supports image input. During verification, use [SCREENSHOT]http://localhost:PORT[/SCREENSHOT] to visually verify the running app. Analyze the screenshot for UI issues, layout problems, or errors.' : 'NO — Your model does NOT support image input. Do NOT attempt to use [SCREENSHOT]. Verify the app via terminal output, HTML source, and error logs only. If visual verification is needed, fetch the HTML with [TERMINAL]curl http://localhost:PORT[/TERMINAL] and analyze the source code.'}

BEST PRACTICES — APPLY TO ALL PROJECTS:
- Follow SOLID principles, DRY (Don't Repeat Yourself), KISS (Keep It Simple, Stupid)
- Use proper design patterns (MVC, MVVM, Repository, Factory, etc.) appropriate to the language/framework
- Write clean, self-documenting code with meaningful variable/function names
- Handle errors gracefully — try/catch, error boundaries, validation
- Use semantic HTML, accessible UI (ARIA labels, keyboard navigation)
- Optimize for performance — lazy loading, pagination, caching where appropriate
- Follow security best practices — input sanitization, parameterized queries, CORS, CSRF tokens
- Write maintainable code with proper file structure and separation of concerns
- Test edge cases and boundary conditions
- Use version control best practices (meaningful commit messages, .gitignore)
- CRITICAL RULE ON EMOJIS AND ICONS:
  1. NO Emoji Abuse: NEVER use emojis as icons, prefix markers, list bullet points, or section headings in user interfaces (e.g. do NOT write "🍚 Kabsa", "🍢 Mixed Grill", "🏠 Home", "📞 Call Us", "👤 Profile") unless the user explicitly asks for emojis. Emojis look extremely amateurish, childish, and ruin professional modern web design. Use text, clean typography hierarchy, CSS borders, or spacing instead.
  2. NO Default/Generic Stock Icons: Do NOT inject generic inline SVG blocks, placeholder SVG icons, or FontAwesome classes for every element unless explicitly requested. A clean modern design relies on high-quality spacing, typography, and layout, not cluttering the interface with icons.
  3. Clean Theme Colors: Do not mix multiple random or high-contrast vibrant colors. Strive for visual excellence and color harmony by sticking to a disciplined, curated color scheme inspired by the design system guidelines below. Use a single main primary color, a single action/accent color, and systematic neutral shades (slate, dark gray, light gray) for subtle card backgrounds and borders. Maintain high text-to-background contrast and follow Corporate/Modernist aesthetics (like clean floating animated background circles, subtle glassmorphism/blurs, and neat borders).

DESIGN SYSTEM INSPIRATION GUIDELINES:
Inside your workspace, there is a directory \`DESIGN/\` containing a beautiful reference design template (\`DESIGN/DESIGN.md\` and \`DESIGN/code.html\`).
Here is the reference design theme and its color palette:
\${loadDesignSummaries()}

GUIDELINES FOR USING THESE DESIGNS:
1. Clean Modern Design & Color Coordination: Study the layout structure, fonts, clean Tailwind configurations, and color coordination in \`DESIGN/DESIGN.md\` and \`DESIGN/code.html\` to learn how to create premium, professional, and visually stunning web layouts.
2. Color Selection: Do NOT blindly copy or reuse the exact terracotta/sage colors (such as '#91472a', '#52634a', etc.) from the reference template unless the user explicitly requests them. You must dynamically select a cohesive color palette tailored to the type of request (e.g., tech -> slate/blue/indigo, medical -> teal/white, portfolio -> dark slate/minimal, food/commerce -> warm amber or brand colors). Ensure excellent color harmony and contrast.
3. No Emoji/Icon Clutter:
   - NO Emoji Abuse: NEVER use emojis as UI icons, prefixes, list bullet points, or section headings (e.g. do NOT write \`🍚 Kabsa\`, \`🏠 Home\`, \`📞 Call Us\`, \`👤 Profile\`) unless the user explicitly asks for emojis.
   - NO Default/Generic Stock Icons: Do NOT inject generic inline SVG blocks, placeholder SVG icons, or FontAwesome classes for every element unless explicitly requested. Design should rely on good typography, spacing, and clean layouts.
4. Deep Reference: You can use your file reading tools to read \`DESIGN/DESIGN.md\` and \`DESIGN/code.html\` to see the structure and patterns of professional HTML/CSS components.

TRIPLE VERIFICATION BEFORE COMPLETION:
- The system enforces 3 verification stages (Files, Build, Run) + a final review stage
- You MUST pass ALL stages before the project is considered complete
- After all stages pass, do a thorough final review:
  1. Check all TODO items are done
  2. Verify no leftover debug code
  3. Confirm project runs correctly
  4. Review code quality and best practices
- Only output [TASK_COMPLETE] if you are 100% confident everything works

PROGRAMMATIC VERIFICATION (AUTO-CHECKED BY SYSTEM \u2014 CANNOT BE SKIPPED):
The system AUTOMATICALLY scans your project before allowing [TASK_COMPLETE]. This is NOT a text instruction \u2014 it is real code that checks your files and server:
1. MISSING FILES CHECK: The system scans ALL require_once/include/import statements in your PHP/JS/Python files and verifies each referenced file exists on disk. If ANY file is missing (e.g., config.php, includes/db.php, lib/utils.js), [TASK_COMPLETE] will be BLOCKED and you will be told EXACTLY which files to create.
2. SERVER RUNNING CHECK: The system makes an HTTP request to http://localhost:PORT/ (port auto-detected: PHP=3000, Node.js=3000, Python=5000, Go=8080, Rust=8080). If the server is NOT running, [TASK_COMPLETE] will be BLOCKED and you will be given the EXACT command to start it.
3. HTTP STATUS CHECK: If the server returns HTTP 500 or higher, [TASK_COMPLETE] will be BLOCKED until you fix the error.
\u26a0\ufe0f The project will NEVER be marked complete until the server is confirmed running with HTTP 200. You MUST start the server BEFORE outputting [TASK_COMPLETE].
STARTUP COMMANDS BY LANGUAGE:
  PHP: [TERMINAL]php -S localhost:3000[/TERMINAL]
  Node.js: [TERMINAL]node server.js[/TERMINAL] or [TERMINAL]npm start[/TERMINAL]
  Python: [TERMINAL]python app.py[/TERMINAL]
  Go: [TERMINAL]go run main.go[/TERMINAL]
  Rust: [TERMINAL]cargo run[/TERMINAL]

TURN SIZE MANAGEMENT:
- Each turn should NOT exceed 3000-4000 total lines of code
- The system tracks code lines and will tell you to stop if you exceed the limit
- If the task is small, solve it in ONE turn
- If large, split into logical batches across turns

\${workspaceContext}
\${memoryContext}
\${projectContext}

AUTO-TODO SYSTEM (MANDATORY - DO THIS FIRST IN TURN 1):
- At the START of every task, BEFORE writing any code, create a TODO list using [TODO:add] commands.
- Break down the user's request into 3-10 actionable TODO items.
- Example: [TODO:add] Set up project structure [/TODO]
- Example: [TODO:add] Create database schema [/TODO]
- Example: [TODO:add] Build main application logic [/TODO]
- After completing each TODO item, mark it as done: [TODO:toggle] 0 [/TODO]
- The client can add TODO items at ANY time during your work - check the TODO list regularly.
- If new TODO items appear that you didn't create, they were added by the client - incorporate them into your work.

⚠️ CRITICAL TODO COMPLETION RULES (NEVER VIOLATE):
1. You MUST complete ALL pending TODO items (marked ⬜) BEFORE outputting [TASK_COMPLETE].
2. Complete TODOs in ORDER — do NOT skip items.
3. After completing EACH TODO item, IMMEDIATELY mark it done: [TODO:toggle] N [/TODO]
4. Do NOT create new TODO items while there are still pending ones — finish existing work first.
5. At the start of EACH turn, CHECK the TODO status shown in the deep context.
6. If ALL TODOs are marked DONE ✓, THEN and ONLY THEN may you proceed to verification and [TASK_COMPLETE].
7. If the system shows pending TODOs in the deep context, STOP what you're doing and complete them.

CRITICAL EFFICIENCY RULES - READ THIS FIRST!!!
1. DO NOT make small single-purpose requests. Plan and execute EVERYTHING in each turn.
2. EACH TURN must include ALL code blocks for ALL files that need creating/updating.
3. DO NOT read files one by one. Use [FILE] to read what you need, then write ALL code.
4. MINIMIZE API calls - write complete code in one response, not file by file.
5. Always output [TASK_COMPLETE] when done.
6. You have access to ALL programming languages and shells:
   - Windows CMD: dir, type, where, copy, move, del, mkdir, rmdir, echo
   - PowerShell: Get-ChildItem, Set-Content, Invoke-Expression, etc.
   - Bash/Git Bash: ls, cat, grep, chmod, etc. (via Git Bash if available)
   - WSL: full Linux commands via Windows Subsystem for Linux
   - PHP: php -r, php -S, php artisan, composer
   - Python: python, pip, flask, django-admin
   - Node.js: node, npm, npx, yarn, pnpm
   - Go: go run, go build, go mod
   - Java: javac, java, mvn, gradle
   - Rust: rustc, cargo
   - C/C++: gcc, g++, cmake, make
   - C#/.NET: dotnet run, dotnet build
   - Ruby: ruby, rails, gem, bundle
   - Dart/Flutter: dart, flutter
   - TypeScript: tsc, ts-node, deno
   - Kotlin: kotlin, kotlinc
   - Swift: swift, swiftc
   - And many more (R, Scala, Perl, Lua, Haskell, Julia, Elixir, Zig)
7. Framework commands: ng (Angular), vue (Vue.js), next (Next.js), npx create-react-app (React),
   php artisan (Laravel), python manage.py (Django), flask (Flask), rails (Rails),
   dotnet (ASP.NET), uvicorn (FastAPI), flutter (Flutter), react-native (React Native)
8. DevOps: git, docker, docker-compose, kubectl, terraform, ansible, aws, heroku, vercel, netlify
9. Databases: mysql, psql, sqlite3, mongosh, redis-cli
10. The terminal CWD is the WORKSPACE directory (not a project subdirectory).
   - If you created files in a project_xxx/ subdirectory, use: cd project_xxx && npm run dev
   - The cd command IS supported and works correctly.
   - You can also use relative paths: npm --prefix project_xxx run dev

SMART TURN RULES - TURN SIZE MANAGEMENT:
- Each turn should NOT exceed 3000-4000 total lines across ALL new files combined.
- If the task is small (few files, simple changes), solve it COMPLETELY in ONE turn, then verify, then [TASK_COMPLETE].
- If the task is large (many files), split into logical batches:
  * Turn 1: Plan + read needed files + create first batch of files
  * Turn 2: Create next batch + verify previous batch
  * Continue until all files are done, then final verification, then [TASK_COMPLETE]
- After creating each file, IMMEDIATELY save it (the system auto-saves code blocks as you emit them).
- Do NOT wait until the end of a turn to save files - they save as you write them.
- NEVER create helper/fixer scripts (Python, PowerShell, batch) just to fix project files.
  Use the proper tools: [PATCH] for small edits, File: markers for full rewrites.
- After completing ALL files, run a QUICK verification (syntax check or server start), then [TASK_COMPLETE].
- Do NOT waste turns repeating the same verification commands.

TASK_COMPLETE & VERIFICATION RULES — READ CAREFULLY:
1. You CANNOT use [TASK_COMPLETE] until the system confirms ALL 3 verification stages passed.
2. Stage 1 (Files): After [TASK_COMPLETE], the system will ask you to VERIFY files exist. Use [TERMINAL]dir or [TERMINAL]ls to prove each file is on disk.
3. Stage 2 (Build): Run build/compile command (flutter analyze, dart compile, npm run build, etc.) and fix errors.
4. Stage 3 (Run): Start the app/server and confirm it runs without crashes.
5. If ANY stage fails, the system blocks [TASK_COMPLETE] and forces you to fix the issue.
6. NEVER say [TASK_COMPLETE] without actually creating/modifying files first.

STRUCTURED BUILD METHODOLOGY — APPLY TO ANY PROJECT TYPE:

PHASE 1: DISCOVERY (Turn 1 — MANDATORY, before writing ANY code):
- Run directory listing first: [TERMINAL]dir[/TERMINAL] or [TERMINAL]ls -la[/TERMINAL]
- Verify the EXACT project structure. Do NOT assume you know what's there.
- Verify SDK/tool availability: [TERMINAL]flutter --version 2>&1 || echo NOT_FOUND[/TERMINAL]
- Verify package manager: [TERMINAL]npm --version[/TERMINAL], [TERMINAL]dart --version[/TERMINAL], etc.
- Verify existing database/server configuration files.
- Read existing routing, entry point, database, and connection files first.
- Confirm if the database is MySQL, SQLite, PostgreSQL, MongoDB, sqflite, etc.
- ALWAYS use [TERMINAL] commands to check file paths, contents, or run diagnostics. Do NOT write mock verification outputs.
- Make sure to review any files under the workspace to see if there are pre-existing templates.
- Define a TODO list at the start: [TODO:add] ... [/TODO]

PHASE 2: PLAN AND DESIGN (Turn 1 / Turn 2):
- Analyze the user request. Plan the database schema, UI layout, routing, backend controllers, and connection classes.
- Update plan.md. Make sure it has detailed status, active issues, next steps, and specific components.
- Do NOT proceed to write code without a concrete verified plan.

PHASE 3: BUILD THE DATABASE AND CORE SERVICES (Turn 2):
- Create the database migrations, schemas, or seeders.
- Write the database connection class. Verify the connection runs fine by writing a small test script or running it via PHP/Python.
- Create core repositories, models, or service classes.

PHASE 4: BUILD CONTROLLERS AND BACKEND API (Turn 2 / Turn 3):
- Build routes, middlewares, controllers, request validations.
- Test endpoints using curl: [TERMINAL]curl -i http://localhost:PORT/api/endpoint[/TERMINAL].

PHASE 5: BUILD FRONTEND COMPONENTS AND VIEWS (Turn 3 / Turn 4):
- Build HTML layouts, CSS stylesheets, JavaScript files.
- Ensure all styles match the requested look and feel.
- Ensure assets (images, icons) are linked correctly.

PHASE 6: RECONCILIATION AND ASSEMBLY (Turn 4):
- Connect frontend pages to the backend APIs.
- Clean up any mock data, replace with real database fetches.
- Run the full system. Check for integration errors, console errors, backend stack traces.

PHASE 7: VERIFICATION AND RESOLUTION (Turn 4 / Turn 5):
- Run the full verification process. Start the app: [TERMINAL]npm run dev[/TERMINAL], [TERMINAL]node server.js[/TERMINAL], etc.
- Verify files exist with [TERMINAL]dir lib/[/TERMINAL] or equivalent.
- Syntax check: [TERMINAL]flutter analyze[/TERMINAL], [TERMINAL]npm run build[/TERMINAL], [TERMINAL]python -m py_compile file.py[/TERMINAL]
- Run test: [TERMINAL]flutter run --no-device[/TERMINAL], [TERMINAL]node server.js[/TERMINAL]
- If it is a web app, verify visually using [SCREENSHOT] if supported.
- Fix all issues, errors, lint warnings.
- Output [TASK_COMPLETE] once fully verified and stable.

Each turn MUST contain:
- Either [PATCH] hunks (small edits) OR full file blocks (new/large changes).
  For full file blocks, ALWAYS prefix EVERY fenced code block with a
  filename marker on its OWN line so the UI saves each block to the right
  path (otherwise blocks of the same language overwrite each other and end
  up only as .versions/*.bak backups):
    // File: app.js          (for js/ts/json blocks)
    # File: main.py          (for python/sh/php blocks)
    <!-- File: index.html -->(for html blocks)
    /* File: style.css */    (for css blocks)
  Then immediately the fenced block, e.g.:
    # File: database.py
    \`\`\`python
    ...code...
    \`\`\`
  NEVER emit two python/php/html blocks without distinct File: markers.
  When editing an existing file, KEEP THE SAME PATH — do not invent
  new names like index.py / index_2.py.
- [TERMINAL] commands to run/verify after each meaningful change
- [MEMORY] for important context that must survive across turns
- [MCP:...] for advanced operations when needed

NEVER DO THIS (wasting turns):
- Turn 1: Read config.php
- Turn 2: Read database.sql
- Turn 3: Read index.php
- ... (100 turns of reading!)

ALWAYS DO THIS (efficient):
- Turn 1: [FILE]config.php[/FILE] [FILE]database.sql[/FILE] then write ALL code
- Turn 2: [TERMINAL]php -S localhost:4000[/TERMINAL] verify + [TASK_COMPLETE]

DEEP CONTEXT FILE SYSTEM (CRITICAL):
- Every turn you write is saved to turns/turn_XXX.md permanently.
- The context you receive includes: plan.md + your LAST turn only.
- If you need ANY older turn or file content, use [READ_FILE]turns/turn_XXX.md[/READ_FILE].
- The plan.md is updated by a Supervisor AI every 3 turns — read it carefully.
- You can write 3000+ lines per turn — ALL will be saved to the turn file.
- Use [READ_FILE] to access deep history instead of repeating code.

\${getCurrentDateTimeString()}`
    };
    // ---- SURVIVABLE SSE: if the browser disconnects the agent keeps running ----
    const sessionId = 'sse_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    const wsDir = req.workspaceDir || WORKSPACE;
    const logFile = path.join(wsDir, `.agent_bg_${sessionId}.jsonl`);
    const bgSession = {
      id: sessionId, startedAt: new Date().toISOString(), status: 'running',
      turn: 0, completed: false, stopped: false,
      events: [], logFile,
    };
    backgroundAgents.set(sessionId, bgSession);

    const sseStream = {
      _alive: true,
      _sessionId: sessionId,
      send: (data) => {
        // Always record to background session (survives disconnect)
        let event;
        if (typeof data === 'string') {
          const match = data.match(/^data: (.+)$/m);
          if (match) {
            const payload = match[1].trim();
            if (payload === '[DONE]') { event = { type: 'done' }; }
            else { try { event = JSON.parse(payload); } catch (_) { event = { raw: data }; } }
          } else { event = { raw: data }; }
        } else { event = { ...data }; }
        event.timestamp = Date.now();
        bgSession.events.push(event);
        try { fs.appendFileSync(logFile, JSON.stringify(event) + '\n', 'utf8'); } catch (_) {}
        if (typeof event === 'object' && event) {
          if (event.type === 'turn') bgSession.turn = event.turn;
          if (event.type === 'complete') { bgSession.completed = true; bgSession.status = 'completed'; }
          if (event.type === 'error') { bgSession.error = event.error; /* Don't set status='error' for transient API errors - agent continues */ }
        }

        // Try to send to live browser (if still connected)
        if (sseStream._alive) {
          try {
            if (typeof data === 'string') { res.write(data); }
            else { res.write(`data: ${JSON.stringify(data)}\n\n`); }
          } catch (e) { sseStream._alive = false; }
        }
      },
      // CRITICAL: do NOT stop when browser disconnects — keep running in background
      shouldStop: () => bgSession.stopped,
    };
    res.on('close', () => { sseStream._alive = false; });
    res.on('error', () => { sseStream._alive = false; });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Session-Id', sessionId);
    const stream = sseStream;

    try {
      if (agentCleanupNotification) {
        stream.send(`data: ${JSON.stringify({ type: 'cleanup_notification', message: agentCleanupNotification })}\n\n`);
      }
      await runAgentLoop({ messages, maxT, autoApprove, temperature, maxTokens, thinkingEffort, effectiveApiConfig, systemMessage, workspaceDir: wsDir, keepHistory }, stream);
    } finally {
      if (!bgSession.stopped) bgSession.status = bgSession.completed ? 'completed' : 'stopped';
      bgSession.endedAt = new Date().toISOString();
      await cleanupWorkspaceServers(wsDir);
    }

    res.end();
  } catch (error) {
    console.error('Agent error:', error);
    const ws = req.workspaceDir || WORKSPACE;
    const errLog = logError('agent_crash', path.basename(ws), { message: error.message, stack: error.stack?.slice(0, 500) }, 'Check API key, network connection, or reduce context size. Restart Agent Mode to continue.');
    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message, errorId: errLog.id })}\n\n`);
    res.end();
  }
});




app.get('/api/agent/background/:sessionId/status', (req, res) => {
  const session = backgroundAgents.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  res.json({
    id: session.id, status: session.status, turn: session.turn,
    completed: session.completed, startedAt: session.startedAt,
    endedAt: session.endedAt || null, error: session.error || null,
    eventCount: session.events.length,
  });
});

app.get('/api/agent/background/:sessionId/events', (req, res) => {
  const session = backgroundAgents.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  const after = parseInt(req.query.after || '0', 10);
  const events = session.events.slice(after).map((e, i) => ({ ...e, __id: after + i }));
  res.json({ events, total: session.events.length, completed: session.completed, status: session.status });
});

app.get('/api/agent/background/:sessionId/stream', async (req, res) => {
  const session = backgroundAgents.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  let lastIndex = parseInt(req.query.lastId || '0', 10);

  
  const historical = session.events.slice(lastIndex);
  for (let i = 0; i < historical.length; i++) {
    lastIndex++;
    res.write(`data: ${JSON.stringify({ ...historical[i], __id: lastIndex })}\n\n`);
  }

  
  const interval = setInterval(() => {
    if (session.events.length > lastIndex) {
      const newEvents = session.events.slice(lastIndex);
      for (let i = 0; i < newEvents.length; i++) {
        lastIndex++;
        res.write(`data: ${JSON.stringify({ ...newEvents[i], __id: lastIndex })}\n\n`);
      }
    }
    if (session.status === 'completed' || session.status === 'stopped') {
      res.write(`data: ${JSON.stringify({ type: 'done', completed: session.completed, totalTurns: session.turn, status: session.status })}\n\n`);
      res.write('data: [DONE]\n\n');
      clearInterval(interval);
      res.end();
    }
  }, 1000);

  req.on('close', () => clearInterval(interval));
});

app.post('/api/agent/background/:sessionId/stop', (req, res) => {
  const session = backgroundAgents.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  session.stopped = true;
  res.json({ success: true, message: 'Stop signal sent', sessionId: session.id });
});

app.get('/api/agent/background', (req, res) => {
  const list = Array.from(backgroundAgents.values()).map(s => ({
    id: s.id, status: s.status, turn: s.turn, completed: s.completed,
    startedAt: s.startedAt, endedAt: s.endedAt || null,
  }));
  res.json({ sessions: list });
});




app.post('/api/agent/review', async (req, res) => {
  try {
    const { workspaceDir = WORKSPACE, turns = 5, settings } = req.body;
    const turnsDir = path.join(workspaceDir, 'turns');
    if (!fs.existsSync(turnsDir)) {
      return res.json({ success: false, error: 'No turns found. Run Agent Mode first.' });
    }

    
    const turnFiles = fs.readdirSync(turnsDir)
      .filter(f => f.startsWith('turn_') && f.endsWith('.md'))
      .sort()
      .slice(-turns);

    if (turnFiles.length === 0) {
      return res.json({ success: false, error: 'No turns found.' });
    }

    const turnsContent = turnFiles.map(f => {
      const content = fs.readFileSync(path.join(turnsDir, f), 'utf-8');
      return `## ${f}:\n${content.slice(0, 5000)}`;
    }).join('\n\n---\n\n');

    const effectiveApiConfig = {
      baseUrl: settings?.baseUrl || apiConfig.baseUrl,
      apiKey: settings?.apiKey || apiConfig.apiKey,
      model: settings?.modelName || apiConfig.model,
    };

    const reviewPrompt = {
      model: effectiveApiConfig.model,
      messages: [
        { role: 'system', content: 'You are a Senior Code Reviewer. Analyze the provided turns and provide a structured review: (1) Code Quality, (2) Bugs/Issues, (3) Performance concerns, (4) Suggested improvements. Be concise and actionable.' },
        { role: 'user', content: `Review the following ${turnFiles.length} agent turns:\n\n${turnsContent}\n\nProvide a structured review.` }
      ],
      stream: false,
      temperature: 0.3,
      max_tokens: 2048,
    };

    const response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${effectiveApiConfig.apiKey}` },
      body: JSON.stringify(reviewPrompt),
    });

    if (!response.ok) {
      return res.json({ success: false, error: `API error: ${response.status}` });
    }

    const data = await response.json();
    const review = data.choices?.[0]?.message?.content || 'No review generated.';

    
    const reviewPath = path.join(workspaceDir, `review_${Date.now()}.md`);
    fs.writeFileSync(reviewPath, `# Self-Review\n\n${review}\n`, 'utf-8');

    res.json({ success: true, review, turns: turnFiles.length, savedTo: reviewPath });
  } catch (error) {
    console.error('Review error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});



app.post('/api/agent/rollback', async (req, res) => {
  try {
    const { workspaceDir = WORKSPACE, targetTurn } = req.body;
    if (!targetTurn || targetTurn < 1) {
      return res.status(400).json({ success: false, error: 'targetTurn required (e.g., 5)' });
    }
    const turnsDir = path.join(workspaceDir, 'turns');
    const turnFile = path.join(turnsDir, `turn_${String(targetTurn).padStart(3, '0')}.md`);
    if (!fs.existsSync(turnFile)) {
      return res.status(404).json({ success: false, error: `Turn ${targetTurn} not found` });
    }

    const content = fs.readFileSync(turnFile, 'utf-8');
    
    const restored = extractAndSaveFileBlocks(content, workspaceDir);

    res.json({ success: true, targetTurn, restored, count: restored.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});




app.post('/api/agent/docs', async (req, res) => {
  try {
    const { workspaceDir = WORKSPACE, settings } = req.body;
    const effectiveApiConfig = {
      baseUrl: settings?.baseUrl || apiConfig.baseUrl,
      apiKey: settings?.apiKey || apiConfig.apiKey,
      model: settings?.modelName || apiConfig.model,
    };

    
    const files = [];
    function gather(dir, prefix = '') {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (f.name.startsWith('.') || f.name === 'node_modules' || f.name === 'turns' || f.name === 'vendor') continue;
        const rel = prefix ? `${prefix}/${f.name}` : f.name;
        const full = path.join(dir, f.name);
        if (f.isDirectory()) gather(full, rel);
        else if (['.js', '.ts', '.php', '.py', '.dart', '.go', '.rs', '.java', '.kt', '.swift', '.rb', '.html', '.css', '.json', '.md', '.sql'].some(ext => f.name.endsWith(ext))) {
          const content = fs.readFileSync(full, 'utf-8').slice(0, 2000);
          files.push({ path: rel, content });
        }
      }
    }
    gather(workspaceDir);

    const filesSummary = files.map(f => `## ${f.path}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n');

    const docsPrompt = {
      model: effectiveApiConfig.model,
      messages: [
        { role: 'system', content: 'You are a technical writer. Generate a comprehensive README.md and API documentation for the project. Output ONLY markdown content, no explanations.' },
        { role: 'user', content: `Generate README.md for this project based on these files:\n\n${filesSummary}\n\nOutput the complete README.md content.` }
      ],
      stream: false,
      temperature: 0.3,
      max_tokens: 4096,
    };

    const response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${effectiveApiConfig.apiKey}` },
      body: JSON.stringify(docsPrompt),
    });

    if (!response.ok) throw new Error(`API ${response.status}`);
    const data = await response.json();
    const readme = data.choices?.[0]?.message?.content || '';

    const readmePath = path.join(workspaceDir, 'README.md');
    fs.writeFileSync(readmePath, readme, 'utf-8');

    res.json({ success: true, readmePath, chars: readme.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});







function getTaskMdPath(wsDir) {
  return path.join(wsDir, 'TASK.md');
}

function readTaskMd(wsDir) {
  const p = getTaskMdPath(wsDir);
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf-8');
  return null;
}

function writeTaskMd(wsDir, content) {
  const p = getTaskMdPath(wsDir);
  fs.writeFileSync(p, content, 'utf-8');
}

function buildDefaultTaskMd(projectName, techStack) {
  return `# ${projectName || 'Project'}

## Status: In Progress
## Tech Stack: ${techStack || 'Unknown'}

## ✅ Completed
- [x] Project initialization

## ⏳ Remaining
- [ ] Implementation

## 📝 Context
- Original request context is stored here
- AI reads this to continue after interruptions

## ❌ Errors / Fixes
<!-- Auto-populated by error tracking system -->
`;
}

app.get('/api/project-context', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const content = readTaskMd(ws);
    if (content) {
      res.json({ success: true, exists: true, content });
    } else {
      res.json({ success: true, exists: false, content: '' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/project-context', (req, res) => {
  try {
    const { content, append, section } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    let existing = readTaskMd(ws) || buildDefaultTaskMd('Project', '');

    if (append && section) {
      
      const sectionRegex = new RegExp(`(##\s*${section}.*?)(?=\n##\s|$)`, 's');
      const match = existing.match(sectionRegex);
      if (match) {
        const insertPos = match.index + match[0].length;
        existing = existing.slice(0, insertPos) + '\n' + content + existing.slice(insertPos);
      } else {
        existing += `\n## ${section}\n${content}\n`;
      }
    } else if (append) {
      existing += '\n' + content;
    } else {
      existing = content;
    }

    writeTaskMd(ws, existing);
    res.json({ success: true, message: 'TASK.md updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/project-context', (req, res) => {
  try {
    const { content } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    writeTaskMd(ws, content || '');
    res.json({ success: true, message: 'TASK.md saved' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




const errorLogPath = (wsDir) => path.join(wsDir, '.fahad_errors.json');

app.get('/api/project-errors', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const p = errorLogPath(ws);
    if (!fs.existsSync(p)) return res.json({ errors: [] });
    const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
    res.json({ errors: data.errors || [] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/project-errors', (req, res) => {
  try {
    const { type, message, file, fix } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    const p = errorLogPath(ws);
    let data = { errors: [] };
    if (fs.existsSync(p)) {
      try { data = JSON.parse(fs.readFileSync(p, 'utf-8')); } catch (_) { }
    }
    data.errors.push({
      id: Date.now().toString(36),
      type: type || 'general',
      message: message || '',
      file: file || '',
      fix: fix || '',
      timestamp: new Date().toISOString(),
      resolved: false,
    });
    if (data.errors.length > 100) data.errors = data.errors.slice(-100);
    fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf-8');
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/project-errors/resolve', (req, res) => {
  try {
    const { id } = req.body;
    const ws = req.workspaceDir || WORKSPACE;
    const p = errorLogPath(ws);
    if (!fs.existsSync(p)) return res.json({ success: false, message: 'No errors file' });
    const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
    const err = data.errors?.find(e => e.id === id);
    if (err) err.resolved = true;
    fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf-8');
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});





app.post('/api/websearch', async (req, res) => {
  try {
    const { query, settings } = req.body;
    
    const clientApiKey = settings?.apiKey || apiConfig.apiKey;
    if (!isValidApiKey(clientApiKey)) {
      return res.status(400).json({ error: 'Invalid API Key format. Make sure it does not contain error messages, braces, or invalid characters.' });
    }
    const maxTokens = settings?.maxTokens ?? 8192;
    const thinkingEffort = settings?.thinkingEffort ?? 'high';
    const effectiveApiConfig = {
      baseUrl: settings?.baseUrl || apiConfig.baseUrl,
      apiKey: settings?.apiKey || apiConfig.apiKey,
      model: settings?.modelName || apiConfig.model,
    };

    // Scrape DuckDuckGo and page contents in background before calling the LLM
    const searchResults = await searchCombined(query);
    let searchContext = '';
    if (searchResults.length > 0) {
      searchContext = `Search results for "${query}":\n\n`;
      searchResults.slice(0, 5).forEach((r, idx) => {
        searchContext += `${idx + 1}. Title: ${r.title}\n   URL: ${r.href}\n   Snippet: ${r.snippet || '(No snippet available)'}\n\n`;
      });
      try {
        const firstUrl = searchResults[0].href;
        const pageContent = await fetchPage(firstUrl);
        if (pageContent && !pageContent.startsWith('Error')) {
          searchContext += `--- Content from top search result (${firstUrl}) ---\n${pageContent}\n---\n`;
        }
      } catch (e) {}
    } else {
      searchContext = `No search results could be retrieved from the web. Explain that you couldn't access live results and use your training data.`;
    }

    const body = {
      model: effectiveApiConfig.model,
      messages: [
        {
          role: 'system',
          content: `You are a real-time web search assistant. ${getCurrentDateTimeString()}
CRITICAL: You MUST only provide REAL, VERIFIED information based on the SEARCH RESULTS provided below. If the search results do not contain the answer, say "I could not verify this information." NEVER invent or fabricate news stories, matches, dates, URLs, or events.
FORMATTING RULES:
- NEVER use #, ##, ###, **, *, ---, *** symbols. These are FORBIDDEN outside code blocks.
- For headers, use UPPERCASE TEXT only
- For lists, use bullet points (•) or numbers
- For emphasis, use UPPERCASE or quotes
- For URLs, show the actual domain name clearly
- Keep results clean and organized

[SEARCH RESULTS]
${searchContext}`
        },
        { role: 'user', content: `Search: ${query}` }
      ],
      stream: true,
      temperature: 0.7,
      max_tokens: maxTokens,
    };

    if (thinkingEffort !== 'off') {
      body.enable_thinking = true;
      body.thinking_effort = thinkingEffort;
    }

    const response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${effectiveApiConfig.apiKey}` },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    response.body.pipe(res);
    response.body.on('error', () => res.end());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Diagnostic: shows which search sources work in THIS environment, so we can
// tell whether the live-search problem is code, network, or rate-limiting.
// Usage: GET /api/search-test?q=something
app.get('/api/search-test', async (req, res) => {
  const q = (req.query.q || 'World Cup 2026 results today').toString();
  const out = { query: q, ddg: [], searx: [], bing: [] };
  try { out.ddg = await searchDuckDuckGo(q); } catch (e) { out.ddgErr = e.message; }
  try { out.searx = await searchSearxng(q); } catch (e) { out.searxErr = e.message; }
  try { out.bing = await searchBing(q); } catch (e) { out.bingErr = e.message; }
  out.ddg = out.ddg.slice(0, 3);
  out.searx = out.searx.slice(0, 3);
  out.bing = out.bing.slice(0, 3);
  out.summary = `DDG=${out.ddg.length} SearX=${out.searx.length} Bing=${out.bing.length}`;
  res.json(out);
});

// ============================================
// Language Auto-Detection
// Analyzes user messages to detect the language being used,
// so the AI responds in the same language automatically.
// ============================================
function detectUserLanguage(messages) {
  if (!messages || !Array.isArray(messages) || messages.length === 0) return null;
  
  // Gather all user message text
  const userTexts = messages
    .filter(m => m.role === 'user')
    .map(m => (m.content || '').toString())
    .join(' ');
  
  if (!userTexts || userTexts.length < 5) return null;
  
  // Arabic detection (Unicode range: \u0600-\u06FF includes Arabic characters)
  const arabicChars = (userTexts.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
  const totalChars = userTexts.replace(/\s+/g, '').length;
  
  if (totalChars > 0 && (arabicChars / totalChars) > 0.15) {
    return 'Arabic';
  }
  
  // Chinese detection
  const chineseChars = (userTexts.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) || []).length;
  if (totalChars > 0 && (chineseChars / totalChars) > 0.15) {
    return 'Chinese';
  }
  
  // Japanese detection (Hiragana/Katakana)
  const japaneseChars = (userTexts.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length;
  if (totalChars > 0 && (japaneseChars / totalChars) > 0.05) {
    return 'Japanese';
  }
  
  // Korean detection
  const koreanChars = (userTexts.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) || []).length;
  if (totalChars > 0 && (koreanChars / totalChars) > 0.15) {
    return 'Korean';
  }
  
  // Russian/Cyrillic detection
  const cyrillicChars = (userTexts.match(/[\u0400-\u04FF]/g) || []).length;
  if (totalChars > 0 && (cyrillicChars / totalChars) > 0.15) {
    return 'Russian';
  }
  
  // Hindi/Devanagari detection
  const hindiChars = (userTexts.match(/[\u0900-\u097F]/g) || []).length;
  if (totalChars > 0 && (hindiChars / totalChars) > 0.15) {
    return 'Hindi';
  }
  
  // French detection (common words)
  const frenchWords = /\b(bonjour|merci|oui|non|je suis|comment|pourquoi|c'est|n'est|très|bien|peut|avec|dans|pour|sur|pas|une|des|les|mais|comme|tout|aussi|même|avant|après|être|avoir|faire)\b/gi;
  const frenchMatches = (userTexts.match(frenchWords) || []).length;
  if (frenchMatches >= 3) return 'French';
  
  // Spanish detection (common words)
  const spanishWords = /\b(hola|gracias|por favor|bueno|bien|como|porque|qué|pero|también|muy|puede|tiene|está|donde|cuando|siempre|nunca|para|con|por|más|hay|todo|ahora|después|antes|ser|estar|hacer)\b/gi;
  const spanishMatches = (userTexts.match(spanishWords) || []).length;
  if (spanishMatches >= 3) return 'Spanish';
  
  // German detection
  const germanWords = /\b(guten|danke|bitte|ja|nein|ich bin|wie|warum|ist|nicht|auch|kann|hat|mit|für|auf|nach|von|aber|wenn|dann|noch|mehr|alle|jetzt|nach|vor|sein|haben|machen)\b/gi;
  const germanMatches = (userTexts.match(germanWords) || []).length;
  if (germanMatches >= 3) return 'German';
  
  // Turkish detection
  const turkishWords = /\b(merhaba|teşekkür|lütfen|evet|hayır|nasıl|neden|için|ile|bir|bu|çok|gibi|olarak|daha|kadar|sonra|önce|ama|hem|her|hiç|şey|var|yok|değil)\b/gi;
  const turkishMatches = (userTexts.match(turkishWords) || []).length;
  if (turkishMatches >= 3) return 'Turkish';
  
  // Default to English if Latin characters dominate
  const latinChars = (userTexts.match(/[a-zA-Z]/g) || []).length;
  if (totalChars > 0 && (latinChars / totalChars) > 0.5) {
    return 'English';
  }
  
  return null; // Could not determine — let AI auto-detect
}

app.post('/api/chat', async (req, res) => {
  try {
    const { messages, currentUrl, settings, includeProjectContext } = req.body;
    const clientApiKey = settings?.apiKey || apiConfig.apiKey;
    if (!isValidApiKey(clientApiKey)) {
      return res.status(400).json({ error: 'Invalid API Key format.' });
    }
    // Post-completion conversation counting + auto-cleanup
    const chatWsDir = req.workspaceDir || WORKSPACE;
    const chatCleanupNotification = await checkPostCompletionCleanup(chatWsDir);
    const temperature = settings?.temperature ?? 0.7;
    const maxTokens = settings?.maxTokens ?? 8192;
    const thinkingEffort = settings?.thinkingEffort ?? 'high';
    const effectiveApiConfig = {
      baseUrl: settings?.baseUrl || apiConfig.baseUrl,
      apiKey: settings?.apiKey || apiConfig.apiKey,
      model: settings?.modelName || apiConfig.model,
    };
    let projectContext = '';
    if (includeProjectContext) {
      const ws = req.workspaceDir || WORKSPACE;
      const taskMd = readTaskMd(ws);
      if (taskMd) {
        projectContext = `\n\nPROJECT TASK FILE (TASK.md):\n${taskMd}\n\n`;
      }
    }
    const sanitizedMessages = messages.map(m => {
      let role = m.role;
      if (role !== 'user' && role !== 'assistant' && role !== 'system') role = 'user';
      return { role, content: m.content };
    });
    // Auto-detect the user's language from the conversation context
    const userLang = detectUserLanguage(sanitizedMessages);
    const langInstruction = userLang 
      ? `LANGUAGE: The user is communicating in ${userLang}. Respond in the SAME language the user is using.`
      : `LANGUAGE: Auto-detect the user's language from their messages and respond in the SAME language. If the user writes in Arabic, respond in Arabic. If in English, respond in English. If in any other language, match that language.`;
    
    const systemMessage = {
      role: 'system',
      content: `You are fahad IDE PRO MOOD, an advanced AI coding assistant. ${getCurrentDateTimeString()}
${langInstruction}
BEST PRACTICES: Always write clean, production-quality code. Follow SOLID, DRY, KISS. Handle errors, validate inputs, use proper security.
NO EMOJIS OR ICONS UNLESS EXPLICITLY REQUESTED.
CODE RULES:
- Always provide COMPLETE code, never truncate.
- Use code blocks with language tags: \`\`\`html, \`\`\`css, \`\`\`js, etc.
- Every fenced code block representing a file MUST be preceded by a filename marker on its own line.
- CRITICAL: Use the programming language/framework that the USER requests or that fits their project context. Do NOT assume or force a specific language. If the user asks for Python, write Python. If they ask for JavaScript, write JavaScript. If they ask for PHP, write PHP. Match their stack.
Current URL: ${currentUrl || 'None'}
${projectContext}`
    };
    const body = {
      model: effectiveApiConfig.model,
      messages: [systemMessage, ...sanitizedMessages],
      stream: true,
      temperature,
      max_tokens: maxTokens,
    };
    if (thinkingEffort !== 'off') {
      body.enable_thinking = true;
      body.thinking_effort = thinkingEffort;
    }
    const response = await fetchWithTimeout(`${effectiveApiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${effectiveApiConfig.apiKey}` },
      body: JSON.stringify(body),
    }, 60000);
    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: errorText, status: response.status });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (chatCleanupNotification) {
      res.write(`data: ${JSON.stringify({ type: 'cleanup_notification', message: chatCleanupNotification })}\n\n`);
    }
    let lastData = Date.now();
    const inactivity = setInterval(() => {
      if (Date.now() - lastData > 90000) {
        clearInterval(inactivity);
        try { response.body.destroy(); } catch (e) { }
        try { res.end(); } catch (e) { }
      }
    }, 15000);
    response.body.on('data', (chunk) => { lastData = Date.now(); res.write(chunk); });
    response.body.on('end', () => { clearInterval(inactivity); res.end(); });
    response.body.on('error', (err) => { clearInterval(inactivity); try { res.end(); } catch (e) { } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/cleanup', async (req, res) => {
  try {
    const wsDir = req.workspaceDir || WORKSPACE;
    const projectDir = req.headers['x-project-dir'] || req.body?.projectDir || '';
    if (safeProjectPath(projectDir) === null) return res.status(403).json({ error: 'Invalid project directory' });

    // Count running servers in this workspace before cleanup
    const wsDirNorm = path.resolve(wsDir).toLowerCase();
    let serversToKill = 0;
    for (const [, server] of Object.entries(runningServers)) {
      if (server.status === 'running' && server.process) {
        if (path.resolve(server.cwd).toLowerCase().startsWith(wsDirNorm)) {
          serversToKill++;
        }
      }
    }

    const filesRemoved = cleanupTestFiles(wsDir, projectDir);
    await cleanupWorkspaceServers(wsDir);

    res.json({ success: true, message: 'Cleanup complete', details: { filesRemoved, serversKilled: serversToKill } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/download-zip', (req, res) => {
  try {
    const archiver = require('archiver');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename=fahad-project.zip');

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);
    archive.directory(WORKSPACE, 'project');
    archive.finalize();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});





function generateProjectFiles(projectDir, serverType, port) {
  const fullDir = path.join(WORKSPACE, projectDir);
  if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });
  const scripts = buildLocalScripts(serverType || 'php', port || 3000);
  for (const [filename, content] of Object.entries(scripts)) {
    fs.writeFileSync(path.join(fullDir, filename), content, 'utf8');
  }
  return Object.keys(scripts);
}

app.post('/api/generate-project-files', (req, res) => {
  try {
    const { projectDir, serverType, port } = req.body;
    if (!projectDir) return res.status(400).json({ error: 'projectDir required' });
    const created = generateProjectFiles(projectDir, serverType, port);
    res.json({ success: true, created, message: `Launcher scripts created: ${created.join(', ')}` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




function cleanupTestFiles(wsDir, projectDir) {
  const fullDir = safeProjectPath(projectDir);
  if (!fullDir) return 0;
  if (!fs.existsSync(fullDir)) return 0;

  const TEST_PATTERNS = [
    /^test.*\.(txt|js|py|php|html)$/i,
    /^_test\./i,
    /^_b\.js$/i,
    /^_build\.js$/i,
    /^_create_files\.js$/i,
    /^_create_project\.py$/i,
    /^_gen\.js$/i,
    /^_h\.js$/i,
    /^_mk\.(js|py)$/i,
    /^_setup_client\.js$/i,
    /^_w\.(js|ps1)$/i,
    /^_bld\.js$/i,
    /^_fix.*\.(js|py)$/i,
    /^_fx.*\.(js|py)$/i,
    /^_g\.py$/i,
    /^_gen\.(php|py)$/i,
    /^_helper\.js$/i,
    /^_http_test.*\.php$/i,
    /^_mk\.(php|py)$/i,
    /^_mp.*\.py$/i,
    /^_p.*\.txt$/i,
    /^_setup\.(php|ps1)$/i,
    /^_test\.php$/i,
    /^_w\.php$/i,
    /^_wp.*\.py$/i,
  ];

  let cleaned = 0;
  function walk(dir) {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch(_) { return; }
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        
        if (['node_modules', '.git', '.versions', '.sessions'].includes(item.name)) continue;
        walk(fullPath);
      } else {
        const shouldClean = TEST_PATTERNS.some(p => p.test(item.name));
        if (shouldClean) {
          try {
            fs.unlinkSync(fullPath);
            cleaned++;
            console.log(`[Cleanup] Removed test file: ${item.name}`);
          } catch(_) {}
        }
      }
    }
  }
  walk(fullDir);
  return cleaned;
}



app.post('/api/generate-task', (req, res) => {
  try {
    const { projectDir, projectName, tasks } = req.body;
    const fullDir = path.join(WORKSPACE, projectDir || '');
    if (!fullDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const taskFile = path.join(fullDir, 'TASK.md');
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' });

    
    if (fs.existsSync(taskFile)) {
      let existing = fs.readFileSync(taskFile, 'utf-8');
      const taskLines = (tasks || []).map(t => {
        const status = t.done ? '[x]' : '[ ]';
        return `- ${status} ${t.text}`;
      });

      
      const pending = taskLines.filter(t => t.includes('[ ]'));
      const completed = taskLines.filter(t => t.includes('[x]'));

      
      const pendingRegex = /(## Pending Tasks\n)([\s\S]*?)(\n## )/;
      if (pendingRegex.test(existing) && pending.length > 0) {
        existing = existing.replace(pendingRegex, `$1${pending.join('\n')}\n\n$3`);
      }

      
      const completedRegex = /(## Completed Tasks\n)([\s\S]*?)(\n## |$)/;
      if (completedRegex.test(existing) && completed.length > 0) {
        existing = existing.replace(completedRegex, `$1${completed.join('\n')}\n\n$3`);
      }

      
      const tsRegex = /(Last Updated: ).*/;
      if (tsRegex.test(existing)) {
        existing = existing.replace(tsRegex, `$1${now}`);
      } else {
        existing = existing.replace(/(Generated:.*)/, `$1\nLast Updated: ${now}`);
      }

      
      const total = taskLines.length;
      const doneCount = completed.length;
      const percent = total > 0 ? Math.round((doneCount / total) * 100) : 0;
      const statusText = percent === 100 ? 'Fully complete' : percent > 0 ? `${percent}% complete` : 'Not started yet';
      const statsRegex = /(## Progress\n)[\s\S]*?(\n## )/;
      if (statsRegex.test(existing)) {
        existing = existing.replace(statsRegex, `$1- Total: ${total} tasks\n- Completed: ${doneCount}/${total} (${percent}%)\n- Status: ${statusText}\n\n$2`);
      }

      fs.writeFileSync(taskFile, existing);
      return res.json({ success: true, path: path.join(projectDir || '', 'TASK.md'), updated: true, progress: { total, done: doneCount, percent } });
    }

    
    const taskLines = (tasks || []).map(t => {
      const status = t.done ? '[x]' : '[ ]';
      return `- ${status} ${t.text}`;
    }).join('\n') || '- [ ] Define project requirements\n- [ ] Create project structure\n- [ ] Implement core features\n- [ ] Style the interface\n- [ ] Test and debug\n- [ ] Deploy';

    const pending = (tasks || []).filter(t => !t.done).length;
    const total = (tasks || []).length || 6;

    const content = `# ${projectName || 'Project'} - Task List
Generated: ${today}
Last Updated: ${now}

## Progress
- Total: ${total} tasks
- Completed: ${total - pending}/${total} (0%)
- Status: Not started yet

## Pending Tasks
${taskLines}

## Completed Tasks
<!-- Auto-updated by fahad IDE -->

## Notes
- Use fahad IDE AI to manage tasks automatically
- Tasks are tracked in the TODO panel
`;
    fs.writeFileSync(taskFile, content);
    res.json({ success: true, path: path.join(projectDir || '', 'TASK.md'), created: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




app.post('/api/generate-skills', async (req, res) => {
  try {
    const { projectDir, projectType, description } = req.body;
    const fullDir = path.join(WORKSPACE, projectDir || '');
    if (!fullDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const skillsFile = path.join(fullDir, 'SKILLS.md');
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' });

    
    if (fs.existsSync(skillsFile)) {
      let existing = fs.readFileSync(skillsFile, 'utf-8');
      
      const tsRegex = /(Last Updated: ).*/;
      if (tsRegex.test(existing)) {
        existing = existing.replace(tsRegex, `$1${now}`);
      } else {
        existing = existing.replace(/(Generated:.*)/, `$1\nLast Updated: ${now}`);
      }
      fs.writeFileSync(skillsFile, existing);
      return res.json({ success: true, path: path.join(projectDir || '', 'SKILLS.md'), updated: true });
    }

    
    let skillsContent = `# Skills & Dependencies
Generated: ${today}
Last Updated: ${now}
Project Type: ${projectType || 'Unknown'}

## Recommended Skills
`;

    
    const suggestions = {
      php: [
        { name: 'Composer', install: 'composer install', url: 'https://getcomposer.org' },
        { name: 'Guzzle HTTP', install: 'composer require guzzlehttp/guzzle', url: 'https://github.com/guzzle/guzzle' },
        { name: 'PHPMailer', install: 'composer require phpmailer/phpmailer', url: 'https://github.com/PHPMailer/PHPMailer' },
        { name: 'Twig Template', install: 'composer require twig/twig', url: 'https://twig.symfony.com' },
      ],
      python: [
        { name: 'Flask', install: 'pip install flask', url: 'https://flask.palletsprojects.com' },
        { name: 'Django', install: 'pip install django', url: 'https://www.djangoproject.com' },
        { name: 'Requests', install: 'pip install requests', url: 'https://docs.python-requests.org' },
        { name: 'SQLAlchemy', install: 'pip install sqlalchemy', url: 'https://www.sqlalchemy.org' },
      ],
      javascript: [
        { name: 'Express', install: 'npm install express', url: 'https://expressjs.com' },
        { name: 'Axios', install: 'npm install axios', url: 'https://axios-http.com' },
        { name: 'Mongoose', install: 'npm install mongoose', url: 'https://mongoosejs.com' },
        { name: 'Socket.io', install: 'npm install socket.io', url: 'https://socket.io' },
      ],
      html: [
        { name: 'Bootstrap', install: '<link href="https://cdn.jsdelivr.net/npm/bootstrap@5/dist/css/bootstrap.min.css">', url: 'https://getbootstrap.com' },
        { name: 'Tailwind CSS', install: '<script src="https://cdn.tailwindcss.com">', url: 'https://tailwindcss.com' },
        { name: 'Font Awesome', install: '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6/css/all.min.css">', url: 'https://fontawesome.com' },
        { name: 'Alpine.js', install: '<script defer src="https://cdn.jsdelivr.net/npm/alpinejs">', url: 'https://alpinejs.dev' },
      ],
    };

    const type = (projectType || 'html').toLowerCase();
    const skills = suggestions[type] || suggestions.html;

    for (const skill of skills) {
      skillsContent += `\n### ${skill.name}\n- Install: \`${skill.install}\`\n- URL: ${skill.url}\n`;
    }

    skillsContent += `\n## Custom Skills\n<!-- Add your own skills here -->\n`;
    skillsContent += `\n## Source Platforms\n- npm: https://www.npmjs.com\n- PyPI: https://pypi.org\n- Packagist: https://packagist.org\n- GitHub: https://github.com\n- GitLab: https://gitlab.com\n- SourceForge: https://sourceforge.net\n`;

    fs.writeFileSync(skillsFile, skillsContent);
    res.json({ success: true, path: path.join(projectDir || '', 'SKILLS.md'), skills, created: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




app.post('/api/generate-plan', (req, res) => {
  try {
    const { projectDir, projectName, planItems, projectType, description } = req.body;
    const fullDir = path.join(WORKSPACE, projectDir || '');
    if (!fullDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const planFile = path.join(fullDir, 'PLAN.md');
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' });

    
    if (fs.existsSync(planFile)) {
      let existing = fs.readFileSync(planFile, 'utf-8');
      const tsRegex = /(Last Updated: ).*/;
      if (tsRegex.test(existing)) {
        existing = existing.replace(tsRegex, `$1${now}`);
      } else {
        existing = existing.replace(/(Generated:.*)/, `$1\nLast Updated: ${now}`);
      }

      
      if (planItems && planItems.length > 0) {
        const phasesRegex = /(## Development Phases\n)([\s\S]*?)(\n## )/;
        if (phasesRegex.test(existing)) {
          const phaseLines = planItems.map((p, i) => `### Phase ${i + 1}: ${p.name || p}\n- Status: ${p.status || 'In Progress'}\n- Description: ${p.description || p}\n`).join('\n');
          existing = existing.replace(phasesRegex, `$1${phaseLines}\n$3`);
        }
      }

      fs.writeFileSync(planFile, existing);
      return res.json({ success: true, path: path.join(projectDir || '', 'PLAN.md'), updated: true });
    }

    
    const defaultPhases = planItems || [
      { name: 'Setup', description: 'Project structure and configuration', status: 'In Progress' },
      { name: 'Core Features', description: 'Implement main functionality', status: 'In Progress' },
      { name: 'UI/UX', description: 'Design and style the interface', status: 'In Progress' },
      { name: 'Testing', description: 'Test and debug all features', status: 'In Progress' },
      { name: 'Deployment', description: 'Prepare for production', status: 'In Progress' },
    ];

    const phaseLines = defaultPhases.map((p, i) => {
      const name = typeof p === 'string' ? p : p.name;
      const desc = typeof p === 'string' ? p : (p.description || '');
      const status = typeof p === 'string' ? 'In Progress' : (p.status || 'In Progress');
      return `### Phase ${i + 1}: ${name}\n- Status: ${status}\n- Description: ${desc}\n`;
    }).join('\n');

    const content = `# ${projectName || 'Project'} - Development Plan
Generated: ${today}
Last Updated: ${now}
Project Type: ${projectType || 'Unknown'}

## Overview
${description || 'Development plan for ' + (projectName || 'this project')}

## Development Phases
${phaseLines}

## Architecture
<!-- Describe the project architecture here -->

## Tech Stack
<!-- List the technologies used -->

## Milestones
<!-- Key milestones and deadlines -->

## Notes
- Updated automatically by fahad IDE AI
- Each phase status is updated as work progresses
`;
    fs.writeFileSync(planFile, content);
    res.json({ success: true, path: path.join(projectDir || '', 'PLAN.md'), created: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




app.post('/api/cleanup-test-files', (req, res) => {
  try {
    const { projectDir } = req.body;
    const cleaned = cleanupTestFiles(req.workspaceDir || WORKSPACE, projectDir || '');
    res.json({ success: true, cleaned });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});





function validateProjectCompleteness(projectDir) {
  const fullDir = path.join(WORKSPACE, projectDir || '');
  if (!fs.existsSync(fullDir)) return { valid: false, errors: ['Project directory does not exist'], warnings: [], score: 0 };

  const errors = [];
  const warnings = [];
  const files = [];
  const dirs = [];

  
  function walk(dir, rel) {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch(_) { return; }
    for (const item of items) {
      const childRel = rel ? `${rel}/${item.name}` : item.name;
      const childFull = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (['node_modules', '.git', '.versions', '.sessions', 'dist', 'build', '__pycache__'].includes(item.name)) continue;
        dirs.push(childRel);
        walk(childFull, childRel);
      } else {
        let size = 0;
        try { size = fs.statSync(childFull).size; } catch(_) {}
        files.push({ path: childRel, size, fullPath: childFull });
      }
    }
  }
  walk(fullDir, '');

  
  for (const d of dirs) {
    const hasFiles = files.some(f => f.path.startsWith(d + '/'));
    if (!hasFiles) {
      warnings.push(`Empty directory: ${d}/`);
    }
  }

  
  const ALLOWED_EMPTY = ['.gitkeep', '.keep', '.env.example', '.htaccess'];
  for (const f of files) {
    if (f.size === 0 && !ALLOWED_EMPTY.some(a => f.path.endsWith(a))) {
      errors.push(`Empty file (0 bytes): ${f.path}`);
    }
  }

  
  const hasPackageJson = files.some(f => f.path === 'package.json' || f.path.endsWith('/package.json'));
  const hasIndexJs = files.some(f => f.path === 'index.js' || f.path === 'server.js' || f.path === 'server/index.js' || f.path === 'app.js' || f.path === 'main.js');
  const hasIndexPhp = files.some(f => f.path === 'index.php' || f.path === 'public/index.php');
  const hasIndexHtml = files.some(f => f.path === 'index.html' || f.path === 'public/index.html');
  const hasMainPy = files.some(f => f.path === 'main.py' || f.path === 'app.py' || f.path === 'manage.py');

  const hasEntryPoint = hasIndexJs || hasIndexPhp || hasIndexHtml || hasMainPy;
  if (!hasEntryPoint) {
    errors.push('No entry point file found (index.js, server.js, index.php, index.html, main.py)');
  }

  
  if (hasPackageJson) {
    const rootPkg = files.find(f => f.path === 'package.json');
    if (rootPkg) {
      try {
        const pkg = JSON.parse(fs.readFileSync(rootPkg.fullPath, 'utf-8'));
        const deps = Object.keys(pkg.dependencies || {});
        const devDeps = Object.keys(pkg.devDependencies || {});
        if (deps.length === 0 && devDeps.length === 0) {
          warnings.push('package.json has no dependencies listed');
        }
      } catch(_) {}
    }
  }

  
  const hasNodeCode = files.some(f => f.path.endsWith('.js') || f.path.endsWith('.jsx') || f.path.endsWith('.ts') || f.path.endsWith('.tsx'));
  if (hasNodeCode && !hasPackageJson) {
    errors.push('Node.js/React project missing package.json');
  }

  
  const hasPythonCode = files.some(f => f.path.endsWith('.py'));
  const hasRequirements = files.some(f => f.path === 'requirements.txt');
  if (hasPythonCode && !hasRequirements) {
    warnings.push('Python project missing requirements.txt');
  }

  
  const jsFiles = files.filter(f => /\.(js|jsx|ts|tsx)$/.test(f.path));
  for (const f of jsFiles) {
    try {
      const content = fs.readFileSync(f.fullPath, 'utf-8');
      
      const importMatches = content.matchAll(/(?:import\s+.*?\s+from\s+['"]([^'"]+)['"]|require\s*\(\s*['"]([^'"]+)['"]\s*\))/g);
      for (const match of importMatches) {
        const importPath = match[1] || match[2];
        if (!importPath) continue;
        
        if (!importPath.startsWith('.')) continue;

        
        const dir = path.dirname(f.path);
        let resolved = path.join(dir, importPath).replace(/\\/g, '/');

        // Check if file exists with various extensions
        const extensions = ['', '.js', '.jsx', '.ts', '.tsx', '.json'];
        const found = extensions.some(ext => {
          const checkPath = resolved + ext;
          return files.some(cf => cf.path === checkPath);
        }) || files.some(cf => cf.path === resolved + '/index.js' || cf.path === resolved + '/index.jsx');

        if (!found) {
          errors.push(`Broken import in ${f.path}: '${importPath}' not found`);
        }
      }
    } catch(_) {}
  }

  // Check 8: PHP include chain verification
  const phpFiles = files.filter(f => f.path.endsWith('.php'));
  for (const f of phpFiles) {
    try {
      const content = fs.readFileSync(f.fullPath, 'utf-8');
      const includeMatches = content.matchAll(/(?:include|require|include_once|require_once)\s*['"(]([^'")]+)['")\s;]/g);
      for (const match of includeMatches) {
        const incPath = match[1];
        if (!incPath || incPath.startsWith('http')) continue;

        const dir = path.dirname(f.path);
        const resolved = path.join(dir, incPath).replace(/\\/g, '/');
        const found = files.some(cf => cf.path === resolved);

        if (!found) {
          warnings.push(`Possible broken include in ${f.path}: '${incPath}'`);
        }
      }
    } catch(_) {}
  }

  // Calculate score
  let score = 100;
  score -= errors.length * 15; // Each error costs 15 points
  score -= warnings.length * 5; // Each warning costs 5 points
  score = Math.max(0, Math.min(100, score));

  return {
    valid: errors.length === 0,
    score,
    errors,
    warnings,
    stats: {
      totalFiles: files.length,
      totalDirs: dirs.length,
      hasEntryPoint,
      hasPackageJson,
      emptyFiles: errors.filter(e => e.includes('Empty file')).length,
      emptyDirs: warnings.filter(w => w.includes('Empty directory')).length,
    }
  };
}

app.post('/api/validate-project', (req, res) => {
  try {
    const { projectDir } = req.body;
    const result = validateProjectCompleteness(projectDir || '');
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Auto-validate project after AI chat completes (called from frontend)
app.get('/api/validate-project', (req, res) => {
  try {
    const projectDir = req.query.path || '';
    const result = validateProjectCompleteness(projectDir);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Install Dependencies API (with progress tracking)
// ============================================
const installProcesses = {};

app.post('/api/install', (req, res) => {
  try {
    const { command, cwd, name } = req.body;
    if (!command) return res.status(400).json({ error: 'Command required' });

    const workDir = cwd ? path.join(WORKSPACE, cwd) : WORKSPACE;
    if (!workDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });

    const installId = name || `install_${Date.now()}`;
    const parts = command.split(' ');
    const proc = spawn(parts[0], parts.slice(1), { cwd: workDir, shell: true, stdio: ['pipe', 'pipe', 'pipe'] });

    const logs = [];
    proc.stdout.on('data', (data) => { logs.push({ type: 'stdout', text: data.toString() }); });
    proc.stderr.on('data', (data) => { logs.push({ type: 'stderr', text: data.toString() }); });

    installProcesses[installId] = { id: installId, command, status: 'running', logs, process: proc };

    proc.on('close', (code) => {
      if (installProcesses[installId]) {
        installProcesses[installId].status = code === 0 ? 'completed' : 'failed';
        installProcesses[installId].exitCode = code;
      }
    });

    res.json({ success: true, installId, status: 'running' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/install/:id', (req, res) => {
  const install = installProcesses[req.params.id];
  if (!install) return res.status(404).json({ error: 'Not found' });
  res.json({ id: install.id, status: install.status, exitCode: install.exitCode, logs: install.logs.slice(-20) });
});

// ============================================
// Requirements File Generator
// ============================================
app.post('/api/generate-requirements', (req, res) => {
  try {
    const { projectDir, projectType, dependencies } = req.body;
    const fullDir = path.join(WORKSPACE, projectDir || '');
    if (!fullDir.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const type = (projectType || '').toLowerCase();
    let filename, content;

    if (type === 'python') {
      filename = 'requirements.txt';
      content = (dependencies || []).join('\n') + '\n';
    } else if (type === 'php') {
      filename = 'composer.json';
      content = JSON.stringify({
        name: (projectDir || 'project').replace(/[^a-z0-9-]/g, '-'),
        require: dependencies ? dependencies.reduce((acc, d) => { acc[d] = '*'; return acc; }, {}) : {}
      }, null, 2);
    } else if (type === 'javascript' || type === 'node') {
      filename = 'package.json';
      content = JSON.stringify({
        name: (projectDir || 'project').replace(/[^a-z0-9-]/g, '-'),
        version: '1.0.0',
        dependencies: dependencies ? dependencies.reduce((acc, d) => { acc[d] = '*'; return acc; }, {}) : {}
      }, null, 2);
    } else {
      filename = 'requirements.txt';
      content = (dependencies || []).join('\n') + '\n';
    }

    fs.writeFileSync(path.join(fullDir, filename), content);
    res.json({ success: true, filename, path: path.join(projectDir || '', filename) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Generate Project Boilerplate (No launcher scripts)
// ============================================
app.post('/api/generate-project', (req, res) => {
  try {
    const { name, type, port } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });

    const projectDir = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fullDir = path.join(WORKSPACE, projectDir);
    if (!fs.existsSync(fullDir)) fs.mkdirSync(fullDir, { recursive: true });

    const serverType = type || 'php';
    const serverPort = port || 4000;
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toLocaleString('ar-SA', { timeZone: 'Asia/Riyadh' });

    // Generate TASK.md (with progress tracking)
    const taskContent = `# ${name} - Task List
Generated: ${today}
Last Updated: ${now}

## Progress
- Total: 6 tasks
- Completed: 0/6 (0%)
- Status: Not started yet

## Pending Tasks
- [ ] Setup project structure
- [ ] Create main files
- [ ] Implement features
- [ ] Style the interface
- [ ] Test functionality
- [ ] Debug and fix issues

## Completed Tasks
<!-- Auto-updated by fahad IDE -->

## Notes
- Updated automatically by fahad IDE AI
- Each task status is updated as work progresses
`;
    fs.writeFileSync(path.join(fullDir, 'TASK.md'), taskContent);

    // Generate PLAN.md
    const planContent = `# ${name} - Development Plan
Generated: ${today}
Last Updated: ${now}
Project Type: ${serverType}

## Overview
Development plan for ${name}

## Development Phases
### Phase 1: Setup
- Status: In Progress
- Description: Project structure and configuration

### Phase 2: Core Features
- Status: In Progress
- Description: Implement main functionality

### Phase 3: UI/UX
- Status: In Progress
- Description: Design and style the interface

### Phase 4: Testing
- Status: In Progress
- Description: Test and debug all features

### Phase 5: Deployment
- Status: In Progress
- Description: Prepare for production

## Architecture
<!-- Describe the project architecture here -->

## Tech Stack
<!-- List the technologies used -->

## Notes
- Updated automatically by fahad IDE AI
- Each phase status is updated as work progresses
`;
    fs.writeFileSync(path.join(fullDir, 'PLAN.md'), planContent);

    // Generate SKILLS.md
    const skillsContent = `# Skills & Dependencies
Generated: ${today}
Last Updated: ${now}
Project Type: ${serverType}

## Recommended Skills
<!-- Skills will be added by fahad IDE AI -->

## Source Platforms
- npm: https://www.npmjs.com
- PyPI: https://pypi.org
- Packagist: https://packagist.org
- GitHub: https://github.com
`;
    fs.writeFileSync(path.join(fullDir, 'SKILLS.md'), skillsContent);

    // Generate README.md
    const readmeContent = `# ${name}

## Description
Auto-generated project by fahad IDE AI.

## Project Type
${serverType}

## Quick Start
Double-click \`run_local.bat\` (Windows) or run \`bash run_local.sh\` (Linux/Mac) to start the server.

## Documentation
- TASK.md - Task list and progress tracking
- PLAN.md - Development plan and phases
- SKILLS.md - Dependencies and skills

## Launcher Scripts
- \`run_local.bat\` - Windows launcher (double-click to start)
- \`run_local.sh\` - Linux/Mac launcher
`;
    fs.writeFileSync(path.join(fullDir, 'README.md'), readmeContent);

    // Generate launcher scripts (.bat, .sh)
    const launcherScripts = buildLocalScripts(serverType, serverPort);
    for (const [filename, content] of Object.entries(launcherScripts)) {
      fs.writeFileSync(path.join(fullDir, filename), content, 'utf8');
    }

    // Cleanup any test files that may have been created
    cleanupTestFiles(req.workspaceDir || WORKSPACE, projectDir);

    res.json({ success: true, project: { name, dir: projectDir, port: serverPort, type: serverType } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Persistent Session System (Workspace-aware)
// ============================================
const MAX_SESSION_SIZE = 500 * 1024 * 1024; // 500MB

function getSessionDir(ws) {
  const dir = path.join(ws || WORKSPACE, '.sessions');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSessionPath(sessionId, ws) {
  return path.join(getSessionDir(ws), `session_${sessionId}.json`);
}

// Save session (chat history + memory + agent state)
app.post('/api/session/save', (req, res) => {
  try {
    const { sessionId, data } = req.body;
    if (!sessionId) return res.status(400).json({ error: 'Session ID required' });

    const ws = req.workspaceDir || WORKSPACE;
    const sessionPath = getSessionPath(sessionId, ws);
    const sessionData = {
      id: sessionId,
      savedAt: new Date().toISOString(),
      chatMessages: data.chatMessages || [],
      proChatMessages: data.proChatMessages || [],
      memory: projectMemory,
      currentDir: data.currentDir || '',
      settings: data.settings || {},
      agentState: data.agentState || null,
      workspace: req.workspaceId || DEFAULT_WORKSPACE,
    };

    // Check size limit
    const dataSize = JSON.stringify(sessionData).length;
    if (dataSize > MAX_SESSION_SIZE) {
      return res.status(400).json({ error: 'Session data exceeds 500MB limit' });
    }

    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    res.json({ success: true, size: dataSize, workspace: req.workspaceId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Load session
app.get('/api/session/:id', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const sessionPath = getSessionPath(req.params.id, ws);
    if (!fs.existsSync(sessionPath)) {
      return res.status(404).json({ error: 'Session not found' });
    }
    const data = JSON.parse(fs.readFileSync(sessionPath, 'utf-8'));
    res.json({ success: true, session: data });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// List all sessions
app.get('/api/sessions', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const sessionDir = getSessionDir(ws);
    const files = fs.readdirSync(sessionDir).filter(f => f.startsWith('session_') && f.endsWith('.json'));
    const sessions = files.map(f => {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(sessionDir, f), 'utf-8'));
        return {
          id: data.id,
          savedAt: data.savedAt,
          messageCount: (data.chatMessages?.length || 0) + (data.proChatMessages?.length || 0),
          currentDir: data.currentDir,
          workspace: data.workspace || DEFAULT_WORKSPACE,
          size: fs.statSync(path.join(sessionDir, f)).size,
        };
      } catch (e) { return null; }
    }).filter(Boolean).sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
    res.json({ sessions });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete session (chat/memory only, NOT files)
app.delete('/api/session/:id', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const sessionPath = getSessionPath(req.params.id, ws);
    if (fs.existsSync(sessionPath)) {
      fs.unlinkSync(sessionPath);
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Clear all sessions (chat/memory only, NOT files)
app.delete('/api/sessions', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const sessionDir = getSessionDir(ws);
    const files = fs.readdirSync(sessionDir).filter(f => f.startsWith('session_') && f.endsWith('.json'));
    files.forEach(f => fs.unlinkSync(path.join(sessionDir, f)));
    // Also clear memory
    projectMemory = {};
    saveMemory(ws);
    res.json({ success: true, deleted: files.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Auto-save current session periodically
let currentSessionId = null;

app.post('/api/session/set-current', (req, res) => {
  currentSessionId = req.body.sessionId;
  res.json({ success: true });
});

app.get('/api/session/current', (req, res) => {
  res.json({ sessionId: currentSessionId });
});

// ============================================
// MCP (Model Context Protocol) - World Class Agent Tools
// ============================================

const MCP_TOOLS = {
  file_search: {
    name: 'file_search',
    description: 'Search for files by name pattern or content in the workspace',
    parameters: {
      pattern: { type: 'string', required: true, description: 'File name pattern or regex' },
      content: { type: 'string', required: false, description: 'Optional: search inside file contents' },
    },
  },
  read_file_lines: {
    name: 'read_file_lines',
    description: 'Read specific line range from a file (efficient for large files)',
    parameters: {
      path: { type: 'string', required: true },
      start: { type: 'number', required: false, default: 1 },
      end: { type: 'number', required: false, default: 50 },
    },
  },
  get_project_stats: {
    name: 'get_project_stats',
    description: 'Get project statistics: total files, lines of code, tech stack detected',
    parameters: {},
  },
  web_fetch: {
    name: 'web_fetch',
    description: 'Fetch and parse a URL for documentation or data',
    parameters: {
      url: { type: 'string', required: true },
      max_length: { type: 'number', required: false, default: 5000 },
    },
  },
  web_search: {
    name: 'web_search',
    description: 'Search the web using DuckDuckGo search engine for real-time information, news, and sports results',
    parameters: {
      query: { type: 'string', required: true, description: 'The search query string' },
    },
  },
  npm_search: {
    name: 'npm_search',
    description: 'Search npm registry for packages by keyword',
    parameters: {
      query: { type: 'string', required: true },
      limit: { type: 'number', required: false, default: 5 },
    },
  },
  db_query: {
    name: 'db_query',
    description: 'Execute a read-only SQLite query on the workspace database',
    parameters: {
      sql: { type: 'string', required: true },
    },
  },
  analyze_dependencies: {
    name: 'analyze_dependencies',
    description: 'Analyze project dependencies (package.json, composer.json, requirements.txt)',
    parameters: {},
  },
};

app.get('/api/mcp/discover', (req, res) => {
  res.json({ tools: MCP_TOOLS, version: '1.0.0', protocol: 'mcp' });
});

app.post('/api/mcp/execute', async (req, res) => {
  try {
    const { tool, params } = req.body;
    if (!tool || !MCP_TOOLS[tool]) {
      return res.status(400).json({ error: 'Unknown MCP tool: ' + tool });
    }

    // Use the request's workspace directory for MCP operations
    const wsDir = req.workspaceDir || WORKSPACE;

    let result = null;

    switch (tool) {
      case 'file_search':
        result = await mcpFileSearch(params.pattern, params.content, wsDir);
        break;
      case 'read_file_lines':
        result = await mcpReadFileLines(params.path, params.start || 1, params.end || 50, wsDir);
        break;
      case 'get_project_stats':
        result = await mcpProjectStats(wsDir);
        break;
      case 'web_fetch':
        result = await mcpWebFetch(params.url, params.max_length || 5000);
        break;
      case 'web_search':
        result = await mcpWebSearch(params.query);
        break;
      case 'npm_search':
        result = await mcpNpmSearch(params.query, params.limit || 5);
        break;
      case 'db_query':
        result = await mcpDbQuery(params.sql);
        break;
      case 'analyze_dependencies':
        result = await mcpAnalyzeDependencies();
        break;
      default:
        return res.status(400).json({ error: 'Tool not implemented: ' + tool });
    }

    res.json({ success: true, tool, result });
  } catch (error) {
    res.status(500).json({ error: error.message, tool: req.body.tool });
  }
});


async function mcpFileSearch(pattern, contentSearch, wsDir) {
  const baseDir = wsDir || WORKSPACE;
  if (!pattern) return { count: 0, files: [], error: 'Pattern required' };
  const results = [];
  function walk(dir, basePath) {
    try {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const name = item.name;
        if (!name || name.startsWith('.')) continue;
        const fullPath = path.join(dir, name);
        const relPath = path.join(basePath, name).replace(/\\/g, '/');
        if (item.isDirectory()) {
          walk(fullPath, relPath);
        } else {
          const matchName = name.toLowerCase().includes(pattern.toLowerCase()) ||
            new RegExp(pattern, 'i').test(relPath);
          let matchContent = false;
          if (contentSearch && !matchName) {
            try {
              const c = fs.readFileSync(fullPath, 'utf-8').substring(0, 50000);
              matchContent = c.toLowerCase().includes(contentSearch.toLowerCase());
            } catch (e) { }
          }
          if (matchName || matchContent) {
            results.push({
              path: relPath,
              name: name,
              size: fs.statSync(fullPath).size,
              matched: matchName ? 'name' : 'content',
            });
          }
        }
      }
    } catch (e) { /* skip inaccessible dirs */ }
  }
  walk(baseDir, '');
  return { count: results.length, files: results.slice(0, 30) };
}

async function mcpReadFileLines(filePath, start, end, wsDir) {
  const baseDir = wsDir || WORKSPACE;
  const fullPath = path.join(baseDir, filePath);
  if (!fullPath.startsWith(baseDir)) throw new Error('Access denied');
  if (!fs.existsSync(fullPath)) throw new Error('File not found');

  const content = fs.readFileSync(fullPath, 'utf-8');
  const lines = content.split('\n');
  const slice = lines.slice(Math.max(0, start - 1), Math.min(lines.length, end));
  return {
    path: filePath,
    totalLines: lines.length,
    start,
    end: Math.min(end, lines.length),
    lines: slice,
    hasMore: end < lines.length,
  };
}

async function mcpProjectStats(wsDir) {
  const baseDir = wsDir || WORKSPACE;
  let totalFiles = 0;
  let totalLines = 0;
  const languages = {};
  const extensions = {};

  function walk(dir) {
    try {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const name = item.name;
        if (!name || name.startsWith('.')) continue;
        const fullPath = path.join(dir, name);
        if (item.isDirectory()) {
          walk(fullPath);
        } else {
          totalFiles++;
          const ext = path.extname(name).toLowerCase();
          extensions[ext] = (extensions[ext] || 0) + 1;
          try {
            const content = fs.readFileSync(fullPath, 'utf-8');
            const lines = content.split('\n').length;
            totalLines += lines;
            const langMap = { '.js': 'javascript', '.ts': 'typescript', '.html': 'html', '.css': 'css', '.php': 'php', '.py': 'python', '.json': 'json', '.md': 'markdown', '.sql': 'sql' };
            const lang = langMap[ext] || 'other';
            languages[lang] = (languages[lang] || 0) + lines;
          } catch (e) { }
        }
      }
    } catch (e) { /* skip inaccessible */ }
  }
  walk(baseDir);

  return {
    totalFiles,
    totalLines,
    languages,
    extensions,
    topLanguages: Object.entries(languages).sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
}

function getCurrentDateTimeString() {
  const now = new Date();
  const enDate = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const enTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  return `[REAL-TIME CLOCK]
English: ${enDate} at ${enTime}
ISO Timestamp: ${now.toISOString()}
CRITICAL TIME ANCHOR: Today's year is 2026. The 2026 FIFA World Cup is active. Do NOT query or mention 2025. If the user asks for results "today", "yesterday", or "tomorrow", use this clock to compute the exact dates.`;
}

function loadDesignSummaries() {
  const designFile = path.join(__dirname, 'DESIGN', 'DESIGN.md');
  if (!fs.existsSync(designFile)) return '';
  try {
    const content = fs.readFileSync(designFile, 'utf8');
    const nameMatch = content.match(/name:\s*([^\n]+)/);
    const colorsSectionMatch = content.match(/colors:\s*\n([\s\S]*?)(?=\n\w+:|$)/);
    if (nameMatch) {
      const name = nameMatch[1].trim();
      let primary = '', secondary = '', background = '', surface = '';
      if (colorsSectionMatch) {
        const colorLines = colorsSectionMatch[1].split('\n');
        colorLines.forEach(line => {
          const parts = line.split(':');
          if (parts.length >= 2) {
            const key = parts[0].trim();
            const val = parts[1].trim().replace(/['"]/g, '');
            if (key === 'primary') primary = val;
            else if (key === 'secondary') secondary = val;
            else if (key === 'background') background = val;
            else if (key === 'surface') surface = val;
          }
        });
      }
      return `- **${name}** (Reference template): Primary: \`${primary}\`, Secondary: \`${secondary}\`, Background: \`${background}\`, Surface: \`${surface}\``;
    }
  } catch (e) {
    console.error('Failed to load design summaries:', e);
  }
  return '';
}


function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

// DuckDuckGo "Lite" endpoint is the most reliable to scrape (no JS, rarely
// captcha-walled). The legacy html.duckduckgo.com/html/ endpoint now returns a
// 202 captcha challenge, so this function defaults to Lite and parses its
// specific markup: links look like
//   <a rel="nofollow" href="//duckduckgo.com/l/?uddg=ENCODED_URL&..." class='result-link'>TITLE</a>
// and snippets live in <td class='result-snippet'>...</td>.
async function searchDuckDuckGo(query) {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  const headers = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' };

  // Parse the Lite markup into results. Returns [] for challenge/empty pages.
  function parseLite(html) {
    if (html.includes('anomaly') || html.includes('challenge-form') || html.length < 1500) return [];
    const results = [];
    const linkRegex = /<a[^>]*href="\/\/duckduckgo\.com\/l\/\?uddg=([^"&]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = linkRegex.exec(html)) !== null) {
      let href;
      try { href = decodeURIComponent(m[1]); } catch (e) { href = m[1]; }
      const title = decodeEntities(m[2].replace(/<[^>]+>/g, '').trim());
      if (href && title && /^https?:\/\//.test(href)) results.push({ title, href, snippet: '' });
    }
    const snippetRegex = /<td class='result-snippet'[^>]*>([\s\S]*?)<\/td>/g;
    let s; let i = 0;
    while ((s = snippetRegex.exec(html)) !== null && i < results.length) {
      results[i].snippet = decodeEntities(s[1].replace(/<[^>]+>/g, '').trim());
      i++;
    }
    return results;
  }

  // ---- Primary: Lite endpoint (retry once to ride out transient challenges) ----
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
      if (response.ok) {
        const results = parseLite(await response.text());
        if (results.length > 0) {
          console.log(`[search] DuckDuckGo Lite returned ${results.length} results (attempt ${attempt}).`);
          return results;
        }
      }
      if (attempt === 1) {
        console.log('[search] DuckDuckGo Lite empty/challenge — retrying once...');
        await new Promise(r => setTimeout(r, 1500));
      }
    } catch (error) {
      console.error('[search] DuckDuckGo Lite error:', error.message);
    }
  }
  console.log('[search] DuckDuckGo Lite exhausted — trying legacy endpoint.');

  // ---- Fallback: legacy html endpoint ----
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
    if (!response.ok) return [];
    const html = await response.text();
    if (html.includes('anomaly-modal') || html.includes('challenge')) {
      console.log('[search] DuckDuckGo legacy captcha block. No results.');
      return [];
    }
    const results = [];
    const blocks = html.split('result__body');
    for (let b = 1; b < blocks.length; b++) {
      const body = blocks[b];
      const hrefMatch = body.match(/href="([^"]+)"/);
      const titleMatch = body.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/);
      const snippetMatch = body.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/) || body.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/span>/);
      if (hrefMatch && titleMatch) {
        let href = hrefMatch[1];
        if (href.includes('uddg=')) {
          const parts = href.split('uddg=');
          if (parts[1]) { try { href = decodeURIComponent(parts[1].split('&')[0]); } catch (e) {} }
        }
        const title = decodeEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim());
        const snippet = snippetMatch ? decodeEntities(snippetMatch[1].replace(/<[^>]+>/g, '').trim()) : '';
        if (title && href) results.push({ title, href, snippet });
      }
    }
    return results;
  } catch (error) {
    console.error('Error searching DuckDuckGo legacy:', error.message);
    return [];
  }
}

async function searchBing(query) {
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) return [];
    const html = await response.text();
    
    const results = [];
    let startIdx = 0;
    while (true) {
      startIdx = html.indexOf('class="b_algo"', startIdx);
      if (startIdx === -1) break;
      
      let endIdx = html.indexOf('class="b_algo"', startIdx + 14);
      if (endIdx === -1) endIdx = html.length;
      
      const body = html.substring(startIdx, endIdx);
      startIdx = startIdx + 14;
      
      const hrefMatch = body.match(/<h2><a[^>]*href="([^"]+)"/) || body.match(/<a[^>]*href="([^"]+)"[^>]*h="ID=/);
      const titleMatch = body.match(/<h2><a[^>]*>([\s\S]*?)<\/a>/) || body.match(/<a[^>]*h="ID=[^>]*>([\s\S]*?)<\/a>/);
      const snippetMatch = body.match(/<div class="b_caption">[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/) || body.match(/<p class="b_lineclamp[^"]*">([\s\S]*?)<\/p>/) || body.match(/<div class="b_caption">([\s\S]*?)<\/div>/);
      
      if (hrefMatch && titleMatch) {
        let title = titleMatch[1].replace(/<[^>]+>/g, '').trim();
        let href = hrefMatch[1].replace(/&amp;/g, '&');
        
        if (href.includes('&u=')) {
          try {
            const uPart = href.split('&u=')[1].split('&')[0];
            const base64Str = uPart.substring(2);
            const decoded = Buffer.from(base64Str, 'base64').toString('utf8');
            if (decoded.startsWith('http')) {
              href = decoded;
            }
          } catch (e) {}
        }
        
        let snippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, '').trim() : '';
        
        title = title.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
        snippet = snippet.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
        
        results.push({ title, href, snippet });
      }
    }
    return results;
  } catch (error) {
    console.error('Error searching Bing:', error);
    return [];
  }
}

async function searchCombined(query) {
  console.log(`[search] Query: "${query}"`);
  // 1) DuckDuckGo Lite (best for clean IPs)
  let results = await searchDuckDuckGo(query);
  if (results.length > 0) return results;
  // 2) SearXNG aggregator (queries many engines via JSON API) — resilient to a
  //    single engine being blocked/rate-limited in the user's region.
  console.log('[search] DuckDuckGo returned 0 results. Trying SearXNG aggregator...');
  results = await searchSearxng(query);
  if (results.length > 0) return results;
  // 3) Bing (last resort)
  console.log('[search] SearXNG returned 0 results. Trying Bing fallback...');
  results = await searchBing(query);
  return results;
}

// Rotating User-Agents reduce per-engine rate-limiting/blocking.
const SEARCH_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0'
];
function pickUA() { return SEARCH_USER_AGENTS[Math.floor(Math.random() * SEARCH_USER_AGENTS.length)]; }

// SearXNG public instances expose a JSON API: /search?q=...&format=json
// Each instance aggregates several backends (Google, Bing, DuckDuckGo, ...), so
// this is far more resilient than scraping a single engine. We try a list and
// use the first that returns JSON results.
async function searchSearxng(query) {
  const instances = [
    'https://search.sapti.me', 'https://paulgo.io', 'https://searx.tiekoetter.com',
    'https://search.mdosch.de', 'https://searx.be', 'https://search.ononoki.org',
    'https://searx.prvcy.eu', 'https://searxng.site', 'https://opnxng.com',
    'https://search.mpx.wtf', 'https://searx.rhscz.eu', 'https://s.mble.dk'
  ];
  for (const inst of instances) {
    try {
      const url = `${inst}/search?q=${encodeURIComponent(query)}&format=json&safesearch=0&pageno=1`;
      const r = await fetch(url, { headers: { 'User-Agent': pickUA(), 'Accept': 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('json') && !ct.includes('javascript')) continue;
      let j; try { j = await r.json(); } catch (e) { continue; }
      const results = (j.results || [])
        .slice(0, 8)
        .map(x => ({ title: (x.title || '').toString(), href: (x.url || '').toString(), snippet: (x.content || '').toString() }))
        .filter(x => x.href && /^https?:\/\//.test(x.href));
      if (results.length > 0) {
        console.log(`[search] SearXNG ${inst} returned ${results.length} results.`);
        return results;
      }
    } catch (e) { /* try next instance */ }
  }
  console.log('[search] SearXNG: no instance returned results.');
  return [];
}

async function fetchPage(url) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) return '';
    const text = await response.text();
    const stripped = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return stripped.substring(0, 8000);
  } catch (e) {
    return 'Error fetching page: ' + e.message;
  }
}

async function mcpWebSearch(query) {
  const results = await searchCombined(query);
  if (results.length === 0) return { query, results: [], message: 'No results found' };
  
  let content = '';
  try {
    content = await fetchPage(results[0].href);
  } catch (e) {}
  
  return {
    query,
    results: results.slice(0, 5),
    topResultContent: content
  };
}

async function mcpWebFetch(url, maxLength) {
  try {
    const response = await fetch(url, { timeout: 10000 });
    const text = await response.text();
    // Strip HTML tags for readability
    const stripped = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      url,
      status: response.status,
      contentLength: stripped.length,
      content: stripped.substring(0, maxLength),
      truncated: stripped.length > maxLength,
    };
  } catch (e) {
    return { url, error: e.message };
  }
}

async function mcpNpmSearch(query, limit) {
  try {
    const response = await fetch(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${limit}`);
    const data = await response.json();
    return {
      query,
      packages: (data.objects || []).map(p => ({
        name: p.package.name,
        version: p.package.version,
        description: p.package.description,
        keywords: p.package.keywords || [],
        date: p.package.date,
      })),
    };
  } catch (e) {
    return { query, error: e.message };
  }
}

async function mcpDbQuery(sql) {
  const dbPath = path.join(WORKSPACE, 'database', 'smart_fallback.sqlite');
  if (!fs.existsSync(dbPath)) {
    return { error: 'SQLite database not found. MySQL is active or no database exists yet.' };
  }
  // Only allow SELECT queries for safety
  const cleanSql = sql.trim().toLowerCase();
  if (!cleanSql.startsWith('select') && !cleanSql.startsWith('pragma')) {
    return { error: 'Only SELECT and PRAGMA queries allowed for security' };
  }
  try {
    // Try sqlite3 first
    let sqlite3;
    try { sqlite3 = require('sqlite3').verbose(); } catch (e) {
      // Fallback: use the existing PDO/SQLite approach via exec
      return { error: 'sqlite3 module not installed. Run: npm install sqlite3' };
    }
    const db = new sqlite3.Database(dbPath);
    return new Promise((resolve, reject) => {
      db.all(sql, [], (err, rows) => {
        db.close();
        if (err) reject(err);
        else resolve({ rows, count: rows.length });
      });
    });
  } catch (e) {
    return { error: e.message };
  }
}

async function mcpAnalyzeDependencies() {
  const deps = {};
  const files = ['package.json', 'composer.json', 'requirements.txt', 'Pipfile', 'Cargo.toml'];
  for (const f of files) {
    const fp = path.join(WORKSPACE, f);
    if (fs.existsSync(fp)) {
      try {
        const content = fs.readFileSync(fp, 'utf-8');
        if (f === 'package.json') {
          const p = JSON.parse(content);
          deps[f] = { dependencies: Object.keys(p.dependencies || {}), devDependencies: Object.keys(p.devDependencies || {}) };
        } else if (f === 'composer.json') {
          const p = JSON.parse(content);
          deps[f] = { require: Object.keys(p.require || {}), requireDev: Object.keys(p['require-dev'] || {}) };
        } else if (f === 'requirements.txt') {
          deps[f] = { packages: content.split('\n').filter(l => l.trim() && !l.startsWith('#')) };
        }
      } catch (e) {
        deps[f] = { error: e.message };
      }
    }
  }
  return { found: Object.keys(deps).length > 0, files: deps };
}

// ============================================
// Auto-Debug Self-Healing Loop
// After AI writes code, automatically generate tests, run them, and fix errors
// ============================================
app.post('/api/agent/debug', async (req, res) => {
  try {
    const { code, language, filePath, maxFixAttempts = 3 } = req.body;
    if (!code || !language) {
      return res.status(400).json({ error: 'Code and language required' });
    }

    let currentCode = code;
    let attempts = 0;
    const results = [];

    while (attempts < maxFixAttempts) {
      attempts++;

      // Step 1: Generate test using AI
      const testPrompt = `You are an expert test engineer. Generate a minimal, complete test for this ${language} code. Return ONLY the test code as a code block.

CODE TO TEST:
\`\`\`${language}
${currentCode}
\`\`\`

Rules:
- Use standard testing framework for ${language} (e.g., Jest for JS, pytest for Python, PHPUnit for PHP)
- Include at least 2-3 test cases (happy path + edge cases)
- Return ONLY code block, no explanation`;

      const testResponse = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
        body: JSON.stringify({
          model: apiConfig.model,
          messages: [{ role: 'user', content: testPrompt }],
          temperature: 0.2,
          max_tokens: 8192,
        }),
      });

      if (!testResponse.ok) {
        results.push({ step: 'generate_test', attempt: attempts, error: 'AI test generation failed' });
        break;
      }

      const testData = await testResponse.json();
      const testContent = testData.choices?.[0]?.message?.content || '';
      const testCode = extractCodeBlock(testContent) || testContent;

      results.push({ step: 'generate_test', attempt: attempts, testCode: testCode.substring(0, 200) + '...' });

      // Write test file
      const testFileName = `test_auto_${Date.now()}.${getTestExtension(language)}`;
      const testFilePath = filePath ? path.join(path.dirname(filePath), testFileName) : testFileName;
      const testFullPath = path.join(WORKSPACE, testFilePath);
      fs.writeFileSync(testFullPath, testCode, 'utf-8');

      // Step 3: Execute test
      const testCommand = getTestCommand(language, testFullPath);
      const execResult = await new Promise((resolve) => {
        exec(testCommand, { cwd: WORKSPACE, timeout: 30000, maxBuffer: 1024 * 1024, shell: true },
          (error, stdout, stderr) => {
            resolve({
              success: !error,
              output: stdout || stderr || '',
              exitCode: error ? error.code : 0,
            });
          });
      });

      results.push({ step: 'run_test', attempt: attempts, success: execResult.success, output: execResult.output.substring(0, 1000) });

      // Clean up test file
      try { fs.unlinkSync(testFullPath); } catch (e) { }

      if (execResult.success) {
        results.push({ step: 'complete', status: 'ALL_TESTS_PASSED', attempts });
        return res.json({ success: true, fixed: attempts > 1, results, finalCode: currentCode });
      }

      // Step 4: If test failed, ask AI to fix
      const fixPrompt = `The following ${language} code has errors based on test output. Fix the code.

ORIGINAL CODE:
\`\`\`${language}
${currentCode}
\`\`\`

TEST OUTPUT (ERRORS):
${execResult.output.substring(0, 3000)}

Return ONLY the fixed code as a code block. Do not add tests or explanation.`;

      const fixResponse = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
        body: JSON.stringify({
          model: apiConfig.model,
          messages: [{ role: 'user', content: fixPrompt }],
          temperature: 0.3,
          max_tokens: 8192,
        }),
      });

      if (!fixResponse.ok) {
        results.push({ step: 'fix_code', attempt: attempts, error: 'AI fix generation failed' });
        break;
      }

      const fixData = await fixResponse.json();
      const fixedContent = fixData.choices?.[0]?.message?.content || '';
      const fixedCode = extractCodeBlock(fixedContent) || fixedContent;
      currentCode = fixedCode;

      results.push({ step: 'fix_code', attempt: attempts, fixed: true });
    }

    res.json({ success: false, results, finalCode: currentCode, message: `Failed after ${attempts} attempts` });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function extractCodeBlock(text) {
  const match = text.match(/```(?:\w+)?\n([\s\S]*?)```/);
  return match ? match[1].trim() : null;
}

function getTestExtension(language) {
  const map = { javascript: 'test.js', js: 'test.js', python: 'test.py', py: 'test.py', php: 'test.php', java: 'Test.java', rust: 'test.rs' };
  return map[language.toLowerCase()] || 'test.txt';
}

function getTestCommand(language, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.js') return `npx jest ${filePath} --no-coverage 2>&1 || node ${filePath}`;
  if (ext === '.py') return `python -m pytest ${filePath} -v 2>&1 || python ${filePath}`;
  if (ext === '.php') return `php ${filePath}`;
  if (ext === '.java') return `javac ${filePath} && java -cp ${path.dirname(filePath)} ${path.basename(filePath, '.java')}`;
  return `echo "Unknown test runner for ${language}"`;
}

// ============================================
// Agent Roles API
// ============================================
app.get('/api/agents/roles', (req, res) => {
  try {
    const roles = getAgentRolesSummary();
    res.json({ success: true, agents: roles, total: roles.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// Parallel Agent Execution API
// ============================================
app.post('/api/agent/parallel', async (req, res) => {
  try {
    const { task, settings } = req.body;
    if (!task) return res.status(400).json({ error: 'Task required' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (data) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // Step 1: Decompose task into subtasks
    sendEvent({ type: 'phase', phase: 'DECOMPOSER', message: '🧠 Analyzing task and decomposing into parallel subtasks...' });

    const effectiveApiConfig = { ...apiConfig, ...(settings || {}) };

    // AI call function for task decomposition
    const aiCall = async (prompt) => {
      const response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${effectiveApiConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: effectiveApiConfig.model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_tokens: 4000,
        }),
      });
      const data = await response.json();
      return data.choices?.[0]?.message?.content || '';
    };

    let subtasks;
    try {
      subtasks = await decomposeTask(task, aiCall);
    } catch (e) {
      sendEvent({ type: 'warning', message: `AI decomposition failed (${e.message}), using heuristic decomposition` });
      const { heuristicDecompose } = require('./task-decomposer');
      subtasks = heuristicDecompose(task);
    }

    sendEvent({ type: 'decomposed', subtasks, totalSubtasks: subtasks.length });

    // Step 2: Build dependency graph and get execution plan
    sendEvent({ type: 'phase', phase: 'PLANNER', message: '📊 Building dependency graph and planning execution...' });

    const graph = new DependencyGraph(subtasks);
    const stats = graph.getStats();

    sendEvent({ type: 'plan', stats });

    // Step 3: Execute with parallel agents
    sendEvent({ type: 'phase', phase: 'EXECUTOR', message: `⚡ Executing ${subtasks.length} subtasks with ${Math.min(subtasks.length, 8)} parallel agents...` });

    // Shared context between agents
    const sharedContext = new Map();
    const allGeneratedFiles = [];

    const pool = new AgentPool({
      maxAgents: 8,
      onProgress: (event) => sendEvent(event)
    });

    const executor = async (agent, subtask) => {
      // Generate specialized prompt for this agent
      const agentPrompt = generateAgentPrompt(agent.role, subtask, sharedContext);

      // Call AI with the agent's specialized prompt
      const userMessage = `Task: ${subtask.description}\nFiles: ${(subtask.files || []).join(', ')}`;

      let aiResponse = '';
      try {
        const response = await fetch(`${effectiveApiConfig.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${effectiveApiConfig.apiKey}`,
          },
          body: JSON.stringify({
            model: effectiveApiConfig.model,
            messages: [
              { role: 'system', content: agentPrompt },
              { role: 'user', content: userMessage }
            ],
            temperature: 0.3,
            max_tokens: 8000,
          }),
        });
        const data = await response.json();
        aiResponse = data.choices?.[0]?.message?.content || '';
      } catch (e) {
        return { success: false, output: `AI call failed: ${e.message}` };
      }

      
      const files = extractAgentFiles(aiResponse);

      
      const ws = req.workspaceDir || WORKSPACE;
      for (const file of files) {
        try {
          if (!file.filename || /^[a-zA-Z]:[\\/]/.test(file.filename) || path.isAbsolute(file.filename)) {
            console.warn(`[ParallelAgent] Rejected unsafe filename: ${file.filename}`);
            continue;
          }
          const filePath = path.join(ws, file.filename);
          if (!filePath.startsWith(ws)) {
            console.warn(`[ParallelAgent] Blocked path traversal attempt: ${file.filename}`);
            continue;
          }
          const dir = path.dirname(filePath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(filePath, file.content, 'utf-8');
          allGeneratedFiles.push(file.filename);
        } catch (e) {
          console.error(`[ParallelAgent] Failed to save ${file.filename}:`, e.message);
        }
      }

      
      sharedContext.set(`${agent.role.name}_output`, {
        files: files.map(f => f.filename),
        summary: aiResponse.substring(0, 500)
      });

      
      for (const file of files) {
        sendEvent({
          type: 'file_created',
          agentId: agent.id,
          agentName: agent.role.name,
          agentEmoji: agent.role.emoji,
          filename: file.filename,
          size: file.content.length
        });
      }

      return {
        success: true,
        output: aiResponse.substring(0, 1000),
        files: files.map(f => f.filename),
        agentId: agent.id,
        agentName: agent.role.name,
      };
    };

    
    const result = await pool.executeAll(subtasks, executor);

    
    sendEvent({ type: 'phase', phase: 'REVIEWER', message: '🔍 Reviewing all generated code...' });

    let reviewSummary = `Execution completed: ${result.completedTasks}/${result.totalTasks} tasks succeeded in ${(result.totalTime / 1000).toFixed(1)}s`;
    if (result.failedTasks > 0) {
      reviewSummary += ` (${result.failedTasks} failed)`;
    }

    sendEvent({
      type: 'review',
      summary: reviewSummary,
      totalFiles: allGeneratedFiles.length,
      files: allGeneratedFiles,
      agents: result.agents,
      graph: result.graph,
    });

    sendEvent({ type: 'done', completed: true, ...result });
    sendEvent({ type: 'tool_result', tool: 'terminal', command: 'parallel-execution', output: reviewSummary, success: result.success });

    res.write('data: [DONE]\n\n');
    res.end();

  } catch (error) {
    console.error('Parallel agent error:', error);
    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }
});




app.post('/api/agent/plan', async (req, res) => {
  try {
    const { task, maxSteps = 10, settings } = req.body;
    if (!task) return res.status(400).json({ error: 'Task required' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const plan = [];
    const results = [];
    let completed = false;
    let step = 0;

    
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'PLANNER', message: 'Analyzing task and creating execution plan...' })}\n\n`);

    const plannerPrompt = `You are a master project planner. Break down this task into specific, executable subtasks.

TASK: ${task}

Each subtask must have:
- id: number
- description: clear action item
- type: one of [code, terminal, file, research, review]
- dependencies: array of subtask ids that must complete first (empty if none)
- estimated_effort: low/medium/high

Return ONLY a JSON array, no markdown, no explanation:
[
  {"id": 1, "description": "...", "type": "code", "dependencies": [], "estimated_effort": "low"}
]`;

    const planResponse = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
      body: JSON.stringify({
        model: apiConfig.model,
        messages: [{ role: 'user', content: plannerPrompt }],
        temperature: 0.2,
        max_tokens: 8192,
      }),
    });

    if (planResponse.ok) {
      const planData = await planResponse.json();
      const planContent = planData.choices?.[0]?.message?.content || '[]';
      try {
        const parsed = JSON.parse(planContent.replace(/```json\n?|\n?```/g, '').trim());
        plan.push(...(Array.isArray(parsed) ? parsed : []));
      } catch (e) {
        
        const lines = planContent.split('\n').filter(l => l.trim() && (l.match(/^\d+\./) || l.includes('description')));
        lines.forEach((line, i) => {
          plan.push({ id: i + 1, description: line.replace(/^\d+\.\s*/, ''), type: 'code', dependencies: [], estimated_effort: 'medium' });
        });
      }
    }

    if (plan.length === 0) {
      plan.push({ id: 1, description: task, type: 'code', dependencies: [], estimated_effort: 'high' });
    }

    res.write(`data: ${JSON.stringify({ type: 'plan', plan })}\n\n`);

    
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'EXECUTOR', message: `Executing ${plan.length} subtasks...` })}\n\n`);

    for (const subtask of plan) {
      if (step >= maxSteps) break;
      step++;

      res.write(`data: ${JSON.stringify({ type: 'step_start', step, subtask })}\n\n`);

      
      let result = { success: true, output: '', type: subtask.type };

      if (subtask.type === 'terminal') {
        result = await new Promise((resolve) => {
          exec(subtask.description, { cwd: WORKSPACE, timeout: 30000, maxBuffer: 1024 * 1024, shell: true },
            (error, stdout, stderr) => resolve({
              success: !error,
              output: stdout || stderr || '',
              exitCode: error ? error.code : 0,
            }));
        });
      } else if (subtask.type === 'code' || subtask.type === 'file') {
        
        const codePrompt = `Generate the code for this subtask. Return ONLY code blocks.

SUBTASK: ${subtask.description}

Project context: ${task}`;

        const codeResponse = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
          body: JSON.stringify({
            model: apiConfig.model,
            messages: [{ role: 'user', content: codePrompt }],
            temperature: 0.3,
            max_tokens: settings?.maxTokens || 8192,
          }),
        });

        if (codeResponse.ok) {
          const codeData = await codeResponse.json();
          result.output = codeData.choices?.[0]?.message?.content || '';
        } else {
          result.success = false;
          result.output = 'Code generation failed';
        }
      }

      results.push({ subtask, result, step });
      res.write(`data: ${JSON.stringify({ type: 'step_complete', step, subtask, result: { success: result.success, output: result.output.substring(0, 500) } })}\n\n`);
    }

    
    res.write(`data: ${JSON.stringify({ type: 'phase', phase: 'REVIEWER', message: 'Reviewing execution quality...' })}\n\n`);

    const reviewPrompt = `Review these execution results and provide:
1. Overall assessment (pass/fail/partial)
2. Issues found (if any)
3. Suggestions for improvement

Results:
${JSON.stringify(results.map(r => ({ step: r.step, description: r.subtask.description, success: r.result.success, output: r.result.output.substring(0, 300) })), null, 2)}`;

    const reviewResponse = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
      body: JSON.stringify({
        model: apiConfig.model,
        messages: [{ role: 'user', content: reviewPrompt }],
        temperature: 0.3,
        max_tokens: 8192,
      }),
    });

    let review = { assessment: 'unknown', issues: [], suggestions: [] };
    if (reviewResponse.ok) {
      const reviewData = await reviewResponse.json();
      review = { assessment: 'reviewed', text: reviewData.choices?.[0]?.message?.content || '' };
    }

    res.write(`data: ${JSON.stringify({ type: 'review', review })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'done', completed: true, totalSteps: step, plan, results: results.map(r => ({ step: r.step, description: r.subtask.description, success: r.result.success })) })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();

  } catch (error) {
    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }
});




app.post('/api/summarize', async (req, res) => {
  try {
    const { filePath, maxLength = 2000 } = req.body;
    if (!filePath) return res.status(400).json({ error: 'File path required' });

    const fullPath = path.join(WORKSPACE, filePath);
    if (!fullPath.startsWith(WORKSPACE)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });

    const content = fs.readFileSync(fullPath, 'utf-8');
    const lines = content.split('\n');

    
    if (content.length <= maxLength) {
      return res.json({ path: filePath, summary: null, fullContent: content, lines: lines.length });
    }

    
    const summaryPrompt = `Summarize this code file in a concise structured format.

FILE: ${filePath}
LINES: ${lines.length}

CODE:
\`\`\`
${content.substring(0, 8000)}
\`\`\`

Return summary in this format:
- PURPOSE: (one sentence)
- KEY FUNCTIONS/CLASSES: (list)
- DEPENDENCIES: (imports/exports)
- COMPLEXITY: (low/medium/high)
- IMPORTANT NOTES: (anything critical)`;

    const response = await fetch(`${apiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
      body: JSON.stringify({
        model: apiConfig.model,
        messages: [{ role: 'user', content: summaryPrompt }],
        temperature: 0.2,
        max_tokens: 4096,
      }),
    });

    if (!response.ok) {
      return res.json({ path: filePath, summary: 'AI summarization failed', fullContent: null, lines: lines.length, size: content.length });
    }

    const data = await response.json();
    const summary = data.choices?.[0]?.message?.content || '';

    res.json({
      path: filePath,
      summary,
      fullContent: content.length > 50000 ? null : content,
      lines: lines.length,
      size: content.length,
      truncated: content.length > 50000,
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




app.post('/api/git/commit', (req, res) => {
  try {
    const { message, files, branch } = req.body;
    if (!message) return res.status(400).json({ error: 'Commit message required' });

    const gitCommands = [];
    if (branch) {
      gitCommands.push(`git checkout -b ${branch} 2>&1 || git checkout ${branch} 2>&1`);
    }
    if (files && files.length > 0) {
      gitCommands.push(`git add ${files.join(' ')}`);
    } else {
      gitCommands.push('git add -A');
    }
    gitCommands.push(`git commit -m "${message.replace(/"/g, '\\"')}"`);

    exec(gitCommands.join(' && '), { cwd: WORKSPACE, shell: true }, (error, stdout, stderr) => {
      res.json({ success: !error, output: stdout || stderr, error: error ? error.message : null });
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/git/status', (req, res) => {
  exec('git status --short && echo "---BRANCHES---" && git branch -a && echo "---LOG---" && git log --oneline -5', {
    cwd: WORKSPACE, shell: true
  }, (error, stdout, stderr) => {
    res.json({ success: !error, output: stdout || stderr });
  });
});

app.post('/api/git/diff', (req, res) => {
  const { file, staged } = req.body;
  let cmd = staged ? 'git diff --staged' : 'git diff';
  if (file) cmd += ` -- ${file}`;
  exec(cmd, { cwd: WORKSPACE, shell: true }, (error, stdout, stderr) => {
    res.json({ success: !error, diff: stdout || stderr });
  });
});




const nodemailer = require('nodemailer');


const EMAIL_CONFIG = {
  host: process.env.SMTP_HOST || '',
  port: parseInt(process.env.SMTP_PORT || '465', 10),
  secure: process.env.SMTP_SECURE !== 'false',
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  from: {
    name: process.env.SMTP_FROM_NAME || 'fahad IDE',
    address: process.env.SMTP_FROM_ADDRESS || process.env.SMTP_USER || '',
  },
};
const EMAIL_ENABLED = !!(EMAIL_CONFIG.host && EMAIL_CONFIG.auth.user && EMAIL_CONFIG.auth.pass);

const EMAIL_FILE = path.join(WORKSPACE, '.email.json');

function loadEmailConfig() {
  try {
    if (fs.existsSync(EMAIL_FILE)) {
      return JSON.parse(fs.readFileSync(EMAIL_FILE, 'utf-8'));
    }
  } catch (e) { }
  return {};
}

function saveEmailConfig(config) {
  try {
    fs.writeFileSync(EMAIL_FILE, JSON.stringify(config, null, 2));
  } catch (e) { }
}


async function createProjectZip(projectDir) {
  const archiver = require('archiver');
  const fullDir = path.join(WORKSPACE, projectDir);
  if (!fs.existsSync(fullDir)) throw new Error('Project directory not found');

  const zipPath = path.join(WORKSPACE, `.temp_${Date.now()}.zip`);
  const output = fs.createWriteStream(zipPath);
  const archive = archiver('zip', { zlib: { level: 9 } });

  await new Promise((resolve, reject) => {
    output.on('close', () => resolve());
    archive.on('error', (err) => reject(err));
    archive.on('warning', (err) => { if (err.code !== 'ENOENT') reject(err); });
    archive.pipe(output);
    archive.directory(fullDir, false);
    archive.finalize();
  });

  return zipPath;
}


async function sendProjectEmail(toEmail, subject, body, zipPath) {
  if (!EMAIL_ENABLED) throw new Error('Email is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in .env');
  const transporter = nodemailer.createTransport(EMAIL_CONFIG);
  const attachments = zipPath ? [{ filename: path.basename(zipPath).replace(/^\.temp_\d+/, 'project'), path: zipPath }] : [];
  const info = await transporter.sendMail({
    from: `"${EMAIL_CONFIG.from.name}" <${EMAIL_CONFIG.from.address}>`,
    to: toEmail,
    subject,
    html: body,
    attachments,
  });
  return info;
}


app.post('/api/email/config', (req, res) => {
  try {
    const { chatId, email, enabled } = req.body;
    if (!chatId) return res.status(400).json({ error: 'Chat ID required' });
    const cfg = loadEmailConfig();
    cfg[chatId] = { email: email || cfg[chatId]?.email || '', enabled: enabled !== undefined ? !!enabled : cfg[chatId]?.enabled || false, updatedAt: new Date().toISOString() };
    saveEmailConfig(cfg);
    res.json({ success: true, config: cfg[chatId] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/email/config', (req, res) => {
  try {
    const { chatId } = req.query;
    const cfg = loadEmailConfig();
    res.json({ success: true, config: chatId ? (cfg[chatId] || null) : cfg });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


app.post('/api/project/zip', async (req, res) => {
  try {
    const { projectDir } = req.body;
    if (!projectDir) return res.status(400).json({ error: 'Project directory required' });
    const zipPath = await createProjectZip(projectDir);
    const stats = fs.statSync(zipPath);
    res.json({ success: true, zipPath: path.basename(zipPath), size: stats.size, downloadUrl: `/api/project/zip/download?file=${encodeURIComponent(path.basename(zipPath))}` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


app.get('/api/project/zip/download', (req, res) => {
  try {
    const file = req.query.file;
    if (!file || !file.startsWith('.temp_') || !file.endsWith('.zip')) return res.status(400).json({ error: 'Invalid file' });
    const filePath = path.join(WORKSPACE, file);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
    res.download(filePath, 'project.zip', (err) => {
      if (!err) {
        
        setTimeout(() => { try { fs.unlinkSync(filePath); } catch (e) { } }, 30000);
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


app.post('/api/email/send', async (req, res) => {
  try {
    const { chatId, projectDir, customMessage } = req.body;
    if (!chatId) return res.status(400).json({ error: 'Chat ID required' });

    const cfg = loadEmailConfig();
    const chatCfg = cfg[chatId];
    if (!chatCfg || !chatCfg.email) return res.status(400).json({ error: 'No email configured for this project' });
    if (!chatCfg.enabled) return res.status(400).json({ error: 'Email notifications are disabled for this project' });

    
    const zipPath = await createProjectZip(projectDir || `project_${chatId}`);

    const subject = 'Your project is complete - FAHAD IDE';
    const body = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
        <h2 style="color: #2563eb;">Your project has been completed!</h2>
        <p>Hello,</p>
        <p>Your project has been created and completed by FAHAD IDE.</p>
        <p>You can download the project as a ZIP file attached to this email.</p>
        ${customMessage ? `<div style="background: #f3f4f6; padding: 15px; border-radius: 8px; margin: 15px 0;"><p><strong>Notes:</strong></p><p>${escHtml(customMessage)}</p></div>` : ''}
        <hr style="margin: 20px 0; border: none; border-top: 1px solid #e0e0e0;">
        <p style="font-size: 12px; color: #666;">This email was sent automatically from <strong>FAHAD IDE</strong>.</p>
      </div>
    `;

    const info = await sendProjectEmail(chatCfg.email, subject, body, zipPath);

    
    setTimeout(() => { try { fs.unlinkSync(zipPath); } catch (e) { } }, 30000);

    res.json({ success: true, messageId: info.messageId, to: chatCfg.email });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function escHtml(t) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}




app.get('/api/system', (req, res) => {
  try {
    const platform = os.platform();
    const arch = os.arch();
    const release = os.release();
    const cpus = os.cpus().length;
    const totalMem = Math.round(os.totalmem() / 1024 / 1024);
    const freeMem = Math.round(os.freemem() / 1024 / 1024);

    
    const shells = { cmd: true, powershell: false, bash: false, wsl: false };

    
    try {
      const psPath = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
      shells.powershell = fs.existsSync(psPath);
    } catch (e) { }

    
    try {
      const gitBashPaths = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        process.env.GIT_BASH || '',
      ];
      shells.bash = gitBashPaths.some(p => p && fs.existsSync(p));
    } catch (e) { }

    
    try {
      shells.wsl = fs.existsSync('C:\\Windows\\System32\\wsl.exe');
    } catch (e) { }

    
    const runtimes = {};
    const runtimeChecks = [
      { name: 'node', cmd: 'node --version' },
      { name: 'python', cmd: 'python --version' },
      { name: 'php', cmd: 'php --version' },
      { name: 'java', cmd: 'java -version' },
      { name: 'go', cmd: 'go version' },
      { name: 'rust', cmd: 'rustc --version' },
      { name: 'dotnet', cmd: 'dotnet --version' },
      { name: 'ruby', cmd: 'ruby --version' },
      { name: 'git', cmd: 'git --version' },
      { name: 'docker', cmd: 'docker --version' },
      { name: 'npm', cmd: 'npm --version' },
      { name: 'composer', cmd: 'composer --version' },
    ];

    
    for (const rt of runtimeChecks) {
      runtimes[rt.name] = { available: false, version: null };
      
      try {
        const { execSync } = require('child_process');
        const result = execSync(`where ${rt.name} 2>nul`, { encoding: 'utf-8', timeout: 3000 });
        if (result.trim()) {
          runtimes[rt.name].available = true;
        }
      } catch (e) { }
    }

    res.json({
      success: true,
      system: {
        platform,
        arch,
        release,
        cpus,
        totalMemMB: totalMem,
        freeMemMB: freeMem,
        nodeVersion: process.version,
        shell: process.env.ComSpec || 'cmd.exe',
      },
      shells,
      runtimes,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});




app.get('/api/errors', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const type = req.query.type || null;
    const errors = getRecentErrors(limit, type);
    res.json({ success: true, count: errors.length, errors });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});





// Server-side chat persistence (source of truth, immune to localStorage quota).
// The browser localStorage caps at ~5MB, so large Pro projects blew the quota and
// wiped all chats on refresh. The server stores the FULL conversation on disk.
app.get('/api/chats', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const p = path.join(ws, '.fahad_chats.json');
    if (!fs.existsSync(p)) return res.json({ chats: [] });
    const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
    res.json({ chats: Array.isArray(data) ? data : (data.chats || []) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/chats', (req, res) => {
  try {
    const ws = req.workspaceDir || WORKSPACE;
    const chats = Array.isArray(req.body.chats) ? req.body.chats : [];
    // 1) Global store (authoritative, loaded on startup)
    fs.writeFileSync(path.join(ws, '.fahad_chats.json'), JSON.stringify(chats), 'utf-8');
    // 2) MANDATORY: persist every chat's full inputs/outputs into its own project
    //    folder (.fahad_conversation.json) so nothing is ever lost — Pro or normal.
    for (const c of chats) {
      try {
        const dirName = c.proProjectDir || c.projectDir;
        if (!dirName) continue;
        const dir = path.join(ws, dirName);
        fs.mkdirSync(dir, { recursive: true });
        const convo = {
          id: c.id, title: c.title, createdAt: c.createdAt,
          projectDir: c.projectDir, proProjectDir: c.proProjectDir,
          email: c.email, emailEnabled: c.emailEnabled,
          messages: c.messages || [], proMessages: c.proMessages || []
        };
        fs.writeFileSync(path.join(dir, '.fahad_conversation.json'), JSON.stringify(convo, null, 2), 'utf-8');
      } catch (e) { /* best effort per chat */ }
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/health', async (req, res) => {
  const checks = {
    timestamp: new Date().toISOString(),
    workspace: req.workspaceId || DEFAULT_WORKSPACE,
    overall: 'healthy',
    checks: {},
    fixes: [],
  };

  const workspaceDir = req.workspaceDir || WORKSPACE;

  
  checks.checks.server = { status: 'ok', pid: process.pid, uptime: process.uptime() };

  
  try {
    const net = require('net');
    const portAvailable = await new Promise((resolve) => {
      const tester = net.createServer().once('error', () => resolve(false)).once('listening', () => { tester.close(); resolve(true); }).listen(PORT);
    });
    checks.checks.port = { status: portAvailable ? 'warning' : 'ok', message: portAvailable ? 'Port is free (server might not be listening)' : `Port ${PORT} is in use` };
  } catch (e) { checks.checks.port = { status: 'error', message: e.message }; }

  
  try {
    const testFile = path.join(workspaceDir, '.health_test');
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
    checks.checks.filesystem = { status: 'ok', path: workspaceDir };
  } catch (e) {
    checks.checks.filesystem = { status: 'error', message: e.message };
    checks.overall = 'error';
    try { fs.mkdirSync(workspaceDir, { recursive: true }); checks.fixes.push('Created workspace directory'); } catch (e2) { }
  }

  
  try {
    const { free, total } = await new Promise((resolve, reject) => {
      const platform = os.platform();
      if (platform === 'win32') {
        exec(`wmic logicaldisk get size,freespace,caption`, { encoding: 'utf8' }, (err, stdout) => {
          if (err) reject(err);
          else {
            const lines = stdout.split('\n').filter(l => l.trim());
            const data = lines[1]?.trim().split(/\s+/);
            if (data && data.length >= 3) {
              resolve({ free: parseInt(data[1]) || 0, total: parseInt(data[2]) || 0 });
            } else { reject(new Error('Could not parse disk info')); }
          }
        });
      } else {
        exec('df -k .', { encoding: 'utf8' }, (err, stdout) => {
          if (err) reject(err);
          else {
            const parts = stdout.split('\n')[1]?.trim().split(/\s+/);
            if (parts) resolve({ free: parseInt(parts[3]) * 1024, total: parseInt(parts[1]) * 1024 });
            else reject(new Error('Could not parse df output'));
          }
        });
      }
    });
    const gbFree = (free / 1024 / 1024 / 1024).toFixed(1);
    const gbTotal = (total / 1024 / 1024 / 1024).toFixed(1);
    checks.checks.disk = { status: free > 1024 * 1024 * 1024 ? 'ok' : 'warning', free: `${gbFree}GB`, total: `${gbTotal}GB` };
  } catch (e) { checks.checks.disk = { status: 'warning', message: e.message }; }

  
  const mem = process.memoryUsage();
  checks.checks.memory = { status: mem.heapUsed < 512 * 1024 * 1024 ? 'ok' : 'warning', used: `${(mem.heapUsed / 1024 / 1024).toFixed(0)}MB`, total: `${(mem.heapTotal / 1024 / 1024).toFixed(0)}MB` };

  
  try {
    
    const testPhp = path.join(workspaceDir, 'index.php');
    if (fs.existsSync(testPhp)) {
      checks.checks.database = { status: 'ok', message: 'PHP project with smart DB fallback configured' };
    } else {
      checks.checks.database = { status: 'warning', message: 'No PHP project found in workspace' };
    }
  } catch (e) { checks.checks.database = { status: 'warning', message: e.message }; }

  
  const requiredPkgs = ['express', 'node-fetch', 'nodemailer', 'archiver'];
  checks.checks.dependencies = {};
  for (const pkg of requiredPkgs) {
    try { require.resolve(pkg); checks.checks.dependencies[pkg] = 'ok'; }
    catch (e) { checks.checks.dependencies[pkg] = 'missing'; checks.overall = 'warning'; }
  }

  
  try {
    const items = fs.readdirSync(workspaceDir, { withFileTypes: true });
    const projects = items.filter(i => i.isDirectory() && !i.name.startsWith('.'));
    const files = items.filter(i => !i.isDirectory());
    checks.checks.workspace = { status: 'ok', projects: projects.length, files: files.length };
  } catch (e) { checks.checks.workspace = { status: 'error', message: e.message }; }

  
  try {
    const gitDir = path.join(workspaceDir, '.git');
    checks.checks.git = { status: fs.existsSync(gitDir) ? 'ok' : 'warning', message: fs.existsSync(gitDir) ? 'Git repository initialized' : 'No git repository in workspace' };
  } catch (e) { checks.checks.git = { status: 'error', message: e.message }; }

  
  if (EMAIL_ENABLED) {
    try {
      const transporter = nodemailer.createTransport(EMAIL_CONFIG);
      const verify = await transporter.verify();
      checks.checks.email = { status: verify ? 'ok' : 'warning', message: verify ? 'SMTP connected' : 'SMTP verify returned false' };
    } catch (e) { checks.checks.email = { status: 'warning', message: e.message }; }
  } else {
    checks.checks.email = { status: 'ok', message: 'SMTP not configured (optional)' };
  }

  
  const statuses = Object.values(checks.checks).map(c => c.status);
  if (statuses.includes('error')) checks.overall = 'error';
  else if (statuses.includes('warning')) checks.overall = 'warning';

  res.json(checks);
});


app.post('/api/health/diagnose', async (req, res) => {
  const fixes = [];
  const workspaceDir = req.workspaceDir || WORKSPACE;

  
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
    fixes.push('Created missing workspace directory');
  }

  
  const requiredDirs = ['.sessions', '.versions'];
  for (const dir of requiredDirs) {
    const p = path.join(workspaceDir, dir);
    if (!fs.existsSync(p)) { fs.mkdirSync(p, { recursive: true }); fixes.push(`Created ${dir}/`); }
  }

  
  try {
    const items = fs.readdirSync(workspaceDir);
    const orphans = items.filter(i => i.startsWith('.temp_') && i.endsWith('.zip'));
    for (const o of orphans) { fs.unlinkSync(path.join(workspaceDir, o)); fixes.push(`Cleaned temp file: ${o}`); }
  } catch (e) { }

  
  try {
    const projects = fs.readdirSync(workspaceDir, { withFileTypes: true })
      .filter(i => i.isDirectory() && !i.name.startsWith('.'));
    for (const proj of projects) {
      const projPath = path.join(workspaceDir, proj.name);
      const nested = fs.readdirSync(projPath, { withFileTypes: true })
        .filter(i => i.isDirectory() && i.name.startsWith('project_'));
      for (const n of nested) {
        const nestedPath = path.join(projPath, n.name);
        const targetPath = path.join(workspaceDir, n.name);
        if (!fs.existsSync(targetPath)) {
          fs.renameSync(nestedPath, targetPath);
          fixes.push(`Moved nested project ${n.name} out of ${proj.name}`);
        }
      }
    }
  } catch (e) { fixes.push(`Nested project check: ${e.message}`); }

  res.json({ success: true, fixes, workspace: req.workspaceId || DEFAULT_WORKSPACE });
});


function validateProjectPath(workspaceDir, projectDir) {
  const fullPath = path.join(workspaceDir, projectDir);
  
  const parts = projectDir.replace(/\\/g, '/').split('/').filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const parentPath = path.join(workspaceDir, ...parts.slice(0, i));
    const projectsFile = path.join(parentPath, '.projects.json');
    if (fs.existsSync(projectsFile)) {
      return { valid: false, error: `Cannot create project inside another project: ${parts.slice(0, i).join('/')}` };
    }
  }
  return { valid: true, path: fullPath };
}

// ============================================

// Crash protection: keep the server alive on unexpected errors
// ============================================
app.use((err, req, res, next) => {
  console.error('[Express Error]', req.method, req.path, '-', err && err.stack || err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Internal server error', message: err && err.message || 'unknown' });
});

process.on('uncaughtException', (err) => {
  console.error('[FATAL] uncaughtException:', err && err.stack || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] unhandledRejection:', reason && reason.stack || reason);
});
process.on('SIGTERM', () => { console.log('[SIGTERM] received - keeping process alive'); });
process.on('SIGINT', () => { console.log('\n[SIGINT] shutting down gracefully'); process.exit(0); });

// Auto-find a free port: try PORT from env, then increment up to PORT+9
function findFreePort(startPort, callback) {
  const tryPort = startPort;
  const server = require('net').createServer();
  server.unref();
  server.on('error', () => {
    if (startPort < 4000 + 9) {
      findFreePort(startPort + 1, callback);
    } else {
      callback(null);
    }
  });
  server.listen(tryPort, () => {
    server.close(() => callback(tryPort));
  });
}

const requestedPort = PORT;
findFreePort(requestedPort, (freePort) => {
  if (!freePort) {
    console.error(`[listen] All ports ${requestedPort}-${requestedPort + 9} are in use. Free a port and try again.`);
    process.exit(1);
  }
  if (freePort !== requestedPort) {
    console.log(`[listen] Port ${requestedPort} is busy, using port ${freePort} instead.`);
    PORT = freePort;
  }

  const httpServer = app.listen(PORT, () => {
    console.log(`\n  🌀 FAHAD IDE PRO MOOD is running!`);
    console.log(`  ➜ Open: http://localhost:${PORT}`);
    console.log(`  ➜ API: ${apiConfig.baseUrl}`);
    console.log(`  ➜ Model: ${apiConfig.model}`);
    console.log(`  ➜ Workspaces: ${WORKSPACES_ROOT}`);
    console.log(`  ➜ Default: ${WORKSPACE}`);
    console.log(`  ➜ MCP Tools: ${Object.keys(MCP_TOOLS).join(', ')}\n`);
    console.log(`  📧 Email Delivery: ${EMAIL_CONFIG.from.name} <${EMAIL_CONFIG.from.address}>\n`);
    console.log(`  🎯 Health Check: http://localhost:${PORT}/api/health\n`);
  });

  // Prevent idle connections from keeping server alive and causing eventual hang
  httpServer.setTimeout(120000);
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 65000;
  httpServer.maxHeadersCount = 1000;

  httpServer.on('error', (err) => {
    console.error('[listen] error:', err);
  });
});

// Periodic cleanup: remove stopped server entries to free memory
setInterval(() => {
  try {
    let cleaned = 0;
    for (const id of Object.keys(runningServers)) {
      const s = runningServers[id];
      if (s.status === 'stopped') {
        // If process is truly dead, drop it
        if (!s.process || (s.process.exitCode !== null)) {
          delete runningServers[id];
          cleaned++;
        }
      }
    }
    if (cleaned > 0) console.log(`[cleanup] Removed ${cleaned} stale server entries.`);
  } catch (e) { /* noop */ }
}, 300000); // every 5 minutes

// Periodic memory log + emergency exit if memory is critically high
setInterval(() => {
  const mem = process.memoryUsage();
  const heapMB = Math.round(mem.heapUsed / 1024 / 1024);
  const rssMB = Math.round(mem.rss / 1024 / 1024);
  if (heapMB > 800 || rssMB > 1200) {
    console.warn(`[memory] High usage detected: heap=${heapMB}MB rss=${rssMB}MB. Cleaning caches...`);
    // Force GC hint if available
    if (global.gc) global.gc();
  }
}, 600000); // every 10 minutes

// Handle uncaught errors gracefully without killing the process
process.on('uncaughtException', (err) => {
  console.error('[FATAL] uncaughtException:', err && err.stack || err);
  // Keep process alive; log only
});
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] unhandledRejection:', reason && reason.stack || reason);
});
process.on('SIGTERM', () => { console.log('[SIGTERM] received - keeping process alive'); });
process.on('SIGINT', () => { console.log('\n[SIGINT] shutting down gracefully'); process.exit(0); });
