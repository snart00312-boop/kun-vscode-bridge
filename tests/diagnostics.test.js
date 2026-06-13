const test = require('node:test')
const assert = require('node:assert/strict')

const diagnostics = require('../lib/diagnostics')

test('classifyError - network failures', () => {
  const result = diagnostics.classifyError(new Error('fetch failed: ECONNREFUSED 127.0.0.1:8899'))
  assert.equal(result.category, 'network')
  assert.equal(result.severity, 'error')
  assert.match(result.hint, /DeepSeek GUI/)
})

test('classifyError - auth status', () => {
  const result = diagnostics.classifyError(new Error('Kun request failed: HTTP 401 - unauthorized'))
  assert.equal(result.category, 'auth')
  assert.equal(result.status, 401)
  assert.match(result.hint, /runtimeToken/)
})

test('classifyError - runtime status', () => {
  const result = diagnostics.classifyError(new Error('Kun request failed: HTTP 503 - unavailable'))
  assert.equal(result.category, 'runtime')
  assert.equal(result.status, 503)
})

test('classifyError - sse status', () => {
  const result = diagnostics.classifyError({ message: 'Kun SSE failed: HTTP 502', source: 'sse' })
  assert.equal(result.category, 'sse')
  assert.equal(result.severity, 'warning')
})

test('classifyError - workspace path messages', () => {
  const result = diagnostics.classifyError(new Error('Plan path escapes workspace.'))
  assert.equal(result.category, 'workspace')
  assert.equal(result.severity, 'warning')
})

test('makeDiagnosticEvent - redacts sensitive detail keys', () => {
  const event = diagnostics.makeDiagnosticEvent({
    source: 'runtime',
    action: 'request',
    message: 'sent request',
    detail: {
      baseUrl: 'http://127.0.0.1:8899',
      runtimeToken: 'secret-token',
      authorization: 'Bearer secret-token'
    }
  }, 7)
  assert.equal(event.id, '7')
  assert.equal(event.detail.baseUrl, 'http://127.0.0.1:8899')
  assert.equal(event.detail.runtimeToken, '[redacted]')
  assert.equal(event.detail.authorization, '[redacted]')
})

test('makeDiagnosticEvent - redacts nested sensitive detail keys', () => {
  const event = diagnostics.makeDiagnosticEvent({
    message: 'nested',
    detail: {
      request: {
        headers: {
          Authorization: 'Bearer secret'
        },
        body: {
          prompt: 'hello'
        }
      }
    }
  }, 8)
  assert.equal(event.detail.request.headers.Authorization, '[redacted]')
  assert.equal(event.detail.request.body.prompt, 'hello')
})

test('appendEvent - newest first and limited', () => {
  const events = diagnostics.appendEvent([{ id: '1' }, { id: '0' }], { id: '2' }, 2)
  assert.deepEqual(events.map((event) => event.id), ['2', '1'])
})

test('summarizeDiagnostics - offline runtime wins', () => {
  const result = diagnostics.summarizeDiagnostics({ runtime: { connected: false }, sse: {}, events: [] })
  assert.equal(result.status, 'offline')
  assert.equal(result.tone, 'error')
})

test('summarizeDiagnostics - reconnecting sse is degraded', () => {
  const result = diagnostics.summarizeDiagnostics({ runtime: { connected: true }, sse: { state: 'reconnecting' }, events: [] })
  assert.equal(result.status, 'degraded')
  assert.equal(result.tone, 'warning')
})

test('summarizeDiagnostics - healthy when connected without errors', () => {
  const result = diagnostics.summarizeDiagnostics({ runtime: { connected: true }, sse: { state: 'connected' }, events: [] })
  assert.equal(result.status, 'healthy')
  assert.equal(result.tone, 'ok')
})
