/**
 * tests/sse-reducer.test.js – SSE event processing tests.
 * Tests the block parsing and event reduction logic used by KunSseClient.
 */

const test = require('node:test')
const assert = require('node:assert')

// ---------------------------------------------------------------------------
// Extract the SSE block parsing logic (pure function, extracted from
// extension.js _handleSseBlock for testability)
// ---------------------------------------------------------------------------

/**
 * Parse a raw SSE block string into { eventName, payload }.
 * Returns null when the block has no data lines.
 */
function parseSseBlock(block) {
  const dataLines = []
  let eventName = 'message'
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) eventName = line.slice(6).trim()
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
  }
  if (dataLines.length === 0) return null
  let payload
  try {
    payload = JSON.parse(dataLines.join('\n'))
  } catch {
    payload = dataLines.join('\n')
  }
  return { eventName, payload }
}

/**
 * Determine whether a payload carries a turn item update.
 */
function isTurnItem(payload) {
  return !!(payload && typeof payload === 'object' && payload.kind && payload.turnId)
}

/**
 * Determine if this event should trigger a thread refresh (turn end).
 */
function isTurnEndEvent(eventName, payload) {
  if (eventName === 'turn_completed' || eventName === 'turn_failed' ||
      eventName === 'turn_aborted') return true
  if (payload && typeof payload === 'object' &&
      ['turn_completed', 'turn_failed', 'turn_aborted'].includes(payload.kind)) return true
  return false
}

// ---- parseSseBlock tests ----

test('parseSseBlock - basic data line', () => {
  const result = parseSseBlock('data: {"kind":"message"}')
  assert.ok(result)
  assert.strictEqual(result.eventName, 'message')
  assert.deepStrictEqual(result.payload, { kind: 'message' })
})

test('parseSseBlock - with event name', () => {
  const result = parseSseBlock('event: turn_completed\ndata: {"kind":"turn_completed","turnId":"t1"}')
  assert.ok(result)
  assert.strictEqual(result.eventName, 'turn_completed')
  assert.strictEqual(result.payload.kind, 'turn_completed')
  assert.strictEqual(result.payload.turnId, 't1')
})

test('parseSseBlock - multiple data lines', () => {
  const result = parseSseBlock('data: {"kind":"message",\ndata: "value": 42}')
  assert.ok(result)
  assert.strictEqual(result.payload.kind, 'message')
  assert.strictEqual(result.payload.value, 42)
})

test('parseSseBlock - empty block returns null', () => {
  const result = parseSseBlock('')
  assert.strictEqual(result, null)
})

test('parseSseBlock - only event line, no data', () => {
  const result = parseSseBlock('event: heartbeat')
  assert.strictEqual(result, null)
})

test('parseSseBlock - non-JSON data falls back to string', () => {
  const result = parseSseBlock('data: not json at all')
  assert.ok(result)
  assert.strictEqual(result.payload, 'not json at all')
})

// ---- isTurnItem tests ----

test('isTurnItem - valid turn item', () => {
  assert.strictEqual(isTurnItem({ kind: 'assistant_text', turnId: 't1', text: 'hi' }), true)
})

test('isTurnItem - missing kind', () => {
  assert.strictEqual(isTurnItem({ turnId: 't1' }), false)
})

test('isTurnItem - missing turnId', () => {
  assert.strictEqual(isTurnItem({ kind: 'assistant_text' }), false)
})

test('isTurnItem - non-object', () => {
  assert.strictEqual(isTurnItem('string'), false)
  assert.strictEqual(isTurnItem(null), false)
})

// ---- isTurnEndEvent tests ----

test('isTurnEndEvent - by event name', () => {
  assert.strictEqual(isTurnEndEvent('turn_completed', {}), true)
  assert.strictEqual(isTurnEndEvent('turn_failed', {}), true)
  assert.strictEqual(isTurnEndEvent('turn_aborted', {}), true)
})

test('isTurnEndEvent - by payload kind', () => {
  assert.strictEqual(isTurnEndEvent('message', { kind: 'turn_completed' }), true)
})

test('isTurnEndEvent - not end event', () => {
  assert.strictEqual(isTurnEndEvent('message', { kind: 'assistant_text' }), false)
  assert.strictEqual(isTurnEndEvent('turn_started', {}), false)
})

// ---- seq tracking simulation ----

test('seq tracking - latest wins', () => {
  const seqMap = new Map()
  const events = [
    { threadId: 'th1', seq: 5, kind: 'message' },
    { threadId: 'th1', seq: 3, kind: 'message' },  // older
    { threadId: 'th1', seq: 10, kind: 'message' },
    { threadId: 'th2', seq: 1, kind: 'message' }
  ]
  for (const ev of events) {
    const prev = seqMap.get(ev.threadId) || 0
    if (Number.isFinite(Number(ev.seq))) {
      seqMap.set(ev.threadId, Math.max(prev, Number(ev.seq)))
    }
  }
  assert.strictEqual(seqMap.get('th1'), 10)
  assert.strictEqual(seqMap.get('th2'), 1)
})

test('seq tracking - ignores non-numeric seq', () => {
  const seqMap = new Map()
  seqMap.set('th1', 5)
  const ev = { threadId: 'th1', seq: 'abc', kind: 'message' }
  const prev = seqMap.get(ev.threadId) || 0
  if (Number.isFinite(Number(ev.seq))) {
    seqMap.set(ev.threadId, Math.max(prev, Number(ev.seq)))
  }
  assert.strictEqual(seqMap.get('th1'), 5, 'should not change')
})
