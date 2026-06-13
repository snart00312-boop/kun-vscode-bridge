/**
 * media/js/utils.js – shared utilities, i18n, state helpers.
 * Loaded first; exposes globals used by all other frontend modules.
 */

// ---- i18n ----

function t(key) {
  var labels = {
    tasks: '\u4efb\u52a1',
    refresh: '\u5237\u65b0',
    settings: '\u8bbe\u7f6e',
    diagnostics: '\u8bca\u65ad',
    status: '\u72b6\u6001',
    runtime: '\u8fd0\u884c\u65f6',
    workspace: '\u5de5\u4f5c\u533a',
    recentEvents: '\u6700\u8fd1\u4e8b\u4ef6',
    healthy: '\u6b63\u5e38',
    degraded: '\u5f02\u5e38',
    newTask: '\u65b0\u5efa\u4efb\u52a1',
    back: '\u8fd4\u56de',
    offline: '\u79bb\u7ebf',
    connected: '\u5df2\u8fde\u63a5',
    connecting: '\u8fde\u63a5\u4e2d',
    reconnecting: '\u91cd\u8fde\u4e2d',
    noTasks: '\u8fd8\u6ca1\u6709\u4efb\u52a1',
    viewAll: '\u67e5\u770b\u5168\u90e8',
    collapse: '\u6536\u8d77',
    itemUnit: '\u4e2a',
    workProcess: '\u5de5\u4f5c\u8fc7\u7a0b',
    stepUnit: '\u6b65',
    running: '\u8fd0\u884c\u4e2d',
    stop: '\u505c\u6b62',
    send: '\u53d1\u9001',
    copy: '\u590d\u5236',
    remove: '\u79fb\u9664',
    placeholder: '\u786e\u8ba4\u8f93\u5165',
    add: '\u6dfb\u52a0',
    addImages: '\u6dfb\u52a0\u7167\u7247\u548c\u6587\u4ef6',
    includeIde: '\u5305\u542b IDE \u80cc\u666f\u4fe1\u606f',
    planMode: '\u8ba1\u5212\u6a21\u5f0f',
    goalMode: '\u8ffd\u6c42\u76ee\u6807',
    clearGoal: '\u6e05\u9664\u76ee\u6807',
    model: '\u6a21\u578b',
    reasoning: '\u63a8\u7406',
    low: '\u4f4e',
    medium: '\u4e2d',
    high: '\u9ad8',
    max: '\u8d85\u9ad8',
    image: '\u56fe\u7247',
    file: '\u6587\u4ef6',
    ref: '\u5f15\u7528',
    justNow: '\u521a\u521a',
    minuteShort: '\u5206',
    hourShort: '\u5c0f\u65f6',
    dayShort: '\u5929',
    weekShort: '\u5468'
  }
  return labels[key] || key
}

// ---- escape ----

function escapeHtml(value) {
  return String(value != null ? value : '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function escapeAttr(value) {
  return escapeHtml(value)
}

// ---- formatting ----

function shortPath(value) {
  if (!value) return ''
  var normalized = String(value).replace(/\\/g, '/')
  var parts = normalized.split('/').filter(Boolean)
  return parts.slice(-2).join('/') || normalized
}

function shortText(value, maxLength) {
  var text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? text.slice(0, maxLength - 1) + '\u2026' : text
}

function relativeTime(value) {
  var time = Date.parse(value || '')
  if (!isFinite(time)) return ''
  var seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return t('justNow')
  var minutes = Math.floor(seconds / 60)
  if (minutes < 60) return minutes + ' ' + t('minuteShort')
  var hours = Math.floor(minutes / 60)
  if (hours < 48) return hours + ' ' + t('hourShort')
  var days = Math.floor(hours / 24)
  if (days < 14) return days + ' ' + t('dayShort')
  var weeks = Math.floor(days / 7)
  return weeks + ' ' + t('weekShort')
}

function formatNumber(value) {
  return Math.max(0, Math.floor(Number(value) || 0)).toLocaleString('en-US')
}

function formatDuration(seconds) {
  var total = Math.max(0, Math.floor(Number(seconds) || 0))
  var minutes = Math.floor(total / 60)
  if (minutes < 1) return total + 's'
  var hours = Math.floor(minutes / 60)
  if (hours < 1) return minutes + 'm'
  return hours + 'h ' + (minutes % 60) + 'm'
}

function modelLabel() {
  var model = state.config.model || 'deepseek-v4-pro'
  if (model === 'deepseek-v4-pro') return 'deepseek-v4-pro'
  if (model === 'deepseek-v4-flash') return 'deepseek-v4-flash'
  if (model === 'deepseek-reasoner') return 'deepseek-reasoner'
  if (model === 'deepseek-chat') return 'deepseek-chat'
  return model
}

// ---- message posting to extension host ----

function post(type, payload) {
  if (payload === undefined) payload = {}
  vscode.postMessage(Object.assign({ type: type }, payload))
}

// ---- misc ----

function stringify(value) {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value, null, 2) } catch (e) { return String(value) }
}

function sendOptions() {
  return {
    includeIdeContext: state.includeIdeContext,
    planMode: state.planMode,
    goalObjective: state.goalObjective
  }
}

function pendingFileIds() {
  return state.pendingFiles.map(function (file) { return file.id })
}

function scrollToBottom() {
  var messages = app.querySelector('.conversation-detail') || app.querySelector('.messages') || app.querySelector('.message-preview')
  if (messages) messages.scrollTop = messages.scrollHeight
}
