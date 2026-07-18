




function getFileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const map = {
    html: 'fa-html5', htm: 'fa-html5', css: 'fa-css3-alt', js: 'fa-js',
    json: 'fa-code', py: 'fa-python', php: 'fa-php', md: 'fa-markdown',
    txt: 'fa-file-alt', png: 'fa-file-image', jpg: 'fa-file-image',
    svg: 'fa-file-code', sql: 'fa-database', bat: 'fa-terminal',
    sh: 'fa-terminal', exe: 'fa-cog', dll: 'fa-cog',
  };
  return map[ext] || 'fa-file-code';
}


function getLanguage(name) {
  const ext = name.split('.').pop().toLowerCase();
  const map = {
    html: 'html', htm: 'html', css: 'css', js: 'javascript',
    json: 'json', py: 'python', php: 'php', md: 'markdown',
    txt: 'text', sql: 'sql', bat: 'batch', sh: 'bash',
  };
  return map[ext] || 'text';
}




function initResizeHandles() {
  const chatEditor = document.getElementById('resizeChatEditor');
  const chatPanel = document.querySelector('.pro-chat-panel');
  const editorPreview = document.getElementById('resizeEditorPreview');
  const editorPane = document.querySelector('.pro-editor-pane');
  const previewTerminal = document.getElementById('resizePreviewTerminal');
  const terminal = document.getElementById('proTerminal');

  if (chatEditor && chatPanel) {
    initResize(chatEditor, 'horizontal', (delta) => {
      const newWidth = Math.max(200, Math.min(600, chatPanel.offsetWidth - delta));
      chatPanel.style.width = newWidth + 'px';
      chatPanel.style.flexShrink = '0';
    });
  }

  if (editorPreview && editorPane) {
    initResize(editorPreview, 'horizontal', (delta) => {
      const newWidth = Math.max(200, editorPane.offsetWidth - delta);
      editorPane.style.flex = 'none';
      editorPane.style.width = newWidth + 'px';
    });
  }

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




function showFullCodeModal(name, content, lang) {
  const overlay = document.createElement('div');
  overlay.className = 'code-modal-overlay';
  const lineCount = content.split('\n').length;
  const lineNums = Array.from({ length: lineCount }, (_, i) => `<span>${i + 1}</span>`).join('');
  
  overlay.innerHTML = `
    <div class="code-modal">
      <div class="code-modal-header">
        <span><i class="fas fa-file-code"></i> ${esc(name)} (${lineCount} lines)</span>
        <div class="code-modal-actions">
          <button class="code-modal-copy"><i class="fas fa-copy"></i> Copy</button>
          <button class="code-modal-download"><i class="fas fa-download"></i> Download</button>
          <button class="code-modal-close"><i class="fas fa-times"></i></button>
        </div>
      </div>
      <div class="code-modal-body">
        <div class="code-line-numbers">${lineNums}</div>
        <pre class="code-modal-pre"><code class="language-${lang}">${esc(content)}</code></pre>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  
  overlay.querySelector('.code-modal-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  
  overlay.querySelector('.code-modal-copy').addEventListener('click', () => {
    navigator.clipboard.writeText(content);
    const btn = overlay.querySelector('.code-modal-copy');
    btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
    setTimeout(() => { btn.innerHTML = '<i class="fas fa-copy"></i> Copy'; }, 2000);
  });

  overlay.querySelector('.code-modal-download').addEventListener('click', () => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  });
}




async function downloadProjectZip() {
  try {
    const response = await fetch('/api/download-zip');
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'fahad-project.zip'; a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    console.error('ZIP download error:', e);
  }
}




async function createNewProject() {
  const name = prompt('New project name:');
  if (!name) return;

  try {
    const r = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name }),
    });
    const d = await r.json();
    if (d.success) {
      
      if (typeof loadFiles === 'function') {
        loadFiles(d.project.dir);
      }
      addTerminalLine(`✓ New project: ${name} (${d.project.dir})`, 'success');
    }
  } catch (e) {
    addTerminalLine('Error: ' + e.message, 'error');
  }
}




function esc(t) {
  const d = document.createElement('div');
  d.textContent = t == null ? '' : String(t);
  return d.innerHTML;
}

function diffLines(oldStr, newStr) {
  const oldLines = (oldStr || '').split(/\r?\n/);
  const newLines = (newStr || '').split(/\r?\n/);

  let prefixCount = 0;
  while (prefixCount < oldLines.length && prefixCount < newLines.length && oldLines[prefixCount] === newLines[prefixCount]) {
    prefixCount++;
  }

  let suffixCount = 0;
  while (suffixCount < oldLines.length - prefixCount && suffixCount < newLines.length - prefixCount && 
         oldLines[oldLines.length - 1 - suffixCount] === newLines[newLines.length - 1 - suffixCount]) {
    suffixCount++;
  }

  const oldMid = oldLines.slice(prefixCount, oldLines.length - suffixCount);
  const newMid = newLines.slice(prefixCount, newLines.length - suffixCount);

  const m = oldMid.length;
  const n = newMid.length;
  
  const L = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldMid[i - 1] === newMid[j - 1]) {
        L[i][j] = L[i - 1][j - 1] + 1;
      } else {
        L[i][j] = Math.max(L[i - 1][j], L[i][j - 1]);
      }
    }
  }

  let i = m, j = n;
  const diff = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldMid[i - 1] === newMid[j - 1]) {
      diff.unshift({ type: 'unchanged', line: oldMid[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || L[i][j - 1] >= L[i - 1][j])) {
      diff.unshift({ type: 'added', line: newMid[j - 1] });
      j--;
    } else {
      diff.unshift({ type: 'deleted', line: oldMid[i - 1] });
      i--;
    }
  }

  const prefixLines = oldLines.slice(0, prefixCount).map(line => ({ type: 'unchanged', line }));
  const suffixLines = oldLines.slice(oldLines.length - suffixCount).map(line => ({ type: 'unchanged', line }));

  return [...prefixLines, ...diff, ...suffixLines];
}

function renderDiffHtml(oldStr, newStr) {
  const diff = diffLines(oldStr, newStr);
  let html = '<div class="diff-view font-code text-xs bg-surface-container-lowest border border-outline-variant/30 rounded-lg overflow-hidden">';
  
  let i = 0;
  while (i < diff.length) {
    if (diff[i].type === 'unchanged') {
      let start = i;
      while (i < diff.length && diff[i].type === 'unchanged') {
        i++;
      }
      let count = i - start;
      
      if (count > 10) {
        for (let k = start; k < start + 4; k++) {
          html += renderDiffLine(diff[k], k + 1);
        }
        const collapsedCount = count - 8;
        const bannerId = 'collapsed_' + Math.random().toString(36).substring(2, 9);
        html += `
          <div class="diff-collapsed-banner py-2 px-4 bg-surface-container-high/50 text-outline hover:text-primary-fixed cursor-pointer text-center select-none border-y border-outline-variant/10 flex items-center justify-center gap-2" onclick="expandCollapsedDiff('${bannerId}')" id="${bannerId}">
            <i class="fas fa-arrows-alt-v text-[10px]"></i>
            <span>Expand ${collapsedCount} unchanged lines</span>
            <div class="hidden-lines hidden" style="display:none;">${diff.slice(start + 4, start + 4 + collapsedCount).map((d, idx) => renderDiffLine(d, start + 4 + idx + 1)).join('')}</div>
          </div>
        `;
        for (let k = i - 4; k < i; k++) {
          html += renderDiffLine(diff[k], k + 1);
        }
      } else {
        for (let k = start; k < i; k++) {
          html += renderDiffLine(diff[k], k + 1);
        }
      }
    } else {
      html += renderDiffLine(diff[i], i + 1);
      i++;
    }
  }
  
  html += '</div>';
  return html;
}

function renderDiffLine(item, lineNum) {
  let bgClass = 'bg-transparent text-on-surface-variant';
  let marker = ' ';
  let colorClass = 'text-on-surface-variant';
  if (item.type === 'added') {
    bgClass = 'bg-success/15 border-l-4 border-success';
    marker = '+';
    colorClass = 'text-success font-semibold';
  } else if (item.type === 'deleted') {
    bgClass = 'bg-error/15 border-l-4 border-error';
    marker = '-';
    colorClass = 'text-error font-semibold';
  }
  
  return `
    <div class="diff-line flex items-stretch leading-relaxed ${bgClass}">
      <div class="diff-line-num w-12 text-right pr-3 text-outline/40 select-none border-r border-outline-variant/10 font-mono py-0.5">${lineNum}</div>
      <div class="diff-line-marker w-6 text-center select-none font-mono py-0.5 ${colorClass}">${marker}</div>
      <div class="diff-line-content flex-1 pl-3 whitespace-pre font-mono py-0.5 overflow-x-auto ${colorClass}">${esc(item.line)}</div>
    </div>
  `;
}

window.expandCollapsedDiff = function(bannerId) {
  const banner = document.getElementById(bannerId);
  if (!banner) return;
  const hiddenLinesDiv = banner.querySelector('.hidden-lines');
  if (!hiddenLinesDiv) return;
  const linesHtml = hiddenLinesDiv.innerHTML;
  
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = linesHtml;
  
  while (tempDiv.firstChild) {
    banner.parentNode.insertBefore(tempDiv.firstChild, banner);
  }
  banner.remove();
};

