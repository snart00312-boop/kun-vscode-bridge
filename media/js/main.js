/**
 * media/main.js – Kun VS Code Bridge frontend entry point.
 * Loads after: utils.js, markdown.js, render.js, events.js
 */

var vscode = acquireVsCodeApi()

var state = {
  busy: false,
  connected: false,
  sseConnected: false,
  sseState: 'idle',
  threads: [],
  currentThread: undefined,
  selectedThreadId: undefined,
  config: {},
  error: undefined,
  plusOpen: false,
  modelOpen: false,
  detailOpen: false,
  diagnosticsOpen: false,
  draftOpen: false,
  showAllThreads: false,
  includeIdeContext: false,
  planMode: false,
  goalObjective: '',
  goal: undefined,
  plans: [],
  pendingFiles: [],
  diagnostics: undefined
}

var app = document.getElementById('app')

// ---- message handler (extension host → webview) ----

window.addEventListener('message', function (event) {
  var message = event.data || {}
  if (message.type === 'busy') state.busy = Boolean(message.value)
  else if (message.type === 'runtime') {
    state.connected = Boolean(message.connected)
    state.threads = Array.isArray(message.threads) ? message.threads : []
    state.config = message.config || {}
    state.pendingFiles = Array.isArray(message.pendingFiles) ? message.pendingFiles : state.pendingFiles
    state.error = message.error
  } else if (message.type === 'thread') {
    state.currentThread = message.thread
    state.selectedThreadId = message.thread && message.thread.id
    state.detailOpen = true
    state.diagnosticsOpen = false
    state.error = undefined
  } else if (message.type === 'runtimeEvent') applyRuntimeEvent(message.payload)
  else if (message.type === 'turnStarted') ensureTurn(message.turnId, 'running')
  else if (message.type === 'turnStopped') updateTurnStatus(message.turnId, message.status)
  else if (message.type === 'sseStatus') {
    state.sseConnected = Boolean(message.connected)
    state.sseState = message.state || (state.sseConnected ? 'connected' : 'reconnecting')
    if (message.error) state.error = message.error
  } else if (message.type === 'pendingFiles') {
    state.pendingFiles = Array.isArray(message.files) ? message.files : []
  } else if (message.type === 'goalState') {
    state.goal = message.goal || undefined
    state.goalObjective = String(message.objective || state.goal?.objective || '')
  } else if (message.type === 'planState') {
    state.plans = Array.isArray(message.plans) ? message.plans : []
  } else if (message.type === 'diagnostics') {
    state.diagnostics = message.diagnostics || undefined
  } else if (message.type === 'openDraft') {
    openDraft()
  } else if (message.type === 'error') {
    state.error = message.message
    if (message.error && state.diagnostics) {
      state.diagnostics.lastError = message.error
    }
  }
  render()
})

// ---- init ----

render()
post('ready')
