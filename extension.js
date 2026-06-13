const path = require('path')
const vscode = require('vscode')

const cfg = require('./lib/config')
const diag = require('./lib/diagnostics')
const utils = require('./lib/utils')
const { KunApiClient, KunSseClient } = require('./lib/kun-client')
const ws = require('./lib/workspace-service')

// ---------------------------------------------------------------------------
// KunChatProvider – VS Code Webview Provider (orchestrator)
// ---------------------------------------------------------------------------

class KunChatProvider {
  static viewType = 'kunBridge.chatView'

  constructor(context) {
    this.context = context
    this.view = undefined
    this.currentThreadId = undefined
    this.currentTurnId = undefined
    this._sse = undefined               // KunSseClient instance
    this.pendingFiles = []
    this.pendingGoalObjective = ''
    this.currentGoal = null
    this.currentPlans = []
    this.currentThreadWorkspace = ''
    this.latestSeqByThread = new Map()
    this.refreshTimer = undefined
    this.refreshing = false
    this.lastThreads = []
    this.diagnosticEvents = []
    this.diagnosticSeq = 0
    this.diagnosticRuntime = {
      connected: false,
      checkedAt: undefined,
      threadCount: 0,
      error: undefined
    }
    this.diagnosticSse = {
      connected: false,
      state: 'idle',
      threadId: undefined,
      sinceSeq: 0,
      updatedAt: undefined,
      error: undefined
    }
  }

  // ── config / client helpers ──────────────────────────────────────────────

  /** Cache-busting config read. */
  _readConfig() { return cfg.readConfig() }

  /** Fresh API client for every call chain (stateless). */
  _apiClient() {
    const c = this._readConfig()
    return new KunApiClient(c.baseUrl, c.runtimeToken)
  }

  /** Shorthand: execute a JSON request. */
  async _request(pathname, options = {}) {
    return this._apiClient().request(pathname, options)
  }

  /** Build the thread-list query path. */
  _threadListPath() {
    return this._apiClient().threadListPath(this._readConfig().includeArchived)
  }

  /** Resolved workspace path for new threads. */
  _workspacePath() {
    return ws.resolveWorkspacePath(this._readConfig().workspacePath)
  }

  /** Workspace used when scanning plans. */
  _planWorkspace() {
    return ws.planWorkspace(this.currentThreadWorkspace, this._readConfig().workspacePath)
  }

  /** Public-safe config sent to the webview. */
  _publicConfig() {
    return cfg.publicConfig(this._readConfig(), this._workspacePath())
  }

  /** Post a typed message to the webview. */
  _post(type, payload = {}) {
    void this.view?.webview.postMessage({ type, ...payload })
  }

  _recordDiagnostic(input, options = {}) {
    const event = diag.makeDiagnosticEvent(input, ++this.diagnosticSeq)
    this.diagnosticEvents = diag.appendEvent(this.diagnosticEvents, event)
    if (options.post !== false) this._postDiagnostics()
    return event
  }

  _postDiagnostics() {
    this._post('diagnostics', { diagnostics: this._diagnosticsSnapshot() })
  }

  _diagnosticsSnapshot() {
    const c = this._readConfig()
    const workspace = this._workspacePath()
    const planWorkspace = this._planWorkspace()
    const snapshot = {
      generatedAt: new Date().toISOString(),
      runtime: {
        ...this.diagnosticRuntime,
        baseUrl: c.baseUrl,
        hasRuntimeToken: Boolean(c.runtimeToken),
        includeArchived: c.includeArchived,
        checkedAt: this.diagnosticRuntime.checkedAt
      },
      sse: { ...this.diagnosticSse },
      workspace: {
        resolved: workspace,
        currentThreadWorkspace: this.currentThreadWorkspace,
        planWorkspace,
        pendingFiles: this.pendingFiles.length,
        plans: this.currentPlans.length
      },
      current: {
        threadId: this.currentThreadId,
        turnId: this.currentTurnId,
        hasGoal: Boolean(this.currentGoal || this.pendingGoalObjective)
      },
      events: this.diagnosticEvents
    }
    return { ...snapshot, summary: diag.summarizeDiagnostics(snapshot) }
  }

  _updateRuntimeDiagnostics(threadResult, infoResult, silent) {
    const connected = threadResult.status === 'fulfilled'
    const wasConnected = this.diagnosticRuntime.connected
    const error = connected ? undefined : diag.classifyError(threadResult.reason)
    this.diagnosticRuntime = {
      connected,
      checkedAt: new Date().toISOString(),
      threadCount: connected ? (threadResult.value?.threads || []).length : this.lastThreads.length,
      infoOk: infoResult.status === 'fulfilled',
      error
    }
    if (connected && !wasConnected) {
      this._recordDiagnostic({
        level: 'info',
        source: 'runtime',
        action: 'connected',
        category: 'runtime',
        message: 'Kun runtime is reachable.',
        detail: { threadCount: this.diagnosticRuntime.threadCount }
      }, { post: false })
    } else if (!connected && (!silent || wasConnected)) {
      this._recordDiagnostic({
        source: 'runtime',
        action: 'refresh_failed',
        error: threadResult.reason
      }, { post: false })
    }
  }

  _updateSseDiagnostics(threadId, status) {
    const previousState = this.diagnosticSse.state
    this.diagnosticSse = {
      connected: Boolean(status.connected),
      state: status.state || (status.connected ? 'connected' : 'reconnecting'),
      threadId,
      sinceSeq: this.latestSeqByThread.get(threadId) ?? 0,
      updatedAt: new Date().toISOString(),
      error: status.error ? diag.classifyError({ message: status.error, source: 'sse' }) : undefined
    }
    if (previousState !== this.diagnosticSse.state || status.error) {
      this._recordDiagnostic({
        level: status.error ? 'warning' : 'info',
        source: 'sse',
        action: this.diagnosticSse.state,
        category: status.error ? 'sse' : 'state',
        message: status.error || 'SSE state changed to ' + this.diagnosticSse.state + '.',
        detail: { threadId, sinceSeq: this.diagnosticSse.sinceSeq }
      }, { post: false })
    }
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  resolveWebviewView(webviewView) {
    this.view = webviewView
    const webview = webviewView.webview
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(path.join(this.context.extensionPath, 'media'))]
    }
    webview.html = this._getHtml(webview)
    this.context.subscriptions.push(
      webview.onDidReceiveMessage((message) => this._handleMessage(message))
    )
    if (typeof webviewView.onDidChangeVisibility === 'function') {
      this.context.subscriptions.push(
        webviewView.onDidChangeVisibility(() => {
          if (webviewView.visible) void this.refresh()
        })
      )
    }
    this._startRefreshTimer()
    void this.refresh()
  }

  // ── message dispatch ─────────────────────────────────────────────────────

  async _handleMessage(message) {
    let messageType = 'unknown'
    try {
      const m = message || {}
      messageType = String(m.type || 'unknown')
      if (m.type === 'ready' || m.type === 'refresh') {
        await this.refresh()
        await this._refreshCurrentContext()
      } else if (m.type === 'createThread') {
        await this.createThread(
          String(m.prompt || ''),
          utils.normalizeSendOptions(m.options),
          utils.normalizeFileIds(m.fileIds)
        )
      } else if (m.type === 'selectThread') {
        await this.selectThread(String(m.threadId || ''))
      } else if (m.type === 'sendMessage') {
        await this.sendMessage(
          String(m.text || ''),
          utils.normalizeSendOptions(m.options),
          utils.normalizeFileIds(m.fileIds)
        )
      } else if (m.type === 'interrupt') {
        await this._interruptTurn()
      } else if (m.type === 'approval') {
        await this._decideApproval(String(m.approvalId || ''), m.decision)
      } else if (m.type === 'setModel') {
        await this._setModel(String(m.model || ''))
      } else if (m.type === 'setReasoningEffort') {
        await this._setReasoningEffort(String(m.reasoningEffort || ''))
      } else if (m.type === 'chooseFiles') {
        await this._chooseFiles()
      } else if (m.type === 'removePendingFile') {
        this._removePendingFile(String(m.fileId || ''))
      } else if (m.type === 'openDraft') {
        this.openDraft()
      } else if (m.type === 'configureGoal') {
        await this._configureGoal(String(m.objective || ''))
      } else if (m.type === 'clearGoal') {
        await this._clearGoal()
      } else if (m.type === 'openPlan') {
        await this._openPlan(String(m.relativePath || ''))
      } else if (m.type === 'openSettings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'kunBridge')
      } else if (m.type === 'requestDiagnostics') {
        this._postDiagnostics()
      }
    } catch (error) {
      const classified = diag.classifyError(error)
      this._recordDiagnostic({
        source: 'webview',
        action: messageType + '_failed',
        error
      }, { post: false })
      this._post('error', { message: classified.message, error: classified })
      this._postDiagnostics()
    }
  }

  // ── refresh / polling ────────────────────────────────────────────────────

  async refresh(options = {}) {
    if (this.refreshing) return
    this.refreshing = true
    const silent = Boolean(options.silent)
    if (!silent) this._post('busy', { value: true })
    try {
      const [infoResult, threadResult] = await Promise.allSettled([
        this._request('/v1/runtime/info'),
        this._request(this._threadListPath())
      ])
      const threads =
        threadResult.status === 'fulfilled'
          ? threadResult.value?.threads ?? []
          : this.lastThreads
      if (threadResult.status === 'fulfilled') this.lastThreads = threads
      this._updateRuntimeDiagnostics(threadResult, infoResult, silent)
      this._post('runtime', {
        connected: threadResult.status === 'fulfilled',
        info: infoResult.status === 'fulfilled' ? infoResult.value : undefined,
        threads,
        config: this._publicConfig(),
        pendingFiles: this._publicPendingFiles(),
        error:
          threadResult.status === 'rejected' && !silent
            ? utils.toErrorMessage(threadResult.reason)
            : undefined
      })
      this._postDiagnostics()
    } finally {
      if (!silent) this._post('busy', { value: false })
      this.refreshing = false
    }
  }

  _startRefreshTimer() {
    if (this.refreshTimer) return
    this.refreshTimer = setInterval(() => {
      if (!this.view || this.view.visible === false) return
      void this.refresh({ silent: true })
    }, 8000)
    this.context.subscriptions.push({
      dispose: () => clearInterval(this.refreshTimer)
    })
  }

  // ── thread CRUD ──────────────────────────────────────────────────────────

  async createThread(initialPrompt = '', options = {}, fileIds = []) {
    const c = this._readConfig()
    const workspace = this._workspacePath()
    if (!workspace) {
      throw new Error(
        'Open a VS Code folder or set kunBridge.workspacePath before creating a thread.'
      )
    }
    const prompt = initialPrompt.trim()
    const thread = await this._request('/v1/threads', {
      method: 'POST',
      body: {
        title: prompt ? utils.titleFromPrompt(prompt) : 'New chat',
        workspace,
        model: c.model,
        mode: options.planMode ? 'plan' : 'agent',
        approvalPolicy: 'auto',
        sandboxMode: 'workspace-write'
      }
    })
    await this.refresh()
    await this.selectThread(thread.id)
    if (prompt) await this.sendMessage(prompt, options, fileIds)
  }

  async selectThread(threadId) {
    if (!threadId) return
    this.currentThreadId = threadId
    this._stopSse()
    this._post('busy', { value: true })
    try {
      const thread = await this._request(
        '/v1/threads/' + encodeURIComponent(threadId)
      )
      this.currentTurnId = utils.latestRunningTurnId(thread)
      this.currentThreadWorkspace = thread.workspace || ''
      this.pendingGoalObjective = thread.goal?.objective || ''
      this.currentGoal = thread.goal || null
      this.latestSeqByThread.set(threadId, Number(thread.latestSeq || 0))
      await this._refreshPlans()
      this._recordDiagnostic({
        level: 'info',
        source: 'thread',
        action: 'selected',
        category: 'state',
        message: 'Selected thread ' + threadId + '.',
        detail: {
          title: thread.title || '',
          workspace: thread.workspace || '',
          latestSeq: Number(thread.latestSeq || 0)
        }
      }, { post: false })
      this._post('thread', { thread })
      this._postGoalState()
      this._postPlanState()
      this._startSse(threadId, Number(thread.latestSeq || 0))
    } finally {
      this._post('busy', { value: false })
    }
  }

  async sendMessage(text, options = {}, fileIds = []) {
    const prompt = text.trim()
    if (!prompt) return
    if (!this.currentThreadId) await this.createThread('', options)

    const c = this._readConfig()
    const files = this._pendingFilesFor(fileIds)
    const turn = await this._buildTurnRequest(prompt, options, files)
    const goalObjective = String(
      options.goalObjective || this.pendingGoalObjective || ''
    ).trim()
    if (goalObjective) await this._setGoal(goalObjective)

    const response = await this._request(
      '/v1/threads/' +
        encodeURIComponent(this.currentThreadId) +
        '/turns',
      {
        method: 'POST',
        body: {
          prompt: turn.prompt,
          ...(turn.displayText ? { displayText: turn.displayText } : {}),
          model: c.model,
          reasoningEffort: c.reasoningEffort,
          mode: options.planMode ? 'plan' : 'agent',
          ...(turn.attachmentIds.length
            ? { attachmentIds: turn.attachmentIds }
            : {})
        }
      }
    )
    this.currentTurnId = response.turnId
    this._post('turnStarted', response)
    this._clearPendingFiles(fileIds)
  }

  // ── IDE / file context ───────────────────────────────────────────────────

  async _buildTurnRequest(prompt, options, files) {
    const attachmentIds = files
      .filter((f) => f.kind === 'image' && f.attachmentId)
      .map((f) => f.attachmentId)
    const context = []

    if (options.includeIdeContext) {
      const ide = this._ideContext()
      if (ide) context.push(ide)
    }
    const fc = this._fileContext(files)
    if (fc) context.push(fc)

    if (context.length === 0) return { prompt, displayText: '', attachmentIds }
    return {
      prompt:
        context.join('\n\n') + '\n\nUser request:\n' + prompt,
      displayText: prompt,
      attachmentIds
    }
  }

  _ideContext() {
    const editor = vscode.window.activeTextEditor
    if (!editor || editor.document.uri.scheme !== 'file') return ''

    const document = editor.document
    const selection =
      editor.selection && !editor.selection.isEmpty
        ? document.getText(editor.selection)
        : ''
    const cursor = editor.selection?.active
    const lines = [
      'VS Code IDE context:',
      '- Workspace: ' + (this._workspacePath() || '(none)'),
      '- Active file: ' + document.uri.fsPath,
      '- Language: ' + document.languageId
    ]
    if (cursor) {
      lines.push(
        '- Cursor: line ' +
          (cursor.line + 1) +
          ', column ' +
          (cursor.character + 1)
      )
    }
    if (selection) {
      lines.push(
        '',
        'Selected text:',
        '````' + document.languageId,
        utils.truncateText(selection, 8000),
        '````'
      )
    }
    return lines.join('\n')
  }

  _fileContext(files) {
    if (files.length === 0) return ''
    const lines = ['Added files:']
    for (const file of files) {
      lines.push(
        '- ' + file.name + ' (' + file.kind + '): ' + file.path
      )
      if (file.note) lines.push('  Note: ' + file.note)
      if (file.kind === 'text') {
        lines.push(
          '',
          'Content from ' +
            file.name +
            (file.truncated ? ' (truncated)' : '') +
            ':',
          '````' + (file.language || 'text'),
          file.text || '',
          '````'
        )
      }
    }
    return lines.join('\n')
  }

  // ── file selection ───────────────────────────────────────────────────────

  async _chooseFiles() {
    const uris = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: true,
      openLabel: 'Add',
      filters: {
        'Images and text files': [
          'png', 'jpg', 'jpeg', 'webp', 'txt', 'md', 'json', 'js',
          'ts', 'tsx', 'jsx', 'py', 'css', 'html', 'toml', 'yaml',
          'yml', 'env'
        ],
        'All files': ['*']
      }
    })
    if (!uris || uris.length === 0) return
    const workspace = this._workspacePath()
    const prepared = []
    for (const uri of uris) {
      if (uri.scheme !== 'file') continue
      prepared.push(await this._prepareFile(uri.fsPath, workspace))
    }
    this.pendingFiles = [...this.pendingFiles, ...prepared]
    this._post('pendingFiles', { files: this._publicPendingFiles() })
  }

  async _prepareFile(filePath, workspace) {
    return ws.prepareFile(filePath, workspace, {
      localId: utils.localId,
      toErrorMessage: utils.toErrorMessage,
      uploadAttachment: async (name, mimeType, dataBase64, w) => {
        return this._request('/v1/attachments', {
          method: 'POST',
          body: { name, mimeType, dataBase64, ...(w ? { workspace: w } : {}) }
        })
      }
    })
  }

  // ── pending file management ──────────────────────────────────────────────

  _pendingFilesFor(fileIds) {
    const ids = new Set(fileIds)
    return ids.size === 0
      ? []
      : this.pendingFiles.filter((f) => ids.has(f.id))
  }

  _clearPendingFiles(fileIds) {
    const ids = new Set(fileIds)
    if (ids.size === 0) return
    this.pendingFiles = this.pendingFiles.filter((f) => !ids.has(f.id))
    this._post('pendingFiles', { files: this._publicPendingFiles() })
  }

  _removePendingFile(fileId) {
    if (!fileId) return
    this.pendingFiles = this.pendingFiles.filter((f) => f.id !== fileId)
    this._post('pendingFiles', { files: this._publicPendingFiles() })
  }

  _publicPendingFiles() {
    return this.pendingFiles.map((file) => ({
      id: file.id,
      name: file.name,
      kind: file.kind,
      byteSize: file.byteSize,
      note: file.note,
      attachmentId: file.attachmentId
    }))
  }

  // ── goal ─────────────────────────────────────────────────────────────────

  async _setGoal(objective) {
    if (!this.currentThreadId) return
    await this._request(
      '/v1/threads/' +
        encodeURIComponent(this.currentThreadId) +
        '/goal',
      { method: 'POST', body: { objective, status: 'active' } }
    )
    this.pendingGoalObjective = objective
    await this._refreshGoal()
    this._postGoalState()
  }

  async _configureGoal(currentObjective = '') {
    const value = await vscode.window.showInputBox({
      title: 'DEEPSEEK Goal',
      prompt:
        'Set a persistent goal for this thread. Leave empty to clear it.',
      value: currentObjective || this.pendingGoalObjective,
      ignoreFocusOut: true
    })
    if (value === undefined) return
    const objective = value.trim()
    if (!objective) {
      await this._clearGoal()
      return
    }
    this.pendingGoalObjective = objective
    if (this.currentThreadId) await this._setGoal(objective)
    else this._postGoalState()
  }

  async _clearGoal() {
    if (this.currentThreadId) {
      await this._request(
        '/v1/threads/' +
          encodeURIComponent(this.currentThreadId) +
          '/goal',
        { method: 'DELETE' }
      )
    }
    this.pendingGoalObjective = ''
    this.currentGoal = null
    this._postGoalState()
  }

  _postGoalState() {
    this._post('goalState', {
      goal: this.currentGoal,
      objective:
        this.currentGoal?.objective || this.pendingGoalObjective
    })
  }

  async _refreshGoal() {
    if (!this.currentThreadId) return
    try {
      const response = await this._request(
        '/v1/threads/' +
          encodeURIComponent(this.currentThreadId) +
          '/goal'
      )
      this.currentGoal = response.goal || null
      this.pendingGoalObjective = this.currentGoal?.objective || ''
    } catch {
      if (!this.currentGoal && this.pendingGoalObjective) {
        this.currentGoal = {
          objective: this.pendingGoalObjective,
          status: 'active'
        }
      }
    }
  }

  // ── plans ────────────────────────────────────────────────────────────────

  async _refreshPlans() {
    const workspace = this._planWorkspace()
    try {
      this.currentPlans = workspace ? await ws.listGuiPlans(workspace) : []
      this._recordDiagnostic({
        level: 'info',
        source: 'workspace',
        action: 'plans_scanned',
        category: 'workspace',
        message: 'Scanned GUI plans.',
        detail: { workspace, count: this.currentPlans.length }
      }, { post: false })
    } catch (error) {
      this.currentPlans = []
      this._recordDiagnostic({
        source: 'workspace',
        action: 'plans_failed',
        error,
        detail: { workspace }
      }, { post: false })
    }
  }

  _postPlanState() {
    this._post('planState', { plans: this.currentPlans })
  }

  async _openPlan(relativePath) {
    const workspace = this._planWorkspace()
    if (!workspace || !ws.isGuiPlanRelativePath(relativePath)) return
    const target = path.resolve(workspace, relativePath)
    if (!ws.isInsidePath(target, workspace)) {
      throw new Error('Plan path escapes workspace.')
    }
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.file(target)
    )
    await vscode.window.showTextDocument(document, { preview: false })
  }

  async _refreshCurrentContext() {
    if (!this.currentThreadId) return
    await Promise.allSettled([this._refreshGoal(), this._refreshPlans()])
    this._postGoalState()
    this._postPlanState()
  }

  // ── turn control ─────────────────────────────────────────────────────────

  async _interruptTurn() {
    if (!this.currentThreadId || !this.currentTurnId) return
    const pathName =
      '/v1/threads/' +
      encodeURIComponent(this.currentThreadId) +
      '/turns/' +
      encodeURIComponent(this.currentTurnId) +
      '/interrupt'
    const response = await this._request(pathName, {
      method: 'POST',
      body: { discard: false }
    })
    this._post('turnStopped', response)
  }

  async _decideApproval(approvalId, decision) {
    if (!approvalId || !['allow', 'deny'].includes(decision)) return
    await this._request(
      '/v1/approvals/' + encodeURIComponent(approvalId),
      { method: 'POST', body: { decision } }
    )
  }

  async _setModel(model) {
    if (!model) return
    await vscode.workspace
      .getConfiguration('kunBridge')
      .update('model', model, vscode.ConfigurationTarget.Global)
    await this.refresh()
  }

  async _setReasoningEffort(reasoningEffort) {
    if (!reasoningEffort) return
    await vscode.workspace
      .getConfiguration('kunBridge')
      .update(
        'reasoningEffort',
        reasoningEffort,
        vscode.ConfigurationTarget.Global
      )
    await this.refresh()
  }

  // ── SSE (Server-Sent Events) ─────────────────────────────────────────────

  _startSse(threadId, sinceSeq) {
    if (this._sse) this._sse.stop()
    const client = this._apiClient()
    this._sse = new KunSseClient(client, {
      getLatestSeq: (tid) => this.latestSeqByThread.get(tid) ?? 0,
      onStatus: (status) => {
        this._updateSseDiagnostics(threadId, status)
        this._post('sseStatus', status)
        this._postDiagnostics()
      },
      onEvent: (block) => this._handleSseBlock(block),
      reconnectDelay: () => 1500
    })
    this._sse.start(threadId, sinceSeq)
  }

  _handleSseBlock(block) {
    const dataLines = []
    let eventName = 'message'
    for (const line of block.split('\n')) {
      if (line.startsWith('event:'))
        eventName = line.slice(6).trim()
      if (line.startsWith('data:'))
        dataLines.push(line.slice(5).trimStart())
    }
    if (dataLines.length === 0) return

    let payload
    try {
      payload = JSON.parse(dataLines.join('\n'))
    } catch {
      payload = dataLines.join('\n')
    }

    if (payload?.kind && payload.turnId) {
      if (
        Number.isFinite(Number(payload.seq)) &&
        payload.threadId
      ) {
        const prev =
          this.latestSeqByThread.get(payload.threadId) ?? 0
        this.latestSeqByThread.set(
          payload.threadId,
          Math.max(prev, Number(payload.seq))
        )
      }
      if (payload.kind === 'turn_started')
        this.currentTurnId = payload.turnId
      if (
        ['turn_completed', 'turn_failed', 'turn_aborted'].includes(
          payload.kind
        )
      ) {
        this.currentTurnId = undefined
        void this._refreshAfterTurn()
      }
    } else if (
      payload?.threadId &&
      Number.isFinite(Number(payload.seq))
    ) {
      const prev =
        this.latestSeqByThread.get(payload.threadId) ?? 0
      this.latestSeqByThread.set(
        payload.threadId,
        Math.max(prev, Number(payload.seq))
      )
    }

    if (payload?.kind === 'goal_updated') {
      this.currentGoal = payload.goal || null
      this.pendingGoalObjective = this.currentGoal?.objective || ''
      this._postGoalState()
    } else if (payload?.kind === 'goal_cleared') {
      this.currentGoal = null
      this.pendingGoalObjective = ''
      this._postGoalState()
    }

    if (payload && typeof payload === 'object') {
      this._recordRuntimeEventDiagnostic(eventName, payload)
    }

    this._post('runtimeEvent', { eventName, payload })
  }

  _recordRuntimeEventDiagnostic(eventName, payload) {
    if (!payload?.kind) return
    const interesting = [
      'turn_started',
      'turn_completed',
      'turn_failed',
      'turn_aborted',
      'error',
      'approval_requested',
      'goal_updated',
      'goal_cleared'
    ]
    if (!interesting.includes(payload.kind)) return
    const failed = payload.kind === 'turn_failed' || payload.kind === 'error'
    this._recordDiagnostic({
      level: failed ? 'error' : 'info',
      source: 'runtime',
      action: payload.kind,
      category: failed ? 'runtime' : 'event',
      message: payload.message || payload.status || payload.kind,
      detail: {
        eventName,
        threadId: payload.threadId,
        turnId: payload.turnId,
        seq: payload.seq,
        approvalId: payload.approvalId,
        toolName: payload.toolName
      }
    }, { post: false })
  }

  _stopSse() {
    if (this._sse) this._sse.stop()
    this._sse = undefined
    this.diagnosticSse = {
      connected: false,
      state: 'idle',
      threadId: undefined,
      sinceSeq: 0,
      updatedAt: new Date().toISOString(),
      error: undefined
    }
  }

  async _refreshAfterTurn() {
    await Promise.allSettled([
      this.refresh({ silent: true }),
      this._refreshGoal(),
      this._refreshPlans()
    ])
    this._postGoalState()
    this._postPlanState()
  }

  // ── draft / reset ────────────────────────────────────────────────────────

  openDraft() {
    this._stopSse()
    this.currentThreadId = undefined
    this.currentTurnId = undefined
    this.pendingFiles = []
    this.pendingGoalObjective = ''
    this.currentGoal = null
    this.currentPlans = []
    this.currentThreadWorkspace = ''
    this._post('openDraft')
    this._post('pendingFiles', { files: [] })
    this._postGoalState()
    this._postPlanState()
  }

  // ── html ─────────────────────────────────────────────────────────────────

  _getHtml(webview) {
    const nonce = utils.makeNonce()
    const scriptUris = [
      'media/js/utils.js',
      'media/js/markdown.js',
      'media/js/render.js',
      'media/js/events.js',
      'media/js/main.js'
    ].map((rel) =>
      webview
        .asWebviewUri(
          vscode.Uri.file(
            path.join(this.context.extensionPath, ...rel.split('/'))
          )
        )
        .toString()
    )
    const styleUri = webview
      .asWebviewUri(
        vscode.Uri.file(
          path.join(this.context.extensionPath, 'media', 'styles.css')
        )
      )
      .toString()
    const csp =
      "default-src 'none'; style-src " +
      webview.cspSource +
      "; script-src 'nonce-" +
      nonce +
      "'"
    const scripts = scriptUris
      .map((src) => '<script nonce="' + nonce + '" src="' + src + '"></script>')
      .join('')
    return (
      '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="' +
      csp +
      '"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="stylesheet" href="' +
      styleUri +
      '"><title>Kun Chat</title></head><body><main id="app"></main>' +
      scripts +
      '</body></html>'
    )
  }
}

// ---------------------------------------------------------------------------
// Extension activate / deactivate
// ---------------------------------------------------------------------------

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  const provider = new KunChatProvider(context)
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      KunChatProvider.viewType,
      provider,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    vscode.commands.registerCommand('kunBridge.refresh', () =>
      provider.refresh()
    ),
    vscode.commands.registerCommand(
      'kunBridge.newThread',
      async () => {
        await vscode.commands.executeCommand(
          'workbench.view.extension.deepseek-sidebar'
        )
        provider.openDraft()
      }
    )
  )
}

function deactivate() {}

module.exports = { activate, deactivate }
