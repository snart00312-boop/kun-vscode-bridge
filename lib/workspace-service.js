/**
 * Workspace resolution, plan scanning, file preparation, and path helpers.
 */

const path = require('path')
const fs = require('fs/promises')
const vscode = require('vscode')

// ---------------------------------------------------------------------------
// Workspace path resolution
// ---------------------------------------------------------------------------

/**
 * Resolve the effective workspace path:
 * 1. Explicit config value
 * 2. Active text editor's workspace folder
 * 3. First workspace folder
 * @param {string} configuredPath  from kunBridge.workspacePath
 * @returns {string}
 */
function resolveWorkspacePath(configuredPath) {
  const trimmed = (configuredPath || '').trim()
  if (trimmed) return trimmed

  const activeUri = vscode.window.activeTextEditor?.document?.uri
  if (activeUri?.scheme === 'file') {
    const activeFolder = vscode.workspace.getWorkspaceFolder(activeUri)
    if (activeFolder) return activeFolder.uri.fsPath
    return path.dirname(activeUri.fsPath)
  }
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ''
}

/**
 * Return the workspace used for plan scanning.
 * Falls back to resolveWorkspacePath when no thread workspace is set.
 * @param {string} currentThreadWorkspace
 * @param {string} configuredPath
 * @returns {string}
 */
function planWorkspace(currentThreadWorkspace, configuredPath) {
  return currentThreadWorkspace || resolveWorkspacePath(configuredPath)
}

// ---------------------------------------------------------------------------
// Plan file scanning
// ---------------------------------------------------------------------------

/**
 * Scan known plan directories for .md plan files.
 * @param {string} workspace  absolute workspace root
 * @returns {Promise<Array<{relativePath:string,name:string,updatedAt:string,byteSize:number}>>}
 */
async function listGuiPlans(workspace) {
  const roots = ['.kunsdd/plan', '.deepseekgui/plan']
  const plans = []
  for (const root of roots) {
    const absoluteDir = path.join(workspace, ...root.split('/'))
    let entries = []
    try {
      entries = await fs.readdir(absoluteDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
      const relativePath = root + '/' + entry.name
      const absolutePath = path.join(absoluteDir, entry.name)
      try {
        const stat = await fs.stat(absolutePath)
        plans.push({
          relativePath,
          name: entry.name.replace(/\.md$/i, ''),
          updatedAt: stat.mtime.toISOString(),
          byteSize: stat.size
        })
      } catch {
        // Ignore files that disappear while the directory is being read.
      }
    }
  }
  return plans.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 8)
}

/**
 * Validate that a string looks like a safe GUI plan relative path.
 * @param {string} value
 * @returns {boolean}
 */
function isGuiPlanRelativePath(value) {
  const normalized = String(value || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\.\//, '')
  if (!normalized.endsWith('.md')) return false
  if (!normalized.startsWith('.kunsdd/plan/') && !normalized.startsWith('.deepseekgui/plan/')) return false
  const rest = normalized.split('/').slice(2)
  return rest.length === 1 && rest[0] && !rest[0].includes('..')
}

// ---------------------------------------------------------------------------
// Path safety
// ---------------------------------------------------------------------------

/**
 * Return true when `target` resides inside `root` (or equals it).
 * @param {string} target
 * @param {string} root
 * @returns {boolean}
 */
function isInsidePath(target, root) {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

// ---------------------------------------------------------------------------
// File type detection
// ---------------------------------------------------------------------------

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

const TEXT_EXTENSIONS = new Set([
  '', '.txt', '.md', '.markdown', '.json', '.jsonl',
  '.js', '.jsx', '.ts', '.tsx', '.py',
  '.css', '.scss', '.html', '.htm', '.xml',
  '.toml', '.yaml', '.yml', '.env', '.ini', '.cfg',
  '.csv', '.sql', '.sh', '.ps1', '.bat', '.cmd'
])

function isImagePath(filePath) {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

function isTextLikePath(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  if (TEXT_EXTENSIONS.has(ext)) return true
  return path.basename(filePath).toLowerCase().startsWith('.env')
}

function mimeTypeForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

function languageForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, '')
  const name = path.basename(filePath).toLowerCase()
  if (name.startsWith('.env')) return 'dotenv'
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'ps1') return 'powershell'
  if (ext === 'yml') return 'yaml'
  if (ext === 'js' || ext === 'jsx') return 'javascript'
  if (ext === 'ts' || ext === 'tsx') return 'typescript'
  return ext || 'text'
}

// ---------------------------------------------------------------------------
// File reading
// ---------------------------------------------------------------------------

/**
 * Read the first `maxBytes` of a text file.
 * @param {string} filePath
 * @param {number} maxBytes
 * @returns {Promise<{text:string, truncated:boolean}>}
 */
async function readTextPrefix(filePath, maxBytes) {
  const handle = await fs.open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(maxBytes + 1)
    const result = await handle.read(buffer, 0, buffer.length, 0)
    const truncated = result.bytesRead > maxBytes
    const bytes = buffer.subarray(0, Math.min(result.bytesRead, maxBytes))
    return { text: bytes.toString('utf8').replace(/\u0000/g, ''), truncated }
  } finally {
    await handle.close()
  }
}

/**
 * Prepare a single file for sending. Handles images (upload to Kun),
 * text files (read prefix), and other files (reference-only).
 *
 * @param {string} filePath   absolute path
 * @param {string} workspace  workspace root
 * @param {object} deps
 * @param {function} deps.localId
 * @param {function} deps.toErrorMessage
 * @param {function} deps.uploadAttachment  async (name, mimeType, dataBase64, workspace) => {attachment?:{id:string}}
 * @returns {Promise<object>}
 */
async function prepareFile(filePath, workspace, deps) {
  const { localId, toErrorMessage, uploadAttachment } = deps
  const name = path.basename(filePath)
  const base = { id: localId('file'), name, path: filePath }

  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) return { ...base, kind: 'reference', byteSize: 0, note: 'Not a regular file.' }

    if (isImagePath(filePath)) {
      if (stat.size > 384 * 1024) {
        return { ...base, kind: 'reference', byteSize: stat.size, note: 'Image is referenced by path because this DeepSeek model accepts text input only.' }
      }
      const data = await fs.readFile(filePath)
      const result = await uploadAttachment(name, mimeTypeForPath(filePath), data.toString('base64'), workspace)
      return { ...base, kind: 'image', byteSize: stat.size, attachmentId: result.attachment?.id || '' }
    }

    if (isTextLikePath(filePath)) {
      const read = await readTextPrefix(filePath, 80 * 1024)
      return { ...base, kind: 'text', byteSize: stat.size, text: read.text, truncated: read.truncated, language: languageForPath(filePath) }
    }

    return { ...base, kind: 'reference', byteSize: stat.size }
  } catch (error) {
    return { ...base, kind: 'error', byteSize: 0, note: toErrorMessage(error) }
  }
}

module.exports = {
  resolveWorkspacePath,
  planWorkspace,
  listGuiPlans,
  isGuiPlanRelativePath,
  isInsidePath,
  isImagePath,
  isTextLikePath,
  mimeTypeForPath,
  languageForPath,
  readTextPrefix,
  prepareFile
}
