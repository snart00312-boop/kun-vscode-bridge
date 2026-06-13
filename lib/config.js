const vscode = require('vscode')

/**
 * Read all user-facing configuration from VS Code settings.
 * @returns {object}
 */
function readConfig() {
  const cfg = vscode.workspace.getConfiguration('kunBridge')
  return {
    baseUrl: String(cfg.get('baseUrl') || 'http://127.0.0.1:8899').replace(/\/+$/, ''),
    runtimeToken: String(cfg.get('runtimeToken') || ''),
    model: String(cfg.get('model') || 'deepseek-v4-pro'),
    reasoningEffort: String(cfg.get('reasoningEffort') || 'max'),
    workspacePath: String(cfg.get('workspacePath') || ''),
    includeArchived: Boolean(cfg.get('includeArchived'))
  }
}

/**
 * Build a config object safe to send to the webview.
 * @param {object} cfg  result from readConfig()
 * @param {string} resolvedWorkspace
 * @returns {object}
 */
function publicConfig(cfg, resolvedWorkspace) {
  return {
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    reasoningEffort: cfg.reasoningEffort,
    workspacePath: resolvedWorkspace,
    hasRuntimeToken: Boolean(cfg.runtimeToken)
  }
}

module.exports = { readConfig, publicConfig }
