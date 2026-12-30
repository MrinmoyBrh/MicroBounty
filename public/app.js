const TERMINAL_STATES = new Set(['COMPLETED', 'FAILED', 'SYSTEM_ERROR']);
const STATUS_LABELS = {
  IDLE: 'Idle',
  QUEUING: 'Queuing',
  PENDING: 'Pending',
  RUNNING: 'Running',
  COMPLETED: 'Passed',
  FAILED: 'Failed',
  SYSTEM_ERROR: 'System error',
  ERROR: 'Failed'
};

const codeInput = document.getElementById('codeInput');
const testInput = document.getElementById('testInput');
const languageSelect = document.getElementById('languageSelect');
const runBtn = document.getElementById('runBtn');
const runBtnText = document.getElementById('runBtnText');
const runPixelCanvas = document.getElementById('runPixelCanvas');
const clearBtn = document.getElementById('clearBtn');
const resultPanel = document.getElementById('resultPanel');
const statusBadge = document.getElementById('statusBadge');
const execTime = document.getElementById('execTime');
const logSize = document.getElementById('logSize');
const copyIdBtn = document.getElementById('copyIdBtn');
const outputLogs = document.getElementById('outputLogs');
const alertBanner = document.getElementById('alertBanner');
const historyToggleBtn = document.getElementById('historyToggleBtn');
const historyDropdown = document.getElementById('historyDropdown');
const historyList = document.getElementById('historyList');
const refreshHistoryBtn = document.getElementById('refreshHistoryBtn');
const healthBadge = document.getElementById('healthBadge');
const healthText = document.getElementById('healthText');

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

let activeSubmissionId = null;
let pollTimer = null;
let resetBtnTimer = null;
let pixelRafId = null;
let isHistoryOpen = false;

function positionHistoryDropdown() {
  if (!isHistoryOpen) return;
  const rect = historyToggleBtn.getBoundingClientRect();
  const maxWidth = Math.min(440, window.innerWidth - 32);
  const top = Math.round(rect.bottom + 8);
  const rightFromViewport = Math.round(window.innerWidth - rect.right);
  const maxRight = Math.max(16, window.innerWidth - maxWidth - 16);
  const right = Math.max(16, Math.min(rightFromViewport, maxRight));

  historyDropdown.style.top = `${top}px`;
  historyDropdown.style.right = `${right}px`;
}

function openHistoryDropdown() {
  isHistoryOpen = true;
  historyToggleBtn.setAttribute('aria-expanded', 'true');
  historyDropdown.classList.remove('hidden');
  positionHistoryDropdown();
  fetchHistory();
}

function closeHistoryDropdown(restoreFocus = false) {
  if (!isHistoryOpen) return;
  isHistoryOpen = false;
  historyToggleBtn.setAttribute('aria-expanded', 'false');
  historyDropdown.classList.add('hidden');
  if (restoreFocus) {
    historyToggleBtn.focus();
  }
}

function toggleHistoryDropdown() {
  if (isHistoryOpen) {
    closeHistoryDropdown(true);
  } else {
    openHistoryDropdown();
  }
}

function prefersReducedMotion() {
  return reducedMotionQuery.matches;
}

function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

function showAlert(message) {
  alertBanner.textContent = message;
  alertBanner.classList.remove('hidden');
}

function clearAlert() {
  alertBanner.textContent = '';
  alertBanner.classList.add('hidden');
}

function clearPixelCanvas() {
  if (pixelRafId) {
    cancelAnimationFrame(pixelRafId);
    pixelRafId = null;
  }
  const ctx = runPixelCanvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, runPixelCanvas.width, runPixelCanvas.height);
  }
}

function clearRunFeedback() {
  if (resetBtnTimer) {
    clearTimeout(resetBtnTimer);
    resetBtnTimer = null;
  }
  clearPixelCanvas();
  runBtn.classList.remove('is-running', 'is-passed', 'fill-complete', 'is-failed', 'is-shaking');
  resultPanel.classList.remove('is-shaking');
}

function setIdleButton() {
  clearRunFeedback();
  runBtn.disabled = false;
  runBtnText.textContent = 'Run in Sandbox';
}

function setRunningButton() {
  clearRunFeedback();
  runBtn.disabled = true;
  runBtn.classList.add('is-running');
  runBtnText.textContent = 'Running…';
}

function playSuccessPixelFill() {
  clearRunFeedback();
  runBtn.disabled = false;
  runBtn.classList.add('is-passed');
  runBtnText.textContent = 'Passed';

  if (prefersReducedMotion()) {
    runBtn.classList.add('fill-complete');
    resetBtnTimer = setTimeout(setIdleButton, 1500);
    return;
  }

  const rect = runBtn.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  runPixelCanvas.width = Math.round(width * dpr);
  runPixelCanvas.height = Math.round(height * dpr);

  const ctx = runPixelCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const blockSize = 6;
  const cols = Math.ceil(width / blockSize);
  const rows = Math.ceil(height / blockSize);
  const cells = [];

  for (let col = 0; col < cols; col++) {
    const base = cols > 1 ? col / (cols - 1) : 0;
    for (let row = 0; row < rows; row++) {
      const jitter = (Math.random() - 0.5) * 0.24;
      const threshold = Math.max(0, Math.min(0.92, base * 0.78 + jitter));
      cells.push({
        x: col * blockSize,
        y: row * blockSize,
        threshold
      });
    }
  }

  const durationMs = 600;
  const stepMs = 36;
  const startTime = performance.now();
  const fillStyle = getComputedStyle(document.documentElement)
    .getPropertyValue('--pass-fill')
    .trim() || '#22C55E';

  function frame(now) {
    const rawElapsed = now - startTime;
    const steppedElapsed = Math.min(durationMs, Math.floor(rawElapsed / stepMs) * stepMs);
    const progress = rawElapsed >= durationMs ? 1 : steppedElapsed / durationMs;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = fillStyle;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (progress >= cell.threshold) {
        ctx.fillRect(cell.x, cell.y, blockSize, blockSize);
      }
    }

    if (rawElapsed < durationMs) {
      pixelRafId = requestAnimationFrame(frame);
    } else {
      pixelRafId = null;
      runBtn.classList.add('fill-complete');
      resetBtnTimer = setTimeout(setIdleButton, 1500);
    }
  }

  pixelRafId = requestAnimationFrame(frame);
}

function playFailureShake() {
  clearRunFeedback();
  runBtn.disabled = false;
  runBtn.classList.add('is-failed');
  runBtnText.textContent = 'Failed';

  if (!prefersReducedMotion()) {
    // Force reflow so repeat errors replay the single 400ms shake
    void runBtn.offsetWidth;
    void resultPanel.offsetWidth;
    runBtn.classList.add('is-shaking');
    resultPanel.classList.add('is-shaking');

    setTimeout(() => {
      runBtn.classList.remove('is-shaking');
      resultPanel.classList.remove('is-shaking');
    }, 420);
  }

  resetBtnTimer = setTimeout(setIdleButton, 1500);
}

function formatRelativeTime(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

function formatFailureReason(sub) {
  const logs = sub.outputLogs || '';
  if (logs.includes('Execution timed out')) {
    return logs;
  }
  if (logs) {
    return logs;
  }
  if (sub.status === 'SYSTEM_ERROR') {
    return 'Sandbox error: execution failed before producing logs.';
  }
  return 'Failed: container terminated without output (likely exceeded the 128 MB out-of-memory limit or exited with a non-zero status).';
}

function renderResult(sub) {
  activeSubmissionId = sub._id;
  statusBadge.textContent = statusLabel(sub.status);
  statusBadge.className = `status-badge ${sub.status}`;
  execTime.textContent = typeof sub.executionTimeMs === 'number' ? `${sub.executionTimeMs} ms` : '—';

  const logs = sub.outputLogs || '';
  const byteLen = new TextEncoder().encode(logs).length;
  logSize.textContent = logs ? `${byteLen} B` : '0 B';

  copyIdBtn.textContent = sub._id;
  copyIdBtn.classList.remove('hidden');

  outputLogs.classList.remove('empty', 'is-error');

  if (sub.status === 'PENDING' || sub.status === 'RUNNING') {
    outputLogs.textContent = logs || 'Executing inside isolated Docker sandbox…';
    outputLogs.classList.add('empty');
  } else if (sub.status === 'FAILED' || sub.status === 'SYSTEM_ERROR') {
    outputLogs.textContent = formatFailureReason(sub);
    outputLogs.classList.add('is-error');
  } else if (logs) {
    outputLogs.textContent = logs;
  } else {
    outputLogs.textContent = '(No output)';
    outputLogs.classList.add('empty');
  }
}

function highlightActiveHistory() {
  const items = historyList.querySelectorAll('.history-item');
  for (const item of items) {
    item.classList.toggle('active', item.dataset.id === activeSubmissionId);
  }
}

async function fetchHealth() {
  try {
    const res = await fetch('/health');
    if (!res.ok) throw new Error('Unhealthy');
    if (healthBadge && healthText) {
      healthBadge.className = 'health-badge online';
      healthText.textContent = 'API online';
    }
  } catch {
    if (healthBadge && healthText) {
      healthBadge.className = 'health-badge offline';
      healthText.textContent = 'API offline';
    }
  }
}

async function fetchHistory() {
  try {
    const res = await fetch('/api/submissions?limit=20');
    if (!res.ok) throw new Error('Failed to load history');
    const items = await res.json();

    historyList.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = 'No submissions yet.';
      historyList.appendChild(empty);
      return;
    }

    for (const sub of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.id = sub._id;
      btn.className = 'history-item' + (sub._id === activeSubmissionId ? ' active' : '');

      const topRow = document.createElement('div');
      topRow.className = 'history-row';

      const badge = document.createElement('span');
      badge.className = `status-badge ${sub.status}`;
      badge.textContent = statusLabel(sub.status);

      const meta = document.createElement('span');
      meta.className = 'history-meta';
      meta.textContent = typeof sub.executionTimeMs === 'number'
        ? `${sub.executionTimeMs}ms · ${formatRelativeTime(sub.createdAt)}`
        : formatRelativeTime(sub.createdAt);

      topRow.appendChild(badge);
      topRow.appendChild(meta);

      const snippet = document.createElement('div');
      snippet.className = 'history-code';
      snippet.textContent = (sub.code || '').replace(/\s+/g, ' ').trim().slice(0, 64) || '(empty)';

      btn.appendChild(topRow);
      btn.appendChild(snippet);

      // Opening an old run must NOT replay pass/fail animations
      btn.addEventListener('click', () => {
        stopPolling();
        setIdleButton();
        codeInput.value = sub.code || '';
        testInput.value = sub.testScript || '';
        clearAlert();
        renderResult(sub);
        highlightActiveHistory();
        closeHistoryDropdown(true);
      });

      historyList.appendChild(btn);
    }
  } catch {
    historyList.innerHTML = '<div class="history-empty">Could not load submissions.</div>';
  }
}

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function showInlineError(reason) {
  statusBadge.textContent = 'Failed';
  statusBadge.className = 'status-badge FAILED';
  execTime.textContent = '—';
  logSize.textContent = '0 B';
  copyIdBtn.classList.add('hidden');
  outputLogs.textContent = reason;
  outputLogs.classList.remove('empty');
  outputLogs.classList.add('is-error');
  showAlert(reason);
  playFailureShake();
}

async function pollSubmission(id) {
  try {
    const res = await fetch(`/api/submissions/${id}`);
    if (!res.ok) {
      throw new Error(`Could not fetch submission status (HTTP ${res.status}).`);
    }
    const sub = await res.json();
    renderResult(sub);

    if (TERMINAL_STATES.has(sub.status)) {
      stopPolling();
      if (sub.status === 'COMPLETED') {
        playSuccessPixelFill();
      } else {
        playFailureShake();
      }
      await fetchHistory();
      return;
    }

    pollTimer = setTimeout(() => pollSubmission(id), 350);
  } catch (err) {
    stopPolling();
    showInlineError(`Error polling submission: ${err.message}`);
  }
}

async function submitCode() {
  clearAlert();
  stopPolling();

  const code = codeInput.value.trim();
  const testScript = testInput.value.trim();

  if (!code || !testScript) {
    showInlineError('Both submission code and test script are required.');
    return;
  }

  setRunningButton();
  statusBadge.textContent = 'Queuing';
  statusBadge.className = 'status-badge PENDING';
  execTime.textContent = '—';
  logSize.textContent = '—';
  outputLogs.textContent = 'Submitting job to BullMQ queue…';
  outputLogs.classList.add('empty');
  outputLogs.classList.remove('is-error');

  try {
    const res = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: languageSelect.value,
        code,
        testScript
      })
    });

    let data = {};
    try {
      data = await res.json();
    } catch {
      // Non-JSON error body
    }

    if (!res.ok) {
      const reason = data.message || data.error || `Request failed (HTTP ${res.status}).`;
      showInlineError(reason);
      return;
    }

    activeSubmissionId = data.submissionId;
    copyIdBtn.textContent = data.submissionId;
    copyIdBtn.classList.remove('hidden');
    await pollSubmission(data.submissionId);
  } catch (err) {
    showInlineError(`Network error: ${err.message}`);
  }
}

function enableTabIndent(textarea) {
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + '  ' + textarea.value.slice(end);
      textarea.selectionStart = textarea.selectionEnd = start + 2;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!runBtn.disabled) submitCode();
    }
  });
}

runBtn.addEventListener('click', submitCode);

clearBtn.addEventListener('click', () => {
  codeInput.value = '';
  testInput.value = '';
  clearAlert();
  codeInput.focus();
});

copyIdBtn.addEventListener('click', async () => {
  if (!activeSubmissionId) return;
  try {
    await navigator.clipboard.writeText(activeSubmissionId);
    const prev = copyIdBtn.textContent;
    copyIdBtn.textContent = 'Copied';
    setTimeout(() => { copyIdBtn.textContent = prev; }, 1200);
  } catch {
    // Ignore clipboard permission errors
  }
});

refreshHistoryBtn.addEventListener('click', fetchHistory);

historyToggleBtn.addEventListener('click', toggleHistoryDropdown);

document.addEventListener('click', (e) => {
  if (!isHistoryOpen) return;
  const target = e.target;
  if (!historyDropdown.contains(target) && !historyToggleBtn.contains(target)) {
    const hadFocusInside = historyDropdown.contains(document.activeElement);
    closeHistoryDropdown(hadFocusInside);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isHistoryOpen) {
    e.preventDefault();
    closeHistoryDropdown(true);
  }
});

window.addEventListener('resize', positionHistoryDropdown);
window.addEventListener('scroll', positionHistoryDropdown, { passive: true });

enableTabIndent(codeInput);
enableTabIndent(testInput);

// Load initial status and history
fetchHealth();
fetchHistory();
setInterval(fetchHealth, 15000);
