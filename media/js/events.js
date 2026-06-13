/**
 * media/js/events.js – DOM event delegation and runtime event reducers.
 * Depends on utils.js, render.js globals (state, app, post, etc).
 */

function bindEvents() {
  app.querySelectorAll('[data-action="refresh"]').forEach((button) => button.addEventListener('click', () => post('refresh')))
  app.querySelectorAll('[data-action="newThread"]').forEach((button) => button.addEventListener('click', () => post('openDraft')))
  app.querySelectorAll('[data-action="settings"]').forEach((button) => button.addEventListener('click', () => post('openSettings')))
  app.querySelectorAll('[data-action="openDiagnostics"]').forEach((button) => button.addEventListener('click', () => { state.diagnosticsOpen = true; state.plusOpen = false; state.modelOpen = false; post('requestDiagnostics'); render() }))
  app.querySelectorAll('[data-action="closeDiagnostics"]').forEach((button) => button.addEventListener('click', () => { state.diagnosticsOpen = false; render() }))
  app.querySelectorAll('[data-action="refreshDiagnostics"]').forEach((button) => button.addEventListener('click', () => { post('refresh'); post('requestDiagnostics') }))
  app.querySelectorAll('[data-action="interrupt"]').forEach((button) => button.addEventListener('click', () => post('interrupt')))
  app.querySelectorAll('[data-action="toggleAllThreads"]').forEach((button) => button.addEventListener('click', () => { state.showAllThreads = !state.showAllThreads; render() }))
  app.querySelectorAll('[data-action="togglePlus"]').forEach((button) => button.addEventListener('click', () => { state.plusOpen = !state.plusOpen; state.modelOpen = false; render() }))
  app.querySelectorAll('[data-action="toggleModel"]').forEach((button) => button.addEventListener('click', () => { state.modelOpen = !state.modelOpen; state.plusOpen = false; render() }))
  app.querySelectorAll('[data-action="noop"]').forEach((button) => button.addEventListener('click', () => { state.plusOpen = false; render() }))
  app.querySelectorAll('[data-action="chooseFiles"]').forEach((button) => button.addEventListener('click', () => { state.plusOpen = false; post('chooseFiles'); render() }))
  app.querySelectorAll('[data-action="toggleIdeContext"]').forEach((button) => button.addEventListener('click', () => { state.includeIdeContext = !state.includeIdeContext; render() }))
  app.querySelectorAll('[data-action="togglePlanMode"]').forEach((button) => button.addEventListener('click', () => { state.planMode = !state.planMode; render() }))
  app.querySelectorAll('[data-action="configureGoal"]').forEach((button) => button.addEventListener('click', () => { state.plusOpen = false; post('configureGoal', { objective: state.goalObjective }); render() }))
  app.querySelectorAll('[data-action="clearGoal"]').forEach((button) => button.addEventListener('click', () => { state.plusOpen = false; post('clearGoal'); render() }))
  app.querySelectorAll('[data-plan-path]').forEach((button) => button.addEventListener('click', () => post('openPlan', { relativePath: button.dataset.planPath })))
  app.querySelectorAll('[data-action="back"]').forEach((button) => button.addEventListener('click', () => { state.detailOpen = false; state.draftOpen = false; state.plusOpen = false; state.modelOpen = false; render() }))
  app.querySelectorAll('[data-remove-file]').forEach((button) => button.addEventListener('click', () => { post('removePendingFile', { fileId: button.dataset.removeFile }); state.pendingFiles = state.pendingFiles.filter((file) => file.id !== button.dataset.removeFile); render() }))
  app.querySelectorAll('[data-action="copyCode"]').forEach((button) => {
    button.addEventListener('click', async () => {
      const code = button.closest('.code-block')?.querySelector('code')?.textContent || ''
      if (!code) return
      try {
        await navigator.clipboard.writeText(code)
        button.classList.add('copied')
        button.textContent = '\u2713'
        setTimeout(() => {
          button.classList.remove('copied')
          button.innerHTML = '&#10697;'
        }, 1200)
      } catch {
        button.classList.add('copy-failed')
        setTimeout(() => button.classList.remove('copy-failed'), 1200)
      }
    })
  })
  app.querySelectorAll('[data-thread-id]').forEach((button) => {
    button.addEventListener('click', () => post('selectThread', { threadId: button.dataset.threadId }))
  })
  app.querySelectorAll('[data-approval]').forEach((button) => {
    button.addEventListener('click', () => post('approval', { approvalId: button.dataset.approvalId, decision: button.dataset.approval }))
  })
  app.querySelectorAll('[data-model]').forEach((button) => {
    button.addEventListener('click', () => {
      state.modelOpen = false
      state.config.model = button.dataset.model
      post('setModel', { model: button.dataset.model })
      render()
    })
  })
  app.querySelectorAll('[data-effort]').forEach((button) => {
    button.addEventListener('click', () => {
      state.modelOpen = false
      state.config.reasoningEffort = button.dataset.effort
      post('setReasoningEffort', { reasoningEffort: button.dataset.effort })
      render()
    })
  })
  const composer = app.querySelector('[data-role="composer"]')
  if (composer) {
    const textarea = composer.querySelector('textarea')
    if (textarea) {
      textarea.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          submitComposer(composer)
        }
      })
    }
    composer.addEventListener('submit', (event) => {
      event.preventDefault()
      submitComposer(event.currentTarget)
    })
  }
}

function openDraft() {
  state.currentThread = undefined
  state.selectedThreadId = undefined
  state.detailOpen = true
  state.diagnosticsOpen = false
  state.draftOpen = true
  state.plusOpen = false
  state.modelOpen = false
  state.pendingFiles = []
  state.goalObjective = ''
  state.goal = undefined
  state.plans = []
  render()
}

function submitComposer(composer) {
  const textarea = composer.querySelector('textarea')
  const text = textarea.value.trim()
  if (!text) return
  textarea.value = ''
  if (state.draftOpen || !state.currentThread) {
    state.draftOpen = false
    post('createThread', { prompt: text, options: sendOptions(), fileIds: pendingFileIds() })
  } else {
    post('sendMessage', { text, options: sendOptions(), fileIds: pendingFileIds() })
  }
}

function applyRuntimeEvent(event) {
  if (!event || typeof event !== 'object') return
  if (event.kind === 'turn_started') ensureTurn(event.turnId, 'running')
  if (['turn_completed', 'turn_failed', 'turn_aborted', 'turn_steered'].includes(event.kind)) updateTurnStatus(event.turnId, event.status || event.kind.replace('turn_', ''))
  if (event.kind === 'goal_updated') {
    state.goal = event.goal || undefined
    state.goalObjective = String(state.goal?.objective || '')
  }
  if (event.kind === 'goal_cleared') {
    state.goal = undefined
    state.goalObjective = ''
  }
  if (event.kind === 'error') state.error = event.message
  if (event.item) upsertItem(event.item)
}

function ensureTurn(turnId, status) {
  if (!state.currentThread || !turnId) return undefined
  if (!Array.isArray(state.currentThread.turns)) state.currentThread.turns = []
  const existing = state.currentThread.turns.find((turn) => turn.id === turnId)
  if (existing) {
    existing.status = status || existing.status
    return existing
  }
  const turn = { id: turnId, threadId: state.currentThread.id, status: status || 'running', prompt: '', items: [], createdAt: new Date().toISOString() }
  state.currentThread.turns.push(turn)
  return turn
}

function updateTurnStatus(turnId, status) {
  const turn = ensureTurn(turnId, status)
  if (turn) turn.status = status || turn.status
}

function upsertItem(item) {
  const turn = ensureTurn(item.turnId, item.status === 'running' ? 'running' : undefined)
  if (!turn) return
  if (!Array.isArray(turn.items)) turn.items = []
  const index = turn.items.findIndex((candidate) => candidate.id === item.id)
  if (index === -1) turn.items.push(item)
  else turn.items[index] = item
}
