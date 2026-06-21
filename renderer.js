// ===== 状态 =====
const DEFAULT_SETTINGS = {
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  longInterval: 4,
  autoStart: false,
  soundOn: true,
  notifyOn: true,
  volume: 70
};

let settings = loadSettings();
let mode = 'focus';            // focus | short | long
let totalSeconds = settings.focusMin * 60;
let remaining = totalSeconds;
let running = false;
let ticker = null;
let completedFocus = 0;        // 本轮已完成的专注个数（用于长休息间隔）
let selectedTaskId = null;

const RING_LEN = 2 * Math.PI * 110; // 691.15

// ===== DOM =====
const $ = (id) => document.getElementById(id);
const timeEl = $('time');
const roundLabel = $('roundLabel');
const ringFg = document.querySelector('.ring-fg');
const startBtn = $('startBtn');
const currentTaskEl = $('currentTask');

const accentColors = {
  focus: '#f38ba8',
  short: '#a6e3a1',
  long: '#89b4fa'
};

// ===== 初始化 =====
function init() {
  ringFg.style.strokeDasharray = RING_LEN;
  applySettingsToUI();
  bindEvents();
  setMode('focus', true);
  renderTasks();
  renderStats();
  updateDisplay();
}

// ===== 设置持久化 =====
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('pomo_settings'));
    return { ...DEFAULT_SETTINGS, ...(s || {}) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings() { localStorage.setItem('pomo_settings', JSON.stringify(settings)); }

function applySettingsToUI() {
  $('focusMin').value = settings.focusMin;
  $('shortMin').value = settings.shortMin;
  $('longMin').value = settings.longMin;
  $('longInterval').value = settings.longInterval;
  $('autoStart').checked = settings.autoStart;
  $('soundOn').checked = settings.soundOn;
  $('notifyOn').checked = settings.notifyOn;
  $('volume').value = settings.volume;
}

// ===== 模式 =====
function modeDuration(m) {
  if (m === 'focus') return settings.focusMin * 60;
  if (m === 'short') return settings.shortMin * 60;
  return settings.longMin * 60;
}

function setMode(m, silent) {
  mode = m;
  stop();
  totalSeconds = modeDuration(m);
  remaining = totalSeconds;
  document.querySelectorAll('.mode-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.mode === m));
  const color = accentColors[m];
  document.documentElement.style.setProperty('--accent', color);
  ringFg.style.stroke = color;
  updateRoundLabel();
  updateDisplay();
}

function updateRoundLabel() {
  if (mode === 'focus') {
    roundLabel.textContent = `第 ${completedFocus + 1} 个番茄`;
  } else if (mode === 'short') {
    roundLabel.textContent = '短休息';
  } else {
    roundLabel.textContent = '长休息';
  }
}

// ===== 计时 =====
function start() {
  if (running) return;
  running = true;
  startBtn.textContent = '暂停';
  ticker = setInterval(tick, 1000);
}

function pause() {
  running = false;
  startBtn.textContent = '继续';
  clearInterval(ticker);
}

function stop() {
  running = false;
  startBtn.textContent = '开始';
  clearInterval(ticker);
  window.api.setProgress(-1);
}

function toggle() { running ? pause() : start(); }

function reset() {
  stop();
  remaining = totalSeconds;
  updateDisplay();
}

function tick() {
  remaining--;
  if (remaining <= 0) {
    remaining = 0;
    updateDisplay();
    onComplete();
    return;
  }
  updateDisplay();
}

function updateDisplay() {
  const min = String(Math.floor(remaining / 60)).padStart(2, '0');
  const sec = String(remaining % 60).padStart(2, '0');
  timeEl.textContent = `${min}:${sec}`;
  document.title = `${min}:${sec} · 番茄钟`;

  const progress = totalSeconds > 0 ? (totalSeconds - remaining) / totalSeconds : 0;
  ringFg.style.strokeDashoffset = RING_LEN * (1 - progress);
  if (running) window.api.setProgress(progress);
}

// ===== 阶段结束 =====
function onComplete() {
  stop();
  playSound();
  window.api.flashWindow();

  if (mode === 'focus') {
    completedFocus++;
    recordPomodoro();
    if (selectedTaskId) incrementTaskPomo(selectedTaskId);
    notify('专注完成 🍅', '休息一下吧！');
    // 决定下一个休息类型
    const next = (completedFocus % settings.longInterval === 0) ? 'long' : 'short';
    setMode(next, true);
  } else {
    notify('休息结束', '开始下一个番茄吧！');
    setMode('focus', true);
  }

  if (settings.autoStart) start();
}

// ===== 提示音（Web Audio 合成，无需音频文件）=====
let audioCtx = null;
function playSound() {
  if (!settings.soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const vol = settings.volume / 100;
    const notes = [880, 1108, 1318]; // 三声上扬提示
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = audioCtx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(vol * 0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  } catch (e) { console.warn('播放提示音失败', e); }
}

function notify(title, body) {
  if (settings.notifyOn) window.api.notify(title, body);
}

// ===== 任务 =====
function loadTasks() {
  try { return JSON.parse(localStorage.getItem('pomo_tasks')) || []; }
  catch { return []; }
}
function saveTasks(tasks) { localStorage.setItem('pomo_tasks', JSON.stringify(tasks)); }

function addTask(name) {
  name = name.trim();
  if (!name) return;
  const tasks = loadTasks();
  tasks.push({ id: Date.now().toString(), name, pomos: 0, done: false });
  saveTasks(tasks);
  renderTasks();
}

function incrementTaskPomo(id) {
  const tasks = loadTasks();
  const t = tasks.find(x => x.id === id);
  if (t) { t.pomos++; saveTasks(tasks); renderTasks(); }
}

function renderTasks() {
  const tasks = loadTasks();
  const list = $('taskList');
  list.innerHTML = '';
  if (tasks.length === 0) {
    list.innerHTML = '<div class="empty-hint">还没有任务，添加一个开始专注吧</div>';
    updateCurrentTask();
    return;
  }
  tasks.forEach(t => {
    const li = document.createElement('li');
    li.className = 'task-item' + (t.done ? ' done' : '') + (t.id === selectedTaskId ? ' selected' : '');
    li.innerHTML = `
      <div class="task-check">${t.done ? '✓' : ''}</div>
      <div class="task-name">${escapeHtml(t.name)}</div>
      <div class="task-pomos">🍅 ${t.pomos}</div>
      <button class="task-del">✕</button>`;
    // 选中任务
    li.querySelector('.task-name').onclick = () => {
      selectedTaskId = (selectedTaskId === t.id) ? null : t.id;
      renderTasks();
    };
    // 完成切换
    li.querySelector('.task-check').onclick = (e) => {
      e.stopPropagation();
      toggleTaskDone(t.id);
    };
    // 删除
    li.querySelector('.task-del').onclick = (e) => {
      e.stopPropagation();
      deleteTask(t.id);
    };
    list.appendChild(li);
  });
  updateCurrentTask();
}

function toggleTaskDone(id) {
  const tasks = loadTasks();
  const t = tasks.find(x => x.id === id);
  if (t) { t.done = !t.done; saveTasks(tasks); renderTasks(); }
}

function deleteTask(id) {
  let tasks = loadTasks();
  tasks = tasks.filter(x => x.id !== id);
  saveTasks(tasks);
  if (selectedTaskId === id) selectedTaskId = null;
  renderTasks();
}

function updateCurrentTask() {
  const tasks = loadTasks();
  const t = tasks.find(x => x.id === selectedTaskId);
  if (t) {
    currentTaskEl.textContent = '正在进行：' + t.name;
    currentTaskEl.classList.add('has-task');
  } else {
    currentTaskEl.textContent = '未选择任务';
    currentTaskEl.classList.remove('has-task');
  }
}

// ===== 统计 =====
function loadStats() {
  try { return JSON.parse(localStorage.getItem('pomo_stats')) || { days: {}, total: 0 }; }
  catch { return { days: {}, total: 0 }; }
}
function saveStats(s) { localStorage.setItem('pomo_stats', JSON.stringify(s)); }

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function recordPomodoro() {
  const s = loadStats();
  const key = todayKey();
  if (!s.days[key]) s.days[key] = { count: 0, minutes: 0 };
  s.days[key].count++;
  s.days[key].minutes += settings.focusMin;
  s.total++;
  saveStats(s);
  renderStats();
}

function renderStats() {
  const s = loadStats();
  const key = todayKey();
  const today = s.days[key] || { count: 0, minutes: 0 };
  $('todayCount').textContent = today.count;
  $('todayMinutes').textContent = today.minutes;
  $('totalCount').textContent = s.total;

  // 最近 7 天柱状图
  const bars = $('weeklyBars');
  bars.innerHTML = '';
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    days.push({ label: '日一二三四五六'[d.getDay()], count: (s.days[k]?.count) || 0 });
  }
  const max = Math.max(1, ...days.map(d => d.count));
  days.forEach(d => {
    const col = document.createElement('div');
    col.className = 'bar-col';
    const h = d.count > 0 ? Math.max(6, (d.count / max) * 80) : 3;
    col.innerHTML = `
      <div class="bar-val">${d.count || ''}</div>
      <div class="bar" style="height:${h}px"></div>
      <div class="bar-label">${d.label}</div>`;
    bars.appendChild(col);
  });
}

// ===== 工具 =====
function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

// ===== 事件绑定 =====
function bindEvents() {
  startBtn.onclick = toggle;
  $('resetBtn').onclick = reset;
  $('skipBtn').onclick = () => onComplete();

  document.querySelectorAll('.mode-btn').forEach(b => {
    b.onclick = () => setMode(b.dataset.mode);
  });

  // 标签页切换
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.tab-btn').forEach(x => x.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      $(b.dataset.tab + '-panel').classList.add('active');
      if (b.dataset.tab === 'stats') renderStats();
    };
  });

  // 任务输入
  $('addTaskBtn').onclick = () => { addTask($('taskInput').value); $('taskInput').value = ''; };
  $('taskInput').onkeydown = (e) => {
    if (e.key === 'Enter') { addTask($('taskInput').value); $('taskInput').value = ''; }
  };

  // 设置变更
  const numFields = ['focusMin','shortMin','longMin','longInterval'];
  numFields.forEach(id => {
    $(id).onchange = () => {
      let v = parseInt($(id).value) || DEFAULT_SETTINGS[id];
      v = Math.max(1, v);
      settings[id] = v;
      $(id).value = v;
      saveSettings();
      // 若改的是当前未运行模式时长，立即刷新
      if (!running) { totalSeconds = modeDuration(mode); remaining = totalSeconds; updateDisplay(); updateRoundLabel(); }
    };
  });
  $('autoStart').onchange = () => { settings.autoStart = $('autoStart').checked; saveSettings(); };
  $('soundOn').onchange = () => { settings.soundOn = $('soundOn').checked; saveSettings(); };
  $('notifyOn').onchange = () => { settings.notifyOn = $('notifyOn').checked; saveSettings(); };
  $('volume').onchange = () => { settings.volume = parseInt($('volume').value); saveSettings(); };

  $('clearStatsBtn').onclick = () => {
    if (confirm('确定清空所有统计数据吗？')) {
      saveStats({ days: {}, total: 0 });
      completedFocus = 0;
      renderStats();
      updateRoundLabel();
    }
  };

  // 空格键开始/暂停
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT') {
      e.preventDefault();
      toggle();
    }
  });
}

init();
