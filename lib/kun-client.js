/**
 * Lightweight HTTP + SSE client for the local Kun runtime.
 * Pure fetch-based; no VS Code or Node dependencies beyond `fetch`.
 */

// ---------------------------------------------------------------------------
// KunApiClient – request helpers
// ---------------------------------------------------------------------------

class KunApiClient {
  /**
   * @param {string} baseUrl  e.g. "http://127.0.0.1:8899"
   * @param {string} runtimeToken  optional Bearer token
   */
  constructor(baseUrl, runtimeToken) {
    this._baseUrl = baseUrl.replace(/\/+$/, '')
    this._runtimeToken = runtimeToken
  }

  /**
   * Build a full URL from an API pathname.
   * @param {string} pathname  e.g. "/v1/threads"
   * @returns {string}
   */
  url(pathname) {
    return new URL(pathname.replace(/^\/+/, ''), this._baseUrl + '/').toString()
  }

  /**
   * Construct headers for a Kun API call.
   * @param {boolean} hasJsonBody
   * @returns {object}
   */
  headers(hasJsonBody) {
    const h = { accept: 'application/json, text/event-stream' }
    if (hasJsonBody) h['content-type'] = 'application/json'
    if (this._runtimeToken) h.authorization = 'Bearer ' + this._runtimeToken
    return h
  }

  /**
   * Perform a JSON request and return the parsed body.
   * Throws on non-2xx with a human-readable message that includes
   * the HTTP status and any server-provided message.
   *
   * @param {string} pathname
   * @param {object} [options]
   * @param {string} [options.method]  default GET
   * @param {object} [options.body]    will be JSON-stringified
   * @returns {Promise<*>}
   */
  async request(pathname, options = {}) {
    const response = await fetch(this.url(pathname), {
      method: options.method || 'GET',
      headers: this.headers(Boolean(options.body)),
      body: options.body ? JSON.stringify(options.body) : undefined
    })
    const text = await response.text()
    let body
    if (text) {
      try { body = JSON.parse(text) } catch { body = text }
    }
    if (!response.ok) {
      const message = (typeof body === 'object' && body?.message) ? body.message : text
      throw new Error('Kun request failed: HTTP ' + response.status + (message ? ' - ' + message : ''))
    }
    return body
  }

  /**
   * Build the thread-list query path respecting the includeArchived flag.
   * @param {boolean} includeArchived
   * @returns {string}
   */
  threadListPath(includeArchived) {
    const params = new URLSearchParams({ include: 'side' })
    if (includeArchived) params.set('include_archived', 'true')
    return '/v1/threads?' + params.toString()
  }
}

// ---------------------------------------------------------------------------
// KunSseClient – Server-Sent Events for a single thread
// ---------------------------------------------------------------------------

class KunSseClient {
  /**
   * @param {KunApiClient} apiClient
   * @param {object} callbacks
   * @param {function} callbacks.onStatus    ({ connected, state, error? }) => void
   * @param {function} callbacks.onEvent     (block: string) => void
   * @param {function} callbacks.getLatestSeq (threadId: string) => number
   * @param {function} callbacks.setLatestSeq (threadId: string, seq: number) => void
   * @param {function} callbacks.reconnectDelay  () => number  default 1500
   */
  constructor(apiClient, callbacks) {
    this._client = apiClient
    this._cb = callbacks
    this._run = 0
    this._controller = undefined
    this._timer = undefined
  }

  /**
   * Start streaming events for a thread. Automatically reconnects on close/error.
   * @param {string} threadId
   * @param {number} sinceSeq
   */
  start(threadId, sinceSeq) {
    const run = ++this._run
    const controller = new AbortController()
    this._controller = controller
    const latestSeq = this._cb.getLatestSeq(threadId) ?? Number(sinceSeq || 0)
    const pathName = '/v1/threads/' + encodeURIComponent(threadId) + '/events?since_seq=' + encodeURIComponent(String(latestSeq || 0))
    this._cb.onStatus({ connected: false, state: 'connecting' })

    fetch(this._client.url(pathName), {
      headers: this._client.headers(false),
      signal: controller.signal
    })
      .then(async (response) => {
        if (!response.ok) {
          const text = await response.text().catch(() => '')
          throw new Error('Kun SSE failed: HTTP ' + response.status + (text ? ' - ' + text : ''))
        }
        await this._readSse(response, run)
        if (run === this._run) {
          this._cb.onStatus({ connected: false, state: 'reconnecting' })
          this._scheduleReconnect(threadId, sinceSeq, run)
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || run !== this._run) return
        this._cb.onStatus({ connected: false, state: 'reconnecting', error: error.message })
        this._scheduleReconnect(threadId, sinceSeq, run)
      })
  }

  /** Stop the current SSE stream and cancel pending reconnect. */
  stop() {
    this._run += 1
    if (this._controller) this._controller.abort()
    this._controller = undefined
    if (this._timer) clearTimeout(this._timer)
    this._timer = undefined
  }

  // ---- internal ----

  _scheduleReconnect(threadId, sinceSeq, run) {
    if (this._timer) clearTimeout(this._timer)
    const delay = typeof this._cb.reconnectDelay === 'function' ? this._cb.reconnectDelay() : 1500
    this._timer = setTimeout(() => {
      if (run === this._run) {
        this.start(threadId, this._cb.getLatestSeq(threadId) ?? sinceSeq)
      }
    }, delay)
  }

  async _readSse(response, run) {
    this._cb.onStatus({ connected: true, state: 'connected' })
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (run === this._run) {
      const result = await reader.read()
      if (result.done) break
      buffer += decoder.decode(result.value, { stream: true })
      buffer = buffer.replace(/\r\n/g, '\n')
      let index = buffer.indexOf('\n\n')
      while (index !== -1) {
        const block = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        this._cb.onEvent(block)
        index = buffer.indexOf('\n\n')
      }
    }
  }
}

// ---------------------------------------------------------------------------

module.exports = { KunApiClient, KunSseClient }
