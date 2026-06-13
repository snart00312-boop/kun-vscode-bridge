const DEFAULT_EVENT_LIMIT = 80

function classifyError(error) {
  const message = toMessage(error)
  const status = httpStatus(message)
  const code = error && typeof error === 'object' ? String(error.code || '') : ''
  const lower = message.toLowerCase()
  const source = error && typeof error === 'object' ? String(error.source || '') : ''

  if (source === 'sse' || lower.includes('kun sse failed')) {
    return classified('sse', 'warning', message, 'Kun event stream disconnected. It should reconnect automatically.', status, code)
  }
  if (status === 401 || status === 403) {
    return classified('auth', 'error', message, 'Check kunBridge.runtimeToken or Kun local runtime auth settings.', status, code)
  }
  if (status === 404) {
    return classified('api', 'error', message, 'The Kun runtime API shape may not match this extension version.', status, code)
  }
  if (status === 429) {
    return classified('quota', 'warning', message, 'The runtime is rate limited or out of quota.', status, code)
  }
  if (status >= 500) {
    return classified('runtime', 'error', message, 'Kun accepted the request but failed internally. Check the DeepSeek GUI runtime log.', status, code)
  }
  if (status >= 400) {
    return classified('http', 'error', message, 'Kun returned an HTTP error for this request.', status, code)
  }
  if (/(econnrefused|enotfound|etimedout|econnreset|fetch failed|failed to fetch|networkerror)/i.test(message + ' ' + code)) {
    return classified('network', 'error', message, 'Kun is unreachable. Confirm DeepSeek GUI is running and kunBridge.baseUrl is correct.', status, code)
  }
  if (/(workspace|folder|path|outside|escapes)/i.test(message)) {
    return classified('workspace', 'warning', message, 'Check the active VS Code folder and kunBridge.workspacePath.', status, code)
  }
  if (/(eacces|eperm|permission|denied)/i.test(message + ' ' + code)) {
    return classified('permission', 'error', message, 'VS Code or Kun does not have permission for the requested operation.', status, code)
  }
  return classified('unknown', 'error', message || 'Unknown error', 'No known category matched this error.', status, code)
}

function toMessage(error) {
  if (typeof error === 'string') return error
  if (error && typeof error.message === 'string') return error.message
  try { return JSON.stringify(error) } catch { return String(error) }
}

function httpStatus(message) {
  const match = String(message || '').match(/HTTP\s+(\d{3})/i)
  return match ? Number(match[1]) : undefined
}

function classified(category, severity, message, hint, status, code) {
  return {
    category,
    severity,
    message: String(message || ''),
    hint,
    ...(Number.isFinite(status) ? { status } : {}),
    ...(code ? { code } : {})
  }
}

function makeDiagnosticEvent(input, seq) {
  const now = new Date().toISOString()
  const base = input || {}
  const classification = base.error ? classifyError(base.error) : undefined
  return {
    id: String(seq || Date.now()),
    ts: base.ts || now,
    level: base.level || classification?.severity || 'info',
    source: base.source || 'extension',
    action: base.action || 'event',
    category: base.category || classification?.category || 'state',
    message: base.message || classification?.message || '',
    hint: base.hint || classification?.hint || '',
    detail: sanitizeDetail(base.detail)
  }
}

function appendEvent(events, event, limit = DEFAULT_EVENT_LIMIT) {
  const next = [event, ...events]
  return next.slice(0, Math.max(1, limit))
}

function sanitizeDetail(value) {
  if (!value || typeof value !== 'object') return value
  const out = Array.isArray(value) ? [] : {}
  for (const key of Object.keys(value)) {
    if (/token|authorization|password|secret/i.test(key)) {
      out[key] = '[redacted]'
    } else {
      out[key] = sanitizeDetail(value[key])
    }
  }
  return out
}

function summarizeDiagnostics(snapshot) {
  const runtime = snapshot.runtime || {}
  const sse = snapshot.sse || {}
  const last = (snapshot.events || [])[0]
  if (!runtime.connected) return { status: 'offline', label: 'Runtime offline', tone: 'error' }
  if (last && last.level === 'error') return { status: 'degraded', label: 'Recent error', tone: 'warning' }
  if (sse.state === 'reconnecting') return { status: 'degraded', label: 'SSE reconnecting', tone: 'warning' }
  return { status: 'healthy', label: 'Ready', tone: 'ok' }
}

module.exports = {
  DEFAULT_EVENT_LIMIT,
  appendEvent,
  classifyError,
  makeDiagnosticEvent,
  summarizeDiagnostics
}
