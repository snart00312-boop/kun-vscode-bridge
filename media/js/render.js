/**
 * media/js/render.js – all HTML rendering functions.
 * Depends on utils.js and markdown.js globals.
 */

function render() {
  const thread = state.currentThread
  const turns = Array.isArray(thread && thread.turns) ? thread.turns : []
  const running = turns.some((turn) => turn.status === 'running')
  if (state.detailOpen && (thread || state.draftOpen)) {
    app.innerHTML = renderDetailPage(thread, turns, running)
    bindEvents()
    scrollToBottom()
    return
  }
  app.innerHTML = [
    '<section class="shell">',
    '<section class="task-zone">',
    renderTaskHeader(),
    state.error ? '<div class="banner compact">' + escapeHtml(state.error) + '</div>' : '',
    '<div class="task-list">' + renderThreads() + '</div>',
    '</section>',
    '<section class="deepseek-canvas">' + renderHomeEmpty(running) + '</section>',
    renderComposer(true, running),
    '</section>'
  ].join('')
  bindEvents()
  scrollToBottom()
}

function renderDetailPage(thread, turns, running) {
  return [
    '<section class="shell detail-shell">',
    renderDetailHeader(thread),
    '<section class="conversation-detail">',
    turns.length ? renderTurns(turns) : '<div class="empty-mini">No messages yet</div>',
    '</section>',
    renderComposer(true, running),
    '</section>'
  ].join('')
}

function renderDetailHeader(thread) {
  return '<header class="detail-head"><button class="back-button" data-action="back" title="' + t('back') + '">&#8249;</button><h2>' + escapeHtml((thread && thread.title) || t('newTask')) + '</h2>' + renderConnectionBadge() + '<div class="detail-actions"><button data-action="refresh" title="' + t('refresh') + '">&#8635;</button><button data-action="settings" title="' + t('settings') + '">&#9881;</button><button data-action="newThread" title="' + t('newTask') + '">&#9998;</button></div></header>'
}

function renderTaskHeader() {
  return '<header class="task-head"><h2>' + t('tasks') + '</h2>' + renderConnectionBadge() + '<div class="task-actions"><button data-action="refresh" title="' + t('refresh') + '" aria-label="' + t('refresh') + '">&#8635;</button><button data-action="settings" title="' + t('settings') + '" aria-label="' + t('settings') + '">&#9881;</button><button data-action="newThread" title="' + t('newTask') + '" aria-label="' + t('newTask') + '">&#9998;</button></div></header>'
}

function renderConnectionBadge() {
  const status = connectionStatus()
  return '<span class="connection-badge ' + status.kind + '" title="' + escapeAttr(status.label) + '"><span></span>' + escapeHtml(status.label) + '</span>'
}

function connectionStatus() {
  if (!state.connected) return { kind: 'offline', label: t('offline') }
  if (state.sseState === 'connecting') return { kind: 'connecting', label: t('connecting') }
  if (state.sseState === 'reconnecting') return { kind: 'reconnecting', label: t('reconnecting') }
  if (state.sseConnected) return { kind: 'online', label: t('connected') }
  return { kind: 'online', label: t('connected') }
}

function renderThreads() {
  if (!state.connected) return '<div class="task-empty">DEEPSEEK ' + t('offline') + '</div>'
  if (state.threads.length === 0) return '<div class="task-empty">' + t('noTasks') + '</div>'
  const shownThreads = state.showAllThreads ? state.threads : state.threads.slice(0, 4)
  const visible = shownThreads.map((thread) => {
    const selected = thread.id === state.selectedThreadId
    return '<button class="task-row ' + (selected ? 'selected' : '') + '" data-thread-id="' + escapeAttr(thread.id) + '"><span class="task-title">' + escapeHtml(thread.title || 'Untitled') + '</span><span class="task-time">' + escapeHtml(relativeTime(thread.updatedAt || thread.createdAt)) + '</span></button>'
  }).join('')
  if (state.threads.length <= 4) return visible
  const label = state.showAllThreads ? t('collapse') : t('viewAll') + '\uff08' + state.threads.length + ' ' + t('itemUnit') + '\uff09'
  return visible + '<button class="view-all" data-action="toggleAllThreads">' + label + '</button>'
}

function renderThreadHeader(thread) {
  return '<div class="thread-head"><div><h1>' + escapeHtml(thread.title || 'Untitled') + '</h1><p>' + escapeHtml(thread.workspace || '') + '</p></div><span class="pill">' + escapeHtml(thread.status || 'idle') + '</span></div>'
}

function renderEmpty(running, turns) {
  const hasMessages = turns.some((turn) => Array.isArray(turn.items) && turn.items.length > 0)
  if (hasMessages) return '<div class="message-preview">' + renderTurns(turns) + '</div>'
  return renderHomeEmpty(running)
}

function renderHomeEmpty(running) {
  const label = running ? t('running') : ''
  return '<div class="deepseek-mark" aria-label="DEEPSEEK"><div class="mark-core">DS</div><span>' + escapeHtml(label) + '</span></div>'
}

function renderTurns(turns) {
  if (turns.length === 0) return '<div class="empty-mini">No messages yet</div>'
  return turns.map(renderTurn).join('')
}

function renderTurn(turn) {
  const items = Array.isArray(turn.items) ? turn.items : []
  const hiddenCount = items.reduce((count, item) => count + (isVisibleConversationItem(item) ? 0 : 1), 0)
  let processInserted = false
  const renderedItems = items.map((item) => {
    if (isVisibleConversationItem(item)) return renderItem(item)
    if (processInserted) return ''
    processInserted = true
    return renderWorkProcess(hiddenCount)
  }).filter(Boolean)
  const content = renderedItems.length ? renderedItems.join('') : '<div class="turn-placeholder">' + escapeHtml(turn.status || 'running') + '</div>'
  return '<section class="turn" data-turn-id="' + escapeAttr(turn.id) + '">' + content + '</section>'
}

function isVisibleConversationItem(item) {
  return ['user_message', 'assistant_text', 'approval', 'user_input', 'review', 'error'].includes(item.kind)
}

function renderWorkProcess(count) {
  return '<div class="work-process" aria-label="' + t('workProcess') + '"><span>' + t('workProcess') + '\uff08' + count + ' ' + t('stepUnit') + '\uff09</span></div>'
}

function renderComposer(enabled, running) {
  const disabled = enabled ? '' : ' disabled'
  const button = running ? '<button class="send-button" type="button" data-action="interrupt" title="' + t('stop') + '">&#9632;</button>' : '<button class="send-button" type="submit" title="' + t('send') + '">&#8593;</button>'
  return '<form class="composer" data-role="composer"><div class="composer-box">' + renderPopupMenus() + renderComposerContext() + '<textarea name="prompt" rows="2" placeholder="' + t('placeholder') + '"' + disabled + '></textarea><div class="composer-row"><button class="icon-button ' + (state.plusOpen ? 'active' : '') + '" type="button" data-action="togglePlus" title="' + t('add') + '">+</button><button class="model-button" type="button" data-action="toggleModel" title="' + t('model') + '">' + escapeHtml(modelLabel()) + '&#8964;</button><button class="spark-button" type="button" data-action="refresh" title="' + t('refresh') + '">*</button>' + button + '</div></div></form>'
}

function renderPopupMenus() {
  return (state.plusOpen ? renderPlusMenu() : '') + (state.modelOpen ? renderModelMenu() : '')
}

function renderPlusMenu() {
  return '<div class="popup-menu plus-menu"><button type="button" data-action="chooseFiles">+ ' + t('addImages') + '</button><div class="menu-separator"></div>' + toggleRow('toggleIdeContext', 'IDE ' + t('includeIde'), state.includeIdeContext) + toggleRow('togglePlanMode', 'Plan ' + t('planMode'), state.planMode) + '<button class="toggle-row" type="button" data-action="configureGoal"><span>Goal ' + t('goalMode') + '</span><span class="check-box ' + (state.goalObjective ? 'checked' : '') + '">' + (state.goalObjective ? '&#10003;' : '') + '</span></button>' + (state.goalObjective ? '<button class="menu-secondary" type="button" data-action="clearGoal">' + t('clearGoal') + '</button>' : '') + '</div>'
}

function toggleRow(action, label, checked) {
  return '<button class="toggle-row" type="button" data-action="' + action + '"><span>' + escapeHtml(label) + '</span><span class="check-box ' + (checked ? 'checked' : '') + '">' + (checked ? '&#10003;' : '') + '</span></button>'
}

function renderComposerContext() {
  const chips = []
  if (state.includeIdeContext) chips.push('<span class="context-chip">IDE</span>')
  if (state.planMode) chips.push('<span class="context-chip mode-chip">Plan</span>')
  if (state.goalObjective) chips.push(renderGoalChip())
  for (const plan of state.plans.slice(0, 2)) {
    chips.push('<button class="context-chip plan-chip" type="button" data-plan-path="' + escapeAttr(plan.relativePath) + '" title="' + escapeAttr(plan.relativePath) + '">Plan: ' + escapeHtml(shortText(plan.name || plan.relativePath, 24)) + '</button>')
  }
  for (const file of state.pendingFiles) {
    chips.push('<span class="context-chip file-chip" title="' + escapeAttr(file.note || file.name) + '">' + escapeHtml(fileLabel(file)) + '<button type="button" data-remove-file="' + escapeAttr(file.id) + '" title="' + t('remove') + '">&#215;</button></span>')
  }
  return chips.length ? '<div class="composer-context">' + chips.join('') + '</div>' : ''
}

function renderGoalChip() {
  return renderGoalChipSummary()
}

function renderGoalChipSummary() {
  const status = state.goal?.status ? ' - ' + state.goal.status : ''
  const meta = goalMetaParts().join(' - ')
  const suffix = status + (meta ? ' - ' + meta : '')
  const title = state.goalObjective + suffix
  const label = 'Goal: ' + shortText(state.goalObjective, 28) + suffix
  return chipHtml('context-chip mode-chip', title, label, '<button type="button" data-action="clearGoal">' + String.fromCharCode(215) + '</button>')
}

function chipHtml(className, title, label, extra) {
  return '<span class="' + escapeAttr(className) + '" title="' + escapeAttr(title) + '">' + escapeHtml(label) + (extra || '') + '</span>'
}

function goalMetaParts() {
  const goal = state.goal || {}
  const parts = []
  const used = Number(goal.tokensUsed)
  const budget = Number(goal.tokenBudget)
  if (Number.isFinite(used)) parts.push(Number.isFinite(budget) && budget > 0 ? formatNumber(used) + '/' + formatNumber(budget) + ' tok' : formatNumber(used) + ' tok')
  const seconds = Number(goal.timeUsedSeconds)
  if (Number.isFinite(seconds) && seconds > 0) parts.push(formatDuration(seconds))
  return parts
}

function fileLabel(file) {
  const prefix = file.kind === 'image' ? t('image') : file.kind === 'text' ? t('file') : t('ref')
  return prefix + ': ' + file.name
}

function renderModelMenu() {
  const current = state.config.model || 'deepseek-v4-pro'
  const currentEffort = state.config.reasoningEffort || 'max'
  const models = ['deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-flash', 'deepseek-v4-pro']
  const items = models.map((model) => '<button type="button" data-model="' + escapeAttr(model) + '"><span>' + escapeHtml(model) + '</span><strong>' + (model === current ? '&#10003;' : '') + '</strong></button>').join('')
  const efforts = ['low', 'medium', 'high', 'max'].map((effort) => '<button type="button" data-effort="' + effort + '"><span>' + t(effort) + '</span><strong>' + (effort === currentEffort ? '&#10003;' : '') + '</strong></button>').join('')
  return '<div class="popup-menu model-menu"><div class="menu-title">' + t('reasoning') + '</div>' + efforts + '<div class="menu-separator"></div><div class="menu-title">' + t('model') + '</div>' + items + '</div>'
}

function renderItem(item) {
  if (item.kind === 'user_message') return bubble('user', 'You', item.displayText || item.text || '')
  if (item.kind === 'assistant_text') return markdownBubble('assistant', 'DEEPSEEK', item.text || '')
  if (item.kind === 'assistant_reasoning') return bubble('reasoning', 'Reasoning', item.text || '')
  if (item.kind === 'tool_call') return toolBlock('Tool', (item.toolName || 'tool') + ' ' + (item.summary || ''), item.arguments)
  if (item.kind === 'tool_result') return toolBlock(item.isError ? 'Tool error' : 'Tool result', item.toolName || 'tool', item.output)
  if (item.kind === 'approval') return approvalBlock(item)
  if (item.kind === 'user_input') return bubble('system', 'Input requested', item.prompt || '')
  if (item.kind === 'compaction') return bubble('system', 'Compaction', item.summary || '')
  if (item.kind === 'review') return markdownBubble('assistant', item.title || 'Review', item.reviewText || stringify(item.output))
  if (item.kind === 'error') return bubble('error', item.severity || 'Error', item.message || stringify(item.details))
  return toolBlock('Event', item.kind || 'item', item)
}

function bubble(kind, label, text) {
  return '<article class="bubble ' + kind + '"><div class="bubble-label">' + escapeHtml(label) + '</div><pre>' + escapeHtml(text || '') + '</pre></article>'
}

function markdownBubble(kind, label, text) {
  return '<article class="bubble ' + kind + '"><div class="bubble-label">' + escapeHtml(label) + '</div><div class="markdown-body">' + renderMarkdown(text || '') + '</div></article>'
}

function toolBlock(label, title, value) {
  return '<details class="tool"><summary><span>' + escapeHtml(label) + '</span><strong>' + escapeHtml(title || '') + '</strong></summary><pre>' + escapeHtml(stringify(value)) + '</pre></details>'
}

function approvalBlock(item) {
  const pending = item.status === 'pending'
  const actions = pending ? '<button data-approval="allow" data-approval-id="' + escapeAttr(item.approvalId) + '">Allow</button><button data-approval="deny" data-approval-id="' + escapeAttr(item.approvalId) + '">Deny</button>' : ''
  return '<article class="approval"><div class="bubble-label">Approval - ' + escapeHtml(item.toolName || '') + '</div><pre>' + escapeHtml(item.summary || '') + '</pre><div class="approval-row"><span class="pill">' + escapeHtml(item.status || 'pending') + '</span>' + actions + '</div></article>'
}

function renderRuntimeLine(running) {
  if (running) return state.sseConnected ? t('running') + ' - ' + t('connected') : t('running') + ' - ' + t('reconnecting')
  if (state.busy) return 'Loading'
  if (!state.connected) return 'Not connected'
  return (state.config.model || 'model') + ' - ' + (state.config.reasoningEffort || 'effort')
}