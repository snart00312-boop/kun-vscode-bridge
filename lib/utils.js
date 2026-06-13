/**
 * Pure utility functions with zero external dependencies.
 * These are used by both the provider and workspace service.
 */

/**
 * Return a short, normalized error message from any thrown value.
 * @param {unknown} error
 * @returns {string}
 */
function toErrorMessage(error) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return String(error)
}

/**
 * Derive a short thread title from a prompt string.
 * @param {string} prompt
 * @returns {string}
 */
function titleFromPrompt(prompt) {
  const collapsed = prompt.replace(/\s+/g, ' ').trim()
  if (!collapsed) return 'New chat'
  return collapsed.length > 36 ? collapsed.slice(0, 36) + '...' : collapsed
}

/**
 * Generate a CSP-compatible nonce for webview scripts.
 * @returns {string}
 */
function makeNonce() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let text = ''
  for (let i = 0; i < 32; i += 1) text += alphabet[Math.floor(Math.random() * alphabet.length)]
  return text
}

/**
 * Normalise the send-options object coming from the webview.
 * @param {unknown} value
 * @returns {{ includeIdeContext: boolean, planMode: boolean, goalObjective: string }}
 */
function normalizeSendOptions(value) {
  const options = value && typeof value === 'object' ? value : {}
  return {
    includeIdeContext: options.includeIdeContext !== false,
    planMode: Boolean(options.planMode),
    goalObjective: String(options.goalObjective || '').trim()
  }
}

/**
 * Normalise a list of file ids from the webview.
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeFileIds(value) {
  return Array.isArray(value) ? value.map((id) => String(id)).filter(Boolean) : []
}

/**
 * Generate a simple local identifier.
 * @param {string} prefix
 * @returns {string}
 */
function localId(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

/**
 * Truncate a string to maxChars, appending a marker.
 * @param {string} value
 * @param {number} maxChars
 * @returns {string}
 */
function truncateText(value, maxChars) {
  const text = String(value || '')
  return text.length > maxChars ? text.slice(0, maxChars) + '\n...[truncated]' : text
}

/**
 * Find the latest running turn id from a thread object.
 * @param {object} thread
 * @returns {string|undefined}
 */
function latestRunningTurnId(thread) {
  const turns = Array.isArray(thread?.turns) ? thread.turns : []
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    if (turns[index]?.status === 'running') return turns[index].id
  }
  return undefined
}

module.exports = {
  toErrorMessage,
  titleFromPrompt,
  makeNonce,
  normalizeSendOptions,
  normalizeFileIds,
  localId,
  truncateText,
  latestRunningTurnId
}
